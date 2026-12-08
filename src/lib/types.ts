export type OrderStatus = "pending" | "in_progress" | "completed";

/** How the job was recorded at intake. Messenger and the walk-in form still use this. */
export type PaymentStatus = "paid_upfront" | "pending_payment";

/** PayID settlement on the bench. */
export type PayIdStatus = "unpaid" | "paid";

export type WebhookStatus = "sent" | "failed" | "not_configured";

export type EmailDeliveryStatus = "sending" | "sent" | "failed" | "skipped";

export type SafeAreaStatus = "inside" | "outside";

export type OrderChannel = "website" | "messenger";

export type ByoMaterial = "wood" | "coat" | "glass" | "leather" | "acrylic" | "other";

export type ByoDetails = {
  customerSupplied: true;
  flag: string;
  description: string;
  material: ByoMaterial;
  materialLabel: string;
  photoAttached: boolean;
  engravableMm: { width: number; height: number };
};

export type BundleDetails = {
  id: string;
  name: string;
  priceAud: number;
  separateTotalAud: number;
  contents: Array<{ sku: string; name: string; qty: number; rrpAud: number }>;
};

export type MmLayout = {
  cxMm: number;
  cyMm: number;
  widthMm: number;
  heightMm: number;
  rotationDeg: number;
};

export type LayerFont = { id: string; label: string; family: string };

/** One engraving text. Empty or whitespace-only layers are ignored. */
export type TextLayerSpec = {
  id: string;
  text: string;
  font: LayerFont;
  layout: MmLayout;
};

/** A built-in motif. Uploads are not motifs. */
export type MotifLayerSpec = {
  id: string;
  motifId: string;
  label: string;
  layout: MmLayout;
};

/** Customer artwork. Charged per unique file, not as a motif. */
export type UploadLayerSpec = {
  id: string;
  label: string;
  layout: MmLayout;
  threshold: number | null;
  artworkHash: string | null;
};

export type DesignSpecs = {
  itemSku: string;
  text: string;
  font: LayerFont;
  motif: { id: string; label: string; threshold: number | null } | null;
  layout: {
    text: MmLayout | null;
    motif: MmLayout | null;
  };
  /** Present on new orders. Old orders are filled in by normalizeDesignSpecs. */
  texts?: TextLayerSpec[];
  motifs?: MotifLayerSpec[];
  uploads?: UploadLayerSpec[];
  safeAreaStatus: SafeAreaStatus;
  customerNote: string | null;
  giftWrap?: boolean;
  giftWrapPriceAud?: number;
  byo?: ByoDetails | null;
  bundle?: BundleDetails | null;
  pricing?: {
    areaMm2: number;
    coverageLabel: string;
    coverageCents: number;
    uploadCents: number;
    textFeeCents?: number;
    motifFeeCents?: number;
    wrapCents: number;
    baseCents: number | null;
    /** Automatic bundle-deal saving on this line (already taken off the line total). */
    dealCents?: number;
    dealLabel?: string | null;
    dealShared?: boolean;
    /** Which deal in the order this line belongs to (lines with the same number share one deal). */
    dealGroup?: number | null;
  } | null;
};

export type StoredOrderLine = {
  lineId: string;
  sku: string | null;
  name: string;
  quantity: number;
  text: string;
  fontLabel: string;
  motifLabel: string | null;
  giftWrap: boolean;
  baseCents: number | null;
  coverageCents: number;
  coverageLabel: string;
  wrapCents: number;
  lineCents: number | null;
  quote: boolean;
  previewPng: string | null;
  byo: ByoDetails | null;
  specs: DesignSpecs;
};

export type Order = {
  id: string;
  orderNumber: string;
  customerName: string;
  customerEmail: string | null;
  customerPsid: string | null;
  messengerThreadId: string | null;
  itemSku: string | null;
  itemName: string;
  quantity: number;
  engravingText: string | null;
  notes: string | null;
  priceAud: number;
  paymentStatus: PaymentStatus;
  paymentReference: string | null;
  payIdStatus: PayIdStatus;
  amountDueCents: number | null;
  paidAt: string | null;
  designSpecs: DesignSpecs | null;
  designPreviewPng: string | null;
  previewPublicToken: string | null;
  engravingDetails: string | null;
  giftWrap: boolean;
  giftWrapPriceAud: number;
  channel: OrderChannel | null;
  reviewNudgeSentAt: string | null;
  reviewNudgeDueAt: string | null;
  orderItems: StoredOrderLine[] | null;
  priceDisplay: string | null;
  confirmationEmailStatus: EmailDeliveryStatus | null;
  confirmationEmailSentAt: string | null;
  invoiceEmailStatus: EmailDeliveryStatus | null;
  invoiceEmailSentAt: string | null;
  lastEmailError: string | null;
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
  customer_email?: string | null;
  customer_psid: string | null;
  messenger_thread_id: string | null;
  item_sku: string | null;
  item_name: string;
  quantity: number;
  engraving_text: string | null;
  notes: string | null;
  price_cents: number;
  payment_status: PaymentStatus;
  payment_reference: string | null;
  payid_status: string | null;
  amount_due_cents: number | string | null;
  paid_at: unknown;
  design_specs: unknown;
  design_preview_png: string | null;
  preview_public_token?: string | null;
  engraving_details: string | null;
  gift_wrap?: number | boolean | null;
  gift_wrap_price_cents?: number | string | null;
  channel?: string | null;
  review_nudge_sent_at?: unknown;
  review_nudge_due_at?: unknown;
  order_items?: unknown;
  price_display?: string | null;
  confirmation_email_status?: string | null;
  confirmation_email_sent_at?: unknown;
  invoice_email_status?: string | null;
  invoice_email_sent_at?: unknown;
  last_email_error?: string | null;
  status: OrderStatus;
  pickup_note: string | null;
  webhook_status: WebhookStatus | null;
  webhook_error: string | null;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
};
