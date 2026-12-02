import { createHash } from "node:crypto";

import { layerCorners, type LayerBox } from "@/lib/design-geometry";

const ARTWORK_DATA_URL = /^data:image\/(png|jpeg|webp|gif);base64,([A-Za-z0-9+/]+={0,2})$/;

/** SHA-256 of the engraving artwork bytes. Client fingerprints are not accepted. */
export function hashEngravingArtwork(dataUrl: string | null | undefined): string | null {
  if (!dataUrl) return null;
  const match = ARTWORK_DATA_URL.exec(dataUrl.trim());
  if (!match) return null;
  const bytes = Buffer.from(match[2], "base64");
  if (bytes.length < 16 || bytes.length > 8 * 1024 * 1024) return null;
  return createHash("sha256").update(bytes).digest("hex");
}

export const UPLOAD_FEE_CENTS = 1200;
export const GIFT_WRAP_CENTS = 700;

export type CoverageTier = {
  label: "Small" | "Medium" | "Large" | "XL" | "Oversize";
  cents: number;
  quote: boolean;
};

/** Piece counts for coverage. A set is charged once per physical piece. */
const PIECES: Record<string, number> = {
  "QE-BB-SET": 3,
  "QE-MDF3-C4": 4,
  "QE-WG-2": 2,
  "QE-WG-4": 4,
  "QE-WG-6": 6,
};

export function pieceCountForSku(sku: string | null | undefined): number {
  if (!sku) return 1;
  return PIECES[sku] ?? 1;
}

export function coverageForArea(areaMm2: number): CoverageTier {
  if (!Number.isFinite(areaMm2) || areaMm2 <= 8000) return { label: "Small", cents: 0, quote: false };
  if (areaMm2 <= 20000) return { label: "Medium", cents: 800, quote: false };
  if (areaMm2 <= 40000) return { label: "Large", cents: 1600, quote: false };
  if (areaMm2 <= 96000) return { label: "XL", cents: 2800, quote: false };
  return { label: "Oversize", cents: 0, quote: true };
}

export function unionArtworkAreaMm2(boxes: Array<LayerBox | null | undefined>): number {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let any = false;
  for (const box of boxes) {
    if (!box) continue;
    any = true;
    for (const point of layerCorners(box)) {
      minX = Math.min(minX, point.x);
      minY = Math.min(minY, point.y);
      maxX = Math.max(maxX, point.x);
      maxY = Math.max(maxY, point.y);
    }
  }
  if (!any) return 0;
  return Math.max(0, maxX - minX) * Math.max(0, maxY - minY);
}

/** Drop transparent padding before measuring a raster. Alpha is 0-255, row-major. */
export function trimmedPixelBounds(
  alpha: ArrayLike<number>,
  width: number,
  height: number,
  cutoff = 0.12 * 255,
): { x: number; y: number; width: number; height: number } | null {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (alpha[y * width + x] <= cutoff) continue;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  }
  if (maxX < minX || maxY < minY) return null;
  return { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
}

export function trimmedAreaMm2(
  alpha: ArrayLike<number>,
  pixelWidth: number,
  pixelHeight: number,
  placedWidthMm: number,
  placedHeightMm: number,
): number {
  const bounds = trimmedPixelBounds(alpha, pixelWidth, pixelHeight);
  if (!bounds) return 0;
  const widthMm = (bounds.width / pixelWidth) * placedWidthMm;
  const heightMm = (bounds.height / pixelHeight) * placedHeightMm;
  return widthMm * heightMm;
}

export function uniqueUploadFeeCents(fingerprints: Array<string | null | undefined>): number {
  const unique = new Set(fingerprints.map((value) => value?.trim()).filter((value): value is string => Boolean(value)));
  return unique.size * UPLOAD_FEE_CENTS;
}

export type LinePriceInput = {
  unitCents: number | null;
  sku: string | null;
  quantity: number;
  areaMm2: number;
  giftWrap: boolean;
};

export type LinePrice = {
  baseCents: number | null;
  pieces: number;
  coverage: CoverageTier;
  coverageCents: number;
  wrapCents: number;
  lineCents: number | null;
  quote: boolean;
};

export function priceLine(input: LinePriceInput): LinePrice {
  const pieces = pieceCountForSku(input.sku) * Math.max(1, input.quantity);
  const coverage = coverageForArea(input.areaMm2);
  const wrapCents = input.giftWrap ? GIFT_WRAP_CENTS : 0;
  const quote = input.unitCents == null || coverage.quote;
  const baseCents = input.unitCents == null ? null : input.unitCents * input.quantity;
  const coverageCents = coverage.quote ? 0 : coverage.cents * pieces;
  const lineCents = quote || baseCents == null ? null : baseCents + coverageCents + wrapCents;
  return { baseCents, pieces, coverage, coverageCents, wrapCents, lineCents, quote };
}

/** Known dollars on a line. Quote lines still keep their gift-wrap fee. */
export function knownLineCents(line: LinePrice): number {
  if (line.lineCents != null) return line.lineCents;
  return line.wrapCents;
}

export type OrderPriceLine = LinePrice & {
  uploadFingerprint: string | null;
};

export function priceOrder(lines: Array<LinePriceInput & { uploadFingerprint?: string | null }>): {
  lines: OrderPriceLine[];
  uploadCents: number;
  rangedCents: number;
  wrapCents: number;
  hasQuote: boolean;
  display: string;
} {
  const priced = lines.map((line) => ({
    ...priceLine(line),
    uploadFingerprint: line.uploadFingerprint?.trim() || null,
  }));
  const uploadCents = uniqueUploadFeeCents(priced.map((line) => line.uploadFingerprint));
  const wrapCents = priced.reduce((sum, line) => sum + line.wrapCents, 0);
  const hasQuote = priced.some((line) => line.quote);
  const quoteOnly = priced.every((line) => line.quote);
  const knownBody = priced.reduce((sum, line) => sum + knownLineCents(line), 0);
  const rangedCents = knownBody + uploadCents;
  const count = lines.length;
  const money = `$${(rangedCents / 100).toFixed(2)} AUD`;
  let display = `${count} items - ${money}`;
  if (quoteOnly && wrapCents === 0 && uploadCents === 0) display = `${count} items - BYO Quote`;
  else if (quoteOnly) display = `Quote + $${(rangedCents / 100).toFixed(2)} AUD`;
  else if (hasQuote) display = `${money} + Quote`;
  return { lines: priced, uploadCents, rangedCents, wrapCents, hasQuote, display };
}
