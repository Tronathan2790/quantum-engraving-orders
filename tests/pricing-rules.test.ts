import { describe, expect, it } from "vitest";

import { initialLayers } from "@/lib/design-geometry";
import { blankBySku } from "@/lib/catalog";
import {
  coverageForArea,
  hashEngravingArtwork,
  priceLine,
  priceOrder,
  trimmedAreaMm2,
  uniqueUploadFeeCents,
  unionArtworkAreaMm2,
} from "@/lib/pricing-rules";

function artwork(seed: string) {
  return `data:image/png;base64,${Buffer.from(seed.padEnd(16, "x")).toString("base64")}`;
}

describe("dynamic pricing", () => {
  it("prices coverage tiers from the trimmed artwork area", () => {
    expect(coverageForArea(8000).cents).toBe(0);
    expect(coverageForArea(8001).cents).toBe(800);
    expect(coverageForArea(20000).label).toBe("Medium");
    expect(coverageForArea(20001).cents).toBe(1600);
    expect(coverageForArea(40001).cents).toBe(2800);
    expect(coverageForArea(96001).quote).toBe(true);
  });

  it("trims transparent padding before measuring area", () => {
    const alpha = new Array(10 * 10).fill(0);
    alpha[2 * 10 + 3] = 255;
    alpha[4 * 10 + 6] = 255;
    const area = trimmedAreaMm2(alpha, 10, 10, 100, 100);
    expect(area).toBe(40 * 30);
  });

  it("charges the upload fee once per unique artwork and coverage per piece", () => {
    expect(uniqueUploadFeeCents(["logo-a", "logo-a", null, "logo-b"])).toBe(2400);
    const board = blankBySku("QE-BB-L");
    if (!board) throw new Error("missing board");
    const layers = initialLayers(board);
    const area = unionArtworkAreaMm2([layers.text, layers.motif]);
    const one = priceLine({
      unitCents: 4900,
      sku: "QE-BB-L",
      quantity: 2,
      areaMm2: area,
      giftWrap: true,
    });
    expect(one.wrapCents).toBe(700);
    expect(one.baseCents).toBe(9800);
    expect(one.pieces).toBe(2);
    const set = priceLine({
      unitCents: 2900,
      sku: "QE-MDF3-C4",
      quantity: 1,
      areaMm2: 10000,
      giftWrap: false,
    });
    expect(set.pieces).toBe(4);
    expect(set.coverageCents).toBe(3200);
    const order = priceOrder([
      { unitCents: 4900, sku: "QE-BB-L", quantity: 1, areaMm2: 1000, giftWrap: true, uploadFingerprint: "same" },
      { unitCents: 4900, sku: "QE-TUM-12", quantity: 1, areaMm2: 1000, giftWrap: false, uploadFingerprint: "same" },
    ]);
    expect(order.uploadCents).toBe(1200);
    expect(order.wrapCents).toBe(700);
    expect(order.rangedCents).toBe(4900 + 700 + 4900 + 1200);
  });

  it("keeps gift wrap on a quote line in a mixed tray", () => {
    const order = priceOrder([
      { unitCents: 4900, sku: "QE-BB-L", quantity: 1, areaMm2: 1000, giftWrap: false },
      { unitCents: null, sku: null, quantity: 1, areaMm2: 1000, giftWrap: true },
    ]);
    expect(order.lines[1].lineCents).toBeNull();
    expect(order.lines[1].wrapCents).toBe(700);
    expect(order.rangedCents).toBe(5600);
    expect(order.display).toBe("$56.00 AUD + Quote");
    expect(order.display).not.toContain("$49.00");
  });

  it("hashes engraving artwork and ignores a spoofed fingerprint", () => {
    const first = hashEngravingArtwork(artwork("logo-one"));
    const second = hashEngravingArtwork(artwork("logo-two"));
    expect(first).toMatch(/^[a-f0-9]{64}$/);
    expect(second).not.toBe(first);
    expect(hashEngravingArtwork("spoofed-fingerprint")).toBeNull();
    const spoofed = priceOrder([
      { unitCents: 4900, sku: "QE-BB-L", quantity: 1, areaMm2: 1000, giftWrap: false, uploadFingerprint: first },
      { unitCents: 1500, sku: "QE-MDF3-C1", quantity: 1, areaMm2: 1000, giftWrap: false, uploadFingerprint: second },
    ]);
    expect(spoofed.uploadCents).toBe(2400);
    const reused = priceOrder([
      { unitCents: 4900, sku: "QE-BB-L", quantity: 1, areaMm2: 1000, giftWrap: false, uploadFingerprint: first },
      { unitCents: 1500, sku: "QE-MDF3-C1", quantity: 1, areaMm2: 1000, giftWrap: false, uploadFingerprint: first },
    ]);
    expect(reused.uploadCents).toBe(1200);
  });
});
