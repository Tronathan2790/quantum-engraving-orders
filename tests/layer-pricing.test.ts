import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GET as readCatalog } from "@/app/api/design/catalog/route";
import { POST as publicSubmit } from "@/app/api/design/submit/route";
import { GET as exportSvg } from "@/app/api/orders/[id]/export/svg/route";
import { BLANKS, blankBySku } from "@/lib/catalog";
import { resetDbForTests } from "@/lib/db";
import { initialLayers, type LayerBox } from "@/lib/design-geometry";
import { designFingerprint, layerLimitError, normalizeDesignSpecs } from "@/lib/design-layers";
import { resetRateLimitsForTests } from "@/lib/rate-limit";
import { priceOrder, unionArtworkAreaMm2 } from "@/lib/pricing-rules";
import type { DesignSpecs } from "@/lib/types";
import { buildXtoolSvg } from "@/lib/xtool-svg";

const TINY_PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

function box(cx: number, cy: number, width: number, height: number): LayerBox {
  return { cxMm: cx, cyMm: cy, widthMm: width, heightMm: height, rotationDeg: 0 };
}

function dollars(cents: number): number {
  return cents / 100;
}

describe("layer pricing", () => {
  it("prices the finance examples from layers, not from a client total", () => {
    const round = priceOrder([
      { unitCents: 2900, sku: "QE-BB-R", quantity: 1, areaMm2: 1000, giftWrap: false, textCount: 1, motifCount: 1 },
    ]);
    expect(dollars(round.rangedCents)).toBe(29);

    const medium = priceOrder([
      { unitCents: 3900, sku: "QE-BB-M", quantity: 1, areaMm2: 9000, giftWrap: false, textCount: 2, motifCount: 2 },
    ]);
    expect(dollars(medium.rangedCents)).toBe(56);
    expect(medium.textFeeCents).toBe(400);
    expect(medium.motifFeeCents).toBe(500);

    const large = priceOrder([
      {
        unitCents: 4900,
        sku: "QE-BB-L",
        quantity: 1,
        areaMm2: 50000,
        giftWrap: true,
        textCount: 4,
        motifCount: 3,
        uploadFingerprint: "logo-a",
      },
    ]);
    expect(large.lines[0].coverage.label).toBe("XL");
    expect(dollars(large.rangedCents)).toBe(118);

    const set = priceOrder([
      { unitCents: 2900, sku: "QE-MDF3-C4", quantity: 1, areaMm2: 4000, giftWrap: false, textCount: 3, motifCount: 2 },
    ]);
    expect(set.lines[0].pieces).toBe(4);
    expect(set.lines[0].coverageCents).toBe(0);
    expect(dollars(set.rangedCents)).toBe(42);
  });

  it("charges a duplicate upload once and does not spend the free motif on it", () => {
    const shared = priceOrder([
      { unitCents: 4900, sku: "QE-BB-L", quantity: 1, areaMm2: 1000, giftWrap: false, textCount: 1, motifCount: 0, uploadFingerprint: "logo-a", designKey: "design-a" },
      { unitCents: 1500, sku: "QE-MDF3-C1", quantity: 1, areaMm2: 1000, giftWrap: false, textCount: 1, motifCount: 1, uploadFingerprint: "logo-a", designKey: "design-b" },
    ]);
    expect(shared.uploadCents).toBe(1200);
    expect(shared.motifFeeCents).toBe(0);
    expect(shared.rangedCents).toBe(4900 + 1500 + 1200);
  });

  it("charges extra text once when two lines share a design, and coverage stays per piece", () => {
    const shared = priceOrder([
      { unitCents: 2900, sku: "QE-BB-R", quantity: 1, areaMm2: 1000, giftWrap: false, textCount: 2, motifCount: 1, designKey: "same" },
      { unitCents: 2900, sku: "QE-BB-R", quantity: 1, areaMm2: 1000, giftWrap: false, textCount: 2, motifCount: 1, designKey: "same" },
    ]);
    expect(shared.textFeeCents).toBe(400);
    expect(dollars(shared.rangedCents)).toBe(29 + 29 + 4);

    const different = priceOrder([
      { unitCents: 2900, sku: "QE-MDF3-C4", quantity: 1, areaMm2: 1000, giftWrap: false, textCount: 2, motifCount: 1, designKey: "one" },
      { unitCents: 2900, sku: "QE-MDF3-C4", quantity: 1, areaMm2: 1000, giftWrap: false, textCount: 2, motifCount: 1, designKey: "two" },
    ]);
    expect(different.textFeeCents).toBe(800);
    expect(different.lines[0].coverageCents).toBe(0);
    expect(different.lines[0].pieces).toBe(4);
  });

  it("uses the combined bounding box for the coverage tier", () => {
    const tight = unionArtworkAreaMm2([box(10, 10, 20, 20), box(40, 10, 20, 20)]);
    expect(tight).toBeLessThanOrEqual(8000);
    const spread = unionArtworkAreaMm2([box(20, 20, 10, 10), box(120, 120, 10, 10)]);
    expect(spread).toBeGreaterThan(8000);
    expect(spread).toBeLessThanOrEqual(20000);
    const priced = priceOrder([
      { unitCents: 2900, sku: "QE-BB-R", quantity: 1, areaMm2: spread, giftWrap: false, textCount: 1, motifCount: 1 },
    ]);
    expect(priced.lines[0].coverage.label).toBe("Medium");
    expect(dollars(priced.rangedCents)).toBe(37);
  });

  it("rejects a 5th text or a 4th motif", () => {
    expect(layerLimitError(5, 1)).toBe("A piece can have at most 4 text layers.");
    expect(layerLimitError(4, 4)).toBe("A piece can have at most 3 motifs.");
    expect(layerLimitError(4, 3)).toBeNull();
    expect(layerLimitError(0, 0)).toBeNull();
  });

  it("loads an old single-layer order into the same export", () => {
    const board = blankBySku("QE-BB-L");
    if (!board) throw new Error("missing board");
    const layers = initialLayers(board);
    const legacy = {
      itemSku: "QE-BB-L",
      text: "Hi",
      font: { id: "outfit", label: "Clean Modern Sans", family: "Outfit" },
      motif: { id: "hearts", label: "Hearts", threshold: null },
      layout: { text: layers.text, motif: layers.motif },
      safeAreaStatus: "inside" as const,
      customerNote: null,
    } satisfies DesignSpecs;
    const normalized = normalizeDesignSpecs(legacy);
    expect(normalized.texts).toHaveLength(1);
    expect(normalized.motifs).toHaveLength(1);
    expect(normalized.uploads).toHaveLength(0);
    expect(normalized.text).toBe("Hi");
    const svg = buildXtoolSvg(board, legacy);
    const explicit = buildXtoolSvg(board, normalized);
    expect(svg).toBe(explicit);
    expect(svg.match(/<g /g)?.length).toBe(3);
    expect(svg).not.toContain("<image");

    const oldPrice = priceOrder([{ unitCents: 4900, sku: "QE-BB-L", quantity: 1, areaMm2: 1000, giftWrap: false }]);
    const same = priceOrder([
      { unitCents: 4900, sku: "QE-BB-L", quantity: 1, areaMm2: 1000, giftWrap: false, textCount: 1, motifCount: 1 },
    ]);
    expect(same.rangedCents).toBe(oldPrice.rangedCents);
  });
});

