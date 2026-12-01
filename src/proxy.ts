import { NextResponse, type NextRequest } from "next/server";

import { SESSION_COOKIE, verifySessionToken } from "@/lib/auth";

function isPublicPath(pathname: string): boolean {
  // Customer designer links, the privacy policy, and Meta's Messenger webhook
  // must open without the workshop login. Other API auth stays on each route:
  // /api/design/* is public, /api/orders/* is not. The matcher already skips
  // /api, and this check keeps /api/webhooks/messenger public if that changes.
  if (pathname === "/design" || pathname.startsWith("/design/")) return true;
  if (pathname === "/privacy" || pathname.startsWith("/privacy/")) return true;
  if (pathname === "/api/webhooks/messenger" || pathname.startsWith("/api/webhooks/messenger/")) {
    return true;
  }
  return false;
}

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (isPublicPath(pathname)) return NextResponse.next();

  const authed = verifySessionToken(request.cookies.get(SESSION_COOKIE)?.value);

  if (pathname === "/login") {
    if (authed) return NextResponse.redirect(new URL("/", request.url));
    return NextResponse.next();
  }

  if (!authed) return NextResponse.redirect(new URL("/login", request.url));
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!api|_next|.*\\..*).*)"],
};
