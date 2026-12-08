import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { DatabaseSync, SQLInputValue } from "node:sqlite";

import type { Pool, QueryResult } from "pg";

import { STAGING_REVIEW, STAGING_SQLITE_PATH } from "@/lib/staging-review";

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
let dialect: "sqlite" | "postgres" = "sqlite";

export function databaseDialect(): "sqlite" | "postgres" {
  return dialect;
}

const ORDER_BACKFILL = [
  "UPDATE orders SET payment_reference = order_number WHERE payment_reference IS NULL",
  "UPDATE orders SET amount_due_cents = price_cents WHERE amount_due_cents IS NULL AND design_specs IS NULL",
  "UPDATE orders SET payid_status = 'paid' WHERE payment_status = 'paid_upfront' AND payid_status = 'unpaid' AND paid_at IS NULL",
];

/** SQLite stores every timestamp as TEXT, so this copy is same-type. */
const SQLITE_PAID_AT_BACKFILL =
  "UPDATE orders SET paid_at = updated_at WHERE payid_status = 'paid' AND paid_at IS NULL";

/**
 * Postgres `paid_at` is TIMESTAMPTZ (already added in production). `updated_at`
 * is TEXT, and assigning it without a cast raises 42804. Empty text becomes
 * NULL instead of an invalid timestamp.
 */
export const POSTGRES_PAID_AT_BACKFILL =
  "UPDATE orders SET paid_at = NULLIF(updated_at, '')::timestamptz WHERE payid_status = 'paid' AND paid_at IS NULL";

export const POSTGRES_EMAIL_ALTERS = [
  "ALTER TABLE orders ADD COLUMN IF NOT EXISTS customer_email TEXT",
  "ALTER TABLE orders ADD COLUMN IF NOT EXISTS preview_public_token TEXT",
  "ALTER TABLE orders ADD COLUMN IF NOT EXISTS confirmation_email_sent_at TIMESTAMPTZ",
  "ALTER TABLE orders ADD COLUMN IF NOT EXISTS invoice_email_sent_at TIMESTAMPTZ",
  "ALTER TABLE orders ADD COLUMN IF NOT EXISTS confirmation_email_status TEXT",
  "ALTER TABLE orders ADD COLUMN IF NOT EXISTS invoice_email_status TEXT",
  "ALTER TABLE orders ADD COLUMN IF NOT EXISTS last_email_error TEXT",
];

export const POSTGRES_EMAIL_EVENTS = `
CREATE TABLE IF NOT EXISTS order_email_events (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id),
  kind TEXT NOT NULL,
  to_email TEXT NOT NULL,
  provider_message_id TEXT,
  status TEXT NOT NULL,
  error TEXT,
  created_at TIMESTAMPTZ NOT NULL
)`;

const SQLITE_EMAIL_EVENTS = `
CREATE TABLE IF NOT EXISTS order_email_events (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  to_email TEXT NOT NULL,
  provider_message_id TEXT,
  status TEXT NOT NULL,
  error TEXT,
  created_at TEXT NOT NULL
)`;

export const EMAIL_EVENTS_INDEX = `
CREATE INDEX IF NOT EXISTS order_email_events_order_created_idx
ON order_email_events (order_id, created_at DESC)`;

export const PREVIEW_TOKEN_INDEX = `
CREATE UNIQUE INDEX IF NOT EXISTS orders_preview_public_token_idx
ON orders (preview_public_token)`;

function newPreviewToken(): string {
  return randomBytes(32).toString("hex");
}

const SQLITE_DESIGN_LINKS = `
CREATE TABLE IF NOT EXISTS design_links (
  token TEXT PRIMARY KEY,
  customer_name TEXT NOT NULL,
  customer_psid TEXT,
  messenger_thread_id TEXT,
  preselected_item_id TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  order_id TEXT,
  created_at TEXT NOT NULL,
  used_at TEXT,
  expires_at TEXT
)`;

const POSTGRES_DESIGN_LINKS = `
CREATE TABLE IF NOT EXISTS design_links (
  token TEXT PRIMARY KEY,
  customer_name TEXT NOT NULL,
  customer_psid TEXT,
  messenger_thread_id TEXT,
  preselected_item_id TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  order_id TEXT REFERENCES orders (id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  used_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ
)`;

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
  // Staging review build: never the shared database.
  if (STAGING_REVIEW) return { kind: "sqlite", filename: STAGING_SQLITE_PATH };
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
  dialect = target.kind === "postgres" ? "postgres" : "sqlite";
  if (target.kind === "postgres") return openPostgres(target.url);
  return openSqlite(target.filename);
}

function sqliteColumnNames(db: DatabaseSync, table: string): Set<string> {
  const rows = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  return new Set(rows.map((row) => String(row.name)));
}

