import { deliverOrderEmail } from "@/lib/email";
import { errorResponse, json, readJson, requireAccess } from "@/lib/http";
import { sendOrderEmailSchema } from "@/lib/validation";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const denied = requireAccess(request);
  if (denied) return denied;

  const { id } = await context.params;
  const body = await readJson(request);
  if (!body.ok) return body.response;

  const parsed = sendOrderEmailSchema.safeParse(body.value);
  if (!parsed.success) {
    return json({ error: "kind must be confirmation or invoice" }, 400);
  }

  try {
    const order = await deliverOrderEmail(id, parsed.data.kind, {
      mode: "manual",
      resend: parsed.data.resend === true,
    });
    return json(order);
  } catch (error) {
    return errorResponse(error);
  }
}
