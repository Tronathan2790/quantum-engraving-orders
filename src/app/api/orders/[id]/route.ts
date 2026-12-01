import { errorResponse, json, readJson, requireAccess } from "@/lib/http";
import { updateOrder } from "@/lib/orders";
import { updateOrderSchema } from "@/lib/validation";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const denied = requireAccess(request);
  if (denied) return denied;

  const { id } = await context.params;
  const body = await readJson(request);
  if (!body.ok) return body.response;

  const parsed = updateOrderSchema.safeParse(body.value);
  if (!parsed.success) {
    const flattened = parsed.error.flatten();
    return json(
      {
        error: flattened.formErrors[0] ?? "Invalid update",
        fields: flattened.fieldErrors,
      },
      400,
    );
  }

  try {
    const order = await updateOrder(id, parsed.data);
    return json(order);
  } catch (error) {
    return errorResponse(error);
  }
}
