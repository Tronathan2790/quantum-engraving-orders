import { randomUUID } from "node:crypto";

import { getDb, type Sql } from "@/lib/db";
import type { Order, OrderRow, OrderStatus } from "@/lib/types";
import type { CreateOrderInput, UpdateOrderInput } from "@/lib/validation";
import { deliverCompletionWebhook } from "@/lib/webhook";

export class OrderNotFoundError extends Error {
  constructor() {
    super("Order not found");
    this.name = "OrderNotFoundError";
  }
}

export class OrderConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OrderConflictError";
  }
}

function mapOrder(row: OrderRow): Order {
  return {
    id: String(row.id),
    orderNumber: String(row.order_number),
    customerName: String(row.customer_name),
    customerPsid: row.customer_psid == null ? null : String(row.customer_psid),
    messengerThreadId: row.messenger_thread_id == null ? null : String(row.messenger_thread_id),
    itemSku: row.item_sku == null ? null : String(row.item_sku),
    itemName: String(row.item_name),
    quantity: Number(row.quantity),
    engravingText: row.engraving_text == null ? null : String(row.engraving_text),
    notes: row.notes == null ? null : String(row.notes),
    priceAud: Number(row.price_cents) / 100,
    paymentStatus: row.payment_status,
    status: row.status,
    pickupNote: row.pickup_note == null ? null : String(row.pickup_note),
    webhookStatus: row.webhook_status == null ? null : row.webhook_status,
    webhookError: row.webhook_error == null ? null : String(row.webhook_error),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    completedAt: row.completed_at == null ? null : String(row.completed_at),
  };
}

async function findOrder(db: Sql, id: string): Promise<Order | null> {
  const row = await db.get<OrderRow>("SELECT * FROM orders WHERE id = ?", [id]);
  return row ? mapOrder(row) : null;
}

export async function listOrders(status?: OrderStatus): Promise<Order[]> {
  const db = await getDb();
  const rows = status
    ? await db.all<OrderRow>(
        "SELECT * FROM orders WHERE status = ? ORDER BY created_at DESC",
        [status],
      )
    : await db.all<OrderRow>("SELECT * FROM orders ORDER BY created_at DESC");
  return rows.map(mapOrder);
}

export async function createOrder(input: CreateOrderInput): Promise<Order> {
  const db = await getDb();
  const id = randomUUID();
  const now = new Date().toISOString();
  const priceCents = Math.round(input.priceAud * 100);

  await db.transaction(async (tx) => {
    const counter = await tx.get<{ value: number | string }>(
      "UPDATE counters SET value = value + 1 WHERE name = ? RETURNING value",
      ["order_number"],
    );
    if (!counter) throw new Error("Order number counter is missing");
    const orderNumber = `QE-${Number(counter.value)}`;
    await tx.run(
      `INSERT INTO orders (
        id, order_number, customer_name, customer_psid, messenger_thread_id,
        item_sku, item_name, quantity, engraving_text, notes, price_cents,
        payment_status, status, pickup_note, webhook_status, webhook_error,
        created_at, updated_at, completed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', NULL, NULL, NULL, ?, ?, NULL)`,
      [
        id,
        orderNumber,
        input.customerName,
        input.customerPsid ?? null,
        input.messengerThreadId ?? null,
        input.itemSku ?? null,
        input.itemName,
        input.quantity,
        input.engravingText ?? null,
        input.notes ?? null,
        priceCents,
        input.paymentStatus,
        now,
        now,
      ],
    );
  });

  const created = await findOrder(db, id);
  if (!created) throw new Error("Order insert failed");
  return created;
}

async function saveWebhook(db: Sql, id: string, order: Order): Promise<Order> {
  const delivery = await deliverCompletionWebhook(order);
  const now = new Date().toISOString();
  await db.run(
    "UPDATE orders SET webhook_status = ?, webhook_error = ?, updated_at = ? WHERE id = ?",
    [delivery.webhookStatus, delivery.webhookError, now, id],
  );
  const updated = await findOrder(db, id);
  if (!updated) throw new OrderNotFoundError();
  return updated;
}

export async function updateOrder(id: string, patch: UpdateOrderInput): Promise<Order> {
  const db = await getDb();
  const existing = await findOrder(db, id);
  if (!existing) throw new OrderNotFoundError();

  const now = new Date().toISOString();
  const nextStatus = patch.status ?? existing.status;
  const becomingComplete = nextStatus === "completed" && existing.status !== "completed";
  const leavingComplete = existing.status === "completed" && nextStatus !== "completed";

  const sets: string[] = [];
  const params: unknown[] = [];
  const set = (column: string, value: unknown) => {
    sets.push(`${column} = ?`);
    params.push(value);
  };

  if (patch.status !== undefined) set("status", patch.status);
  if (patch.paymentStatus !== undefined) set("payment_status", patch.paymentStatus);
  if (patch.notes !== undefined) set("notes", patch.notes);
  if (patch.pickupNote !== undefined) set("pickup_note", patch.pickupNote);
  if (becomingComplete) set("completed_at", now);
  if (leavingComplete) {
    set("completed_at", null);
    set("webhook_status", null);
    set("webhook_error", null);
  }
  set("updated_at", now);
  params.push(id);

  await db.run(`UPDATE orders SET ${sets.join(", ")} WHERE id = ?`, params);
  const updated = await findOrder(db, id);
  if (!updated) throw new OrderNotFoundError();
  if (!becomingComplete) return updated;
  return saveWebhook(db, id, updated);
}

export async function retryCompletionWebhook(id: string): Promise<Order> {
  const db = await getDb();
  const order = await findOrder(db, id);
  if (!order) throw new OrderNotFoundError();
  if (order.status !== "completed") {
    throw new OrderConflictError("Only completed orders can send a pickup notification");
  }
  return saveWebhook(db, id, order);
}
