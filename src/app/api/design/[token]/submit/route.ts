import { PAYID, PAYID_NAME } from "@/lib/config";
import { DesignLinkUsedError, submitDesignLink } from "@/lib/design-links";
import { errorResponse, json, readJson } from "@/lib/http";
import { getOrder } from "@/lib/orders";
import { submitDesignSchema } from "@/lib/validation";

export async function POST(
  request: Request,
  context: { params: Promise<{ token: string }> },
) {
  const { token } = await context.params;
  const body = await readJson(request);
  if (!body.ok) return body.response;

  const parsed = submitDesignSchema.safeParse(body.value);
  if (!parsed.success) {
    return json({ error: "Invalid design", fields: parsed.error.flatten().fieldErrors }, 400);
  }

  try {
    const order = await submitDesignLink(token, parsed.data);
    return json({ order, payid: PAYID, payidName: PAYID_NAME }, 201);
  } catch (error) {
    if (error instanceof DesignLinkUsedError) {
      const order = error.orderId ? await getOrder(error.orderId) : null;
      return json(
        {
          error: error.message,
          order,
          payid: PAYID,
          payidName: PAYID_NAME,
        },
        409,
      );
    }
    return errorResponse(error);
  }
}
