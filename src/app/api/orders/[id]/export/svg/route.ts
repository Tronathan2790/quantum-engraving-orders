import { errorResponse, json, requireAccess } from "@/lib/http";
import { getOrder } from "@/lib/orders";
import { blankForSpecs } from "@/lib/offers";
import { buildXtoolSvg } from "@/lib/xtool-svg";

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
    const lineIndex = Number(new URL(request.url).searchParams.get("line") ?? "0");
    const specs = order.orderItems?.[lineIndex]?.specs ?? order.designSpecs;
    if (!specs) {
      return json({ error: "No designer file on this order - legacy text-only job" }, 409);
    }
    const blank = blankForSpecs(specs);
    if (!blank) {
      return json({ error: "No designer file on this order - legacy text-only job" }, 409);
    }
    const svg = buildXtoolSvg(blank, specs);
    const filename = `${order.orderNumber}.svg`;
    return new Response(svg, {
      status: 200,
      headers: {
        "content-type": "image/svg+xml; charset=utf-8",
        "content-disposition": `attachment; filename="${filename}"`,
        "cache-control": "no-store",
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
