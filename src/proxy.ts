import { NextResponse, type NextRequest } from "next/server";

import { SESSION_COOKIE, verifySessionToken } from "@/lib/auth";

function isPublicPath(pathname: string): boolean {
  // The storefront, privacy policy, customer designer, and Meta's Messenger
  // webhook open without the workshop login. /admin and /api/orders stay
  // protected. The matcher skips /api, so bearer-token clients are not sent
  // to the HTML login page; each orders route still requires a session or key.
  if (pathname === "/") return true;
  if (pathname === "/design" || pathname.startsWith("/design/")) return true;
  if (pathname === "/privacy" || pathname.startsWith("/privacy/")) return true;
  if (pathname === "/api/design" || pathname.startsWith("/api/design/")) return true;
  if (pathname === "/api/webhooks/messenger" || pathname.startsWith("/api/webhooks/messenger/")) {
    return true;
  }
  // Tokenised engraving previews and the static email emblem are loaded by
  // mail clients. /api/orders stays behind the workshop login.
  if (pathname === "/api/email/preview" || pathname.startsWith("/api/email/preview/")) return true;
  if (pathname === "/email" || pathname.startsWith("/email/")) return true;
  return false;
}

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (isPublicPath(pathname)) return NextResponse.next();

  const authed = verifySessionToken(request.cookies.get(SESSION_COOKIE)?.value);

  if (pathname === "/login") {
    if (authed) return NextResponse.redirect(new URL("/admin", request.url));
    return NextResponse.next();
  }

  if (!authed) return NextResponse.redirect(new URL("/login", request.url));
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!api|_next|.*\\..*).*)"],
};
