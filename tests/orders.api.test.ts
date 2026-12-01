import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { POST as login } from "@/app/api/auth/login/route";
import { POST as retryWebhook } from "@/app/api/orders/[id]/retry/route";
import { PATCH } from "@/app/api/orders/[id]/route";
import { GET, POST } from "@/app/api/orders/route";
import { createSessionToken, verifySessionToken } from "@/lib/auth";
import { DEV_DASHBOARD_PASSWORD } from "@/lib/config";
import { resetDbForTests } from "@/lib/db";
import { resetRateLimitsForTests } from "@/lib/rate-limit";
import type { Order } from "@/lib/types";
import { webhookSignatureHeader } from "@/lib/webhook";

const WEBHOOK_KEYS = [
  "id",
  "orderNumber",
  "customerName",
  "customerPsid",
  "messengerThreadId",
  "itemName",
  "itemSku",
  "quantity",
  "engravingText",
  "priceAud",
  "pickupNote",
  "completedAt",
];

function request(path: string, init: RequestInit = {}) {
  return new Request(new URL(path, "http://localhost"), init);
}

function bearer(init: RequestInit = {}): RequestInit {
  return {
    ...init,
    headers: {
      ...(init.headers ?? {}),
      authorization: "Bearer test-key",
    },
  };
}

function jsonBody(path: string, body: unknown, init: RequestInit = {}) {
  return request(path, {
    ...bearer(init),
    method: init.method ?? "POST",
    headers: {
      "content-type": "application/json",
      ...(bearer(init).headers ?? {}),
    },
    body: JSON.stringify(body),
  });
}

const sample = {
  customerName: "Amelia Brooks",
  customerPsid: "psid-184293",
  messengerThreadId: "thread-99",
  itemSku: "PT-BRASS",
  itemName: "Brass pet tag",
  quantity: 2,
  engravingText: "Milo & Luna",
  notes: "Heart on the back",
  priceAud: 19.99,
  paymentStatus: "paid_upfront",
};

async function createOrder(overrides: Record<string, unknown> = {}) {
  const response = await POST(jsonBody("/api/orders", { ...sample, ...overrides }));
  const body = (await response.json()) as Order & { error?: string };
  return { response, body };
}

function cookiePair(response: Response): string {
  const raw = response.headers.get("set-cookie") ?? "";
  return raw.split(";")[0] ?? "";
}

