import { randomBytes, randomUUID } from "node:crypto";

import { normalizeDesignSpecs } from "@/lib/design-layers";
import { getDb, type Sql } from "@/lib/db";
import { reviewNudgeDelayHours } from "@/lib/reviews";
import type {
  DesignSpecs,
  EmailDeliveryStatus,
  Order,
  OrderChannel,
  StoredOrderLine,
  OrderRow,
  OrderStatus,
  PayIdStatus,
  PaymentStatus,
} from "@/lib/types";
import type { CreateOrderInput, UpdateOrderInput } from "@/lib/validation";
import { deliverCompletionWebhook, deliverReviewNudge } from "@/lib/webhook";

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

function asIso(value: unknown): string | null {
  if (value == null) return null;
  if (value instanceof Date) return value.toISOString();
  const text = String(value);
  if (/^\d{4}-\d{2}-\d{2}T/.test(text)) {
    const parsed = new Date(text);
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString();
  }
  return text;
}

function emailStatus(value: unknown): EmailDeliveryStatus | null {
  if (value === "sending" || value === "sent" || value === "failed" || value === "skipped") return value;
  return null;
}

function parseOrderItems(value: unknown): StoredOrderLine[] | null {
  if (value == null) return null;
  let parsed: unknown = value;
  if (typeof value === "string") {
    try {
      parsed = JSON.parse(value);
    } catch {
      return null;
    }
  }
  if (!Array.isArray(parsed)) return null;
  return parsed.map((line) => {
    const item = line as StoredOrderLine;
    if (!item?.specs) return item;
    return { ...item, specs: normalizeDesignSpecs(item.specs) };
  });
}

function parseDesignSpecs(value: unknown): DesignSpecs | null {
  if (value == null) return null;
  let parsed: unknown = value;
  if (typeof value === "string") {
    try {
      parsed = JSON.parse(value);
    } catch {
      return null;
    }
  }
  if (!parsed || typeof parsed !== "object") return null;
  const specs = parsed as Partial<DesignSpecs>;
  if (typeof specs.itemSku !== "string" || !specs.font || !specs.layout) return null;
  return normalizeDesignSpecs(specs as DesignSpecs);
}

function mapOrder(row: OrderRow): Order {
  const payIdStatus: PayIdStatus = row.payid_status === "paid" ? "paid" : "unpaid";
  return {
    id: String(row.id),
    orderNumber: String(row.order_number),
    customerName: String(row.customer_name),
    customerEmail:
      row.customer_email == null || String(row.customer_email).trim() === ""
        ? null
        : String(row.customer_email),
    customerPsid: row.customer_psid == null ? null : String(row.customer_psid),
    messengerThreadId: row.messenger_thread_id == null ? null : String(row.messenger_thread_id),
    itemSku: row.item_sku == null ? null : String(row.item_sku),
    itemName: String(row.item_name),
    quantity: Number(row.quantity),
    engravingText: row.engraving_text == null ? null : String(row.engraving_text),
    notes: row.notes == null ? null : String(row.notes),
    priceAud: Number(row.price_cents) / 100,
    paymentStatus: row.payment_status,
    paymentReference: row.payment_reference == null ? null : String(row.payment_reference),
    payIdStatus,
    amountDueCents: row.amount_due_cents == null ? null : Number(row.amount_due_cents),
    paidAt: asIso(row.paid_at),
    designSpecs: parseDesignSpecs(row.design_specs),
    designPreviewPng: row.design_preview_png == null ? null : String(row.design_preview_png),
    previewPublicToken: row.preview_public_token == null ? null : String(row.preview_public_token),
    engravingDetails: row.engraving_details == null ? null : String(row.engraving_details),
    giftWrap: row.gift_wrap === true || Number(row.gift_wrap ?? 0) === 1,
    giftWrapPriceAud: Number(row.gift_wrap_price_cents ?? 0) / 100,
    channel: row.channel === "website" || row.channel === "messenger" ? row.channel : null,
    reviewNudgeSentAt: asIso(row.review_nudge_sent_at),
    reviewNudgeDueAt: asIso(row.review_nudge_due_at),
    orderItems: parseOrderItems(row.order_items),
    priceDisplay: row.price_display == null ? null : String(row.price_display),
    confirmationEmailStatus: emailStatus(row.confirmation_email_status),
    confirmationEmailSentAt: asIso(row.confirmation_email_sent_at),
    invoiceEmailStatus: emailStatus(row.invoice_email_status),
    invoiceEmailSentAt: asIso(row.invoice_email_sent_at),
    lastEmailError: row.last_email_error == null ? null : String(row.last_email_error),
    status: row.status,
    pickupNote: row.pickup_note == null ? null : String(row.pickup_note),
    webhookStatus: row.webhook_status == null ? null : row.webhook_status,
    webhookError: row.webhook_error == null ? null : String(row.webhook_error),
    createdAt: asIso(row.created_at) ?? String(row.created_at),
    updatedAt: asIso(row.updated_at) ?? String(row.updated_at),
    completedAt: asIso(row.completed_at),
  };
}

