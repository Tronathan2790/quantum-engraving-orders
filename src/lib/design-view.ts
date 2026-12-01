import { PAYID, PAYID_NAME } from "@/lib/config";
import { orderTotalLabel } from "@/lib/format";
import type { PublishFlags } from "@/lib/offers";
import type { Order } from "@/lib/types";

export type OrderConfirmation = {
  orderNumber: string;
  paymentReference: string;
  customerName: string;
  itemName: string;
  itemSku: string | null;
  quantity: number;
  totalLabel: string;
  amountDueCents: number | null;
  giftWrap: boolean;
  giftWrapPriceAud: number;
  payid: string;
  payidName: string;
  previewPng: string | null;
  engravingText: string | null;
};

export type DesignLinkView =
  | { state: "missing" }
  | { state: "expired" }
  | {
      state: "active";
      customerName: string;
      preselectedItemId: string | null;
      initialQuantity: number;
      expiresAt: string | null;
      publish: PublishFlags;
    }
  | { state: "used"; confirmation: OrderConfirmation };

export function confirmationFromOrder(order: Order): OrderConfirmation {
  return {
    orderNumber: order.orderNumber,
    paymentReference: order.paymentReference || order.orderNumber,
    customerName: order.customerName,
    itemName: order.itemName,
    itemSku: order.itemSku,
    quantity: order.quantity,
    totalLabel: orderTotalLabel(order),
    amountDueCents: order.amountDueCents,
    giftWrap: order.giftWrap,
    giftWrapPriceAud: order.giftWrapPriceAud,
    payid: PAYID,
    payidName: PAYID_NAME,
    previewPng: order.designPreviewPng,
    engravingText: order.engravingText,
  };
}

export function isDesignToken(token: string): boolean {
  return /^[A-Za-z0-9_-]{20,128}$/.test(token);
}

export function designLinkUrl(request: Request, token: string): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();
  const origin = (configured ? configured.replace(/\/$/, "") : new URL(request.url).origin).replace(/\/$/, "");
  return `${origin}/design/${token}`;
}
