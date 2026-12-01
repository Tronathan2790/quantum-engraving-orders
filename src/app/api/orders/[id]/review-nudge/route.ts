import { errorResponse, json, readJson, requireAccess } from "@/lib/http";
import { sendReviewNudge } from "@/lib/orders";
import { reviewNudgeSchema } from "@/lib/validation";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const denied = requireAccess(request);
  if (denied) return denied;

  const { id } = await context.params;
  const body = await readJson(request);
  if (!body.ok) return body.response;
  const parsed = reviewNudgeSchema.safeParse(body.value ?? {});
  if (!parsed.success) return json({ error: "Invalid review nudge" }, 400);

  try {
    const order = await sendReviewNudge(id, { resend: parsed.data.resend === true });
    return json(order);
  } catch (error) {
    return errorResponse(error);
  }
}
