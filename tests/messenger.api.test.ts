import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

import { GET, POST } from "@/app/api/webhooks/messenger/route";
import { createSessionToken, SESSION_COOKIE } from "@/lib/auth";
import { proxy } from "@/proxy";
import { webhookSignatureHeader } from "@/lib/webhook";

const VERIFY_TOKEN = "verify-token";
const APP_SECRET = "app-secret";
const HOOK_SECRET = "topsecret";
const HOOK_URL = "http://messenger.test/hook";

function request(path: string, init: RequestInit = {}) {
  return new Request(new URL(path, "http://localhost"), init);
}

function hubSignature(rawBody: string, secret = APP_SECRET) {
  return `sha256=${createHmac("sha256", secret).update(rawBody).digest("hex")}`;
}

function signedPost(rawBody: string, signature: string | null = hubSignature(rawBody)) {
  const headers = new Headers({ "content-type": "application/json" });
  if (signature !== null) headers.set("x-hub-signature-256", signature);
  return request("/api/webhooks/messenger", {
    method: "POST",
    headers,
    body: rawBody,
  });
}

function customerMessage(overrides: Record<string, unknown> = {}) {
  return {
    object: "page",
    entry: [
      {
        id: "PAGE_ID",
        messaging: [
          {
            sender: { id: "PSID_1" },
            recipient: { id: "PAGE_ID" },
            timestamp: 1234567890,
            message: {
              mid: "mid.1",
              text: "Can you engrave this?",
              attachments: [
                { type: "image", payload: { url: "https://cdn.example/a.png" } },
                { type: "file" },
              ],
            },
            ...overrides,
          },
        ],
      },
    ],
  };
}

