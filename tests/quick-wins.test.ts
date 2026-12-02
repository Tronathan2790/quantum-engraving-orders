import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GET as readCatalog } from "@/app/api/design/catalog/route";
import { POST as createSession } from "@/app/api/design/session/route";
import { POST as publicSubmit } from "@/app/api/design/submit/route";
import { POST as createLink } from "@/app/api/design-links/route";
import { POST as submitDesign } from "@/app/api/design/[token]/submit/route";
import { GET as exportPng } from "@/app/api/orders/[id]/export/png/route";
import { GET as exportSvg } from "@/app/api/orders/[id]/export/svg/route";
import { POST as reviewNudge } from "@/app/api/orders/[id]/review-nudge/route";
import { PATCH } from "@/app/api/orders/[id]/route";
import { POST as createOrder } from "@/app/api/orders/route";
import { BLANKS } from "@/lib/catalog";
import { getDb, resetDbForTests } from "@/lib/db";
import { renderOrderConfirmation, renderPaidInvoice } from "@/lib/email-render";
import { resetRateLimitsForTests } from "@/lib/rate-limit";
import { initialLayers } from "@/lib/design-geometry";
import { byoBlank, designerChoices, isChoicePublished, publishFlagsFromEnv } from "@/lib/offers";
import { orderForLine, orderLineCount, parseLineQuery } from "@/lib/order-line";
import { hashEngravingArtwork } from "@/lib/pricing-rules";
import { designTotals, priceGuideLine } from "@/lib/pricing";
import { googleReviewUrl, reviewEmail, reviewMessengerText } from "@/lib/reviews";
import type { Order } from "@/lib/types";
import { buildXtoolSvg, formatSvgNumber, mmToSvgUnits } from "@/lib/xtool-svg";
import { placementStatus } from "@/lib/design-geometry";

const TINY_PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

function artwork(seed: string) {
  return `data:image/png;base64,${Buffer.from(seed.padEnd(16, "x")).toString("base64")}`;
}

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

describe("gift wrap pricing", () => {
  it("adds a flat $7 and keeps quotes non-numeric", () => {
    const board = designTotals(4900, 2, true);
    expect(board.itemTotalCents).toBe(9800);
    expect(board.giftWrapPriceCents).toBe(700);
    expect(board.grandTotalCents).toBe(10500);
    expect(designTotals(4900, 3, true).giftWrapPriceCents).toBe(700);
    expect(designTotals(9900, 1, true).grandTotalCents).toBe(10600);
    const quote = designTotals(null, 2, true);
    expect(quote.grandTotalCents).toBeNull();
    expect(quote.giftWrapPriceAud).toBe(7);
    expect(priceGuideLine(null, 1, true, "Quote / TBC")).toBe("Quote / TBC + $7 AUD");
    expect(priceGuideLine(4900, 1, true)).toBe("$49.00 + $7.00 wrap = $56.00 AUD");
  });
});

describe("designer catalog flags", () => {
  it("publishes only the stock-confirmed sets by default", () => {
    const flags = publishFlagsFromEnv({});
    const keys = designerChoices(flags, byoBlank(100, 80, "char-wood")).map((choice) => choice.key);
    expect(keys).toContain("QE-BB-SET");
    expect(keys).toContain("QE-MDF3-C4");
    expect(keys).toContain("byo");
    expect(keys).not.toContain("QE-WG-6");
    expect(keys).not.toContain("QE-SL-4");
    expect(keys).not.toContain("pet-kit");
  });

  it("keeps a small BYO blank inside the safe area", () => {
    const blank = byoBlank(15, 15, "char-wood");
    const layers = initialLayers(blank);
    expect(placementStatus(blank, layers.text, layers.motif)).toBe("inside");
  });
});

