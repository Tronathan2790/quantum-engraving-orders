import { pricingConfig } from "@/lib/pricing-config";
import { giftWrapFeeCents } from "@/lib/pricing-rules";
import type { ByoDetails } from "@/lib/types";

export const GIFT_WRAP_PRICE_AUD = 7;
export const GIFT_WRAP_PRICE_CENTS = 700;

function wrapAudLabel(withCode = true): string {
  const aud = pricingConfig().giftWrapFeeAud;
  const shown = Number.isInteger(aud) ? String(aud) : aud.toFixed(2);
  return withCode ? `$${shown} AUD` : `$${shown}`;
}

export const BYO_FLAG = "Customer-supplied item (BYO) - Quote & drop-off in Mildura";

export function audCents(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

export type DesignTotals = {
  itemTotalCents: number | null;
  giftWrapPriceCents: number;
  giftWrapPriceAud: number;
  grandTotalCents: number | null;
};

export function designTotals(
  unitCents: number | null,
  quantity: number,
  giftWrap: boolean,
): DesignTotals {
  const itemTotalCents = unitCents == null ? null : unitCents * quantity;
  const giftWrapPriceCents = giftWrap ? giftWrapFeeCents() : 0;
  const grandTotalCents = itemTotalCents == null ? null : itemTotalCents + giftWrapPriceCents;
  return {
    itemTotalCents,
    giftWrapPriceCents,
    giftWrapPriceAud: giftWrap ? pricingConfig().giftWrapFeeAud : 0,
    grandTotalCents,
  };
}

/** Customer-facing total. BYO and other quotes stay non-numeric when wrap is added. */
export function designTotalLabel(
  unitCents: number | null,
  quantity: number,
  giftWrap: boolean,
  quoteLabel = "Quote on review",
): string {
  const totals = designTotals(unitCents, quantity, giftWrap);
  if (totals.grandTotalCents == null) {
    return giftWrap ? `Quote + ${wrapAudLabel()}` : quoteLabel;
  }
  if (!giftWrap) {
    if (quantity === 1) return `${audCents(totals.grandTotalCents)} AUD`;
    return `${audCents(unitCents ?? 0)} x ${quantity} = ${audCents(totals.grandTotalCents)} AUD`;
  }
  return `${audCents(totals.grandTotalCents)} AUD`;
}

export function priceGuideLine(
  unitCents: number | null,
  quantity: number,
  giftWrap: boolean,
  quoteLabel = "Quote on review",
): string {
  const totals = designTotals(unitCents, quantity, giftWrap);
  if (totals.itemTotalCents == null) {
    return giftWrap ? `${quoteLabel} + ${wrapAudLabel()}` : quoteLabel;
  }
  if (!giftWrap) {
    if (quantity === 1) return `${audCents(totals.itemTotalCents)} AUD`;
    return `${audCents(unitCents ?? 0)} x ${quantity} = ${audCents(totals.itemTotalCents)} AUD`;
  }
  const item =
    quantity === 1
      ? audCents(totals.itemTotalCents)
      : `${audCents(unitCents ?? 0)} x ${quantity} = ${audCents(totals.itemTotalCents)}`;
  const wrap = (giftWrapFeeCents() / 100).toFixed(2);
  return `${item} + $${wrap} wrap = ${audCents(totals.grandTotalCents ?? 0)} AUD`;
}

export function messengerHandoffBlock(input: {
  customerName: string;
  itemLine: string;
  quantity: number;
  unitCents: number | null;
  giftWrap: boolean;
  quoteLabel?: string;
  text: string;
  fontLabel: string;
  motifLabel: string | null;
  layerLines?: string[];
  priceLabel?: string;
  textLayout: string | null;
  motifLayout: string | null;
  safeArea: string;
  faceSize: string;
  safeAreaStatus: "inside" | "outside";
  customerNote: string | null;
  byo: ByoDetails | null;
}): string {
  const quoteLabel = input.quoteLabel ?? (input.byo ? "Quote / TBC" : "Quote on review");
  const lines = [
    "Quantum Engraving - custom engraving order",
    `Name: ${input.customerName}`,
    `Item: ${input.itemLine}`,
  ];
  if (input.byo) {
    lines.push(`Description: ${input.byo.description}`);
    lines.push(`Material / surface: ${input.byo.materialLabel}`);
    lines.push(
      `Approximate engravable area: ${input.byo.engravableMm.width} x ${input.byo.engravableMm.height} mm`,
    );
    lines.push(`Item photo: ${input.byo.photoAttached ? "attached" : "not attached"}`);
  }
  lines.push(`Quantity: ${input.quantity}`);
  if (input.giftWrap) lines.push(`Gift wrap: Yes - +${wrapAudLabel()}`);
  lines.push(
    `Price guide: ${input.priceLabel ?? priceGuideLine(input.unitCents, input.quantity, input.giftWrap, quoteLabel)}`,
  );
  if (input.layerLines?.length) {
    lines.push(...input.layerLines);
  } else {
    if (input.text.trim()) lines.push(`Text: "${input.text.trim().replace(/\s+/g, " ")}"`);
    lines.push(`Font: ${input.fontLabel}`);
    if (input.textLayout) lines.push(`Text layout: ${input.textLayout}`);
    if (input.motifLabel) {
      lines.push(`Image: ${input.motifLabel}${input.motifLayout ? ` - ${input.motifLayout}` : ""}`);
    }
  }
  lines.push(`Safe area: ${input.safeArea}`);
  lines.push(`Face size: ${input.faceSize}`);
  lines.push(`Safe-area check: ${input.safeAreaStatus === "outside" ? "OUTSIDE SAFE AREA" : "inside bounds"}`);
  if (input.customerNote) lines.push(`Customer note: ${input.customerNote}`);
  lines.push("Pickup: Mildura, VIC");
  return lines.join("\n");
}
