import setsFile from "@/data/sets.json";
import { BLANKS, blankBySku, type Blank, type EtchMode } from "@/lib/catalog";
import { BYO_FLAG } from "@/lib/pricing";
import type { BundleDetails, ByoDetails, ByoMaterial, DesignSpecs } from "@/lib/types";
import { STAGING_REVIEW } from "@/lib/staging-review";

export type SetVisibility = "public" | "wine" | "slate" | "pet";

export type CatalogSet = {
  id: string;
  sku: string;
  title: string;
  contents: string;
  description: string;
  priceAud: number;
  separateTotalAud: number;
  saveAud: number | null;
  pieces: number;
  bestValue: boolean;
  savePill: boolean;
  visibility: SetVisibility;
  canvasSku: string;
  note: string;
  pickup: string | null;
  /**
   * The single items this set is made of. With PUBLISH_BUNDLE_DEALS on, sets are not
   * picked in the designer: when a cart holds these items with the same design, the
   * set's approved price is applied automatically (src/lib/quantity-deals.ts).
   */
  dealItems: Array<{ sku: string; qty: number }>;
  /** False keeps the set out of automatic deals: mixed sets (3-board family) and slate (market-capped). */
  autoDeal: boolean;
};

export type CatalogBundle = {
  id: string;
  title: string;
  description: string;
  priceAud: number;
  separateTotalAud: number;
  saveAud: number | null;
  pieces: number;
  bestValue: boolean;
  savePill: boolean;
  visibility: SetVisibility;
  canvasSku: string;
  note: string;
  contents: BundleDetails["contents"];
  /**
   * Retired when PUBLISH_BUNDLE_DEALS is on (mixed products never get a deal). Kept so
   * old links and orders still resolve; with the switch off the bundle sells as before.
   */
  retired?: boolean;
};

export type PublishFlags = {
  wine: boolean;
  tumbler: boolean;
  slate: boolean;
  pet: boolean;
  /**
   * PUBLISH_BUNDLE_DEALS. On: the picker lists single items only, old set and bundle
   * links open single items, and the cart applies same-item deals. Off (default): sets
   * and bundles are offered and priced exactly as before.
   */
  deals?: boolean;
};

export const BYO_KEY = "byo";

export const BYO_MATERIALS: readonly { id: ByoMaterial; label: string; etch: EtchMode }[] = [
  { id: "wood", label: "Wood / Bamboo", etch: "char-wood" },
  { id: "coat", label: "Coated Metal / Tumbler", etch: "silver-reveal" },
  { id: "glass", label: "Glass", etch: "frosted-glass" },
  { id: "leather", label: "Leather", etch: "leather" },
  { id: "acrylic", label: "Acrylic", etch: "acrylic" },
  { id: "other", label: "Other", etch: "other" },
];

const ITEM_TO_KEY: Record<string, string> = {
  glass: "QE-WG-1",
  board: "QE-BB-L",
  tumbler: "QE-TUM-12",
  opener: "QE-BO-1",
  coaster: "QE-MDF3-C1",
  byo: BYO_KEY,
};

const SLATE_BLANK: Blank = {
  sku: "QE-SL-1",
  name: "Slate Coaster",
  detail: "10 cm round",
  priceCents: 1900,
  faceWidthMm: 100,
  faceHeightMm: 100,
  safeWidthMm: 70,
  safeHeightMm: 70,
  etch: "char-wood",
  shape: "round",
};

const PET_BLANK: Blank = {
  sku: "QE-KEY-50",
  name: "Pet kit",
  detail: "Tag and keyring",
  priceCents: null,
  faceWidthMm: 50,
  faceHeightMm: 50,
  safeWidthMm: 36,
  safeHeightMm: 36,
  etch: "acrylic",
};

export const CATALOG_SETS = setsFile.sets as CatalogSet[];
export const CATALOG_BUNDLES = setsFile.bundles as CatalogBundle[];