export async function getOrder(id: string): Promise<Order | null> {
  const db = await getDb();
  return findOrder(db, id);
}

async function findOrder(db: Sql, id: string): Promise<Order | null> {
  const row = await db.get<OrderRow>("SELECT * FROM orders WHERE id = ?", [id]);
  return row ? mapOrder(row) : null;
}

type InsertOrderFields = {
  customerName: string;
  customerPsid: string | null;
  messengerThreadId: string | null;
  itemSku: string | null;
  itemName: string;
  quantity: number;
  engravingText: string | null;
  notes: string | null;
  priceCents: number;
  paymentStatus: PaymentStatus;
  payIdStatus: PayIdStatus;
  amountDueCents: number | null;
  designSpecs: DesignSpecs | null;
  designPreviewPng: string | null;
  engravingDetails: string | null;
  giftWrap?: boolean;
  giftWrapPriceCents?: number;
  channel?: OrderChannel | null;
  customerEmail?: string | null;
  orderItems?: StoredOrderLine[] | null;
  priceDisplay?: string | null;
};

export async function insertOrder(tx: Sql, fields: InsertOrderFields): Promise<string> {
  const id = randomUUID();
  const now = new Date().toISOString();
  const previewPublicToken = fields.designPreviewPng ? randomBytes(32).toString("hex") : null;
  const counter = await tx.get<{ value: number | string }>(
    "UPDATE counters SET value = value + 1 WHERE name = ? RETURNING value",
    ["order_number"],
  );
  if (!counter) throw new Error("Order number counter is missing");
  const orderNumber = `QE-${Number(counter.value)}`;
  const paidAt = fields.payIdStatus === "paid" ? now : null;
  await tx.run(
    `INSERT INTO orders (
      id, order_number, customer_name, customer_psid, messenger_thread_id,
      item_sku, item_name, quantity, engraving_text, notes, price_cents,
      payment_status, status, pickup_note, webhook_status, webhook_error,
      created_at, updated_at, completed_at,
      payment_reference, payid_status, amount_due_cents, paid_at,
      design_specs, design_preview_png, engraving_details,
      gift_wrap, gift_wrap_price_cents, channel, customer_email, preview_public_token,
      order_items, price_display
    ) VALUES (
      ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?,
      ?, 'pending', NULL, NULL, NULL,
      ?, ?, NULL,
      ?, ?, ?, ?,
      ?, ?, ?,
      ?, ?, ?, ?, ?,
      ?, ?
    )`,
    [
      id,
      orderNumber,
      fields.customerName,
      fields.customerPsid,
      fields.messengerThreadId,
      fields.itemSku,
      fields.itemName,
      fields.quantity,
      fields.engravingText,
      fields.notes,
      fields.priceCents,
      fields.paymentStatus,
      now,
      now,
      orderNumber,
      fields.payIdStatus,
      fields.amountDueCents,
      paidAt,
      fields.designSpecs ? JSON.stringify(fields.designSpecs) : null,
      fields.designPreviewPng,
      fields.engravingDetails,
      fields.giftWrap ? 1 : 0,
      fields.giftWrapPriceCents ?? 0,
      fields.channel ?? null,
      fields.customerEmail ?? null,
      previewPublicToken,
      fields.orderItems ? JSON.stringify(fields.orderItems) : null,
      fields.priceDisplay ?? null,
    ],
  );
  return id;
}