describe("xTool SVG", () => {
  it("uses exact millimetres and a 96 DPI viewBox with outlined paths", () => {
    const board = BLANKS.find((item) => item.sku === "QE-BB-L");
    if (!board) throw new Error("missing board");
    const layers = initialLayers(board);
    const svg = buildXtoolSvg(board, {
      itemSku: board.sku,
      text: "Hi",
      font: { id: "outfit", label: "Clean Modern Sans", family: "Outfit" },
      motif: { id: "hearts", label: "Hearts", threshold: null },
      layout: { text: layers.text, motif: layers.motif },
      safeAreaStatus: "inside",
      customerNote: null,
    });
    expect(svg).toContain('width="180mm"');
    expect(svg).toContain('height="120mm"');
    expect(svg).toContain(
      `viewBox="0 0 ${formatSvgNumber(mmToSvgUnits(180))} ${formatSvgNumber(mmToSvgUnits(120))}"`,
    );
    expect(svg).toContain("<path");
    expect(svg).not.toMatch(/<text[\s>]/);
    expect(mmToSvgUnits(180)).toBeCloseTo((180 * 96) / 25.4, 6);
  });
});

describe("honest review copy", () => {
  it("never asks for stars or offers a discount, and hides Google when unset", () => {
    const messenger = reviewMessengerText({ customerName: "Sarah Murray", orderRef: "QE-1008", googleUrl: null });
    const email = reviewEmail({ customerName: "", orderRef: "QE-1008", googleUrl: null });
    for (const text of [messenger, email.text, email.subject]) {
      expect(text.toLowerCase()).not.toContain("5 star");
      expect(text.toLowerCase()).not.toContain("discount");
      expect(text.toLowerCase()).not.toContain("voucher");
      expect(text).not.toContain("Google:");
      expect(text).not.toContain("Review on Google");
    }
    expect(messenger).toContain("Hi Sarah");
    expect(email.text).toContain("Hi there");
    expect(email.subject).toBe("Thanks for picking up your order QE-1008");
    const withGoogle = reviewMessengerText({
      customerName: "Sarah",
      orderRef: "QE-1008",
      googleUrl: "https://g.page/example",
    });
    expect(withGoogle).toContain("Google: https://g.page/example");
    expect(googleReviewUrl({ GOOGLE_REVIEW_URL: "javascript:alert(1)" })).toBeNull();
    expect(googleReviewUrl({ GOOGLE_REVIEW_URL: "http://example.com" })).toBeNull();
    expect(googleReviewUrl({ GOOGLE_REVIEW_URL: "https://g.page/example" })).toBe("https://g.page/example");
  });
});

