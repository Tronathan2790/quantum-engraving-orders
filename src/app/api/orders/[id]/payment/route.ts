import { errorResponse, json, readJson, requireAccess } from "@/lib/http";
import { setPayIdStatus } from "@/lib/orders";
import { payIdUpdateSchema } from "@/lib/validation";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const denied = requireAccess(request);
  if (denied) return denied;

  const { id } = await context.params;
  const body = await readJson(request);
  if (!body.ok) return body.response;

  const parsed = payIdUpdateSchema.safeParse(body.value);
  if (!parsed.success) {
    return json({ error: "paymentStatus must be paid or unpaid" }, 400);
  }

  try {
    const order = await setPayIdStatus(id, parsed.data.paymentStatus);
    return json(order);
  } catch (error) {
    return errorResponse(error);
  }
}
