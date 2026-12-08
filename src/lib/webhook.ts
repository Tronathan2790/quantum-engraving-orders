import { createHmac } from "node:crypto";

import { googleReviewUrl, orderHasReviewChannel, reviewEmail, reviewMessengerText } from "@/lib/reviews";
import { STAGING_REVIEW } from "@/lib/staging-review";
import type { Order, WebhookStatus } from "@/lib/types";

export type WebhookDelivery = {
  webhookStatus: WebhookStatus;
  webhookError: string | null;
};

function truncate(value: string, max = 300): string {
  const trimmed = value.trim();
  if (trimmed.length <= max) return trimmed;
  return `${trimmed.slice(0, max - 1)}…`;
}

export function completionPayload(order: Order) {
  return {
    event: "order.completed" as const,
    order: {
      id: order.id,
      orderNumber: order.orderNumber,
      customerName: order.customerName,
      customerPsid: order.customerPsid,
      messengerThreadId: order.messengerThreadId,
      itemName: order.itemName,
      itemSku: order.itemSku,
      quantity: order.quantity,
      engravingText: order.engravingText,
      priceAud: order.priceAud,
      pickupNote: order.pickupNote,
      completedAt: order.completedAt,
    },
  };
}

/** Stripe-style signature of the exact raw body: `t=<unix>,v1=<hex hmac>`. */
export function webhookSignatureHeader(
  rawBody: string,
  secret: string,
  timestampSeconds = Math.floor(Date.now() / 1000),
): string {
  const v1 = createHmac("sha256", secret).update(`${timestampSeconds}.${rawBody}`).digest("hex");
  return `t=${timestampSeconds},v1=${v1}`;
}

export type DesignerWebhookOrder = {
  id: string;
  orderNumber: string;
  paymentReference: string;
  customerName: string;
  customerPsid: string | null;
  messengerThreadId: string | null;
  itemName: string;
  itemSku: string | null;
  quantity: number;
  totalAud: string;
  amountDueCents: number | null;
  payid: string;
  engravingText: string | null;
  fontLabel: string;
  motifLabel: string | null;
  customerNote: string | null;
};

export function designerCreatedPayload(order: DesignerWebhookOrder) {
  return {
    event: "order.created_from_designer" as const,
    order,
  };
}

async function postSignedBody(rawBody: string): Promise<WebhookDelivery> {
  // Staging review build: the webhook is never called.
  const url = STAGING_REVIEW ? "" : process.env.ORDER_COMPLETED_WEBHOOK_URL?.trim();
  if (!url) {
    return { webhookStatus: "not_configured", webhookError: null };
  }

  const secret = process.env.ORDER_COMPLETED_WEBHOOK_SECRET?.trim();
  const headers = new Headers({
    "content-type": "application/json",
    accept: "application/json",
    "user-agent": "QuantumEngraving/1.0",
  });
  if (secret) {
    headers.set("X-Webhook-Signature", webhookSignatureHeader(rawBody, secret));
    headers.set("X-Webhook-Secret", secret);
  }

  try {
    const response = await fetch(url, {
      method: "POST",
      headers,
      body: rawBody,
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) {
      const text = await response.text().catch(() => "");
      const detail = text ? `: ${truncate(text)}` : "";
      return {
        webhookStatus: "failed",
        webhookError: truncate(`HTTP ${response.status}${detail}`),
      };
    }
    return { webhookStatus: "sent", webhookError: null };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Webhook request failed";
    return { webhookStatus: "failed", webhookError: truncate(message) };
  }
}

export async function deliverDesignerWebhook(
  order: DesignerWebhookOrder,
  handoff?: unknown,
): Promise<WebhookDelivery> {
  const payload = designerCreatedPayload(order);
  return postSignedBody(JSON.stringify(handoff ? { ...payload, handoff } : payload));
}

export async function deliverCompletionWebhook(order: Order): Promise<WebhookDelivery> {
  return postSignedBody(JSON.stringify(completionPayload(order)));
}

export function reviewNudgePayload(order: Order) {
  const googleUrl = googleReviewUrl();
  const messenger = Boolean(order.customerPsid || order.messengerThreadId);
  const email = order.customerEmail
    ? reviewEmail({ customerName: order.customerName, orderRef: order.orderNumber, googleUrl })
    : null;
  return {
    event: "order.review_nudge" as const,
    order: {
      id: order.id,
      orderNumber: order.orderNumber,
      customerName: order.customerName,
      customerPsid: order.customerPsid,
      messengerThreadId: order.messengerThreadId,
      customerEmail: order.customerEmail,
    },
    messengerText: messenger
      ? reviewMessengerText({ customerName: order.customerName, orderRef: order.orderNumber, googleUrl })
      : null,
    email,
  };
}

export async function deliverReviewNudge(order: Order): Promise<WebhookDelivery> {
  if (!orderHasReviewChannel(order)) {
    return { webhookStatus: "failed", webhookError: "No Messenger id and no email" };
  }
  return postSignedBody(JSON.stringify(reviewNudgePayload(order)));
}

export type MessengerAttachment = {
  type: string | null;
  url: string | null;
};

export type MessengerIncomingMessage = {
  pageId: string;
  senderPsid: string;
  timestamp: number | null;
  mid: string | null;
  text: string;
  attachments: MessengerAttachment[];
  postbackTitle: string | null;
  postbackPayload: string | null;
};

export function messengerIncomingPayload(message: MessengerIncomingMessage) {
  return {
    event: "messenger.incoming_message" as const,
    message,
  };
}

export async function deliverMessengerIncoming(
  message: MessengerIncomingMessage,
): Promise<WebhookDelivery> {
  return postSignedBody(JSON.stringify(messengerIncomingPayload(message)));
}