describe("orders API", () => {
  beforeEach(async () => {
    await resetDbForTests();
    process.env.SQLITE_PATH = ":memory:";
    process.env.ORDERS_API_KEY = "test-key";
    process.env.DASHBOARD_PASSWORD = "test-pass";
    process.env.SESSION_SECRET = "test-session-secret";
    delete process.env.ORDER_COMPLETED_WEBHOOK_URL;
    delete process.env.ORDER_COMPLETED_WEBHOOK_SECRET;
    delete process.env.RESEND_API_KEY;
    delete process.env.BUSINESS_ABN;
    delete process.env.GST_REGISTERED;
    resetRateLimitsForTests();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("ok", { status: 200 })),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("rejects missing, invalid, and unconfigured API keys", async () => {
    const missing = await GET(request("/api/orders"));
    expect(missing.status).toBe(401);

    const wrong = await GET(request("/api/orders", { headers: { authorization: "Bearer nope" } }));
    expect(wrong.status).toBe(401);

    const forged = await GET(
      request("/api/orders", {
        headers: {
          authorization: "Bearer wrong",
          cookie: `qe_session=${createSessionToken()}`,
        },
      }),
    );
    expect(forged.status).toBe(401);

    delete process.env.ORDERS_API_KEY;
    const unconfigured = await GET(
      request("/api/orders", { headers: { authorization: "Bearer test-key" } }),
    );
    expect(unconfigured.status).toBe(503);
  });

  it("lets a workshop session list orders without the bot key", async () => {
    const loggedIn = await login(
      request("/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ password: "test-pass" }),
      }),
    );
    expect(loggedIn.status).toBe(200);
    const cookie = cookiePair(loggedIn);
    expect(cookie).toContain("qe_session=");

    const denied = await login(
      request("/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ password: "wrong" }),
      }),
    );
    expect(denied.status).toBe(401);

    const { body } = await createOrder();
    const listed = await GET(request("/api/orders", { headers: { cookie } }));
    expect(listed.status).toBe(200);
    const payload = (await listed.json()) as { orders: Order[] };
    expect(payload.orders.map((order) => order.orderNumber)).toContain(body.orderNumber);
  });

  it("accepts a normal form login and keeps the password out of the URL", async () => {
    const response = await login(
      request("/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ password: "test-pass" }),
      }),
    );
    expect(response.status).toBe(303);
    const location = response.headers.get("location") ?? "";
    expect(new URL(location).pathname).toBe("/admin");
    expect(location).not.toContain("password");
    expect(response.headers.get("set-cookie")).toContain("qe_session=");

    const wrong = await login(
      request("/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ password: "nope" }),
      }),
    );
    expect(wrong.status).toBe(303);
    expect(wrong.headers.get("location")).toContain("/login?error=1");
    expect(wrong.headers.get("set-cookie")).toBeNull();
  });

  it("falls back to the development password when none is configured", async () => {
    delete process.env.DASHBOARD_PASSWORD;
    const response = await login(
      request("/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ password: DEV_DASHBOARD_PASSWORD }),
      }),
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ devPasswordFallback: true });
  });

  it("creates sequential orders and defaults quantity", async () => {
    const first = await createOrder();
    const second = await createOrder({ quantity: undefined, priceAud: 24 });
    expect(first.response.status).toBe(201);
    expect(second.response.status).toBe(201);
    expect(first.body.orderNumber).toBe("QE-1001");
    expect(second.body.orderNumber).toBe("QE-1002");
    expect(first.body.priceAud).toBe(19.99);
    expect(first.body.status).toBe("pending");
    expect(second.body.quantity).toBe(1);
    expect(first.body.customerPsid).toBe("psid-184293");

    const filtered = await GET(request("/api/orders?status=pending", bearer()));
    const payload = (await filtered.json()) as { orders: Order[] };
    expect(payload.orders).toHaveLength(2);

    const badFilter = await GET(request("/api/orders?status=nope", bearer()));
    expect(badFilter.status).toBe(400);

    const invalid = await POST(jsonBody("/api/orders", { itemName: "Tag" }));
    expect(invalid.status).toBe(400);
  });

  it("rejects a forged or expired session cookie", () => {
    expect(verifySessionToken("v1.9999999999999.not-a-signature")).toBe(false);
    expect(verifySessionToken(createSessionToken(Date.now() - 1000))).toBe(false);
    expect(verifySessionToken(createSessionToken())).toBe(true);
  });

  it("marks an order completed and posts the webhook payload", async () => {
    process.env.ORDER_COMPLETED_WEBHOOK_URL = "http://messenger.test/hook";
    process.env.ORDER_COMPLETED_WEBHOOK_SECRET = "topsecret";
    const { body } = await createOrder();

    const started = await PATCH(
      jsonBody(`/api/orders/${body.id}`, { status: "in_progress" }, { method: "PATCH" }),
      { params: Promise.resolve({ id: body.id }) },
    );
    expect(started.status).toBe(200);
    expect(vi.mocked(fetch)).not.toHaveBeenCalled();

    const completed = await PATCH(
      jsonBody(
        `/api/orders/${body.id}`,
        { status: "completed", pickupNote: "Ready for pickup today after 3pm" },
        { method: "PATCH" },
      ),
      { params: Promise.resolve({ id: body.id }) },
    );
    expect(completed.status).toBe(200);
    const order = (await completed.json()) as Order;
    expect(order.status).toBe("completed");
    expect(order.pickupNote).toBe("Ready for pickup today after 3pm");
    expect(order.webhookStatus).toBe("sent");
    expect(order.completedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);

    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = vi.mocked(fetch).mock.calls[0];
    expect(url).toBe("http://messenger.test/hook");
    expect(init?.method).toBe("POST");
    const headers = new Headers(init?.headers);
    expect(headers.get("x-webhook-secret")).toBe("topsecret");
    const rawBody = String(init?.body);
    const signature = headers.get("x-webhook-signature") ?? "";
    const signed = /^t=(\d+),v1=([a-f0-9]{64})$/.exec(signature);
    expect(signed).not.toBeNull();
    const timestamp = signed?.[1] ?? "";
    const v1 = signed?.[2] ?? "";
    const expected = createHmac("sha256", "topsecret").update(`${timestamp}.${rawBody}`).digest("hex");
    expect(v1).toBe(expected);
    expect(signature).toBe(webhookSignatureHeader(rawBody, "topsecret", Number(timestamp)));
    expect(Math.abs(Number(timestamp) - Math.floor(Date.now() / 1000))).toBeLessThan(10);
    const payload = JSON.parse(rawBody) as {
      event: string;
      order: Record<string, unknown>;
    };
    expect(payload.event).toBe("order.completed");
    expect(Object.keys(payload.order).sort()).toEqual([...WEBHOOK_KEYS].sort());
    expect(payload.order).toMatchObject({
      id: body.id,
      orderNumber: "QE-1001",
      customerName: "Amelia Brooks",
      customerPsid: "psid-184293",
      messengerThreadId: "thread-99",
      itemName: "Brass pet tag",
      itemSku: "PT-BRASS",
      quantity: 2,
      engravingText: "Milo & Luna",
      priceAud: 19.99,
      pickupNote: "Ready for pickup today after 3pm",
    });

    vi.mocked(fetch).mockClear();
    const again = await PATCH(
      jsonBody(`/api/orders/${body.id}`, { notes: "Packed" }, { method: "PATCH" }),
      { params: Promise.resolve({ id: body.id }) },
    );
    expect(again.status).toBe(200);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("records a failed webhook and retries it", async () => {
    process.env.ORDER_COMPLETED_WEBHOOK_URL = "http://messenger.test/hook";
    vi.mocked(fetch).mockRejectedValueOnce(new Error("connect ECONNREFUSED"));
    const { body } = await createOrder();
    const completed = await PATCH(
      jsonBody(`/api/orders/${body.id}`, { status: "completed" }, { method: "PATCH" }),
      { params: Promise.resolve({ id: body.id }) },
    );
    const failed = (await completed.json()) as Order;
    expect(failed.webhookStatus).toBe("failed");
    expect(failed.webhookError).toMatch(/ECONNREFUSED/);

    const pendingRetry = await retryWebhook(request(`/api/orders/${body.id}/retry`, bearer({ method: "POST" })), {
      params: Promise.resolve({ id: "missing" }),
    });
    expect(pendingRetry.status).toBe(404);

    const tooEarly = await retryWebhook(
      request("/api/orders/other/retry", bearer({ method: "POST" })),
      { params: Promise.resolve({ id: body.id }) },
    );
    // body.id is completed, so this retries successfully once fetch succeeds.
    expect(tooEarly.status).toBe(200);

    const open = await createOrder();
    const notReady = await retryWebhook(
      request(`/api/orders/${open.body.id}/retry`, bearer({ method: "POST" })),
      { params: Promise.resolve({ id: open.body.id }) },
    );
    expect(notReady.status).toBe(409);
  });

  it("completes without calling fetch when the webhook URL is unset", async () => {
    const { body } = await createOrder({ paymentStatus: "pending_payment" });
    const response = await PATCH(
      jsonBody(
        `/api/orders/${body.id}`,
        { status: "completed", paymentStatus: "paid_upfront", pickupNote: "" },
        { method: "PATCH" },
      ),
      { params: Promise.resolve({ id: body.id }) },
    );
    const order = (await response.json()) as Order;
    expect(order.webhookStatus).toBe("not_configured");
    expect(order.paymentStatus).toBe("paid_upfront");
    expect(order.pickupNote).toBeNull();
    expect(fetch).not.toHaveBeenCalled();

    const missing = await PATCH(jsonBody("/api/orders/missing", { notes: "x" }, { method: "PATCH" }), {
      params: Promise.resolve({ id: "missing" }),
    });
    expect(missing.status).toBe(404);
  });

  it("stores an HTTP failure from the webhook", async () => {
    process.env.ORDER_COMPLETED_WEBHOOK_URL = "http://messenger.test/hook";
    delete process.env.ORDER_COMPLETED_WEBHOOK_SECRET;
    vi.mocked(fetch).mockResolvedValueOnce(new Response("bot down", { status: 502 }));
    const { body } = await createOrder();
    const response = await PATCH(
      jsonBody(`/api/orders/${body.id}`, { status: "completed" }, { method: "PATCH" }),
      { params: Promise.resolve({ id: body.id }) },
    );
    const order = (await response.json()) as Order;
    expect(order.webhookStatus).toBe("failed");
    expect(order.webhookError).toMatch(/HTTP 502/);
    const headers = new Headers(vi.mocked(fetch).mock.calls[0][1]?.headers);
    expect(headers.get("x-webhook-secret")).toBeNull();
    expect(headers.get("x-webhook-signature")).toBeNull();
  });

  it("builds a Stripe-style HMAC over the exact raw body", () => {
    const rawBody = '{"event":"order.completed","order":{"orderNumber":"QE-1001"}}';
    const header = webhookSignatureHeader(rawBody, "topsecret", 1_700_000_000);
    const v1 = createHmac("sha256", "topsecret").update(`1700000000.${rawBody}`).digest("hex");
    expect(header).toBe(`t=1700000000,v1=${v1}`);
    expect(header).toMatch(/^t=1700000000,v1=[a-f0-9]{64}$/);
  });
});
