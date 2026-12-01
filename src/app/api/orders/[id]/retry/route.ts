import { errorResponse, json, requireAccess } from "@/lib/http";
import { retryCompletionWebhook } from "@/lib/orders";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const denied = requireAccess(request);
  if (denied) return denied;

  const { id } = await context.params;
  try {
    const order = await retryCompletionWebhook(id);
    return json(order);
  } catch (error) {
    return errorResponse(error);
  }
}
