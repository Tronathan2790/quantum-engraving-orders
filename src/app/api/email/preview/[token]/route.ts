import { normalizePreviewToken, readPreviewPng } from "@/lib/email-preview";
import { clientIp, rateLimit } from "@/lib/rate-limit";

function notFound(): Response {
  return new Response(null, {
    status: 404,
    headers: {
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
    },
  });
}

export async function GET(
  request: Request,
  context: { params: Promise<{ token: string }> },
) {
  if (!rateLimit(`email-preview:${clientIp(request)}`, 60, 60_000)) {
    return new Response("Too many requests", {
      status: 429,
      headers: {
        "cache-control": "no-store",
        "content-type": "text/plain; charset=utf-8",
        "x-content-type-options": "nosniff",
      },
    });
  }

  const { token: raw } = await context.params;
  const token = normalizePreviewToken(raw);
  if (!token) return notFound();

  try {
    const png = await readPreviewPng(token);
    if (!png) return notFound();
    return new Response(new Uint8Array(png), {
      status: 200,
      headers: {
        "content-type": "image/png",
        "content-length": String(png.length),
        "x-content-type-options": "nosniff",
        "cache-control": "public, max-age=86400, immutable",
        "referrer-policy": "no-referrer",
      },
    });
  } catch (error) {
    console.error("email preview failed", error instanceof Error ? error.name : "error");
    return notFound();
  }
}
