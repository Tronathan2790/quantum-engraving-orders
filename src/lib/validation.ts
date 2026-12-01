import { z } from "zod";

const HEADER_BREAK = /[\r\n\u0000]/;

function optionalText(max: number) {
  return z.preprocess((value) => {
    if (value == null) return value;
    if (typeof value !== "string") return value;
    const trimmed = value.trim();
    return trimmed.length === 0 ? null : trimmed;
  }, z.string().max(max).nullable().optional());
}

export function optionalEmail() {
  return z.preprocess((value) => {
    if (value === undefined) return undefined;
    if (value === null) return null;
    if (typeof value !== "string") return value;
    if (HEADER_BREAK.test(value)) return value;
    const normalised = value.trim().toLowerCase();
    return normalised.length === 0 ? null : normalised;
  }, z
    .string()
    .max(254, "Enter a valid email address")
    .email("Enter a valid email address")
    .refine((email) => !HEADER_BREAK.test(email), "Enter a valid email address")
    .nullable()
    .optional());
}

export const statusSchema = z.enum(["pending", "in_progress", "completed"]);

export const paymentStatusSchema = z.enum(["paid_upfront", "pending_payment"]);

export const payIdStatusSchema = z.enum(["unpaid", "paid"]);

export const createOrderSchema = z.object({
  customerName: z.string().trim().min(1, "Customer name is required").max(120),
  customerEmail: optionalEmail(),
  customerPsid: optionalText(80),
  messengerThreadId: optionalText(160),
  itemSku: optionalText(80),
  itemName: z.string().trim().min(1, "Item name is required").max(160),
  quantity: z.preprocess(
    (value) => (value === undefined ? 1 : value),
    z.number().int("Quantity must be a whole number").min(1).max(999),
  ),
  engravingText: optionalText(2000),
  notes: optionalText(2000),
  priceAud: z.number().finite().min(0).max(100_000),
  paymentStatus: paymentStatusSchema,
});

export const updateOrderSchema = z
  .object({
    status: statusSchema.optional(),
    paymentStatus: paymentStatusSchema.optional(),
    payIdStatus: payIdStatusSchema.optional(),
    notes: optionalText(2000),
    pickupNote: optionalText(500),
    customerEmail: optionalEmail(),
  })
  .refine(
    (value) =>
      value.status !== undefined ||
      value.paymentStatus !== undefined ||
      value.payIdStatus !== undefined ||
      value.notes !== undefined ||
      value.pickupNote !== undefined ||
      value.customerEmail !== undefined,
    { message: "Provide at least one field to update" },
  );

const layerSchema = z.object({
  cxMm: z.number().finite().min(-500).max(2000),
  cyMm: z.number().finite().min(-500).max(2000),
  widthMm: z.number().finite().min(1).max(2000),
  heightMm: z.number().finite().min(1).max(2000),
  rotationDeg: z.number().finite().min(-3600).max(3600),
});

export const createDesignLinkSchema = z.object({
  customerName: z.string().trim().min(1, "Customer name is required").max(120),
  customerPsid: optionalText(80),
  messengerThreadId: optionalText(160),
  preselectedItemId: optionalText(80),
  expiresInHours: z.number().finite().min(1).max(24 * 30).optional(),
});

export const submitDesignSchema = z.object({
  customerName: z.string().trim().min(1).max(120).optional(),
  customerEmail: optionalEmail(),
  itemSku: z.string().trim().min(1).max(80),
  text: z.string().max(160),
  fontId: z.string().trim().min(1).max(80),
  motifId: z.string().trim().min(1).max(80).nullable().optional(),
  etchThreshold: z.number().int().min(0).max(255).nullable().optional(),
  layout: z.object({
    text: layerSchema.nullable(),
    motif: layerSchema.nullable(),
  }),
  customerNote: z.string().trim().max(500).nullable().optional(),
  quantity: z.number().int().min(1).max(99),
  previewPng: z.string().min(32).max(520_000),
});

export const payIdUpdateSchema = z.object({
  paymentStatus: payIdStatusSchema,
});

export const sendOrderEmailSchema = z.object({
  kind: z.enum(["confirmation", "invoice"]),
  resend: z.boolean().optional(),
});

export type CreateOrderInput = z.infer<typeof createOrderSchema>;
export type UpdateOrderInput = z.infer<typeof updateOrderSchema>;
export type CreateDesignLinkInput = z.infer<typeof createDesignLinkSchema>;
export type SubmitDesignInput = z.infer<typeof submitDesignSchema>;
export type PayIdUpdateInput = z.infer<typeof payIdUpdateSchema>;
export type SendOrderEmailInput = z.infer<typeof sendOrderEmailSchema>;
