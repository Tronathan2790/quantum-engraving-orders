import { PAYID, PAYID_NAME } from "@/lib/config";
import { RETIRED_SET_MESSAGE } from "@/lib/deal-copy";
import { createPublicDesignSession, submitDesignLink } from "@/lib/design-links";
import { errorResponse, json, readJson } from "@/lib/http";
import { isChoicePublished, publishFlagsFromEnv } from "@/lib/offers";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { designSubmitFailure, submitDesignSchemaWithItems as submitDesignSchema } from "@/lib/validation";

export async function POST(request: Request) {
  if (!rateLimit(`design-public:${clientIp(request)}`, 8, 10 * 60_000)) {
    return json({ error: "Too many design requests. Try again shortly." }, 429);
  }

  const body = await readJson(request);
  if (!body.ok) return body.response;
  const parsed = submitDesignSchema.safeParse(body.value);
  if (!parsed.success) {
    const failure = designSubmitFailure(parsed.error);
    console.error("design submit rejected", failure.issues.map((issue) => `${issue.path || "(root)"}:${issue.reason}`).join(" "));
    return json(failure, 400);
  }

  const lines = parsed.data.items?.length ? parsed.data.items : [parsed.data];
  for (const line of lines) {
    if (line.byo) continue;
    if (line.bundleId && publishFlagsFromEnv().deals) return json({ error: RETIRED_SET_MESSAGE }, 400);
    const key = line.bundleId || line.itemSku;
    if (key && !isChoicePublished(key)) {
      return json({ error: "That item is not available yet" }, 400);
    }
  }

  try {
    const session = await createPublicDesignSession({});
    const order = await submitDesignLink(session.token, parsed.data);
    return json({ order, payid: PAYID, payidName: PAYID_NAME }, 201);
  } catch (error) {
    return errorResponse(error);
  }
}
