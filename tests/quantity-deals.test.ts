import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { POST as publicSubmit } from "@/app/api/design/submit/route";
import { POST as createSession } from "@/app/api/design/session/route";
import { BLANKS } from "@/lib/catalog";
import { resetDbForTests } from "@/lib/db";
import { initialLayers } from "@/lib/design-geometry";
import { designFeeKey } from "@/lib/design-layers";
import {
  DEAL_EXTRAS_NOTE,
  DEAL_HINT,
  RETIRED_SET_MESSAGE,
  TRAY_DEAL_NOTE,
  dealPriceBreaks,
  dealPriceBreaksNote,
  dealReviewNote,
  lineDealNote,
  retiredOfferNotice,
} from "@/lib/deal-copy";
import { renderOrderConfirmation, renderPaidInvoice } from "@/lib/email-render";
import {
  byoBlank,
  CATALOG_SETS,
  designerChoices,
  publishFlagsFromEnv,
  resolvePublicSelection,
  singleItemSelection,
} from "@/lib/offers";
import { pricingConfig } from "@/lib/pricing-config";
import { priceOrder } from "@/lib/pricing-rules";
import { applyQuantityDeals, ladderTotalCents, quantityDeals, quantityLadders } from "@/lib/quantity-deals";
import { resetRateLimitsForTests } from "@/lib/rate-limit";
import type { Order } from "@/lib/types";

const ON = { ...pricingConfig({} as NodeJS.ProcessEnv), bundleDeals: true };
const OFF = pricingConfig({} as NodeJS.ProcessEnv);
const UNIT: Record<string, number> = {
  "QE-WG-1": 1900,
  "QE-MDF3-C1": 1500,
  "QE-BB-L": 4900,
  "QE-BB-M": 3900,
  "QE-BB-R": 2900,
  "QE-SL-1": 1900,
};

function design(text: string) {
  return { texts: [{ text, font: { id: "great-vibes" } }], motifs: [], uploads: [] };
}

function line(sku: string, quantity: number, text = "The Murrays", extra: Record<string, unknown> = {}) {
  return {
    unitCents: UNIT[sku],
    sku,
    quantity,
    areaMm2: 1000,
    giftWrap: false,
    textCount: 1,
    motifCount: 0,
    designKey: designFeeKey(sku, design(text)),
    ...extra,
  };
}

function total(lines: ReturnType<typeof line>[], config = ON) {
  return priceOrder(lines, config).rangedCents;
}

