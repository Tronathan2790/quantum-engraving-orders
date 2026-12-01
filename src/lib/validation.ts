import { z } from "zod";

function optionalText(max: number) {
  return z.preprocess((value) => {
    if (value == null) return value;
    if (typeof value !== "string") return value;
    const trimmed = value.trim();
    return trimmed.length === 0 ? null : trimmed;
  }, z.string().max(max).nullable().optional());
}

export const statusSchema = z.enum(["pending", "in_progress", "completed"]);

export const paymentStatusSchema = z.enum(["paid_upfront", "pending_payment"]);

export const createOrderSchema = z.object({
  customerName: z.string().trim().min(1, "Customer name is required").max(120),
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
    notes: optionalText(2000),
    pickupNote: optionalText(500),
  })
  .refine(
    (value) =>
      value.status !== undefined ||
      value.paymentStatus !== undefined ||
      value.notes !== undefined ||
      value.pickupNote !== undefined,
    { message: "Provide at least one field to update" },
  );

export type CreateOrderInput = z.infer<typeof createOrderSchema>;
export type UpdateOrderInput = z.infer<typeof updateOrderSchema>;
