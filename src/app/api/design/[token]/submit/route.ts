import { PAYID, PAYID_NAME } from "@/lib/config";
import { DesignLinkUsedError, submitDesignLink } from "@/lib/design-links";
import { errorResponse, json, readJson } from "@/lib/http";
import { getOrder } from "@/lib/orders";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { designSubmitFailure, submitDesignSchemaWithItems as submitDesignSchema } from "@/lib/validation";

export async function POST(
  request: Request,
  context: { params: Promise<{ token: string }> },
) {
  if (!rateLimit(`design-submit:${clientIp(request)}`, 60, 60_000)) {
    return json({ error: "Too many requests" }, 429);
  }

  const { token } = await context.params;
  const body = await readJson(request);
  if (!body.ok) return body.response;

  const parsed = submitDesignSchema.safeParse(body.value);
  if (!parsed.success) {
    const failure = designSubmitFailure(parsed.error);
    console.error("design submit rejected", failure.issues.map((issue) => `${issue.path || "(root)"}:${issue.reason}`).join(" "));
    return json(failure, 400);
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
