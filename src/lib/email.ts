import { randomUUID } from "node:crypto";

import { CONTACT_EMAIL, DEFAULT_EMAIL_FROM } from "@/lib/config";
import { databaseDialect, getDb, type Sql } from "@/lib/db";
import { EmailRequestError } from "@/lib/email-errors";
import { renderOrderConfirmation, renderPaidInvoice, sanitizeHeader } from "@/lib/email-render";
import { getOrder, OrderNotFoundError } from "@/lib/orders";
import { STAGING_REVIEW } from "@/lib/staging-review";
import type { Order } from "@/lib/types";

export { EmailRequestError };

export type EmailKind = "confirmation" | "invoice";

export type DeliverOptions = { mode: "auto" } | { mode: "manual"; resend: boolean };

const NOT_CONFIGURED = "Email is not configured";
const RESEND_TIMEOUT_MS = 10_000;
const STALE_SENDING_MS = 2 * 60 * 1000;

const COLUMNS: Record<EmailKind, { status: string; sentAt: string }> = {
  confirmation: {
    status: "confirmation_email_status",
    sentAt: "confirmation_email_sent_at",
  },
  invoice: {
    status: "invoice_email_status",
    sentAt: "invoice_email_sent_at",
  },
};

export type OrderEmailEvent = {
  id: string;
  orderId: string;
  kind: string;
  toEmail: string;
  providerMessageId: string | null;
  status: string;
  error: string | null;
  createdAt: string;
};

function eventKind(kind: EmailKind, resend: boolean): string {
  if (kind === "confirmation") return resend ? "confirmation_resend" : "confirmation";
  return resend ? "invoice_resend" : "invoice";
}

function publicError(error: unknown): string {
  const message = error instanceof Error ? error.message : "Email could not be sent";
  const cleaned = message
    .replace(/[\r\n\u0000]/g, " ")
    .replace(/re_[A-Za-z0-9_-]+/gi, "[redacted]")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return "Email could not be sent";
  return cleaned.slice(0, 180);
}

function fromAddress(): string {
  return sanitizeHeader(process.env.EMAIL_FROM?.trim() || DEFAULT_EMAIL_FROM);
}

function replyToAddress(): string {
  return sanitizeHeader(process.env.EMAIL_REPLY_TO?.trim() || CONTACT_EMAIL);
}

async function postResend(input: { to: string; subject: string; html: string; text: string }): Promise<string> {
  // Staging review build: no email is ever sent.
  const key = STAGING_REVIEW ? "" : process.env.RESEND_API_KEY?.trim();
  if (!key) throw new Error(NOT_CONFIGURED);
  const to = sanitizeHeader(input.to);
  const subject = sanitizeHeader(input.subject);
  const from = fromAddress();
  const replyTo = replyToAddress();
  if (!to || !subject || !from || HEADER_BROKEN(to) || HEADER_BROKEN(subject) || HEADER_BROKEN(from)) {
    throw new Error("Email header is invalid");
  }
  let response: Response;
  try {
    response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        authorization: `Bearer ${key}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [to],
        subject,
        html: input.html,
        text: input.text,
        reply_to: replyTo,
      }),
      signal: AbortSignal.timeout(RESEND_TIMEOUT_MS),
    });
  } catch (error) {
    if (isTimeoutError(error)) throw new Error("Email provider timed out");
    throw new Error("Email provider could not be reached");
  }
  const body = (await response.json().catch(() => null)) as { id?: unknown; message?: unknown } | null;
  if (!response.ok || typeof body?.id !== "string" || body.id.length === 0) {
    const providerMessage = typeof body?.message === "string" ? body.message : "";
    throw new Error(providerMessage ? publicError(new Error(providerMessage)) : `Email provider returned ${response.status}`);
  }
  return body.id;
}

function HEADER_BROKEN(value: string): boolean {
  return /[\r\n\u0000]/.test(value);
}

function isTimeoutError(error: unknown): boolean {
  if (!error || typeof error !== "object" || !("name" in error)) return false;
  return error.name === "AbortError" || error.name === "TimeoutError";
}

async function claim(db: Sql, orderId: string, kind: EmailKind, resend: boolean): Promise<boolean> {
  const now = new Date();
  const nowIso = now.toISOString();
  const staleBefore = new Date(now.getTime() - STALE_SENDING_MS).toISOString();
  const column = COLUMNS[kind];
  const sentGuard = resend ? "" : `AND ${column.sentAt} IS NULL`;
  const row = await db.get<{ id: string }>(
    `UPDATE orders
     SET ${column.status} = 'sending', last_email_error = NULL, updated_at = ?
     WHERE id = ?
       AND customer_email IS NOT NULL
       ${sentGuard}
       AND (
         ${column.status} IS DISTINCT FROM 'sending'
         OR updated_at < ?
       )
     RETURNING id`,
    [nowIso, orderId, staleBefore],
  );
  return Boolean(row);
}

async function markSkipped(db: Sql, orderId: string, kind: EmailKind): Promise<void> {
  const now = new Date().toISOString();
  const column = COLUMNS[kind];
  await db.run(
    `UPDATE orders
     SET ${column.status} = 'skipped', last_email_error = NULL, updated_at = ?
     WHERE id = ?
       AND ${column.sentAt} IS NULL
       AND ${column.status} IS DISTINCT FROM 'sending'
       AND ${column.status} IS DISTINCT FROM 'sent'`,
    [now, orderId],
  );
}

async function markSent(db: Sql, orderId: string, kind: EmailKind): Promise<void> {
  const now = new Date().toISOString();
  const column = COLUMNS[kind];
  const sentAt = databaseDialect() === "postgres" ? "?::timestamptz" : "?";
  await db.run(
    `UPDATE orders
     SET ${column.status} = 'sent',
         ${column.sentAt} = COALESCE(${column.sentAt}, ${sentAt}),
         last_email_error = NULL,
         updated_at = ?
     WHERE id = ?`,
    [now, now, orderId],
  );
}

async function markFailed(db: Sql, orderId: string, kind: EmailKind, message: string): Promise<void> {
  const now = new Date().toISOString();
  const column = COLUMNS[kind];
  await db.run(
    `UPDATE orders
     SET ${column.status} = CASE
           WHEN ${column.sentAt} IS NOT NULL THEN 'sent'
           ELSE 'failed'
         END,
         last_email_error = ?,
         updated_at = ?
     WHERE id = ?`,
    [message, now, orderId],
  );
}

async function recordEvent(
  db: Sql,
  input: {
    orderId: string;
    kind: string;
    toEmail: string;
    providerMessageId: string | null;
    status: "sent" | "failed";
    error: string | null;
  },
): Promise<void> {
  await db.run(
    `INSERT INTO order_email_events (
      id, order_id, kind, to_email, provider_message_id, status, error, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      randomUUID(),
      input.orderId,
      input.kind,
      input.toEmail,
      input.providerMessageId,
      input.status,
      input.error,
      new Date().toISOString(),
    ],
  );
}