export function publishFlagsFromEnv(env: Record<string, string | undefined> = process.env): PublishFlags {
  return {
    wine: envFlag(env, "PUBLISH_WINE_GLASS") || envFlag(env, "PUBLISH_WINE_GLASS_SETS"),
    tumbler: envFlag(env, "PUBLISH_TUMBLER"),
    slate: envFlag(env, "PUBLISH_SLATE_SETS"),
    pet: envFlag(env, "PUBLISH_PET_KIT"),
    // Staging review build only: deals are always on in this Preview.
    deals: STAGING_REVIEW || envFlag(env, "PUBLISH_BUNDLE_DEALS"),
  };
}

function envFlag(env: Record<string, string | undefined>, name: string): boolean {
  const value = env[name]?.trim().toLowerCase();
  return value === "1" || value === "true" || value === "yes" || value === "on";
}

export function isVisible(visibility: SetVisibility, flags: PublishFlags): boolean {
  if (visibility === "public") return true;
  if (visibility === "wine") return flags.wine;
  if (visibility === "slate") return flags.slate;
  return flags.pet;
}

export function setBySku(sku: string): CatalogSet | undefined {
  return CATALOG_SETS.find((set) => set.sku === sku);
}

export function setById(id: string): CatalogSet | undefined {
  return CATALOG_SETS.find((set) => set.id === id);
}

export function bundleById(id: string): CatalogBundle | undefined {
  return CATALOG_BUNDLES.find((bundle) => bundle.id === id);
}

export function canvasBlank(sku: string): Blank | undefined {
  return blankBySku(sku) ?? (sku === SLATE_BLANK.sku ? SLATE_BLANK : undefined) ?? (sku === PET_BLANK.sku ? PET_BLANK : undefined);
}

export function byoMaterial(id: string): (typeof BYO_MATERIALS)[number] | undefined {
  return BYO_MATERIALS.find((material) => material.id === id);
}

export function clampEngravableMm(value: number): number {
  if (!Number.isFinite(value)) return 100;
  return Math.min(400, Math.max(15, Math.round(value)));
}

export function byoBlank(safeWidthMm: number, safeHeightMm: number, etch: EtchMode): Blank {
  const width = clampEngravableMm(safeWidthMm);
  const height = clampEngravableMm(safeHeightMm);
  const margin = 20;
  return {
    sku: "BYO",
    name: "Your Own Item",
    detail: "Bring your own - Quote",
    priceCents: null,
    faceWidthMm: width + margin,
    faceHeightMm: height + margin,
    safeWidthMm: width,
    safeHeightMm: height,
    etch,
  };
}

export function makeByoDetails(input: {
  description: string;
  material: ByoMaterial;
  widthMm: number;
  heightMm: number;
  photoAttached: boolean;
}): ByoDetails {
  const material = byoMaterial(input.material) ?? BYO_MATERIALS[0];
  return {
    customerSupplied: true,
    flag: BYO_FLAG,
    description: input.description.trim(),
    material: material.id,
    materialLabel: material.label,
    photoAttached: input.photoAttached,
    engravableMm: {
      width: clampEngravableMm(input.widthMm),
      height: clampEngravableMm(input.heightMm),
    },
  };
}

export type DesignerChoice = {
  key: string;
  kind: "blank" | "set" | "bundle" | "byo";
  name: string;
  detail: string;
  priceLabel: string;
  unitCents: number | null;
  quoteLabel: string;
  note: string | null;
  orderSku: string | null;
  blank: Blank;
  bundle: BundleDetails | null;
};

function money(aud: number): string {
  return `$${aud.toFixed(2)}`;
}

export function choiceForBlank(blank: Blank): DesignerChoice {
  return {
    key: blank.sku,
    kind: "blank",
    name: blank.name,
    detail: blank.detail,
    priceLabel: blank.priceCents == null ? "Quote" : `$${blank.priceCents / 100}`,
    unitCents: blank.priceCents,
    quoteLabel: "Quote on review",
    note: null,
    orderSku: blank.sku,
    blank,
    bundle: null,
  };
}

