import { createPublicDesignSession } from "@/lib/design-links";
import { designLinkUrl } from "@/lib/design-view";
import { errorResponse, json, readJson } from "@/lib/http";
import { publishFlagsFromEnv } from "@/lib/offers";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { publicDesignSessionSchema } from "@/lib/validation";

export async function POST(request: Request) {
  if (!rateLimit(`design-session:${clientIp(request)}`, 8, 10 * 60_000)) {
    return json({ error: "Too many design requests. Try again shortly." }, 429);
  }
  const body = await readJson(request);
  if (!body.ok) return body.response;

  const parsed = publicDesignSessionSchema.safeParse(body.value ?? {});
  if (!parsed.success) {
    return json({ error: "Invalid design session", fields: parsed.error.flatten().fieldErrors }, 400);
  }

  try {
    const created = await createPublicDesignSession(parsed.data);
    return json(
      {
        token: created.token,
        url: designLinkUrl(request, created.token),
        expiresAt: created.expiresAt,
        key: created.key,
        quantity: created.quantity,
        publish: publishFlagsFromEnv(),
      },
      201,
    );
  } catch (error) {
    return errorResponse(error);
  }
}
