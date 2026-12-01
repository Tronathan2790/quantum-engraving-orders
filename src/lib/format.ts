import type { Order, OrderStatus, PaymentStatus, WebhookStatus } from "@/lib/types";

export const PAYMENT_LABEL: Record<PaymentStatus, string> = {
  paid_upfront: "Paid Upfront",
  pending_payment: "Pending Payment",
};

export const STATUS_LABEL: Record<OrderStatus, string> = {
  pending: "Pending",
  in_progress: "In Progress",
  completed: "Completed",
};

const sydneyDateTime = new Intl.DateTimeFormat("en-AU", {
  timeZone: "Australia/Sydney",
  dateStyle: "medium",
  timeStyle: "short",
});

const sydneyDay = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Australia/Sydney",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const aud = new Intl.NumberFormat("en-AU", {
  style: "currency",
  currency: "AUD",
});

export function formatAud(amount: number): string {
  return aud.format(amount);
}

export function formatSydney(iso: string): string {
  return sydneyDateTime.format(new Date(iso));
}

export function sydneyDayKey(iso: string): string {
  return sydneyDay.format(new Date(iso));
}

export function shortId(value: string, keep = 6): string {
  if (value.length <= keep + 1) return value;
  return `···${value.slice(-keep)}`;
}

export function webhookLabel(status: WebhookStatus | null): string {
  switch (status) {
    case "sent":
      return "Customer notified";
    case "failed":
      return "Webhook failed";
    case "not_configured":
      return "Webhook not configured";
    default:
      return "Notification not sent";
  }
}

export type BenchSummary = {
  pending: number;
  completedToday: number;
  revenueAud: number;
};

export function summarizeOrders(orders: Order[], now: Date): BenchSummary {
  const today = sydneyDayKey(now.toISOString());
  let pending = 0;
  let completedToday = 0;
  let revenueCents = 0;

  for (const order of orders) {
    if (order.status === "pending" || order.status === "in_progress") pending += 1;
    if (order.status === "completed" && order.completedAt && sydneyDayKey(order.completedAt) === today) {
      completedToday += 1;
    }
    if (order.paymentStatus === "paid_upfront") {
      revenueCents += Math.round(order.priceAud * 100);
    }
  }

  return {
    pending,
    completedToday,
    revenueAud: revenueCents / 100,
  };
}