export function choiceForSet(set: CatalogSet): DesignerChoice | null {
  const blank = canvasBlank(set.canvasSku);
  if (!blank) return null;
  return {
    key: set.sku,
    kind: "set",
    name: set.title,
    detail: set.contents,
    priceLabel: money(set.priceAud),
    unitCents: Math.round(set.priceAud * 100),
    quoteLabel: "Quote on review",
    note: set.note,
    orderSku: set.sku,
    blank,
    bundle: null,
  };
}

export function choiceForBundle(bundle: CatalogBundle): DesignerChoice | null {
  const blank = canvasBlank(bundle.canvasSku);
  if (!blank) return null;
  return {
    key: bundle.id,
    kind: "bundle",
    name: bundle.title,
    detail: bundle.description,
    priceLabel: money(bundle.priceAud),
    unitCents: Math.round(bundle.priceAud * 100),
    quoteLabel: "Quote on review",
    note: bundle.note,
    orderSku: null,
    blank,
    bundle: {
      id: bundle.id,
      name: bundle.title,
      priceAud: bundle.priceAud,
      separateTotalAud: bundle.separateTotalAud,
      contents: bundle.contents,
    },
  };
}

export function choiceForByo(blank: Blank): DesignerChoice {
  return {
    key: BYO_KEY,
    kind: "byo",
    name: "Your Own Item",
    detail: "Bring your own - Quote",
    priceLabel: "Quote / TBC",
    unitCents: null,
    quoteLabel: "Quote / TBC",
    note: BYO_FLAG,
    orderSku: null,
    blank,
    bundle: null,
  };
}

/**
 * Designer picker. With bundle deals on: single items and Your Own Item only, and a
 * same-item quantity in the cart gets the pack price automatically. With them off
 * (default): published sets and bundles are listed as before.
 */
export function designerChoices(flags: PublishFlags, byo: Blank): DesignerChoice[] {
  const choices: DesignerChoice[] = BLANKS.filter((blank) => isChoicePublished(blank.sku, flags)).map(choiceForBlank);
  if (!flags.deals) {
    for (const set of CATALOG_SETS) {
      if (!isChoicePublished(set.sku, flags)) continue;
      const choice = choiceForSet(set);
      if (choice) choices.push(choice);
    }
    for (const bundle of CATALOG_BUNDLES) {
      if (!isChoicePublished(bundle.id, flags)) continue;
      const choice = choiceForBundle(bundle);
      if (choice) choices.push(choice);
    }
  }
  choices.push(choiceForByo(byo));
  return choices;
}

/**
 * Maps a retired set or bundle key from an old link to the single item it is made of,
 * with the matching quantity (QE-WG-4 x1 becomes QE-WG-1 x4), so the cart deal gives
 * the same approved price. A mixed set (the 3-board family set) opens its first board, with no deal.
 * Single items and unknown keys pass through unchanged.
 */
export function singleItemSelection(key: string, quantity: number): { key: string; quantity: number } {
  const set = setBySku(key) ?? setById(key);
  if (set) {
    const sameType = set.dealItems.length === 1 ? set.dealItems[0] : null;
    if (sameType && blankBySku(sameType.sku)) return { key: sameType.sku, quantity: clampQuantity(quantity * sameType.qty) };
    return { key: set.canvasSku, quantity: clampQuantity(quantity) };
  }
  const bundle = bundleById(key);
  if (bundle) {
    const first = bundle.contents[0];
    if (first && (setBySku(first.sku) || blankBySku(first.sku))) return singleItemSelection(first.sku, quantity * first.qty);
    return { key: bundle.canvasSku, quantity: clampQuantity(quantity) };
  }
  return { key, quantity: clampQuantity(quantity) };
}

export function resolveChoice(key: string, byo: Blank): DesignerChoice {
  if (key === BYO_KEY) return choiceForByo(byo);
  const set = setBySku(key);
  if (set) {
    const choice = choiceForSet(set);
    if (choice) return choice;
  }
  const bundle = bundleById(key);
  if (bundle) {
    const choice = choiceForBundle(bundle);
    if (choice) return choice;
  }
  const blank = blankBySku(key);
  if (blank) return choiceForBlank(blank);
  return choiceForBlank(BLANKS[0]);
}

