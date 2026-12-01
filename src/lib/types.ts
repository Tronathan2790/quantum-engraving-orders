export type OrderStatus = "pending" | "in_progress" | "completed";

export type PaymentStatus = "paid_upfront" | "pending_payment";

export type WebhookStatus = "sent" | "failed" | "not_configured";

export type Order = {
  id: string;
  orderNumber: string;
  customerName: string;
  customerPsid: string | null;
  messengerThreadId: string | null;
  itemSku: string | null;
  itemName: string;
  quantity: number;
  engravingText: string | null;
  notes: string | null;
  priceAud: number;
  paymentStatus: PaymentStatus;
  status: OrderStatus;
  pickupNote: string | null;
  webhookStatus: WebhookStatus | null;
  webhookError: string | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
};

export type OrderRow = {
  id: string;
  order_number: string;
  customer_name: string;
  customer_psid: string | null;
  messenger_thread_id: string | null;
  item_sku: string | null;
  item_name: string;
  quantity: number;
  engraving_text: string | null;
  notes: string | null;
  price_cents: number;
  payment_status: PaymentStatus;
  status: OrderStatus;
  pickup_note: string | null;
  webhook_status: WebhookStatus | null;
  webhook_error: string | null;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
};