async function requireOrder(orderId: string): Promise<Order> {
  const order = await getOrder(orderId);
  if (!order) throw new OrderNotFoundError();
  return order;
}

export async function deliverOrderEmail(orderId: string, kind: EmailKind, options: DeliverOptions): Promise<Order> {
  const order = await requireOrder(orderId);
  const resend = options.mode === "manual" && options.resend;
  if (kind === "invoice" && order.payIdStatus !== "paid") {
    if (options.mode === "manual") {
      throw new EmailRequestError(409, "Mark the order paid before sending a receipt");
    }
    return order;
  }
  if (!order.customerEmail) {
    if (options.mode === "auto") {
      const db = await getDb();
      await markSkipped(db, orderId, kind);
      return requireOrder(orderId);
    }
    throw new EmailRequestError(400, "Add a customer email before sending");
  }
  const sentAt = kind === "confirmation" ? order.confirmationEmailSentAt : order.invoiceEmailSentAt;
  if (options.mode === "manual" && !resend && sentAt) {
    throw new EmailRequestError(
      409,
      kind === "confirmation" ? "Confirmation was already sent" : "Receipt was already sent",
    );
  }

  const db = await getDb();
  const claimed = await claim(db, orderId, kind, resend);
  if (!claimed) return requireOrder(orderId);

  const current = await requireOrder(orderId);
  const toEmail = current.customerEmail;
  const auditKind = eventKind(kind, resend);
  if (!toEmail) {
    const message = "Add a customer email before sending";
    await markFailed(db, orderId, kind, message);
    return requireOrder(orderId);
  }

  try {
    const rendered = kind === "confirmation" ? renderOrderConfirmation(current) : renderPaidInvoice(current);
    if (/src\s*=\s*["']\s*data:/i.test(rendered.html)) {
      throw new Error("Email template included an inline image");
    }
    const messageId = await postResend({
      to: toEmail,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
    });
    await markSent(db, orderId, kind);
    try {
      await recordEvent(db, {
        orderId,
        kind: auditKind,
        toEmail,
        providerMessageId: messageId,
        status: "sent",
        error: null,
      });
    } catch {
      console.error("email event write failed", { orderNumber: current.orderNumber, kind: auditKind });
    }
    console.info("email sent", { orderNumber: current.orderNumber, kind: auditKind, messageId });
  } catch (error) {
    const message = publicError(error);
    try {
      await markFailed(db, orderId, kind, message);
      await recordEvent(db, {
        orderId,
        kind: auditKind,
        toEmail,
        providerMessageId: null,
        status: "failed",
        error: message,
      });
    } catch {
      console.error("email status write failed", { orderNumber: current.orderNumber, kind: auditKind });
    }
    console.error("email failed", { orderNumber: current.orderNumber, kind: auditKind, error: message });
  }
  return requireOrder(orderId);
}

export async function listOrderEmailEvents(orderId: string): Promise<OrderEmailEvent[]> {
  const db = await getDb();
  const rows = await db.all<{
    id: string;
    order_id: string;
    kind: string;
    to_email: string;
    provider_message_id: string | null;
    status: string;
    error: string | null;
    created_at: unknown;
  }>("SELECT * FROM order_email_events WHERE order_id = ? ORDER BY created_at ASC, id ASC", [orderId]);
  return rows.map((row) => ({
    id: String(row.id),
    orderId: String(row.order_id),
    kind: String(row.kind),
    toEmail: String(row.to_email),
    providerMessageId: row.provider_message_id == null ? null : String(row.provider_message_id),
    status: String(row.status),
    error: row.error == null ? null : String(row.error),
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
  }));
}