export function requestedDesignKey(input: {
  item?: string | null;
  sku?: string | null;
  bundle?: string | null;
}): string | null {
  const bundle = input.bundle?.trim();
  if (bundle) return bundle;
  const sku = input.sku?.trim();
  if (sku) return sku;
  const item = input.item?.trim();
  if (!item) return null;
  if (ITEM_TO_KEY[item]) return ITEM_TO_KEY[item];
  const set = setById(item);
  if (set) return set.sku;
  return item;
}

export function isChoicePublished(key: string, flags: PublishFlags = publishFlagsFromEnv()): boolean {
  if (key === BYO_KEY) return true;
  if (key.startsWith("QE-WG-")) return flags.wine;
  if (key === "QE-TUM-12") return flags.tumbler;
  if (key.startsWith("QE-SL-") || key.startsWith("QE-TAG-") || key === "QE-KEY-50") return false;
  const set = setBySku(key) ?? setById(key);
  if (set) {
    if (set.visibility === "slate") return false;
    return isVisible(set.visibility, flags);
  }
  const bundle = bundleById(key);
  if (bundle) {
    if ((bundle.retired && flags.deals) || bundle.visibility === "pet") return false;
    if (
      bundle.canvasSku.startsWith("QE-SL-") ||
      bundle.canvasSku.startsWith("QE-TAG-") ||
      bundle.canvasSku === "QE-KEY-50" ||
      bundle.contents.some(
        (item) => item.sku.startsWith("QE-SL-") || item.sku.startsWith("QE-TAG-") || item.sku === "QE-KEY-50",
      )
    ) {
      return false;
    }
    return isVisible(bundle.visibility, flags);
  }
  return Boolean(blankBySku(key));
}

export function isKnownDesignItem(id: string): boolean {
  if (id === BYO_KEY) return true;
  if (blankBySku(id)) return true;
  if (setBySku(id) || setById(id)) return true;
  if (bundleById(id)) return true;
  return false;
}

export function clampQuantity(value: number | null | undefined): number {
  if (value == null || !Number.isFinite(value)) return 1;
  return Math.min(24, Math.max(1, Math.round(value)));
}

/**
 * Public /design query. Unknown ids fall back to the bamboo board. With bundle deals
 * on, set and bundle links open the single item they are made of (singleItemSelection);
 * with them off, they open the set or bundle as before.
 */
export function resolvePublicSelection(
  input: {
    item?: string | null;
    sku?: string | null;
    qty?: number | null;
    bundle?: string | null;
  },
  deals = false,
): { key: string; quantity: number } {
  const quantity = clampQuantity(input.qty);
  const pick = (key: string) => (deals ? singleItemSelection(key, quantity) : { key, quantity });
  const bundle = input.bundle?.trim();
  if (bundle && bundleById(bundle)) return pick(bundle);
  const sku = input.sku?.trim();
  if (sku && (blankBySku(sku) || setBySku(sku))) return pick(sku);
  const item = input.item?.trim();
  if (item && ITEM_TO_KEY[item]) return { key: ITEM_TO_KEY[item], quantity };
  if (item && setById(item)) return pick(setById(item)!.sku);
  return { key: "QE-BB-L", quantity };
}

export function defaultByoBlank(): Blank {
  return byoBlank(100, 80, "char-wood");
}

export function blankForSpecs(specs: DesignSpecs): Blank | null {
  if (specs.byo) {
    const material = byoMaterial(specs.byo.material);
    return byoBlank(
      specs.byo.engravableMm.width,
      specs.byo.engravableMm.height,
      material?.etch ?? "char-wood",
    );
  }
  if (specs.bundle) {
    const bundle = bundleById(specs.bundle.id);
    if (bundle) return canvasBlank(bundle.canvasSku) ?? null;
  }
  const set = setBySku(specs.itemSku);
  if (set) return canvasBlank(set.canvasSku) ?? null;
  return blankBySku(specs.itemSku) ?? null;
}
