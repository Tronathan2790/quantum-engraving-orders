import { NextResponse } from "next/server";
import { z } from "zod";

import {
  createSessionToken,
  dashboardPassword,
  safeEqual,
  SESSION_COOKIE,
  SESSION_MAX_AGE_SECONDS,
} from "@/lib/auth";
import { json, readJson } from "@/lib/http";

const loginSchema = z.object({
  password: z.string().min(1, "Password is required").max(200),
});

function withSession(response: NextResponse) {
  response.cookies.set({
    name: SESSION_COOKIE,
    value: createSessionToken(),
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
  });
  response.headers.set("cache-control", "no-store");
  return response;
}

export async function POST(request: Request) {
  const contentType = request.headers.get("content-type") ?? "";
  const formPost =
    contentType.includes("application/x-www-form-urlencoded") ||
    contentType.includes("multipart/form-data");

  let password = "";
  if (formPost) {
    const form = await request.formData();
    password = String(form.get("password") ?? "");
  } else {
    const body = await readJson(request);
    if (!body.ok) return body.response;
    const parsed = loginSchema.safeParse(body.value);
    if (!parsed.success) return json({ error: "Password is required" }, 400);
    password = parsed.data.password;
  }

  if (!password) {
    return formPost
      ? NextResponse.redirect(new URL("/login?error=1", request.url), 303)
      : json({ error: "Password is required" }, 400);
  }

  const { password: expected, devFallback } = dashboardPassword();
  if (!safeEqual(password, expected)) {
    return formPost
      ? NextResponse.redirect(new URL("/login?error=1", request.url), 303)
      : json({ error: "Incorrect password" }, 401);
  }

  if (formPost) {
    return withSession(NextResponse.redirect(new URL("/admin", request.url), 303));
  }

  return withSession(
    NextResponse.json({ ok: true, devPasswordFallback: devFallback }),
  );
}
