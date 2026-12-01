import { authorizeRequest } from "@/lib/auth";
import {
  DesignLinkExpiredError,
  DesignLinkInputError,
  DesignLinkNotFoundError,
} from "@/lib/design-links";
import { EmailRequestError } from "@/lib/email-errors";
import { OrderConflictError, OrderNotFoundError } from "@/lib/orders";

export function json(data: unknown, status = 200): Response {
  return Response.json(data, {
    status,
    headers: { "cache-control": "no-store" },
  });
}

export function requireAccess(request: Request): Response | null {
  const auth = authorizeRequest(request);
  if (auth.ok) return null;
  return json({ error: auth.error }, auth.status);
}

export async function readJson(
  request: Request,
): Promise<{ ok: true; value: unknown } | { ok: false; response: Response }> {
  try {
    return { ok: true, value: await request.json() };
  } catch {
    return { ok: false, response: json({ error: "Request body must be JSON" }, 400) };
  }
}

export function errorResponse(error: unknown): Response {
  if (error instanceof OrderNotFoundError || error instanceof DesignLinkNotFoundError) {
    return json({ error: error.message }, 404);
  }
  if (error instanceof DesignLinkExpiredError) return json({ error: error.message }, 410);
  if (error instanceof DesignLinkInputError) return json({ error: error.message }, 400);
  if (error instanceof OrderConflictError) return json({ error: error.message }, 409);
  if (error instanceof EmailRequestError) return json({ error: error.message }, error.status);
  console.error(error);
  return json({ error: "Something went wrong" }, 500);
}
