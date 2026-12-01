import { errorResponse, json, requireAccess } from "@/lib/http";
import { pngDataUrlBytes } from "@/lib/design-geometry";
import { getOrder } from "@/lib/orders";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const denied = requireAccess(request);
  if (denied) return denied;

  const { id } = await context.params;
  try {
    const order = await getOrder(id);
    if (!order) return json({ error: "Order not found" }, 404);
    if (!order.designPreviewPng || pngDataUrlBytes(order.designPreviewPng) == null) {
      return json({ error: "No designer file on this order - legacy text-only job" }, 409);
    }
    const base64 = order.designPreviewPng.slice("data:image/png;base64,".length);
    const bytes = Buffer.from(base64, "base64");
    const filename = `${order.orderNumber}-proof.png`;
    return new Response(bytes, {
      status: 200,
      headers: {
        "content-type": "image/png",
        "content-disposition": `attachment; filename="${filename}"`,
        "cache-control": "no-store",
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
