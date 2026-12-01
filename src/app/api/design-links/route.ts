import { createDesignLink } from "@/lib/design-links";
import { designLinkUrl } from "@/lib/design-view";
import { errorResponse, json, readJson, requireAccess } from "@/lib/http";
import { createDesignLinkSchema } from "@/lib/validation";

export async function POST(request: Request) {
  const denied = requireAccess(request);
  if (denied) return denied;

  const body = await readJson(request);
  if (!body.ok) return body.response;

  const parsed = createDesignLinkSchema.safeParse(body.value);
  if (!parsed.success) {
    return json({ error: "Invalid design link", fields: parsed.error.flatten().fieldErrors }, 400);
  }

  try {
    const created = await createDesignLink(parsed.data);
    return json(
      {
        token: created.token,
        url: designLinkUrl(request, created.token),
        expiresAt: created.expiresAt,
      },
      201,
    );
  } catch (error) {
    return errorResponse(error);
  }
}
