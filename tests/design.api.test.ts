import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { POST as createLink } from "@/app/api/design-links/route";
import { GET as readDesign } from "@/app/api/design/[token]/route";
import { POST as submitDesign } from "@/app/api/design/[token]/submit/route";
import { POST as login } from "@/app/api/auth/login/route";
import { POST as markPayment } from "@/app/api/orders/[id]/payment/route";
import { PATCH } from "@/app/api/orders/[id]/route";
import { GET, POST } from "@/app/api/orders/route";
import { BLANKS } from "@/lib/catalog";
import { getDb, POSTGRES_PAID_AT_BACKFILL, resetDbForTests } from "@/lib/db";
import { resetRateLimitsForTests } from "@/lib/rate-limit";
import { initialLayers, placementStatus } from "@/lib/design-geometry";
import type { Order } from "@/lib/types";
import { webhookSignatureHeader } from "@/lib/webhook";

const TINY_PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

const DESIGNER_KEYS = [
  "id",
  "orderNumber",
  "paymentReference",
  "customerName",
  "customerPsid",
  "messengerThreadId",
  "itemName",
  "itemSku",
  "quantity",
  "totalAud",
  "amountDueCents",
  "payid",
  "engravingText",
  "fontLabel",
  "motifLabel",
  "customerNote",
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

describe("postgres paid_at backfill", () => {
  it("casts the text updated_at column to timestamptz", () => {
    expect(POSTGRES_PAID_AT_BACKFILL).toBe(
      "UPDATE orders SET paid_at = NULLIF(updated_at, '')::timestamptz WHERE payid_status = 'paid' AND paid_at IS NULL",
    );
  });
});

describe("launch blank placement", () => {
  it("starts every blank inside its safe area", () => {
    for (const blank of BLANKS) {
      const layers = initialLayers(blank);
      expect(placementStatus(blank, layers.text, layers.motif)).toBe("inside");
    }
  });
});

describe("designer and PayID", () => {
  beforeEach(async () => {
    await resetDbForTests();
    process.env.SQLITE_PATH = ":memory:";
    process.env.ORDERS_API_KEY = "test-key";
    process.env.DASHBOARD_PASSWORD = "test-pass";
    process.env.SESSION_SECRET = "test-session-secret";
    process.env.NEXT_PUBLIC_APP_URL = "https://orders.example";
    process.env.PUBLISH_WINE_GLASS = "true";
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
    delete process.env.NEXT_PUBLIC_APP_URL;
    vi.unstubAllGlobals();
  });

  function designBody(overrides: Record<string, unknown> = {}) {
    const blank = BLANKS[0];
    const layers = initialLayers(blank);
    return {
      customerName: "Amelia Brooks",
      itemSku: blank.sku,
      text: "Amelia",
      fontId: "great-vibes",
      motifId: "hearts",
      layout: { text: layers.text, motif: layers.motif },
      customerNote: "Wedding gift",
      quantity: 2,
      previewPng: TINY_PNG,
      ...overrides,
    };
  }

  async function issueLink(body: Record<string, unknown> = {}) {
    const response = await createLink(
      request("/api/design-links", {
        ...bearer({ method: "POST" }),
        headers: {
          "content-type": "application/json",
          authorization: "Bearer test-key",
        },
        body: JSON.stringify({
          customerName: "Amelia Brooks",
          customerPsid: "psid-184293",
          messengerThreadId: "thread-99",
          preselectedItemId: "QE-WG-1",
          ...body,
        }),
      }),
    );
    const payload = (await response.json()) as { token: string; url: string; expiresAt: string; error?: string };
    return { response, payload };
  }

  it("creates a one-time link for the API key and a workshop session", async () => {
    const denied = await createLink(
      request("/api/design-links", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ customerName: "Amelia Brooks" }),
      }),
    );
    expect(denied.status).toBe(401);

    const created = await issueLink();
    expect(created.response.status).toBe(201);
    expect(created.payload.token.length).toBeGreaterThan(20);
    expect(created.payload.url).toBe(`https://orders.example/design/${created.payload.token}`);
    const expires = new Date(created.payload.expiresAt).getTime();
    expect(expires).toBeGreaterThan(Date.now() + 71 * 60 * 60 * 1000);
    expect(expires).toBeLessThan(Date.now() + 73 * 60 * 60 * 1000);

    const unknown = await issueLink({ preselectedItemId: "NO-SUCH" });
    expect(unknown.response.status).toBe(400);

    const loggedIn = await login(
      request("/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ password: "test-pass" }),
      }),
    );
    const cookie = loggedIn.headers.get("set-cookie")?.split(";")[0] ?? "";
    const fromSession = await createLink(
      request("/api/design-links", {
        method: "POST",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({ customerName: "Walk In" }),
      }),
    );
    expect(fromSession.status).toBe(201);
  });

  it("accepts one submission, rejects the second, and signs the designer webhook", async () => {
    process.env.ORDER_COMPLETED_WEBHOOK_URL = "http://messenger.test/hook";
    process.env.ORDER_COMPLETED_WEBHOOK_SECRET = "topsecret";
    const { payload } = await issueLink();
    const context = { params: Promise.resolve({ token: payload.token }) };

    const first = await submitDesign(
      request(`/api/design/${payload.token}/submit`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(designBody()),
      }),
      context,
    );
    expect(first.status).toBe(201);
    const created = (await first.json()) as {
      order: Order;
      payid: string;
      payidName: string;
    };
    expect(created.payid).toBe("0466716023");
    expect(created.payidName).toBe("Quantum Engraving");
    expect(created.order.orderNumber).toBe("QE-1001");
    expect(created.order.paymentReference).toBe("QE-1001");
    expect(created.order.customerPsid).toBe("psid-184293");
    expect(created.order.messengerThreadId).toBe("thread-99");
    expect(created.order.itemSku).toBe("QE-WG-1");
    expect(created.order.quantity).toBe(2);
    expect(created.order.amountDueCents).toBe(3800);
    expect(created.order.payIdStatus).toBe("unpaid");
    expect(created.order.paymentStatus).toBe("pending_payment");
    expect(created.order.designSpecs?.font.label).toBe("Elegant Calligraphy");
    expect(created.order.designSpecs?.motif?.label).toBe("Hearts");
    expect(created.order.designSpecs?.safeAreaStatus).toBe("inside");
    expect(created.order.designPreviewPng?.startsWith("data:image/png;base64,")).toBe(true);

    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = vi.mocked(fetch).mock.calls[0];
    expect(url).toBe("http://messenger.test/hook");
    const headers = new Headers(init?.headers);
    const rawBody = String(init?.body);
    const signature = headers.get("x-webhook-signature") ?? "";
    const signed = /^t=(\d+),v1=([a-f0-9]{64})$/.exec(signature);
    expect(signed).not.toBeNull();
    const timestamp = signed?.[1] ?? "";
    const v1 = signed?.[2] ?? "";
    const expected = createHmac("sha256", "topsecret").update(`${timestamp}.${rawBody}`).digest("hex");
    expect(v1).toBe(expected);
    expect(signature).toBe(webhookSignatureHeader(rawBody, "topsecret", Number(timestamp)));
    const hook = JSON.parse(rawBody) as { event: string; order: Record<string, unknown> };
    expect(hook.event).toBe("order.created_from_designer");
    expect(Object.keys(hook.order).sort()).toEqual([...DESIGNER_KEYS].sort());
    expect(hook.order).toMatchObject({
      id: created.order.id,
      orderNumber: "QE-1001",
      paymentReference: "QE-1001",
      customerName: "Amelia Brooks",
      customerPsid: "psid-184293",
      messengerThreadId: "thread-99",
      itemName: "Wine Glass (Halo 300 ml)",
      itemSku: "QE-WG-1",
      quantity: 2,
      totalAud: "$38.00 AUD",
      amountDueCents: 3800,
      payid: "0466716023",
      engravingText: "Amelia",
      fontLabel: "Elegant Calligraphy",
      motifLabel: "Hearts",
      customerNote: "Wedding gift",
    });

    const second = await submitDesign(
      request(`/api/design/${payload.token}/submit`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(designBody()),
      }),
      context,
    );
    expect(second.status).toBe(409);
    const listed = await GET(request("/api/orders", bearer()));
    const orders = (await listed.json()) as { orders: Order[] };
    expect(orders.orders).toHaveLength(1);

    const again = await readDesign(request(`/api/design/${payload.token}`), context);
    expect(again.status).toBe(200);
    const view = (await again.json()) as { state: string; confirmation: { orderNumber: string; payid: string } };
    expect(view.state).toBe("used");
    expect(view.confirmation.orderNumber).toBe("QE-1001");
    expect(view.confirmation.payid).toBe("0466716023");
  });

  it("quotes the bottle opener and rejects an expired link", async () => {
    const { payload } = await issueLink({ preselectedItemId: "QE-BO-1" });
    const blank = BLANKS.find((item) => item.sku === "QE-BO-1");
    if (!blank) throw new Error("missing opener");
    const layers = initialLayers(blank);
    const response = await submitDesign(
      request(`/api/design/${payload.token}/submit`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(
          designBody({
            itemSku: "QE-BO-1",
            quantity: 1,
            layout: { text: layers.text, motif: layers.motif },
            customerNote: null,
          }),
        ),
      }),
      { params: Promise.resolve({ token: payload.token }) },
    );
    expect(response.status).toBe(201);
    const body = (await response.json()) as { order: Order };
    expect(body.order.amountDueCents).toBeNull();
    expect(body.order.priceAud).toBe(0);
    expect(fetch).not.toHaveBeenCalled();

    const { payload: expired } = await issueLink();
    const db = await getDb();
    await db.run("UPDATE design_links SET expires_at = ? WHERE token = ?", [
      "2000-01-01T00:00:00.000Z",
      expired.token,
    ]);
    const rejected = await submitDesign(
      request(`/api/design/${expired.token}/submit`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(designBody()),
      }),
      { params: Promise.resolve({ token: expired.token }) },
    );
    expect(rejected.status).toBe(410);

    const missing = await readDesign(request("/api/design/not-a-real-token-value-here"), {
      params: Promise.resolve({ token: "not-a-real-token-value-here" }),
    });
    expect(missing.status).toBe(404);
  });

  it("marks an order paid and unpaid", async () => {
    const created = await POST(
      request("/api/orders", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: "Bearer test-key" },
        body: JSON.stringify({
          customerName: "Amelia Brooks",
          itemName: "Brass pet tag",
          quantity: 1,
          priceAud: 24,
          paymentStatus: "pending_payment",
        }),
      }),
    );
    const order = (await created.json()) as Order;
    expect(order.payIdStatus).toBe("unpaid");
    expect(order.paymentReference).toBe(order.orderNumber);

    const denied = await markPayment(
      request(`/api/orders/${order.id}/payment`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ paymentStatus: "paid" }),
      }),
      { params: Promise.resolve({ id: order.id }) },
    );
    expect(denied.status).toBe(401);

    const paid = await markPayment(
      request(`/api/orders/${order.id}/payment`, {
        ...bearer({ method: "POST" }),
        headers: { "content-type": "application/json", authorization: "Bearer test-key" },
        body: JSON.stringify({ paymentStatus: "paid" }),
      }),
      { params: Promise.resolve({ id: order.id }) },
    );
    expect(paid.status).toBe(200);
    const paidOrder = (await paid.json()) as Order;
    expect(paidOrder.payIdStatus).toBe("paid");
    expect(paidOrder.paymentStatus).toBe("paid_upfront");
    expect(paidOrder.paidAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);

    const unpaid = await PATCH(
      request(`/api/orders/${order.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json", authorization: "Bearer test-key" },
        body: JSON.stringify({ payIdStatus: "unpaid" }),
      }),
      { params: Promise.resolve({ id: order.id }) },
    );
    expect(unpaid.status).toBe(200);
    const unpaidOrder = (await unpaid.json()) as Order;
    expect(unpaidOrder.payIdStatus).toBe("unpaid");
    expect(unpaidOrder.paymentStatus).toBe("pending_payment");
    expect(unpaidOrder.paidAt).toBeNull();
  });
});