describe("layer limits on submit", () => {
  beforeEach(async () => {
    await resetDbForTests();
    process.env.SQLITE_PATH = ":memory:";
    process.env.ORDERS_API_KEY = "test-key";
    delete process.env.ORDER_COMPLETED_WEBHOOK_URL;
    resetRateLimitsForTests();
    vi.stubGlobal("fetch", vi.fn(async () => new Response("ok", { status: 200 })));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function body(overrides: Record<string, unknown> = {}) {
    const blank = BLANKS.find((item) => item.sku === "QE-BB-R") ?? BLANKS[0];
    const layers = initialLayers(blank);
    return {
      customerName: "Sarah Murray",
      itemSku: "QE-BB-R",
      text: "One",
      fontId: "great-vibes",
      motifId: "hearts",
      layout: { text: layers.text, motif: layers.motif },
      quantity: 1,
      previewPng: TINY_PNG,
      ...overrides,
    };
  }

  it("returns 400 for a 5th text or a 4th motif and prices a real multi-layer submit", async () => {
    const catalog = await readCatalog();
    const published = (await catalog.json()) as { layers: { maxTextPerPiece: number; maxMotifsPerPiece: number } };
    expect(published.layers.maxTextPerPiece).toBe(4);
    expect(published.layers.maxMotifsPerPiece).toBe(3);

    const blank = BLANKS.find((item) => item.sku === "QE-BB-L");
    if (!blank) throw new Error("missing board");
    const placed = initialLayers(blank);
    const texts = ["One", "Two", "Three", "Four", "Five"].map((text) => ({
      text,
      fontId: "great-vibes",
      layout: placed.text,
    }));
    const tooManyTexts = await publicSubmit(
      new Request("http://localhost/api/design/submit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body({ itemSku: "QE-BB-L", texts, motifId: null, layout: { text: null, motif: null } })),
      }),
    );
    expect(tooManyTexts.status).toBe(400);
    const textError = (await tooManyTexts.json()) as { error: string };
    expect(textError.error).toBe("A piece can have at most 4 text layers.");

    const motifs = ["hearts", "paw", "camping", "fishing"].map((motifId) => ({ motifId, layout: placed.motif }));
    const tooManyMotifs = await publicSubmit(
      new Request("http://localhost/api/design/submit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body({ itemSku: "QE-BB-L", motifs, text: "One" })),
      }),
    );
    expect(tooManyMotifs.status).toBe(400);
    const motifError = (await tooManyMotifs.json()) as { error: string };
    expect(motifError.error).toBe("A piece can have at most 3 motifs.");

    const priced = await publicSubmit(
      new Request("http://localhost/api/design/submit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(
          body({
            itemSku: "QE-BB-M",
            texts: [
              { text: "One", fontId: "great-vibes", layout: placed.text },
              { text: "   ", fontId: "great-vibes", layout: placed.text },
              { text: "Two", fontId: "outfit", layout: { ...placed.text, cyMm: placed.text.cyMm + 20 } },
            ],
            motifs: [
              { motifId: "hearts", layout: placed.motif },
              { motifId: "paw", layout: { ...placed.motif, cxMm: placed.motif.cxMm + 30 } },
            ],
            motifId: null,
            layout: { text: null, motif: null },
          }),
        ),
      }),
    );
    expect(priced.status).toBe(201);
    const created = (await priced.json()) as {
      order: { id: string; amountDueCents: number; designSpecs: DesignSpecs };
    };
    expect(created.order.designSpecs.texts).toHaveLength(2);
    expect(created.order.designSpecs.motifs).toHaveLength(2);
    const coverage = created.order.designSpecs.pricing?.coverageCents ?? 0;
    expect(created.order.amountDueCents).toBe(3900 + 400 + 500 + coverage);

    const svgResponse = await exportSvg(
      new Request(`http://localhost/api/orders/${created.order.id}/export/svg`, {
        headers: { authorization: "Bearer test-key" },
      }),
      { params: Promise.resolve({ id: created.order.id }) },
    );
    expect(svgResponse.status).toBe(200);
    const svg = await svgResponse.text();
    expect(svg.match(/<g /g)?.length).toBe(5);
    expect(svg).not.toContain("<image");
    expect(designFingerprint(normalizeDesignSpecs(created.order.designSpecs))).toContain("One");
  });
});
