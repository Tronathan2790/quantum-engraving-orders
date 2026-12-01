import { createHmac, timingSafeEqual } from "node:crypto";

import { json } from "@/lib/http";
import {
  deliverMessengerIncoming,
  type MessengerAttachment,
  type MessengerIncomingMessage,
} from "@/lib/webhook";

type MessagingEvent = {
  sender?: { id?: unknown };
  timestamp?: unknown;
  message?: {
    mid?: unknown;
    text?: unknown;
    is_echo?: unknown;
    attachments?: unknown;
  } | null;
  postback?: { title?: unknown; payload?: unknown } | null;
};

type PageEntry = {
  id?: unknown;
  messaging?: unknown;
};

function text(body: string, status = 200): Response {
  return new Response(body, {
    status,
    headers: {
      "content-type": "text/plain",
      "cache-control": "no-store",
    },
  });
}

/** True only when both strings are non-empty and the same byte length. */
function bytesEqual(left: string, right: string): boolean {
  if (!left || !right) return false;
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

function hubSignature(rawBody: string, secret: string): string {
  const digest = createHmac("sha256", secret).update(rawBody).digest("hex");
  return `sha256=${digest}`;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function nullableString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function mapAttachments(value: unknown): MessengerAttachment[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => {
    const att = asRecord(item);
    const payload = att ? asRecord(att.payload) : null;
    return {
      type: nullableString(att?.type),
      url: nullableString(payload?.url),
    };
  });
}

function isPageEnvelope(value: unknown): value is { entry: unknown[] } {
  const body = asRecord(value);
  return body?.object === "page" && Array.isArray(body.entry);
}

function isCustomerEvent(entryId: unknown, event: MessagingEvent): boolean {
  if (event.message?.is_echo === true) return false;
  if (event.message == null && event.postback == null) return false;
  const senderId = event.sender?.id;
  if (senderId == null || senderId === "") return false;
  if (senderId === entryId || String(senderId) === String(entryId)) return false;
  return true;
}

function toIncoming(entryId: unknown, event: MessagingEvent): MessengerIncomingMessage {
  const message = event.message ?? undefined;
  const postback = event.postback ?? undefined;
  const timestamp =
    typeof event.timestamp === "number" && Number.isFinite(event.timestamp) ? event.timestamp : null;
  return {
    pageId: entryId == null ? "" : String(entryId),
    senderPsid: String(event.sender?.id ?? ""),
    timestamp,
    mid: nullableString(message?.mid),
    text: typeof message?.text === "string" ? message.text : "",
    attachments: mapAttachments(message?.attachments),
    postbackTitle: nullableString(postback?.title),
    postbackPayload: nullableString(postback?.payload),
  };
}

async function forwardEntry(entry: PageEntry): Promise<void> {
  if (!Array.isArray(entry.messaging)) return;
  for (const item of entry.messaging) {
    const event = asRecord(item) as MessagingEvent | null;
    if (!event || !isCustomerEvent(entry.id, event)) continue;
    try {
      const delivery = await deliverMessengerIncoming(toIncoming(entry.id, event));
      if (delivery.webhookStatus === "failed") {
        console.error("Messenger webhook forwarding failed", delivery.webhookError);
      }
    } catch (error) {
      console.error("Messenger webhook forwarding failed", error);
    }
  }
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const mode = params.get("hub.mode");
  const token = params.get("hub.verify_token") ?? "";
  const challenge = params.get("hub.challenge");
  const expected = process.env.META_WEBHOOK_VERIFY_TOKEN?.trim() ?? "";

  if (mode === "subscribe" && challenge && bytesEqual(token, expected)) {
    return text(challenge);
  }
  return text("Forbidden", 403);
}

export async function POST(request: Request) {
  const rawBody = await request.text();
  const secret = process.env.META_APP_SECRET?.trim() ?? "";
  if (!secret) {
    return json({ error: "Webhook secret not configured" }, 503);
  }

  const provided = request.headers.get("x-hub-signature-256") ?? "";
  if (!bytesEqual(provided, hubSignature(rawBody, secret))) {
    return json({ error: "Invalid signature" }, 401);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    return text("EVENT_RECEIVED");
  }

  if (isPageEnvelope(parsed)) {
    for (const item of parsed.entry) {
      const entry = asRecord(item) as PageEntry | null;
      if (!entry) continue;
      await forwardEntry(entry);
    }
  }

  return text("EVENT_RECEIVED");
}