function ensureSqliteColumn(db: DatabaseSync, table: string, name: string, definition: string) {
  if (sqliteColumnNames(db, table).has(name)) return;
  db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`);
}

function migrateSqlite(db: DatabaseSync) {
  ensureSqliteColumn(db, "orders", "payment_reference", "TEXT");
  ensureSqliteColumn(db, "orders", "payid_status", "TEXT NOT NULL DEFAULT 'unpaid'");
  ensureSqliteColumn(db, "orders", "amount_due_cents", "INTEGER");
  ensureSqliteColumn(db, "orders", "paid_at", "TEXT");
  ensureSqliteColumn(db, "orders", "design_specs", "TEXT");
  ensureSqliteColumn(db, "orders", "design_preview_png", "TEXT");
  ensureSqliteColumn(db, "orders", "engraving_details", "TEXT");
  ensureSqliteColumn(db, "orders", "gift_wrap", "INTEGER NOT NULL DEFAULT 0");
  ensureSqliteColumn(db, "orders", "gift_wrap_price_cents", "INTEGER NOT NULL DEFAULT 0");
  ensureSqliteColumn(db, "orders", "channel", "TEXT");
  ensureSqliteColumn(db, "orders", "customer_email", "TEXT");
  ensureSqliteColumn(db, "orders", "review_nudge_sent_at", "TEXT");
  ensureSqliteColumn(db, "orders", "review_nudge_due_at", "TEXT");
  ensureSqliteColumn(db, "orders", "order_items", "TEXT");
  ensureSqliteColumn(db, "orders", "price_display", "TEXT");
  ensureSqliteColumn(db, "orders", "preview_public_token", "TEXT");
  ensureSqliteColumn(db, "orders", "confirmation_email_sent_at", "TEXT");
  ensureSqliteColumn(db, "orders", "invoice_email_sent_at", "TEXT");
  ensureSqliteColumn(db, "orders", "confirmation_email_status", "TEXT");
  ensureSqliteColumn(db, "orders", "invoice_email_status", "TEXT");
  ensureSqliteColumn(db, "orders", "last_email_error", "TEXT");
  db.exec(SQLITE_DESIGN_LINKS);
  ensureSqliteColumn(db, "design_links", "channel", "TEXT NOT NULL DEFAULT 'messenger'");
  ensureSqliteColumn(db, "design_links", "initial_quantity", "INTEGER");
  ensureSqliteColumn(db, "design_links", "bundle_id", "TEXT");
  db.exec(SQLITE_EMAIL_EVENTS);
  db.exec(EMAIL_EVENTS_INDEX);
  db.exec(PREVIEW_TOKEN_INDEX);
  for (const statement of ORDER_BACKFILL) db.exec(statement);
  db.exec(SQLITE_PAID_AT_BACKFILL);
  backfillSqlitePreviewTokens(db);
}

function backfillSqlitePreviewTokens(db: DatabaseSync) {
  const rows = db
    .prepare(
      "SELECT id FROM orders WHERE design_preview_png IS NOT NULL AND preview_public_token IS NULL",
    )
    .all() as Array<{ id: string }>;
  const update = db.prepare(
    "UPDATE orders SET preview_public_token = ? WHERE id = ? AND preview_public_token IS NULL",
  );
  for (const row of rows) update.run(newPreviewToken(), row.id);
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
  migrateSqlite(db);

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

async function migratePostgres(pool: Pool) {
  const alters = [
    "ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_reference TEXT",
    "ALTER TABLE orders ADD COLUMN IF NOT EXISTS payid_status TEXT NOT NULL DEFAULT 'unpaid'",
    "ALTER TABLE orders ADD COLUMN IF NOT EXISTS amount_due_cents INTEGER",
    "ALTER TABLE orders ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ",
    "ALTER TABLE orders ADD COLUMN IF NOT EXISTS design_specs JSONB",
    "ALTER TABLE orders ADD COLUMN IF NOT EXISTS design_preview_png TEXT",
    "ALTER TABLE orders ADD COLUMN IF NOT EXISTS engraving_details TEXT",
    "ALTER TABLE orders ADD COLUMN IF NOT EXISTS gift_wrap INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE orders ADD COLUMN IF NOT EXISTS gift_wrap_price_cents INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE orders ADD COLUMN IF NOT EXISTS channel TEXT",
    "ALTER TABLE orders ADD COLUMN IF NOT EXISTS review_nudge_sent_at TIMESTAMPTZ",
    "ALTER TABLE orders ADD COLUMN IF NOT EXISTS review_nudge_due_at TIMESTAMPTZ",
    "ALTER TABLE orders ADD COLUMN IF NOT EXISTS order_items TEXT",
    "ALTER TABLE orders ADD COLUMN IF NOT EXISTS price_display TEXT",
    ...POSTGRES_EMAIL_ALTERS,
  ];
  for (const statement of alters) await pool.query(statement);
  await pool.query(POSTGRES_DESIGN_LINKS);
  const linkAlters = [
    "ALTER TABLE design_links ADD COLUMN IF NOT EXISTS channel TEXT NOT NULL DEFAULT 'messenger'",
    "ALTER TABLE design_links ADD COLUMN IF NOT EXISTS initial_quantity INTEGER",
    "ALTER TABLE design_links ADD COLUMN IF NOT EXISTS bundle_id TEXT",
  ];
  for (const statement of linkAlters) await pool.query(statement);
  await pool.query(POSTGRES_EMAIL_EVENTS);
  await pool.query(EMAIL_EVENTS_INDEX);
  await pool.query(PREVIEW_TOKEN_INDEX);
  for (const statement of ORDER_BACKFILL) await pool.query(statement);
  await pool.query(POSTGRES_PAID_AT_BACKFILL);
  await backfillPostgresPreviewTokens(pool);
}

async function backfillPostgresPreviewTokens(pool: Pool) {
  const existing = await pool.query<{ id: string }>(
    "SELECT id FROM orders WHERE design_preview_png IS NOT NULL AND preview_public_token IS NULL",
  );
  for (const row of existing.rows) {
    await pool.query(
      "UPDATE orders SET preview_public_token = $1 WHERE id = $2 AND preview_public_token IS NULL",
      [newPreviewToken(), row.id],
    );
  }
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
  await migratePostgres(pool);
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
