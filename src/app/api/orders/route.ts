import { errorResponse, json, readJson, requireAccess } from "@/lib/http";
import { createOrder, listOrders } from "@/lib/orders";
import { createOrderSchema, statusSchema } from "@/lib/validation";

export async function GET(request: Request) {
  const denied = requireAccess(request);
  if (denied) return denied;

  const status = new URL(request.url).searchParams.get("status");
  if (status) {
    const parsed = statusSchema.safeParse(status);
    if (!parsed.success) {
      return json(
        { error: "status must be pending, in_progress, or completed" },
        400,
      );
    }
    return json({ orders: await listOrders(parsed.data) });
  }

  return json({ orders: await listOrders() });
}

export async function POST(request: Request) {
  const denied = requireAccess(request);
  if (denied) return denied;

  const body = await readJson(request);
  if (!body.ok) return body.response;

  const parsed = createOrderSchema.safeParse(body.value);
  if (!parsed.success) {
    return json(
      { error: "Invalid order", fields: parsed.error.flatten().fieldErrors },
      400,
    );
  }

  try {
    const order = await createOrder(parsed.data);
    return json(order, 201);
  } catch (error) {
    return errorResponse(error);
  }
}
