import fs from "node:fs";
import path from "node:path";
import type { DatabaseSync, SQLInputValue } from "node:sqlite";

import type { Pool, QueryResult } from "pg";

/**
 * SQLite (built-in node:sqlite) for local dev, Postgres when DATABASE_URL is a
 * postgres connection string. SQLITE_PATH always wins so tests can force a
 * private database even if DATABASE_URL is present in the environment.
 */

export type SqlParams = unknown[];

export interface Sql {
  get<T>(sql: string, params?: SqlParams): Promise<T | undefined>;
  all<T>(sql: string, params?: SqlParams): Promise<T[]>;
  run(sql: string, params?: SqlParams): Promise<void>;
  transaction<T>(fn: (tx: Sql) => Promise<T>): Promise<T>;
}

type SqlHandle = { sql: Sql; close: () => Promise<void> };

const ORDERS_TABLE = `
CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  order_number TEXT NOT NULL UNIQUE,
  customer_name TEXT NOT NULL,
  customer_psid TEXT,
  messenger_thread_id TEXT,
  item_sku TEXT,
  item_name TEXT NOT NULL,
  quantity INTEGER NOT NULL,
  engraving_text TEXT,
  notes TEXT,
  price_cents INTEGER NOT NULL,
  payment_status TEXT NOT NULL,
  status TEXT NOT NULL,
  pickup_note TEXT,
  webhook_status TEXT,
  webhook_error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  completed_at TEXT
)`;

const COUNTERS_TABLE = `
CREATE TABLE IF NOT EXISTS counters (
  name TEXT PRIMARY KEY,
  value INTEGER NOT NULL
)`;

const ORDERS_INDEX = `
CREATE INDEX IF NOT EXISTS orders_status_created_idx
ON orders (status, created_at DESC)`;

let opening: Promise<SqlHandle> | null = null;

export function getDb(): Promise<Sql> {
  if (!opening) {
    opening = openDatabase().catch((error: unknown) => {
      opening = null;
      throw error;
    });
  }
  return opening.then((handle) => handle.sql);
}

export async function resetDbForTests(): Promise<void> {
  const pending = opening;
  opening = null;
  if (!pending) return;
  try {
    const handle = await pending;
    await handle.close();
  } catch {
    // A failed open leaves nothing to close.
  }
}

function resolveTarget():
  | { kind: "sqlite"; filename: string }
  | { kind: "postgres"; url: string } {
  const sqlitePath = process.env.SQLITE_PATH?.trim();
  if (sqlitePath) return { kind: "sqlite", filename: sqlitePath };

  const url = process.env.DATABASE_URL?.trim();
  if (url) {
    if (url.startsWith("postgres://") || url.startsWith("postgresql://")) {
      return { kind: "postgres", url };
    }
    if (url.startsWith("file:")) {
      return { kind: "sqlite", filename: sqliteFilePath(url) };
    }
    throw new Error(
      "DATABASE_URL must be a postgres connection string or a file: SQLite URL",
    );
  }

  return { kind: "sqlite", filename: path.join(process.cwd(), "data", "orders.db") };
}

function sqliteFilePath(url: string): string {
  if (url.startsWith("file://")) return new URL(url).pathname;
  return url.slice("file:".length);
}

async function openDatabase(): Promise<SqlHandle> {
  const target = resolveTarget();
  if (target.kind === "postgres") return openPostgres(target.url);
  return openSqlite(target.filename);
}

async function openSqlite(filename: string): Promise<SqlHandle> {
  if (filename !== ":memory:") {
    fs.mkdirSync(path.dirname(filename), { recursive: true });
  }
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(filename);
  if (filename !== ":memory:") db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA busy_timeout = 3000;");
  db.exec(ORDERS_TABLE);
  db.exec(COUNTERS_TABLE);
  db.exec(ORDERS_INDEX);
  db.exec("INSERT OR IGNORE INTO counters (name, value) VALUES ('order_number', 1000)");

  const sql = wrapSqlite(db);
  return { sql, close: async () => db.close() };
}

function sqliteParams(params: SqlParams): SQLInputValue[] {
  return params.map((value) => (value === undefined ? null : value) as SQLInputValue);
}

function wrapSqlite(db: DatabaseSync): Sql {
  const sql: Sql = {
    async get<T>(statement: string, params: SqlParams = []) {
      const row = db.prepare(statement).get(...sqliteParams(params));
      return row as T | undefined;
    },
    async all<T>(statement: string, params: SqlParams = []) {
      return db.prepare(statement).all(...sqliteParams(params)) as T[];
    },
    async run(statement: string, params: SqlParams = []) {
      db.prepare(statement).run(...sqliteParams(params));
    },
    async transaction<T>(fn: (tx: Sql) => Promise<T>) {
      db.exec("BEGIN IMMEDIATE");
      try {
        const result = await fn(sql);
        db.exec("COMMIT");
        return result;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
  };
  return sql;
}

function postgresSsl(url: string): { rejectUnauthorized: boolean } | undefined {
  if (/localhost|127\.0\.0\.1/.test(url)) return undefined;
  if (/sslmode=disable/.test(url)) return undefined;
  return { rejectUnauthorized: false };
}

function toPg(statement: string): string {
  let index = 0;
  return statement.replace(/\?/g, () => `$${++index}`);
}

async function openPostgres(url: string): Promise<SqlHandle> {
  const { Pool } = await import("pg");
  const pool = new Pool({
    connectionString: url,
    ssl: postgresSsl(url),
    max: 5,
  });
  await pool.query(ORDERS_TABLE);
  await pool.query(COUNTERS_TABLE);
  await pool.query(ORDERS_INDEX);
  await pool.query(
    "INSERT INTO counters (name, value) VALUES ('order_number', 1000) ON CONFLICT (name) DO NOTHING",
  );
  return {
    sql: wrapPostgres(pool),
    close: async () => {
      await pool.end();
    },
  };
}

type Queryable = {
  query: (sql: string, params?: unknown[]) => Promise<QueryResult>;
};

function wrapQueryable(queryable: Queryable): Sql {
  return {
    async get<T>(statement: string, params: SqlParams = []) {
      const result = await queryable.query(toPg(statement), params);
      return result.rows[0] as T | undefined;
    },
    async all<T>(statement: string, params: SqlParams = []) {
      const result = await queryable.query(toPg(statement), params);
      return result.rows as T[];
    },
    async run(statement: string, params: SqlParams = []) {
      await queryable.query(toPg(statement), params);
    },
    async transaction() {
      throw new Error("Nested transactions are not supported");
    },
  };
}

function wrapPostgres(pool: Pool): Sql {
  const sql = wrapQueryable(pool);
  sql.transaction = async <T>(fn: (tx: Sql) => Promise<T>) => {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const result = await fn(wrapQueryable(client));
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  };
  return sql;
}