describe("public design, exports, and review nudges", () => {
  beforeEach(async () => {
    await resetDbForTests();
    process.env.SQLITE_PATH = ":memory:";
    process.env.ORDERS_API_KEY = "test-key";
    process.env.DASHBOARD_PASSWORD = "test-pass";
    process.env.SESSION_SECRET = "test-session-secret";
    delete process.env.ORDER_COMPLETED_WEBHOOK_URL;
    delete process.env.ORDER_COMPLETED_WEBHOOK_SECRET;
    delete process.env.GOOGLE_REVIEW_URL;
    delete process.env.PUBLISH_WINE_GLASS_SETS;
    delete process.env.PUBLISH_SLATE_SETS;
    delete process.env.PUBLISH_PET_KIT;
    resetRateLimitsForTests();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("ok", { status: 200 })),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function designBody(overrides: Record<string, unknown> = {}) {
    const blank = BLANKS.find((item) => item.sku === "QE-BB-L") ?? BLANKS[0];
    const layers = initialLayers(blank);
    return {
      customerName: "Sarah Murray",
      itemSku: blank.sku,
      text: "The Murrays",
      fontId: "great-vibes",
      motifId: "hearts",
      layout: { text: layers.text, motif: layers.motif },
      quantity: 1,
      previewPng: TINY_PNG,
      ...overrides,
    };
  }

  async function openPublic(body: Record<string, unknown> = {}) {
    const response = await createSession(
      request("/api/design/session", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      }),
    );
    const payload = (await response.json()) as { token: string; key: string; error?: string };
    return { response, payload };
  }

  it("accepts a public design and prices gift wrap, including BYO quotes", async () => {
    const opened = await openPublic({});
    expect(opened.response.status).toBe(201);
    expect(opened.payload.key).toBe("QE-BB-L");

    const wrapped = await submitDesign(
      request(`/api/design/${opened.payload.token}/submit`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(designBody({ quantity: 2, giftWrap: true })),
      }),
      { params: Promise.resolve({ token: opened.payload.token }) },
    );
    expect(wrapped.status).toBe(201);
    const board = (await wrapped.json()) as { order: Order };
    expect(board.order.channel).toBe("website");
    expect(board.order.customerPsid).toBeNull();
    expect(board.order.giftWrap).toBe(true);
    expect(board.order.giftWrapPriceAud).toBe(7);
    expect(board.order.amountDueCents).toBe(12100);

    const byoLink = await openPublic({ item: "byo" });
    expect(byoLink.payload.key).toBe("byo");
    const byoBlankChoice = byoBlank(100, 80, "char-wood");
    const layers = initialLayers(byoBlankChoice);
    const byo = await submitDesign(
      request(`/api/design/${byoLink.payload.token}/submit`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(
          designBody({
            itemSku: null,
            giftWrap: true,
            layout: { text: layers.text, motif: layers.motif },
            byo: {
              description: "Heirloom timber box",
              material: "wood",
              engravableWidthMm: 100,
              engravableHeightMm: 80,
              photoAttached: false,
            },
          }),
        ),
      }),
      { params: Promise.resolve({ token: byoLink.payload.token }) },
    );
    expect(byo.status).toBe(201);
    const byoOrder = (await byo.json()) as { order: Order };
    expect(byoOrder.order.itemSku).toBeNull();
    expect(byoOrder.order.amountDueCents).toBeNull();
    expect(byoOrder.order.priceAud).toBe(0);
    expect(byoOrder.order.designSpecs?.byo?.flag).toBe(
      "Customer-supplied item (BYO) - Quote & drop-off in Mildura",
    );
    expect(byoOrder.order.designSpecs?.byo?.description).toBe("Heirloom timber box");

    const setLink = await openPublic({ item: "board-set", sku: "QE-BB-SET" });
    const setResponse = await submitDesign(
      request(`/api/design/${setLink.payload.token}/submit`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(designBody({ itemSku: "QE-BB-SET", giftWrap: true, quantity: 1 })),
      }),
      { params: Promise.resolve({ token: setLink.payload.token }) },
    );
    expect(setResponse.status).toBe(201);
    const setOrder = (await setResponse.json()) as { order: Order };
    expect(setOrder.order.itemSku).toBe("QE-BB-SET");
    expect(setOrder.order.amountDueCents).toBe(13000);

    const messenger = await createLink(
      request("/api/design-links", {
        ...bearer({ method: "POST" }),
        headers: { "content-type": "application/json", authorization: "Bearer test-key" },
        body: JSON.stringify({
          customerName: "Amelia Brooks",
          customerPsid: "psid-1",
          preselectedItemId: "QE-WG-1",
        }),
      }),
    );
    expect(messenger.status).toBe(201);
  });

  it("requires admin auth for exports and sends a review nudge once", async () => {
    process.env.ORDER_COMPLETED_WEBHOOK_URL = "http://messenger.test/hook";
    const created = await createOrder(
      request("/api/orders", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: "Bearer test-key" },
        body: JSON.stringify({
          customerName: "Sarah Murray",
          customerPsid: "psid-9",
          itemName: "Bamboo Board",
          itemSku: "QE-BB-L",
          quantity: 1,
          priceAud: 49,
          paymentStatus: "pending_payment",
        }),
      }),
    );
    const order = (await created.json()) as Order;

    const deniedSvg = await exportSvg(request(`/api/orders/${order.id}/export/svg`), {
      params: Promise.resolve({ id: order.id }),
    });
    expect(deniedSvg.status).toBe(401);
    const deniedNudge = await reviewNudge(
      request(`/api/orders/${order.id}/review-nudge`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ id: order.id }) },
    );
    expect(deniedNudge.status).toBe(401);

    const tooSoon = await reviewNudge(
      request(`/api/orders/${order.id}/review-nudge`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: "Bearer test-key" },
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ id: order.id }) },
    );
    expect(tooSoon.status).toBe(409);

    vi.mocked(fetch).mockClear();
    const completed = await PATCH(
      request(`/api/orders/${order.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json", authorization: "Bearer test-key" },
        body: JSON.stringify({ status: "completed", scheduleReviewNudge: false }),
      }),
      { params: Promise.resolve({ id: order.id }) },
    );
    expect(completed.status).toBe(200);
    expect(vi.mocked(fetch).mock.calls.some((call) => String(call[1]?.body).includes("order.review_nudge"))).toBe(
      false,
    );

    const first = await reviewNudge(
      request(`/api/orders/${order.id}/review-nudge`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: "Bearer test-key" },
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ id: order.id }) },
    );
    expect(first.status).toBe(200);
    const nudged = (await first.json()) as Order;
    expect(nudged.reviewNudgeSentAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    const nudgeCalls = vi.mocked(fetch).mock.calls.filter((call) => String(call[1]?.body).includes("order.review_nudge"));
    expect(nudgeCalls).toHaveLength(1);
    const nudgeBody = JSON.parse(String(nudgeCalls[0][1]?.body)) as { messengerText: string };
    expect(nudgeBody.messengerText.toLowerCase()).not.toContain("5 star");
    expect(nudgeBody.messengerText.toLowerCase()).not.toContain("discount");

    const again = await reviewNudge(
      request(`/api/orders/${order.id}/review-nudge`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: "Bearer test-key" },
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ id: order.id }) },
    );
    expect(again.status).toBe(200);
    const second = (await again.json()) as Order;
    expect(second.reviewNudgeSentAt).toBe(nudged.reviewNudgeSentAt);
    expect(
      vi.mocked(fetch).mock.calls.filter((call) => String(call[1]?.body).includes("order.review_nudge")),
    ).toHaveLength(1);

    const opened = await openPublic({});
    const designed = await submitDesign(
      request(`/api/design/${opened.payload.token}/submit`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(designBody()),
      }),
      { params: Promise.resolve({ token: opened.payload.token }) },
    );
    const designedOrder = ((await designed.json()) as { order: Order }).order;
    const svgDenied = await exportSvg(request(`/api/orders/${designedOrder.id}/export/svg`), {
      params: Promise.resolve({ id: designedOrder.id }),
    });
    expect(svgDenied.status).toBe(401);
    const svg = await exportSvg(
      request(`/api/orders/${designedOrder.id}/export/svg`, bearer()),
      { params: Promise.resolve({ id: designedOrder.id }) },
    );
    expect(svg.status).toBe(200);
    expect(svg.headers.get("content-type")).toContain("image/svg+xml");
    const markup = await svg.text();
    expect(markup).toContain('width="180mm"');
    expect(markup).not.toMatch(/<text[\s>]/);

    const quiet = await createOrder(
      request("/api/orders", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: "Bearer test-key" },
        body: JSON.stringify({
          customerName: "Walk In",
          itemName: "Coaster",
          quantity: 1,
          priceAud: 15,
          paymentStatus: "pending_payment",
        }),
      }),
    );
    const walkIn = (await quiet.json()) as Order;
    await PATCH(
      request(`/api/orders/${walkIn.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json", authorization: "Bearer test-key" },
        body: JSON.stringify({ status: "completed" }),
      }),
      { params: Promise.resolve({ id: walkIn.id }) },
    );
    const noChannel = await reviewNudge(
      request(`/api/orders/${walkIn.id}/review-nudge`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: "Bearer test-key" },
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ id: walkIn.id }) },
    );
    expect(noChannel.status).toBe(409);
  });

  it("rejects unpublished sets, does not write on catalog read, and rate-limits sessions", async () => {
    const db = await getDb();
    const before = await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM design_links");
    const catalog = await readCatalog();
    expect(catalog.status).toBe(200);
    const after = await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM design_links");
    expect(Number(after?.n)).toBe(Number(before?.n));
    const page = readFileSync("src/components/designer/public-design.tsx", "utf8");
    expect(page).not.toContain("/api/design/session");
    expect(page).toContain("/api/design/catalog");

    for (const sku of ["QE-WG-6", "QE-SL-4"]) {
      const blocked = await openPublic({ sku });
      expect(blocked.response.status).toBe(400);
    }
    const pet = await openPublic({ bundle: "pet-kit" });
    expect(pet.response.status).toBe(400);

    const opened = await openPublic({});
    const submitted = await submitDesign(
      request(`/api/design/${opened.payload.token}/submit`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(designBody({ itemSku: "QE-WG-6" })),
      }),
      { params: Promise.resolve({ token: opened.payload.token }) },
    );
    expect(submitted.status).toBe(400);

    resetRateLimitsForTests();
    let last = 0;
    for (let index = 0; index < 9; index += 1) {
      const response = await openPublic({});
      last = response.response.status;
    }
    expect(last).toBe(429);
  });

  it("stores a public customer email, includes gift wrap in the emails, and can nudge", async () => {
    const response = await publicSubmit(
      request("/api/design/submit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(
          designBody({
            giftWrap: true,
            customerEmail: "Sarah@Example.com",
          }),
        ),
      }),
    );
    expect(response.status).toBe(201);
    const created = (await response.json()) as { order: Order };
    expect(created.order.customerEmail).toBe("sarah@example.com");
    expect(created.order.channel).toBe("website");
    expect(created.order.amountDueCents).toBe(6400);
    expect(created.order.priceAud).not.toBe(0);
    const confirmation = renderOrderConfirmation(created.order);
    expect(confirmation.text).toContain("Gift-ready wrap: +$7.00 AUD");
    expect(confirmation.text).toContain("$64.00 AUD");
    expect(confirmation.text).toContain("Coverage (Medium)");
    expect(confirmation.html).toContain("Gift-ready wrap");
    expect(confirmation.text).not.toContain("$0.00");

    const byo = await publicSubmit(
      request("/api/design/submit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(
          designBody({
            itemSku: null,
            giftWrap: true,
            customerEmail: "byo@example.com",
            byo: {
              description: "Heirloom timber box",
              material: "wood",
              engravableWidthMm: 100,
              engravableHeightMm: 80,
              photoAttached: false,
            },
          }),
        ),
      }),
    );
    const byoOrder = ((await byo.json()) as { order: Order }).order;
    expect(byo.status).toBe(201);
    expect(byoOrder.amountDueCents).toBeNull();
    const byoMail = renderOrderConfirmation(byoOrder);
    expect(byoMail.text).toContain("Quote + $7 AUD");
    expect(byoMail.text).not.toContain("$0.00");
    expect(byoMail.html).not.toContain("$0.00");

    const completed = await PATCH(
      request(`/api/orders/${created.order.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json", authorization: "Bearer test-key" },
        body: JSON.stringify({ payIdStatus: "paid", status: "completed", scheduleReviewNudge: false }),
      }),
      { params: Promise.resolve({ id: created.order.id }) },
    );
    expect(completed.status).toBe(200);
    const paid = (await completed.json()) as Order;
    const receipt = renderPaidInvoice(paid);
    expect(receipt.html).toContain("Gift-ready wrap");
    expect(receipt.html).toContain("+$7.00 AUD");
    expect(receipt.text).toContain("Total Paid (AUD): $64.00");
    expect(receipt.text).not.toContain("Unit price: $0.00");

    const nudge = await reviewNudge(
      request(`/api/orders/${created.order.id}/review-nudge`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: "Bearer test-key" },
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ id: created.order.id }) },
    );
    expect(nudge.status).toBe(200);

    const tooMany = await submitDesign(
      request("/api/design/not-used/submit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(designBody({ quantity: 25 })),
      }),
      { params: Promise.resolve({ token: "not-used" }) },
    );
    expect(tooMany.status).toBe(400);
  });

  it("rejects unpublished blanks and phase 2 sets on every tray line", async () => {
    const flagsOn = { wine: true, tumbler: true, slate: true, pet: true };
    expect(isChoicePublished("QE-WG-1", { ...flagsOn, wine: false })).toBe(false);
    expect(isChoicePublished("QE-TUM-12", { ...flagsOn, tumbler: false })).toBe(false);
    expect(isChoicePublished("QE-SL-4", flagsOn)).toBe(false);
    expect(isChoicePublished("QE-KEY-50", flagsOn)).toBe(false);
    expect(isChoicePublished("pet-kit", flagsOn)).toBe(false);
    expect(designerChoices(flagsOn, byoBlank(100, 80, "char-wood")).map((choice) => choice.key)).not.toContain("QE-SL-4");

    const wine = await publicSubmit(
      request("/api/design/submit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(
          designBody({
            items: [designBody(), designBody({ itemSku: "QE-WG-1" })],
          }),
        ),
      }),
    );
    expect(wine.status).toBe(400);

    process.env.PUBLISH_SLATE_SETS = "true";
    process.env.PUBLISH_PET_KIT = "true";
    const slate = await publicSubmit(
      request("/api/design/submit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(designBody({ items: [designBody(), designBody({ itemSku: "QE-SL-4" })] })),
      }),
    );
    expect(slate.status).toBe(400);
    const pet = await publicSubmit(
      request("/api/design/submit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(designBody({ items: [designBody(), designBody({ bundleId: "pet-kit", itemSku: null })] })),
      }),
    );
    expect(pet.status).toBe(400);
  });

  it("prices a wrapped BYO line beside a priced board", async () => {
    const blank = byoBlank(100, 80, "char-wood");
    const layers = initialLayers(blank);
    const response = await publicSubmit(
      request("/api/design/submit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(
          designBody({
            items: [
              designBody({ giftWrap: false, motifId: null, layout: { text: initialLayers(BLANKS.find((item) => item.sku === "QE-BB-L") ?? BLANKS[0]).text, motif: null }, text: "Board" }),
              designBody({
                itemSku: null,
                giftWrap: true,
                text: "Bring",
                motifId: null,
                layout: { text: layers.text, motif: null },
                byo: {
                  description: "Wallet",
                  material: "leather",
                  engravableWidthMm: 100,
                  engravableHeightMm: 80,
                  photoAttached: true,
                },
              }),
            ],
          }),
        ),
      }),
    );
    expect(response.status).toBe(201);
    const order = ((await response.json()) as { order: Order }).order;
    expect(order.designSpecs?.pricing?.uploadCents ?? 0).toBe(0);
    expect(order.amountDueCents).toBe((order.orderItems?.[0].lineCents ?? 0) + 700);
    expect(order.priceDisplay).toContain("+ Quote");
    expect(order.priceDisplay).not.toBe("$49.00 AUD");
    expect(order.orderItems?.[1].giftWrap).toBe(true);
    expect(order.orderItems?.[1].wrapCents).toBe(700);
  });

  it("persists a multi-item order with separate engravings and one upload fee", async () => {
    const coaster = BLANKS.find((item) => item.sku === "QE-MDF3-C1");
    if (!coaster) throw new Error("missing coaster");
    const layers = initialLayers(coaster);
    const response = await publicSubmit(
      request("/api/design/submit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(
          designBody({
            items: [
              designBody({
                giftWrap: true,
                uploadFingerprint: "spoofed",
                motifId: "custom",
                engravingArtwork: artwork("shared-logo"),
              }),
              designBody({
                itemSku: "QE-MDF3-C1",
                giftWrap: false,
                uploadFingerprint: "different-spoof",
                motifId: "custom",
                engravingArtwork: artwork("shared-logo"),
                layout: { text: layers.text, motif: layers.motif },
              }),
            ],
          }),
        ),
      }),
    );
    expect(response.status).toBe(201);
    const order = ((await response.json()) as { order: Order }).order;
    expect(order.orderItems).toHaveLength(2);
    expect(order.itemName).toBe("2 engraved items");
    expect(order.designSpecs?.pricing?.uploadCents).toBe(1200);
    expect(order.orderItems?.[0].giftWrap).toBe(true);
    expect(order.orderItems?.[1].giftWrap).toBe(false);
    expect(order.orderItems?.[0].sku).not.toBe(order.orderItems?.[1].sku);
    expect(hashEngravingArtwork(artwork("shared-logo"))).not.toBe("spoofed");

    const split = await publicSubmit(
      request("/api/design/submit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(
          designBody({
            items: [
              designBody({ motifId: "custom", uploadFingerprint: "same-name", engravingArtwork: artwork("logo-one") }),
              designBody({
                itemSku: "QE-MDF3-C1",
                motifId: "custom",
                uploadFingerprint: "same-name",
                engravingArtwork: artwork("logo-two"),
                layout: { text: layers.text, motif: layers.motif },
              }),
            ],
          }),
        ),
      }),
    );
    expect(split.status).toBe(201);
    const splitOrder = ((await split.json()) as { order: Order }).order;
    expect(splitOrder.designSpecs?.pricing?.uploadCents).toBe(2400);

    const confirmation = renderOrderConfirmation(order);
    const receipt = renderPaidInvoice(order);
    for (const html of [confirmation.html, receipt.html]) {
      expect(html).toContain("QE-BB-L");
      expect(html).toContain("QE-MDF3-C1");
      expect(html).toContain("Gift wrap");
      expect(html).toContain("Custom artwork");
    }
    expect(confirmation.text).toContain("QE-MDF3-C1");
    expect(receipt.text).toContain("QE-MDF3-C1");

    const badLine = await exportSvg(
      request(`/api/orders/${order.id}/export/svg?line=nope`, bearer()),
      { params: Promise.resolve({ id: order.id }) },
    );
    expect(badLine.status).toBe(400);
    const missingLine = await exportSvg(
      request(`/api/orders/${order.id}/export/svg?line=2`, bearer()),
      { params: Promise.resolve({ id: order.id }) },
    );
    expect(missingLine.status).toBe(404);
    const pngBad = await exportPng(
      request(`/api/orders/${order.id}/export/png?line=-1`, bearer()),
      { params: Promise.resolve({ id: order.id }) },
    );
    expect(pngBad.status).toBe(400);
    const pngMissing = await exportPng(
      request(`/api/orders/${order.id}/export/png?line=9`, bearer()),
      { params: Promise.resolve({ id: order.id }) },
    );
    expect(pngMissing.status).toBe(404);
    const second = await exportSvg(
      request(`/api/orders/${order.id}/export/svg?line=1`, bearer()),
      { params: Promise.resolve({ id: order.id }) },
    );
    expect(second.status).toBe(200);
    expect(second.headers.get("content-disposition")).toContain("line-2");

    expect(parseLineQuery("1.5", orderLineCount(order))).toMatchObject({ ok: false, status: 400 });
    expect(parseLineQuery("4", orderLineCount(order))).toMatchObject({ ok: false, status: 404 });
    const slip = orderForLine(order, 1);
    expect(slip?.itemSku).toBe("QE-MDF3-C1");
    expect(slip?.giftWrap).toBe(false);
    expect(slip?.designSpecs?.itemSku).toBe("QE-MDF3-C1");
    expect(orderForLine(order, 9)).toBeNull();
  });

  it("keeps the live preview dock sticky on a phone-width layout", () => {
    const source = readFileSync("src/components/designer/design-studio.tsx", "utf8");
    expect(source).toContain("sticky top-0 z-20");
    expect(source).not.toContain("lg:sticky");
  });
});
