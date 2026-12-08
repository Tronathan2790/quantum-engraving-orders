import { createHmac, timingSafeEqual } from "node:crypto";

import { STAGING_REVIEW } from "@/lib/staging-review";
import { DEV_DASHBOARD_PASSWORD, SESSION_COOKIE, SESSION_MAX_AGE_SECONDS } from "@/lib/config";

export { SESSION_COOKIE, SESSION_MAX_AGE_SECONDS };

const DEV_SESSION_SECRET = "quantum-engraving-dev-session-secret";

export function dashboardPassword(): { password: string; devFallback: boolean } {
  const configured = process.env.DASHBOARD_PASSWORD?.trim();
  if (configured) return { password: configured, devFallback: false };
  return { password: DEV_DASHBOARD_PASSWORD, devFallback: true };
}

export function sessionSecretConfigured(): boolean {
  return Boolean(process.env.SESSION_SECRET?.trim());
}

export function apiKeyConfigured(): boolean {
  return Boolean(process.env.ORDERS_API_KEY?.trim());
}

export function webhookConfigured(): boolean {
  if (STAGING_REVIEW) return false;
  return Boolean(process.env.ORDER_COMPLETED_WEBHOOK_URL?.trim());
}

function sessionSecret(): string {
  return process.env.SESSION_SECRET?.trim() || DEV_SESSION_SECRET;
}

export function safeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  if (a.length !== b.length) {
    timingSafeEqual(a, a);
    return false;
  }
  return timingSafeEqual(a, b);
}

export function createSessionToken(expiresAt = Date.now() + SESSION_MAX_AGE_SECONDS * 1000): string {
  const payload = `v1.${expiresAt}`;
  const signature = createHmac("sha256", sessionSecret()).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}

export function verifySessionToken(token: string | undefined | null, now = Date.now()): boolean {
  if (!token) return false;
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  const [version, expRaw, signature] = parts;
  if (version !== "v1" || !expRaw || !signature) return false;
  const expiresAt = Number(expRaw);
  if (!Number.isFinite(expiresAt)) return false;
  const payload = `${version}.${expRaw}`;
  const expected = createHmac("sha256", sessionSecret()).update(payload).digest("base64url");
  if (!safeEqual(signature, expected)) return false;
  return expiresAt > now;
}

export function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return decodeURIComponent(rest.join("="));
  }
  return null;
}

export function authorizeRequest(
  request: Request,
): { ok: true; via: "api_key" | "session" } | { ok: false; status: number; error: string } {
  const header = request.headers.get("authorization");
  if (header) {
    const configured = process.env.ORDERS_API_KEY?.trim();
    if (!configured) {
      return { ok: false, status: 503, error: "ORDERS_API_KEY is not configured" };
    }
    const match = /^Bearer\s+(\S+)\s*$/i.exec(header.trim());
    if (!match || !safeEqual(match[1], configured)) {
      return { ok: false, status: 401, error: "Invalid API key" };
    }
    return { ok: true, via: "api_key" };
  }

  if (verifySessionToken(readCookie(request, SESSION_COOKIE))) {
    return { ok: true, via: "session" };
  }
  return { ok: false, status: 401, error: "Unauthorized" };
}