describe("automatic bundle deals", () => {
  it("prices same-type quantities with the approved set prices only", () => {
    expect(total([line("QE-WG-1", 1)])).toBe(1900);
    expect(total([line("QE-WG-1", 2)])).toBe(2900);
    expect(total([line("QE-WG-1", 3)])).toBe(4800);
    expect(total([line("QE-WG-1", 4)])).toBe(4900);
    expect(total([line("QE-WG-1", 5)])).toBe(6800);
    expect(total([line("QE-WG-1", 6)])).toBe(6900);
    expect(total([line("QE-WG-1", 8)])).toBe(9800);
    expect(total([line("QE-MDF3-C1", 4)])).toBe(2900);
    expect(total([line("QE-MDF3-C1", 3)])).toBe(2450);
  });

  // QE Finance's recommended coaster ladder, pending Jason's approval: $15, $20, $24.50,
  // then $7.25 each from 4 to 24.
  const COASTER_LADDER = Array.from({ length: 24 }, (_, index) => {
    const qty = index + 1;
    return qty === 1 ? 1500 : qty === 2 ? 2000 : qty === 3 ? 2450 : 725 * qty;
  });

  it("prices every coaster quantity 1-24 on QE Finance's same-design ladder (draft, pending approval)", () => {
    expect(quantityLadders().find((ladder) => ladder.sku === "QE-MDF3-C1")?.totalsCents).toEqual(COASTER_LADDER);
    expect(quantityLadders()[0].status).toMatch(/pending Jason's approval/);
    for (let qty = 1; qty <= 24; qty += 1) expect(total([line("QE-MDF3-C1", qty)])).toBe(COASTER_LADDER[qty - 1]);
    expect(total([line("QE-MDF3-C1", 4)])).toBe(2900);
    expect(total([line("QE-MDF3-C1", 10)])).toBe(7250);
    expect(total([line("QE-MDF3-C1", 11)])).toBe(7975);
    expect(total([line("QE-MDF3-C1", 24)])).toBe(17400);
  });

  it("never lets a coaster total fall as quantity rises, and stays below singles", () => {
    let previous = 0;
    // Up to 48: a cart can hold several lines of the same design.
    for (let qty = 1; qty <= 48; qty += 1) {
      const lines = qty <= 24 ? [line("QE-MDF3-C1", qty)] : [line("QE-MDF3-C1", 24), line("QE-MDF3-C1", qty - 24)];
      const cents = total(lines);
      expect(cents).toBeGreaterThan(previous);
      if (qty > 1) expect(cents).toBeLessThan(1500 * qty);
      previous = cents;
    }
    expect(total([line("QE-MDF3-C1", 24), line("QE-MDF3-C1", 24)])).toBe(725 * 48);
  });

  it("charges the same however the same-design coasters are split across lines", () => {
    for (let qty = 2; qty <= 24; qty += 1) {
      for (let first = 1; first < qty; first += 1) {
        expect(total([line("QE-MDF3-C1", first), line("QE-MDF3-C1", qty - first)])).toBe(COASTER_LADDER[qty - 1]);
      }
    }
  });

  it("keeps coverage, extra layers and gift wrap outside the coaster discount at every quantity", () => {
    for (let qty = 1; qty <= 24; qty += 1) {
      const lines = [line("QE-MDF3-C1", qty, "x", { areaMm2: 15_000, giftWrap: true, textCount: 2, motifCount: 2 })];
      const off = priceOrder(lines, OFF);
      const on = priceOrder(lines, ON);
      expect(on.rangedCents).toBe(off.rangedCents - (1500 * qty - COASTER_LADDER[qty - 1]));
      expect(on.lines[0].coverageCents).toBe(off.lines[0].coverageCents);
      expect(on.wrapCents).toBe(off.wrapCents);
      expect(on.textFeeCents).toBe(off.textFeeCents);
      expect(on.motifFeeCents).toBe(off.motifFeeCents);
    }
  });

  it("never stacks the coaster ladder with the old 4-pack", () => {
    for (let qty = 2; qty <= 24; qty += 1) {
      const result = applyQuantityDeals([{ sku: "QE-MDF3-C1", quantity: qty, unitCents: 1500, quote: false, designKey: "a" }]);
      expect(result.applied.map((deal) => deal.setSku)).toEqual(["ladder:QE-MDF3-C1"]);
      expect(result.applied[0].times).toBe(1);
      expect(result.totalCents).toBe(qty * 1500 - COASTER_LADDER[qty - 1]);
    }
    // Different designs never pool: each line is priced on its own quantity.
    expect(total([line("QE-MDF3-C1", 2, "Ann"), line("QE-MDF3-C1", 2, "Bob")])).toBe(2 * COASTER_LADDER[1]);
    expect(quantityDeals().map((deal) => deal.setSku)).not.toContain("QE-MDF3-C4");
    // A ladder written for another single price gives no deal at all.
    const [coasters] = quantityLadders();
    const moved = applyQuantityDeals(
      [{ sku: "QE-MDF3-C1", quantity: 4, unitCents: 1600, quote: false, designKey: "a" }],
      quantityDeals(),
      [coasters],
    );
    expect(moved.totalCents).toBe(0);
    expect(ladderTotalCents(coasters, 0)).toBe(0);
  });

  it("counts the same item across separate lines when the design matches", () => {
    expect(total([line("QE-WG-1", 1), line("QE-WG-1", 1)])).toBe(2900);
    expect(total([line("QE-MDF3-C1", 2), line("QE-MDF3-C1", 2)])).toBe(2900);
  });

  it("gives no deal when the designs differ", () => {
    expect(total([line("QE-WG-1", 1, "Ann"), line("QE-WG-1", 1, "Bob")])).toBe(3800);
    expect(
      total([line("QE-BB-L", 1, "Ann"), line("QE-BB-M", 1, "Bob"), line("QE-BB-R", 1, "Cy")]),
    ).toBe(4900 + 3900 + 2900);
  });

  it("never applies the mixed 3-board family set, even with a mixed deal list", () => {
    expect(total([line("QE-BB-L", 1), line("QE-BB-M", 1), line("QE-BB-R", 1)])).toBe(4900 + 3900 + 2900);
    expect(total([line("QE-BB-L", 3)])).toBe(3 * 4900);
    expect(quantityDeals().map((deal) => deal.setSku)).not.toContain("QE-BB-SET");
    const mixed = { setSku: "QE-BB-SET", title: "x", priceCents: 9900, items: [{ sku: "QE-BB-L", qty: 1 }, { sku: "QE-BB-M", qty: 1 }] };
    const result = applyQuantityDeals(
      [
        { sku: "QE-BB-L", quantity: 1, unitCents: 4900, quote: false, designKey: "a" },
        { sku: "QE-BB-M", quantity: 1, unitCents: 3900, quote: false, designKey: "a" },
      ],
      [mixed],
    );
    expect(result.totalCents).toBe(0);
  });

  it("never auto-discounts slate, quotes or BYO", () => {
    expect(total([line("QE-SL-1", 4)])).toBe(7600);
    const quote = priceOrder([line("QE-WG-1", 2, "x", { areaMm2: 500_000 })], ON);
    expect(quote.dealCents).toBe(0);
    const byo = priceOrder([line("QE-WG-1", 2, "x", { unitCents: null, sku: "BYO" })], ON);
    expect(byo.dealCents).toBe(0);
  });

  it("is off unless PUBLISH_BUNDLE_DEALS is on", () => {
    expect(OFF.bundleDeals).toBe(false);
    expect(pricingConfig({ PUBLISH_BUNDLE_DEALS: "true" } as unknown as NodeJS.ProcessEnv).bundleDeals).toBe(true);
    expect(total([line("QE-WG-1", 4)], OFF)).toBe(7600);
    expect(total([line("QE-MDF3-C1", 4)], OFF)).toBe(6000);
  });

  it("only lowers the item price: coverage, extra layers and gift wrap stay the same", () => {
    const withAddOns = [line("QE-MDF3-C1", 4, "x", { areaMm2: 15_000, giftWrap: true, textCount: 2 })];
    const off = priceOrder(withAddOns, OFF);
    const on = priceOrder(withAddOns, ON);
    expect(on.rangedCents).toBe(off.rangedCents - (6000 - 2900));
    expect(on.lines[0].coverageCents).toBe(off.lines[0].coverageCents);
    expect(on.wrapCents).toBe(off.wrapCents);
    expect(on.textFeeCents).toBe(off.textFeeCents);
  });

  it("splits the saving across lines in whole cents with an exact sum", () => {
    const priced = priceOrder([line("QE-WG-1", 1), line("QE-WG-1", 2), line("QE-WG-1", 3)], ON);
    expect(priced.dealCents).toBe(6 * 1900 - 6900);
    expect(priced.lines.reduce((sum, item) => sum + item.dealCents, 0)).toBe(priced.dealCents);
    expect(priced.lines.every((item) => Number.isInteger(item.dealCents))).toBe(true);
    expect(priced.lines[0].dealLabel).toBe("Wine Glass, same-design price for 6");
  });

  it("uses only set prices from sets.json and skips sets marked autoDeal false", () => {
    const deals = quantityDeals();
    for (const deal of deals) {
      const set = CATALOG_SETS.find((item) => item.sku === deal.setSku);
      expect(set).toBeDefined();
      expect(deal.priceCents).toBe(Math.round((set?.priceAud ?? 0) * 100));
    }
    // Coasters use their price ladder instead of the 4-pack.
    expect(deals.map((deal) => deal.setSku).sort()).toEqual(["QE-WG-2", "QE-WG-4", "QE-WG-6"]);
    expect(deals.every((deal) => deal.items.length === 1)).toBe(true);
    expect(applyQuantityDeals([], deals).totalCents).toBe(0);
  });

  it("keeps the coaster ladder when no pack deals are passed (QA code note on 1a69115)", () => {
    const four = [{ sku: "QE-MDF3-C1", quantity: 4, unitCents: 1500, quote: false, designKey: "a" }];
    expect(applyQuantityDeals(four, []).totalCents).toBe(6000 - 2900);
    expect(applyQuantityDeals(four, [], []).totalCents).toBe(0);
    expect(priceOrder([line("QE-MDF3-C1", 4)], OFF).dealCents).toBe(0);
    expect(priceOrder([line("QE-MDF3-C1", 4)], ON).dealCents).toBe(6000 - 2900);
  });
});

describe("single-item selection", () => {
  it("keeps the current picker, sets and bundles while the deal switch is off", () => {
    const keys = designerChoices(publishFlagsFromEnv({ PUBLISH_WINE_GLASS: "true" }), byoBlank(100, 80, "char-wood")).map(
      (choice) => choice.key,
    );
    expect(keys).toContain("QE-BB-SET");
    expect(keys).toContain("QE-MDF3-C4");
    expect(keys).toContain("host-gift");
    expect(resolvePublicSelection({ sku: "QE-MDF3-C4", qty: 1 })).toEqual({ key: "QE-MDF3-C4", quantity: 1 });
    expect(resolvePublicSelection({ bundle: "host-gift" }).key).toBe("host-gift");
  });

  it("lists no sets or bundles in the picker when the deal switch is on", () => {
    const keys = designerChoices(
      publishFlagsFromEnv({ PUBLISH_WINE_GLASS: "true", PUBLISH_BUNDLE_DEALS: "true" }),
      byoBlank(100, 80, "char-wood"),
    ).map((choice) => choice.key);
    for (const set of CATALOG_SETS) expect(keys).not.toContain(set.sku);
    expect(keys).not.toContain("host-gift");
    expect(keys).not.toContain("pet-kit");
    expect(keys).toContain("QE-WG-1");
  });

  it("maps old set and bundle links to the single item and its piece count", () => {
    expect(singleItemSelection("QE-WG-4", 1)).toEqual({ key: "QE-WG-1", quantity: 4 });
    expect(singleItemSelection("QE-MDF3-C4", 2)).toEqual({ key: "QE-MDF3-C1", quantity: 8 });
    expect(singleItemSelection("QE-BB-SET", 1)).toEqual({ key: "QE-BB-L", quantity: 1 });
    expect(singleItemSelection("host-gift", 1)).toEqual({ key: "QE-MDF3-C1", quantity: 4 });
    expect(singleItemSelection("QE-WG-6", 5).quantity).toBe(24);
    expect(resolvePublicSelection({ sku: "QE-WG-2", qty: 1 }, true)).toEqual({ key: "QE-WG-1", quantity: 2 });
    expect(resolvePublicSelection({ bundle: "host-gift" }, true)).toEqual({ key: "QE-MDF3-C1", quantity: 4 });
  });

  it("starts the studio on single items only when the deal switch is on", () => {
    const studio = readFileSync("src/components/designer/design-studio.tsx", "utf8");
    expect(studio).toContain("const dealsOn = publish.deals === true;");
    expect(studio).toContain(
      "? dealsOn\n        ? singleItemSelection(preselectedItemId, initialQuantity)\n        : { key: preselectedItemId, quantity: initialQuantity }",
    );
    const links = readFileSync("src/components/designer/public-design.tsx", "utf8");
    expect(links).toContain("publish.deals === true,");
  });
});

describe("retired-set and deal copy", () => {
  it("names the old offer and the item opened, without promising savings when deals are off", () => {
    const off = retiredOfferNotice("QE-MDF3-C4", { name: "3 mm MDF coaster", quantity: 4 }, false);
    expect(off).toBe(
      "Set of 4 engraved 3 mm MDF coasters is no longer available as a set. We've opened 3 mm MDF coaster with quantity 4, one for each piece in the old set. Each item is priced individually.",
    );
    expect(off).not.toMatch(/deal|save/i);
    // With deals on the picker explains quantity pricing, so the notice does not repeat it.
    expect(retiredOfferNotice("QE-MDF3-C4", { name: "3 mm MDF coaster", quantity: 4 }, true)).not.toContain(DEAL_HINT);
    expect(retiredOfferNotice("QE-MDF3-C4", { name: "Timber Coaster", quantity: 24 }, true)).toBe(
      "Set of 4 engraved 3 mm MDF coasters is no longer available as a set. We've opened Timber Coaster with quantity 24, the most we take in one order.",
    );

    const mixed = retiredOfferNotice("host-gift", { name: "3 mm MDF coaster", quantity: 4 }, true);
    expect(mixed).toBe(
      "Host gift is no longer available as a set. We've opened 3 mm MDF coaster with quantity 4. Add any other items you'd like individually. The old set price and contents don't carry over.",
    );
    expect(retiredOfferNotice("QE-BB-SET", { name: "Bamboo board", quantity: 1 }, true)).toContain(
      "Matching 3-board bamboo family set is no longer available as a set. We've opened Bamboo board. Add any other items",
    );
    expect(retiredOfferNotice("QE-BB-L", { name: "Bamboo board", quantity: 1 }, true)).toBeNull();
    expect(retiredOfferNotice(null, { name: "x", quantity: 1 }, true)).toBeNull();
  });

  it("states the deal, the saving, the total and the extras in the review", () => {
    expect(dealReviewNote([{ title: "Set of 4 engraved 3 mm MDF coasters", times: 2 }], 6200)).toBe(
      "Quantity deal applied · You save $62.00 AUD (Set of 4 engraved 3 mm MDF coasters x2). The saving is already taken off the total. Extra design and gift-wrap charges may apply.",
    );
    expect(dealReviewNote([], 0)).toBeNull();
    // QD-11: the same deal on two different designs says so.
    expect(
      dealReviewNote(
        [
          { title: "Timber Coaster, same-design price for 2", times: 1 },
          { title: "Timber Coaster, same-design price for 2", times: 1 },
        ],
        2000,
      ),
    ).toBe(
      "Quantity deal applied · You save $20.00 AUD (Timber Coaster, same-design price for 2, for each of 2 designs). The saving is already taken off the total. Extra design and gift-wrap charges may apply.",
    );
    // QD-10: the tray note no longer says tray prices are before deals.
    expect(TRAY_DEAL_NOTE).toBe(
      "Each tray price is for that row on its own. Matching items with the same design are combined at Review.",
    );
    expect(lineDealNote("Pair of engraved wine glasses", 450, true)).toBe(
      "Share of quantity deal (Pair of engraved wine glasses): -$4.50 AUD",
    );
    expect(lineDealNote("Pair of engraved wine glasses", 900, false)).toBe(
      "Quantity deal (Pair of engraved wine glasses): -$9.00 AUD",
    );
  });

  it("lists only existing approved same-design price breaks, and none for items without a pack", () => {
    expect(DEAL_HINT).toBe(
      "Quantity deals apply automatically at eligible quantities when you order the same item with the same design.",
    );
    expect(DEAL_EXTRAS_NOTE).toBe("Extra design and gift-wrap charges may apply.");
    expect(dealPriceBreaks("QE-WG-1")).toEqual([
      { qty: 2, priceCents: 2900, saveCents: 900 },
      { qty: 4, priceCents: 4900, saveCents: 2700 },
      { qty: 6, priceCents: 6900, saveCents: 4500 },
    ]);
    expect(dealPriceBreaksNote("QE-WG-1")).toBe(
      "Same-design price breaks (one design repeated on every piece): 2 for $29 (save $9), 4 for $49 (save $27), 6 for $69 (save $45).",
    );
    expect(dealPriceBreaksNote("QE-MDF3-C1")).toBe(
      "Same-design price breaks (one design repeated on every piece): 2 for $20 (save $10), 3 for $24.50 (save $20.50), 4 or more for $7.25 each (4 for $29, save $31).",
    );
    // No mixed board deal, no slate deal, nothing for items without a pack.
    for (const sku of ["QE-BB-L", "QE-BB-M", "QE-BB-R", "QE-SL-1", "byo", null]) expect(dealPriceBreaksNote(sku)).toBeNull();
  });

  it("shows deal hints and price breaks in the studio only when the deal switch is on", () => {
    const studio = readFileSync("src/components/designer/design-studio.tsx", "utf8");
    expect(studio).toContain("{dealsOn ? <p className=\"mt-1 text-xs leading-5 text-[#eccd8c]\">{`${SINGLE_ITEMS_NOTE} ${DEAL_HINT}`}</p> : null}");
    expect(studio).toContain("{dealsOn ? (\n        <p className=\"mt-1.5 text-xs leading-5 text-[#eccd8c]\">\n          {DEAL_HINT}");
    expect(studio).toContain('const priceBreaks = dealsOn && choice.kind === "blank" ? dealPriceBreaksNote(choice.orderSku) : null;');
    expect(studio).not.toContain("Bundles are no longer sold");
  });
});

describe("submitting with bundle deals on", () => {
  const TINY_PNG =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
  const coaster = BLANKS.find((item) => item.sku === "QE-MDF3-C1") ?? BLANKS[0];
  const layers = initialLayers(coaster);

  function body(overrides: Record<string, unknown> = {}) {
    return {
      customerName: "Sarah Murray",
      itemSku: coaster.sku,
      text: "The Murrays",
      fontId: "great-vibes",
      motifId: "hearts",
      layout: { text: layers.text, motif: layers.motif },
      quantity: 1,
      previewPng: TINY_PNG,
      ...overrides,
    };
  }

  function submit(payload: Record<string, unknown>) {
    return publicSubmit(
      new Request(new URL("/api/design/submit", "http://localhost"), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      }),
    );
  }

  beforeEach(async () => {
    await resetDbForTests();
    process.env.SQLITE_PATH = ":memory:";
    process.env.ORDERS_API_KEY = "test-key";
    process.env.PUBLISH_BUNDLE_DEALS = "true";
    delete process.env.ORDER_COMPLETED_WEBHOOK_URL;
    delete process.env.PUBLISH_WINE_GLASS;
    delete process.env.PUBLISH_WINE_GLASS_SETS;
    resetRateLimitsForTests();
    vi.stubGlobal("fetch", vi.fn(async () => new Response("ok", { status: 200 })));
  });

  afterEach(() => {
    delete process.env.PUBLISH_BUNDLE_DEALS;
    vi.unstubAllGlobals();
  });

  it("charges four same-design coasters at the approved $29 set price and shows the deal", async () => {
    const singles = await submit(body({ quantity: 1 }));
    expect(singles.status).toBe(201);
    const one = ((await singles.json()) as { order: Order }).order;
    const coverage = one.orderItems?.[0].coverageCents ?? 0;

    const response = await submit(body({ quantity: 4 }));
    expect(response.status).toBe(201);
    const order = ((await response.json()) as { order: Order }).order;
    expect(order.amountDueCents).toBe(2900 + coverage * 4);
    expect(order.orderItems?.[0].specs.pricing?.dealCents).toBe(6000 - 2900);
    const email = renderOrderConfirmation(order);
    expect(email.text).toContain(
      `Quantity deal saving (Timber Coaster, same-design price for 4): $31.00 AUD, included in your total of $${((2900 + coverage * 4) / 100).toFixed(2)}. Extra design and gift-wrap charges may apply.`,
    );
    expect(email.html).toContain("Quantity deal saving");
    expect(renderPaidInvoice({ ...order, paidAt: order.createdAt }).text).toContain(
      "Quantity deal (Timber Coaster, same-design price for 4): -$31.00 AUD",
    );
  });

  it("marks a deal split over several lines as a share in the emails", async () => {
    const response = await submit(body({ items: [body({ quantity: 2 }), body({ quantity: 2 })] }));
    expect(response.status).toBe(201);
    const order = ((await response.json()) as { order: Order }).order;
    const lines = order.orderItems ?? [];
    expect(lines.map((item) => item.specs.pricing?.dealShared)).toEqual([true, true]);
    expect(lines.reduce((sum, item) => sum + (item.specs.pricing?.dealCents ?? 0), 0)).toBe(3100);
    const text = renderOrderConfirmation(order).text;
    expect(text).toContain("Share of quantity deal (Timber Coaster, same-design price for 4): -$15.50 AUD");
    expect(text).toContain("Quantity deal saving (Timber Coaster, same-design price for 4): $31.00 AUD");
  });

  it("does not name one deal label for separate deals on two designs in the email summary (QD-11)", async () => {
    const response = await submit(body({ items: [body({ quantity: 2 }), body({ quantity: 2, text: "The Smiths" })] }));
    expect(response.status).toBe(201);
    const order = ((await response.json()) as { order: Order }).order;
    const lines = order.orderItems ?? [];
    expect(lines.map((item) => item.specs.pricing?.dealCents)).toEqual([1000, 1000]);
    const text = renderOrderConfirmation(order).text;
    expect(text).toContain("Quantity deal saving: $20.00 AUD");
    expect(text).not.toContain("Quantity deal saving (");
    expect(text).toContain("Quantity deal (Timber Coaster, same-design price for 2): -$10.00 AUD");
  });

  it("does not name one deal for two same-label deals on two designs (QD-12)", async () => {
    const response = await submit(
      body({
        items: [
          body({ quantity: 2 }),
          body({ quantity: 2 }),
          body({ quantity: 2, text: "The Smiths" }),
          body({ quantity: 2, text: "The Smiths" }),
        ],
      }),
    );
    expect(response.status).toBe(201);
    const order = ((await response.json()) as { order: Order }).order;
    const lines = order.orderItems ?? [];
    expect(lines.reduce((sum, item) => sum + (item.specs.pricing?.dealCents ?? 0), 0)).toBe(6200);
    expect(lines.map((item) => item.specs.pricing?.dealGroup)).toEqual([0, 0, 1, 1]);
    const text = renderOrderConfirmation(order).text;
    expect(text).toContain("Quantity deal saving: $62.00 AUD");
    expect(text).not.toContain("Quantity deal saving (");
    expect(text).toContain("Share of quantity deal (Timber Coaster, same-design price for 4): -$15.50 AUD");
  });

  it("turns a stale same-type set submission into single items, and refuses bundles", async () => {
    const stale = await submit(body({ itemSku: "QE-MDF3-C4", quantity: 1 }));
    expect(stale.status).toBe(201);
    const order = ((await stale.json()) as { order: Order }).order;
    expect(order.itemSku).toBe("QE-MDF3-C1");
    expect(order.quantity).toBe(4);

    const tooMany = await submit(body({ itemSku: "QE-MDF3-C4", quantity: 7 }));
    expect(tooMany.status).toBe(400);

    const bundle = await submit(body({ itemSku: null, bundleId: "host-gift" }));
    expect(bundle.status).toBe(400);
    expect(((await bundle.json()) as { error: string }).error).toBe(
      RETIRED_SET_MESSAGE,
    );
  });

  it("opens an old host-gift link as four coasters instead of failing", async () => {
    const response = await createSession(
      new Request(new URL("/api/design/session", "http://localhost"), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ bundle: "host-gift" }),
      }),
    );
    expect(response.status).toBe(201);
    const payload = (await response.json()) as { key: string; quantity: number };
    expect(payload).toMatchObject({ key: "QE-MDF3-C1", quantity: 4 });
  });

  it("keeps stale set and bundle pages on their old behaviour while the switch is off", async () => {
    delete process.env.PUBLISH_BUNDLE_DEALS;
    const stale = await submit(body({ itemSku: "QE-MDF3-C4", quantity: 1 }));
    expect(stale.status).toBe(201);
    const order = ((await stale.json()) as { order: Order }).order;
    expect(order.itemSku).toBe("QE-MDF3-C4");
    expect(order.quantity).toBe(1);
    expect(order.orderItems?.[0].baseCents).toBe(2900);
    expect(order.orderItems?.[0].specs.pricing?.dealCents ?? 0).toBe(0);
    expect(renderOrderConfirmation(order).text).not.toMatch(/quantity deal/i);

    const fourSingles = await submit(body({ quantity: 4 }));
    const singles = ((await fourSingles.json()) as { order: Order }).order;
    expect(singles.orderItems?.[0].specs.pricing?.dealCents ?? 0).toBe(0);
    expect(singles.orderItems?.[0].baseCents).toBe(6000);

    const session = await createSession(
      new Request(new URL("/api/design/session", "http://localhost"), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ bundle: "host-gift" }),
      }),
    );
    // As before: host gift is a wine bundle, hidden while wine is unpublished.
    expect(session.status).toBe(400);
    expect(((await session.json()) as { error: string }).error).toBe("That set is not available yet");
  });
});
