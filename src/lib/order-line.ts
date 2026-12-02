import type { Order, StoredOrderLine } from "@/lib/types";

export type LineSelection =
  | { ok: true; index: number }
  | { ok: false; status: 400 | 404; error: string };

export function orderLineCount(order: Pick<Order, "orderItems" | "designSpecs" | "designPreviewPng">): number {
  if (order.orderItems && order.orderItems.length > 0) return order.orderItems.length;
  if (order.designSpecs || order.designPreviewPng) return 1;
  return 0;
}

/** `?line=` must be a non-negative integer. Missing means the first line. */
export function parseLineQuery(raw: string | null | undefined, lineCount: number): LineSelection {
  if (raw == null || raw === "") {
    if (lineCount < 1) return { ok: false, status: 404, error: "Line not found" };
    return { ok: true, index: 0 };
  }
  if (!/^\d+$/.test(raw)) {
    return { ok: false, status: 400, error: "line must be a non-negative integer" };
  }
  const index = Number(raw);
  if (!Number.isSafeInteger(index) || index >= lineCount) {
    return { ok: false, status: 404, error: "Line not found" };
  }
  return { ok: true, index };
}

export function lineAt(order: Order, index: number): StoredOrderLine | null {
  if (order.orderItems && order.orderItems.length > 0) return order.orderItems[index] ?? null;
  if (index !== 0 || !order.designSpecs) return null;
  return {
    lineId: "line_1",
    sku: order.itemSku,
    name: order.itemName,
    quantity: order.quantity,
    text: order.designSpecs.text,
    fontLabel: order.designSpecs.font.label,
    motifLabel: order.designSpecs.motif?.label ?? null,
    giftWrap: order.giftWrap,
    baseCents: null,
    coverageCents: order.designSpecs.pricing?.coverageCents ?? 0,
    coverageLabel: order.designSpecs.pricing?.coverageLabel ?? "",
    wrapCents: order.giftWrap ? 700 : 0,
    lineCents: order.amountDueCents,
    quote: order.amountDueCents == null,
    previewPng: order.designPreviewPng,
    byo: order.designSpecs.byo ?? null,
    specs: order.designSpecs,
  };
}

/** Order fields for one job-slip line. Does not fall back when the index is out of range. */
export function orderForLine(order: Order, index: number): Order | null {
  const line = lineAt(order, index);
  if (!line) return null;
  if (!order.orderItems || order.orderItems.length === 0) return order;
  return {
    ...order,
    itemName: line.name,
    itemSku: line.sku,
    quantity: line.quantity,
    giftWrap: line.giftWrap,
    giftWrapPriceAud: line.wrapCents / 100,
    designSpecs: line.specs,
    designPreviewPng: line.previewPng,
    engravingText: line.text,
  };
}