describe("messenger webhook", () => {
  beforeEach(() => {
    process.env.META_WEBHOOK_VERIFY_TOKEN = VERIFY_TOKEN;
    process.env.META_APP_SECRET = APP_SECRET;
    process.env.ORDER_COMPLETED_WEBHOOK_URL = HOOK_URL;
    process.env.ORDER_COMPLETED_WEBHOOK_SECRET = HOOK_SECRET;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("ok", { status: 200 })),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    delete process.env.META_WEBHOOK_VERIFY_TOKEN;
    delete process.env.META_APP_SECRET;
    delete process.env.ORDER_COMPLETED_WEBHOOK_URL;
    delete process.env.ORDER_COMPLETED_WEBHOOK_SECRET;
  });

  it("returns the hub challenge when the verify token matches", async () => {
    const response = await GET(
      request(
        "/api/webhooks/messenger?hub.mode=subscribe&hub.verify_token=verify-token&hub.challenge=1158201444",
      ),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/plain");
    expect(await response.text()).toBe("1158201444");
  });

  it("rejects subscribe checks that fail the token, mode, or challenge", async () => {
    const badToken = await GET(
      request(
        "/api/webhooks/messenger?hub.mode=subscribe&hub.verify_token=nope&hub.challenge=1158201444",
      ),
    );
    expect(badToken.status).toBe(403);

    const differentLength = await GET(
      request(
        "/api/webhooks/messenger?hub.mode=subscribe&hub.verify_token=x&hub.challenge=1158201444",
      ),
    );
    expect(differentLength.status).toBe(403);

    const badMode = await GET(
      request(
        "/api/webhooks/messenger?hub.mode=unsubscribe&hub.verify_token=verify-token&hub.challenge=1158201444",
      ),
    );
    expect(badMode.status).toBe(403);

    const missingChallenge = await GET(
      request("/api/webhooks/messenger?hub.mode=subscribe&hub.verify_token=verify-token"),
    );
    expect(missingChallenge.status).toBe(403);

    delete process.env.META_WEBHOOK_VERIFY_TOKEN;
    const unset = await GET(
      request(
        "/api/webhooks/messenger?hub.mode=subscribe&hub.verify_token=verify-token&hub.challenge=1158201444",
      ),
    );
    expect(unset.status).toBe(403);
  });

  it("rejects a missing or invalid X-Hub-Signature-256", async () => {
    const rawBody = JSON.stringify(customerMessage());
    const missing = await POST(signedPost(rawBody, null));
    expect(missing.status).toBe(401);
    expect(await missing.json()).toEqual({ error: "Invalid signature" });

    const invalid = await POST(signedPost(rawBody, "sha256=deadbeef"));
    expect(invalid.status).toBe(401);

    const wrongSecret = await POST(signedPost(rawBody, hubSignature(rawBody, "other-secret")));
    expect(wrongSecret.status).toBe(401);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("returns 503 when META_APP_SECRET is unset and does not accept the body", async () => {
    delete process.env.META_APP_SECRET;
    const rawBody = JSON.stringify(customerMessage());
    const response = await POST(signedPost(rawBody, hubSignature(rawBody)));
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "Webhook secret not configured" });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("ignores echoes, receipts, page-authored events, and events with no sender", async () => {
    const rawBody = JSON.stringify({
      object: "page",
      entry: [
        {
          id: "PAGE_ID",
          messaging: [
            {
              sender: { id: "PSID_1" },
              timestamp: 10,
              message: { mid: "m-echo", text: "echo", is_echo: true },
            },
            {
              sender: { id: "PSID_1" },
              delivery: { mids: ["m1"], watermark: 1 },
            },
            {
              sender: { id: "PSID_1" },
              read: { watermark: 2 },
            },
            {
              sender: { id: "PAGE_ID" },
              timestamp: 11,
              message: { mid: "m-page", text: "sent by the page" },
            },
            {
              timestamp: 12,
              message: { mid: "m-nosender", text: "missing sender" },
            },
            {
              sender: { id: "PSID_REAL" },
              timestamp: 13,
              message: { mid: "m-real", text: "Hello from a customer" },
            },
          ],
        },
      ],
    });

    const response = await POST(signedPost(rawBody));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/plain");
    expect(await response.text()).toBe("EVENT_RECEIVED");
    expect(fetch).toHaveBeenCalledTimes(1);
    const rawForwarded = String(vi.mocked(fetch).mock.calls[0][1]?.body);
    expect(JSON.parse(rawForwarded)).toMatchObject({
      event: "messenger.incoming_message",
      message: {
        pageId: "PAGE_ID",
        senderPsid: "PSID_REAL",
        mid: "m-real",
        text: "Hello from a customer",
      },
    });
  });

  it("forwards a customer message and a postback with the signed webhook header", async () => {
    const rawBody = JSON.stringify({
      object: "page",
      entry: [
        {
          id: "PAGE_ID",
          messaging: [
            {
              sender: { id: "PSID_1" },
              timestamp: 1234567890,
              message: {
                mid: "mid.1",
                text: "Can you engrave this?",
                attachments: [
                  { type: "image", payload: { url: "https://cdn.example/a.png" } },
                  { type: "file" },
                ],
              },
            },
            {
              sender: { id: "PSID_2" },
              timestamp: 1234567891,
              postback: { title: "Get started", payload: "GET_STARTED" },
            },
          ],
        },
      ],
    });

    const response = await POST(signedPost(rawBody));
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("EVENT_RECEIVED");
    expect(fetch).toHaveBeenCalledTimes(2);

    const [url, init] = vi.mocked(fetch).mock.calls[0];
    expect(url).toBe(HOOK_URL);
    const headers = new Headers(init?.headers);
    const forwarded = String(init?.body);
    const signature = headers.get("x-webhook-signature") ?? "";
    const signed = /^t=(\d+),v1=([a-f0-9]{64})$/.exec(signature);
    expect(signed).not.toBeNull();
    const timestamp = signed?.[1] ?? "";
    expect(signature).toBe(webhookSignatureHeader(forwarded, HOOK_SECRET, Number(timestamp)));
    expect(headers.get("x-webhook-secret")).toBe(HOOK_SECRET);
    expect(JSON.parse(forwarded)).toEqual({
      event: "messenger.incoming_message",
      message: {
        pageId: "PAGE_ID",
        senderPsid: "PSID_1",
        timestamp: 1234567890,
        mid: "mid.1",
        text: "Can you engrave this?",
        attachments: [
          { type: "image", url: "https://cdn.example/a.png" },
          { type: "file", url: null },
        ],
        postbackTitle: null,
        postbackPayload: null,
      },
    });

    const postbackBody = String(vi.mocked(fetch).mock.calls[1][1]?.body);
    const postbackHeaders = new Headers(vi.mocked(fetch).mock.calls[1][1]?.headers);
    const postbackSignature = postbackHeaders.get("x-webhook-signature") ?? "";
    const postbackSigned = /^t=(\d+),v1=([a-f0-9]{64})$/.exec(postbackSignature);
    expect(postbackSigned).not.toBeNull();
    expect(postbackSignature).toBe(
      webhookSignatureHeader(postbackBody, HOOK_SECRET, Number(postbackSigned?.[1] ?? "")),
    );
    expect(JSON.parse(postbackBody)).toEqual({
      event: "messenger.incoming_message",
      message: {
        pageId: "PAGE_ID",
        senderPsid: "PSID_2",
        timestamp: 1234567891,
        mid: null,
        text: "",
        attachments: [],
        postbackTitle: "Get started",
        postbackPayload: "GET_STARTED",
      },
    });
  });

  it("returns EVENT_RECEIVED for non-page payloads and when forwarding fails", async () => {
    const other = JSON.stringify({ object: "instagram", entry: [] });
    const ignored = await POST(signedPost(other));
    expect(ignored.status).toBe(200);
    expect(await ignored.text()).toBe("EVENT_RECEIVED");
    expect(fetch).not.toHaveBeenCalled();

    const notArray = JSON.stringify({ object: "page", entry: { id: "PAGE_ID" } });
    const skipped = await POST(signedPost(notArray));
    expect(skipped.status).toBe(200);
    expect(await skipped.text()).toBe("EVENT_RECEIVED");

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("ECONNREFUSED");
      }),
    );
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const rawBody = JSON.stringify(customerMessage());
    const failed = await POST(signedPost(rawBody));
    expect(failed.status).toBe(200);
    expect(await failed.text()).toBe("EVENT_RECEIVED");
    expect(errorSpy).toHaveBeenCalled();
  });

  it("serves the storefront publicly and keeps the workshop behind /admin", () => {
    const home = proxy(new NextRequest("http://localhost/"));
    expect(home.status).toBe(200);
    expect(home.headers.get("location")).toBeNull();

    const privacy = proxy(new NextRequest("http://localhost/privacy"));
    expect(privacy.status).toBe(200);
    expect(privacy.headers.get("location")).toBeNull();

    const design = proxy(new NextRequest("http://localhost/design/one-time-token"));
    expect(design.status).toBe(200);
    expect(design.headers.get("location")).toBeNull();

    const designApi = proxy(new NextRequest("http://localhost/api/design/one-time-token"));
    expect(designApi.status).toBe(200);
    expect(designApi.headers.get("location")).toBeNull();

    const webhook = proxy(new NextRequest("http://localhost/api/webhooks/messenger"));
    expect(webhook.status).toBe(200);
    expect(webhook.headers.get("location")).toBeNull();

    const admin = proxy(new NextRequest("http://localhost/admin"));
    expect(admin.status).toBe(307);
    expect(admin.headers.get("location")).toBe("http://localhost/login");

    const adminNested = proxy(new NextRequest("http://localhost/admin/settings"));
    expect(adminNested.status).toBe(307);
    expect(adminNested.headers.get("location")).toBe("http://localhost/login");

    const ordersApi = proxy(new NextRequest("http://localhost/api/orders"));
    expect(ordersApi.status).toBe(307);
    expect(ordersApi.headers.get("location")).toBe("http://localhost/login");

    const authedAdmin = proxy(
      new NextRequest("http://localhost/admin", {
        headers: { cookie: `${SESSION_COOKIE}=${createSessionToken()}` },
      }),
    );
    expect(authedAdmin.status).toBe(200);
    expect(authedAdmin.headers.get("location")).toBeNull();

    const authedLogin = proxy(
      new NextRequest("http://localhost/login", {
        headers: { cookie: `${SESSION_COOKIE}=${createSessionToken()}` },
      }),
    );
    expect(authedLogin.status).toBe(307);
    expect(authedLogin.headers.get("location")).toBe("http://localhost/admin");
  });

  it("keeps the privacy policy in ASCII and states how customer data is handled", () => {
    const source = readFileSync(resolve("src/app/privacy/page.tsx"), "utf8");
    expect([...source].some((char) => char.charCodeAt(0) > 127)).toBe(false);
    expect(source).toContain("Privacy Policy");
    expect(source).toContain("Quantum Engraving (Mildura, VIC, Australia)");
    expect(source).toContain("Quantum-Engraving Mildura");
    expect(source).toContain("Facebook Messenger");
    expect(source).toContain("custom engraving designer");
    expect(source).toContain("Messenger user ID");
    expect(source).toContain("Engraving text and artwork");
    expect(source).toContain("Order and pickup details");
    expect(source).toContain("used solely to");
    expect(source).toContain("Prepare quotes");
    expect(source).toContain("Produce custom engraved items");
    expect(source).toContain("Confirm PayID payment");
    expect(source).toContain("ready for pickup");
    expect(source).toContain("never sold to third parties");
    expect(source).toContain("request data deletion at any time by messaging the Quantum-Engraving Mildura");
    expect(source).toContain("Facebook Page");
    expect(source).toContain("Mildura, VIC 3500, Australia");
    expect(source).toContain("quantum.engravings@gmail.com");
    expect(source).toContain("mailto:quantum.engravings@gmail.com");
    expect(source).toContain("0466 716 023");
    expect(source).toContain("tel:+61466716023");
  });

  it("publishes an ASCII storefront with the Mildura business details", () => {
    const source = readFileSync(resolve("src/app/page.tsx"), "utf8");
    expect([...source].some((char) => char.charCodeAt(0) > 127)).toBe(false);
    expect(source).toContain("Precision Custom Laser Engraving in Mildura, VIC");
    expect(source).toContain("xTool M2 20W");
    expect(source).not.toContain("xTool M2 Ultra");
    expect(source).toContain("usually same-day turnaround with local Mildura pickup");
    expect(source).toContain("Design here");
    expect(source).toContain('href="/design"');
    expect(source).toContain("Message us on Facebook");
    expect(source).toContain("https://m.me/1191214420747962");
    expect(source).toContain("View Pricing");
    expect(source).toContain('href="#pricing"');
    expect(source).toContain("Engraved Wine Glass (Halo 300 ml)");
    expect(source).toContain("$19 AUD");
    expect(source).toContain("Engraved Bamboo Chopping Board (44 x 28 cm large)");
    expect(source).toContain("Engraved Insulated Tumbler (Marquee 1.2 L)");
    expect(source).toContain("$49 AUD");
    expect(source).toContain("Engraved Timber Coaster (100 x 100 mm)");
    expect(source).toContain("$15 AUD");
    expect(source).toContain("Custom Bottle Opener & Bring-Your-Own Items");
    expect(source).toContain("Custom Quote");
    expect(source).toContain('id="how-it-works"');
    expect(source).toContain('id="contact"');
    expect(source).toContain("Start a design on the website");
    expect(source).toContain("Preview and confirm your layout");
    expect(source).toContain("Workshop photos coming soon");
    expect(source).toContain("https://www.facebook.com/1191214420747962/reviews");
    expect(source).not.toContain("Customise this item");
    expect(source).not.toContain('id="sets"');
    expect(source).toContain("PayID");
    expect(source).toContain("quantum.engravings@gmail.com");
    expect(source).toContain("mailto:quantum.engravings@gmail.com");
    expect(source).toContain("0466 716 023");
    expect(source).toContain("tel:+61466716023");
    expect(source).toContain("Mildura, VIC 3500, Australia");
    expect(source).toContain("https://www.facebook.com/1191214420747962");
    expect(source).toContain("Quantum-Engraving Mildura");
    expect(source).not.toContain("Workshop Login");
    expect(source).not.toContain("Workshop login");
    expect(source).not.toContain('href="/admin"');
    expect(source).toContain('href="/privacy"');
    expect(source).not.toContain("Workshop Admin");
    expect(source).toContain("Quantum Engraving - Mildura, VIC 3500, Australia");
    expect(source).toContain("Services & Pricing");
    expect(source).toContain("How It Works");
  });
});
