import { authorizeRequest } from "@/lib/auth";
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
  if (error instanceof OrderNotFoundError) return json({ error: "Order not found" }, 404);
  if (error instanceof OrderConflictError) return json({ error: error.message }, 409);
  console.error(error);
  return json({ error: "Something went wrong" }, 500);
}
