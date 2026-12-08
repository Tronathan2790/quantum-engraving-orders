import { STAGING_REVIEW } from "@/lib/staging-review";

/**
 * Finance rules for engraving add-ons. Amounts are AUD including GST.
 * Override any value with the matching environment variable. Logic reads this
 * module instead of embedding the numbers.
 */
export type CoverageTierConfig = {
  label: "Small" | "Medium" | "Large" | "XL";
  maxMm2: number;
  feeAud: number;
};

export type PricingConfig = {
  extraTextFeeAud: number;
  extraMotifFeeAud: number;
  maxTextPerPiece: number;
  maxMotifsPerPiece: number;
  maxUploadsPerPiece: number;
  uploadFeeAud: number;
  giftWrapFeeAud: number;
  coverage: readonly CoverageTierConfig[];
  /**
   * Automatic bundle deals in the cart (src/lib/quantity-deals.ts). Off unless
   * PUBLISH_BUNDLE_DEALS is on: the cart rule still needs Jason's approval.
   */
  bundleDeals: boolean;
};

function flagFromEnv(env: NodeJS.ProcessEnv, name: string): boolean {
  const value = env[name]?.trim().toLowerCase();
  return value === "1" || value === "true" || value === "yes" || value === "on";
}

function numberFromEnv(env: NodeJS.ProcessEnv, name: string, fallback: number): number {
  const raw = env[name];
  if (raw == null || raw.trim() === "") return fallback;
  const value = Number(raw);
  return Number.isFinite(value) ? value : fallback;
}

export function pricingConfig(env: NodeJS.ProcessEnv = process.env): PricingConfig {
  return {
    extraTextFeeAud: numberFromEnv(env, "EXTRA_TEXT_FEE", 4),
    extraMotifFeeAud: numberFromEnv(env, "EXTRA_MOTIF_FEE", 5),
    maxTextPerPiece: numberFromEnv(env, "MAX_TEXT_PER_PIECE", 4),
    maxMotifsPerPiece: numberFromEnv(env, "MAX_MOTIFS_PER_PIECE", 3),
    maxUploadsPerPiece: numberFromEnv(env, "MAX_UPLOADS_PER_PIECE", 3),
    uploadFeeAud: numberFromEnv(env, "UPLOAD_FEE", 12),
    giftWrapFeeAud: numberFromEnv(env, "GIFT_WRAP_FEE", 7),
    // Staging review build only: deals are always on in this Preview.
    bundleDeals: STAGING_REVIEW || flagFromEnv(env, "PUBLISH_BUNDLE_DEALS"),
    coverage: [
      { label: "Small", maxMm2: numberFromEnv(env, "COVERAGE_SMALL_MAX_MM2", 8000), feeAud: numberFromEnv(env, "COVERAGE_SMALL_FEE", 0) },
      { label: "Medium", maxMm2: numberFromEnv(env, "COVERAGE_MEDIUM_MAX_MM2", 20000), feeAud: numberFromEnv(env, "COVERAGE_MEDIUM_FEE", 8) },
      { label: "Large", maxMm2: numberFromEnv(env, "COVERAGE_LARGE_MAX_MM2", 40000), feeAud: numberFromEnv(env, "COVERAGE_LARGE_FEE", 16) },
      { label: "XL", maxMm2: numberFromEnv(env, "COVERAGE_XL_MAX_MM2", 96000), feeAud: numberFromEnv(env, "COVERAGE_XL_FEE", 28) },
    ],
  };
}

export function audToCents(aud: number): number {
  return Math.round(aud * 100);
}

export function layerLimits(env: NodeJS.ProcessEnv = process.env): {
  includedTextLayers: number;
  includedMotifLayers: number;
  extraTextLayerPriceAud: number;
  extraMotifLayerPriceAud: number;
  maxTextLayers: number;
  maxMotifLayers: number;
  maxTextPerPiece: number;
  maxMotifsPerPiece: number;
  maxUploadsPerPiece: number;
  extraTextFeeAud: number;
  extraMotifFeeAud: number;
  uploadFeeAud: number;
  giftWrapFeeAud: number;
} {
  const config = pricingConfig(env);
  return {
    includedTextLayers: 1,
    includedMotifLayers: 1,
    extraTextLayerPriceAud: config.extraTextFeeAud,
    extraMotifLayerPriceAud: config.extraMotifFeeAud,
    maxTextLayers: config.maxTextPerPiece,
    maxMotifLayers: config.maxMotifsPerPiece,
    maxTextPerPiece: config.maxTextPerPiece,
    maxMotifsPerPiece: config.maxMotifsPerPiece,
    maxUploadsPerPiece: config.maxUploadsPerPiece,
    extraTextFeeAud: config.extraTextFeeAud,
    extraMotifFeeAud: config.extraMotifFeeAud,
    uploadFeeAud: config.uploadFeeAud,
    giftWrapFeeAud: config.giftWrapFeeAud,
  };
}
