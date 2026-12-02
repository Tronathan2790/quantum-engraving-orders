import { describe, expect, it } from "vitest";

import { formatSydney, summarizeOrders } from "@/lib/format";
import type { Order } from "@/lib/types";

function order(overrides: Partial<Order> = {}): Order {
  return {
    id: "id",
    orderNumber: "QE-1001",
    customerName: "Amelia Brooks",
    customerEmail: null,
    customerPsid: null,
    messengerThreadId: null,
    itemSku: null,
    itemName: "Brass pet tag",
    quantity: 1,
    engravingText: null,
    notes: null,
    priceAud: 0,
    paymentStatus: "pending_payment",
    paymentReference: "QE-1001",
    payIdStatus: "unpaid",
    amountDueCents: 0,
    paidAt: null,
    designSpecs: null,
    designPreviewPng: null,
    previewPublicToken: null,
    engravingDetails: null,
    giftWrap: false,
    giftWrapPriceAud: 0,
    channel: null,
    reviewNudgeSentAt: null,
    reviewNudgeDueAt: null,
    orderItems: null,
    priceDisplay: null,
    confirmationEmailStatus: null,
    confirmationEmailSentAt: null,
    invoiceEmailStatus: null,
    invoiceEmailSentAt: null,
    lastEmailError: null,
    status: "pending",
    pickupNote: null,
    webhookStatus: null,
    webhookError: null,
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    completedAt: null,
    ...overrides,
  };
}

describe("Sydney bench summary", () => {
  it("formats timestamps in Australia/Sydney", () => {
    // 01:00 UTC is 12:00 pm AEDT.
    expect(formatSydney("2026-12-01T01:00:00.000Z")).toMatch(/1 Dec 2026/);
    expect(formatSydney("2026-12-01T01:00:00.000Z")).toMatch(/12:00/);
  });

  it("counts completed today and paid revenue on the Sydney calendar", () => {
    const now = new Date("2026-12-01T14:00:00.000Z");
    const summary = summarizeOrders(
      [
        order({
          id: "yesterday",
          status: "completed",
          completedAt: "2026-12-01T12:30:00.000Z",
          paymentStatus: "paid_upfront",
          payIdStatus: "paid",
          priceAud: 40,
        }),
        order({
          id: "today",
          status: "completed",
          completedAt: "2026-12-01T13:30:00.000Z",
          paymentStatus: "pending_payment",
          payIdStatus: "unpaid",
          priceAud: 25,
        }),
        order({
          id: "open",
          status: "in_progress",
          paymentStatus: "paid_upfront",
          payIdStatus: "paid",
          priceAud: 10,
        }),
      ],
      now,
    );

    expect(summary.completedToday).toBe(1);
    expect(summary.pending).toBe(1);
    expect(summary.awaitingPayment).toBe(1);
    expect(summary.revenueAud).toBe(50);
  });
});