export async function listOrders(status?: OrderStatus): Promise<Order[]> {
  await dispatchDueReviewNudges();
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
  const priceCents = Math.round(input.priceAud * 100);
  const payIdStatus: PayIdStatus = input.paymentStatus === "paid_upfront" ? "paid" : "unpaid";
  let id = "";

  await db.transaction(async (tx) => {
    id = await insertOrder(tx, {
      customerName: input.customerName,
      customerPsid: input.customerPsid ?? null,
      messengerThreadId: input.messengerThreadId ?? null,
      itemSku: input.itemSku ?? null,
      itemName: input.itemName,
      quantity: input.quantity,
      engravingText: input.engravingText ?? null,
      notes: input.notes ?? null,
      priceCents,
      paymentStatus: input.paymentStatus,
      payIdStatus,
      amountDueCents: priceCents,
      designSpecs: null,
      designPreviewPng: null,
      engravingDetails: null,
      customerEmail: input.customerEmail ?? null,
    });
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
  const requestsPaid =
    patch.payIdStatus === "paid" ||
    (patch.payIdStatus === undefined && patch.paymentStatus === "paid_upfront");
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
  if (patch.payIdStatus === "paid") {
    set("payid_status", "paid");
    set("paid_at", existing.paidAt ?? now);
    set("payment_status", "paid_upfront");
  } else if (patch.payIdStatus === "unpaid") {
    set("payid_status", "unpaid");
    set("paid_at", null);
    set("payment_status", "pending_payment");
  } else if (patch.paymentStatus === "paid_upfront") {
    set("payment_status", "paid_upfront");
    set("payid_status", "paid");
    set("paid_at", existing.paidAt ?? now);
  } else if (patch.paymentStatus === "pending_payment") {
    set("payment_status", "pending_payment");
    set("payid_status", "unpaid");
    set("paid_at", null);
  }
  if (patch.notes !== undefined) set("notes", patch.notes);
  if (patch.pickupNote !== undefined) set("pickup_note", patch.pickupNote);
  if (patch.customerEmail !== undefined) set("customer_email", patch.customerEmail);
  if (becomingComplete) set("completed_at", now);
  if (becomingComplete && patch.scheduleReviewNudge) {
    const due = new Date(Date.now() + reviewNudgeDelayHours() * 60 * 60 * 1000).toISOString();
    set("review_nudge_due_at", due);
  }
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
  let result = becomingComplete ? await saveWebhook(db, id, updated) : updated;
  if (requestsPaid) {
    try {
      const { deliverOrderEmail } = await import("@/lib/email");
      result = await deliverOrderEmail(id, "invoice", { mode: "auto" });
    } catch (error) {
      console.error("invoice email failed", {
        orderNumber: result.orderNumber,
        error: error instanceof Error ? error.name : "error",
      });
    }
  }
  return result;
}

export async function setPayIdStatus(id: string, payIdStatus: PayIdStatus): Promise<Order> {
  return updateOrder(id, { payIdStatus });
}

export async function dispatchDueReviewNudges(now = new Date()): Promise<number> {
  const db = await getDb();
  const rows = await db.all<{ id: string }>(
    `SELECT id FROM orders
     WHERE status = 'completed'
       AND review_nudge_sent_at IS NULL
       AND review_nudge_due_at IS NOT NULL
       AND review_nudge_due_at <= ?`,
    [now.toISOString()],
  );
  let sent = 0;
  for (const row of rows) {
    try {
      const order = await sendReviewNudge(String(row.id), { resend: false });
      if (order.reviewNudgeSentAt) sent += 1;
    } catch (error) {
      if (error instanceof OrderConflictError) {
        await db.run("UPDATE orders SET review_nudge_due_at = NULL WHERE id = ? AND review_nudge_sent_at IS NULL", [
          row.id,
        ]);
      }
    }
  }
  return sent;
}

export async function sendReviewNudge(id: string, options: { resend?: boolean } = {}): Promise<Order> {
  const db = await getDb();
  const existing = await findOrder(db, id);
  if (!existing) throw new OrderNotFoundError();
  if (existing.status !== "completed") {
    throw new OrderConflictError("Review nudges are sent after the order is marked completed");
  }
  const hasChannel = Boolean(existing.customerPsid || existing.messengerThreadId || existing.customerEmail);
  if (!hasChannel) {
    throw new OrderConflictError("This order has no Messenger id and no email");
  }
  if (existing.reviewNudgeSentAt && !options.resend) return existing;

  const now = new Date().toISOString();
  if (!options.resend) {
    const claimed = await db.get<{ id: string }>(
      `UPDATE orders
       SET review_nudge_sent_at = ?, review_nudge_due_at = NULL, updated_at = ?
       WHERE id = ? AND review_nudge_sent_at IS NULL
       RETURNING id`,
      [now, now, id],
    );
    if (!claimed) {
      const current = await findOrder(db, id);
      if (!current) throw new OrderNotFoundError();
      return current;
    }
  } else {
    await db.run(
      "UPDATE orders SET review_nudge_sent_at = ?, review_nudge_due_at = NULL, updated_at = ? WHERE id = ?",
      [now, now, id],
    );
  }

  const claimedOrder = await findOrder(db, id);
  if (!claimedOrder) throw new OrderNotFoundError();
  const delivery = await deliverReviewNudge(claimedOrder);
  if (delivery.webhookStatus === "failed") {
    if (!options.resend) {
      await db.run("UPDATE orders SET review_nudge_sent_at = NULL, updated_at = ? WHERE id = ?", [now, id]);
    }
    throw new OrderConflictError(delivery.webhookError ?? "Review nudge failed");
  }
  const updated = await findOrder(db, id);
  if (!updated) throw new OrderNotFoundError();
  return updated;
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
