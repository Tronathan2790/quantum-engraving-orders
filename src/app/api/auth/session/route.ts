import {
  apiKeyConfigured,
  dashboardPassword,
  readCookie,
  SESSION_COOKIE,
  sessionSecretConfigured,
  verifySessionToken,
  webhookConfigured,
} from "@/lib/auth";
import { json } from "@/lib/http";

export async function GET(request: Request) {
  return json({
    authenticated: verifySessionToken(readCookie(request, SESSION_COOKIE)),
    devPasswordFallback: dashboardPassword().devFallback,
    apiKeyConfigured: apiKeyConfigured(),
    webhookConfigured: webhookConfigured(),
    sessionSecretConfigured: sessionSecretConfigured(),
  });
}
