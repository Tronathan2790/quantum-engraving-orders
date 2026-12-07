import { fontById, motifById, type Blank } from "@/lib/catalog";
import { designFeeKey } from "@/lib/design-layers";
import { initialLayers, layerCorners, safeRect, type LayerBox } from "@/lib/design-geometry";
import { priceOrder, unionArtworkAreaMm2 } from "@/lib/pricing-rules";
import { layerLimits, pricingConfig, type PricingConfig, type layerLimits as LimitsFn } from "@/lib/pricing-config";

export type LayerLimits = ReturnType<typeof LimitsFn>;

export type StudioText = {
  id: string;
  type: "text";
  text: string;
  fontId: string;
  layout: LayerBox;
};

export type StudioMotif = {
  id: string;
  type: "motif";
  motifId: string;
  layout: LayerBox;
};

export type StudioUpload = {
  id: string;
  type: "upload";
  layout: LayerBox;
  threshold: number;
  contrast: number;
  invert: boolean;
  artwork: string | null;
  artworkHash?: string | null;
  name: string | null;
};

export type StudioLayer = StudioText | StudioMotif | StudioUpload;

export type RemovedLayer = {
  layer: StudioLayer;
  index: number;
  label: string;
};

const OFFSET_MM = 6;

export function defaultLimits(): LayerLimits {
  return layerLimits();
}

export function limitsFromCatalog(raw: Partial<LayerLimits> | null | undefined): LayerLimits {
  const base = layerLimits();
  if (!raw) return base;
  const maxText = raw.maxTextLayers ?? raw.maxTextPerPiece ?? base.maxTextLayers;
  const maxMotif = raw.maxMotifLayers ?? raw.maxMotifsPerPiece ?? base.maxMotifLayers;
  const textPrice = raw.extraTextLayerPriceAud ?? raw.extraTextFeeAud ?? base.extraTextLayerPriceAud;
  const motifPrice = raw.extraMotifLayerPriceAud ?? raw.extraMotifFeeAud ?? base.extraMotifLayerPriceAud;
  return {
    ...base,
    ...raw,
    includedTextLayers: raw.includedTextLayers ?? 1,
    includedMotifLayers: raw.includedMotifLayers ?? 1,
    extraTextLayerPriceAud: textPrice,
    extraMotifLayerPriceAud: motifPrice,
    extraTextFeeAud: textPrice,
    extraMotifFeeAud: motifPrice,
    maxTextLayers: maxText,
    maxMotifLayers: maxMotif,
    maxTextPerPiece: maxText,
    maxMotifsPerPiece: maxMotif,
    maxUploadsPerPiece: raw.maxUploadsPerPiece ?? base.maxUploadsPerPiece,
    uploadFeeAud: raw.uploadFeeAud ?? base.uploadFeeAud,
    giftWrapFeeAud: raw.giftWrapFeeAud ?? base.giftWrapFeeAud,
  };
}

export function legacyDraft(blank: Blank, fontId = "great-vibes"): { layers: StudioLayer[]; selectedId: string } {
  const seeded = initialLayers(blank);
  const text: StudioText = { id: "text-1", type: "text", text: "", fontId, layout: seeded.text };
  const motif: StudioMotif = { id: "motif-1", type: "motif", motifId: "hearts", layout: seeded.motif };
  return { layers: [text, motif], selectedId: text.id };
}

export function layerLabel(layers: StudioLayer[], id: string): string {
  const layer = layers.find((item) => item.id === id);
  if (!layer) return "Layer";
  const same = layers.filter((item) => item.type === layer.type);
  const index = same.findIndex((item) => item.id === id) + 1;
  if (layer.type === "text") return `Text ${index}`;
  if (layer.type === "motif") return `Motif ${index}`;
  return `Upload ${index}`;
}

export function countLayers(layers: StudioLayer[]): { texts: number; motifs: number; uploads: number } {
  return {
    texts: layers.filter((layer) => layer.type === "text" && layer.text.trim()).length,
    motifs: layers.filter((layer) => layer.type === "motif").length,
    uploads: layers.filter((layer) => layer.type === "upload" && layer.artwork).length,
  };
}

export function addCard(kind: "text" | "motif", layers: StudioLayer[], limits: LayerLimits): {
  label: string;
  disabled: boolean;
  reason: string | null;
} {
  const slots = layers.filter((layer) => layer.type === kind).length;
  const priced = kind === "text" ? countLayers(layers).texts : countLayers(layers).motifs;
  if (kind === "text") {
    const nextIncluded = priced < limits.includedTextLayers;
    if (slots >= limits.maxTextLayers) {
      return { label: "+ Add text", disabled: true, reason: `Up to ${limits.maxTextLayers} text lines per piece` };
    }
    return {
      label: nextIncluded ? "+ Add text" : `+ Add text (+$${limits.extraTextLayerPriceAud})`,
      disabled: false,
      reason: null,
    };
  }
  const nextIncluded = priced < limits.includedMotifLayers;
  if (slots >= limits.maxMotifLayers) {
    return { label: "+ Add motif", disabled: true, reason: `Up to ${limits.maxMotifLayers} motifs per piece` };
  }
  return {
    label: nextIncluded ? "+ Add motif" : `+ Add motif (+$${limits.extraMotifLayerPriceAud})`,
    disabled: false,
    reason: null,
  };
}

export function framingLine(limits: LayerLimits): string {
  const text = limits.extraTextLayerPriceAud;
  const motif = limits.extraMotifLayerPriceAud;
  if (text === motif) {
    return `Your first text and first motif are included. Extra text or motifs are +$${text} each.`;
  }
  return `Your first text and first motif are included. Extra text is +$${text} each. Extra motifs are +$${motif} each.`;
}

function clamp(value: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.min(max, Math.max(min, value));
}

function clampLayout(box: LayerBox, blank: Blank): LayerBox {
  const widthMm = clamp(box.widthMm, 4, blank.faceWidthMm);
  const heightMm = clamp(box.heightMm, 3, blank.faceHeightMm);
  return {
    ...box,
    widthMm,
    heightMm,
    cxMm: clamp(box.cxMm, widthMm / 5, blank.faceWidthMm - widthMm / 5),
    cyMm: clamp(box.cyMm, heightMm / 5, blank.faceHeightMm - heightMm / 5),
  };
}

export function placeLayer(blank: Blank, kind: "text" | "motif" | "upload", previous: LayerBox | null): LayerBox {
  const seeded = initialLayers(blank);
  const base = kind === "text" ? seeded.text : seeded.motif;
  const safe = safeRect(blank);
  const centered = {
    ...base,
    cxMm: safe.x + safe.w / 2,
    cyMm: safe.y + safe.h / 2,
  };
  if (!previous) return clampLayout(centered, blank);
  return clampLayout({ ...centered, cxMm: previous.cxMm + OFFSET_MM, cyMm: previous.cyMm + OFFSET_MM }, blank);
}

let serial = 1;

export function addLayer(
  layers: StudioLayer[],
  kind: "text" | "motif" | "upload",
  blank: Blank,
  limits: LayerLimits,
  fontId = "great-vibes",
): { layers: StudioLayer[]; selectedId: string } | { error: string } {
  if (kind === "upload") {
    const slots = layers.filter((layer) => layer.type === "upload").length;
    if (slots >= limits.maxUploadsPerPiece) {
      return { error: `A piece can have at most ${limits.maxUploadsPerPiece} uploads.` };
    }
  } else {
    const card = addCard(kind, layers, limits);
    if (card.disabled && card.reason) return { error: card.reason };
  }
  const previous = layers.length ? layers[layers.length - 1].layout : null;
  const layout = placeLayer(blank, kind, previous);
  const id = `${kind}-${Date.now().toString(36)}-${serial++}`;
  const layer: StudioLayer =
    kind === "text"
      ? { id, type: "text", text: "", fontId, layout }
      : kind === "motif"
        ? { id, type: "motif", motifId: "hearts", layout }
        : { id, type: "upload", layout, threshold: 150, contrast: 100, invert: false, artwork: null, name: null };
  return { layers: [...layers, layer], selectedId: id };
}

export function updateLayer(layers: StudioLayer[], id: string, patch: Partial<StudioLayer>): StudioLayer[] {
  return layers.map((layer) => (layer.id === id ? ({ ...layer, ...patch, id: layer.id, type: layer.type } as StudioLayer) : layer));
}

export function moveLayer(layers: StudioLayer[], id: string, layout: LayerBox): StudioLayer[] {
  return layers.map((layer) => (layer.id === id ? { ...layer, layout } : layer));
}

export function removeLayer(layers: StudioLayer[], id: string): { layers: StudioLayer[]; removed: RemovedLayer } | null {
  const index = layers.findIndex((layer) => layer.id === id);
  if (index < 0) return null;
  const layer = layers[index];
  return {
    layers: layers.filter((item) => item.id !== id),
    removed: { layer, index, label: layerLabel(layers, id) },
  };
}

export function undoRemove(layers: StudioLayer[], removed: RemovedLayer): StudioLayer[] {
  const next = layers.slice();
  next.splice(Math.min(removed.index, next.length), 0, removed.layer);
  return next;
}

export function selectionAfterRemove(layers: StudioLayer[], removed: RemovedLayer, selectedId: string): string | null {
  if (selectedId !== removed.layer.id) return selectedId;
  return layers[Math.min(removed.index, layers.length - 1)]?.id ?? layers[0]?.id ?? null;
}

function bounds(box: LayerBox): { minX: number; minY: number; maxX: number; maxY: number } {
  const corners = layerCorners(box);
  return {
    minX: Math.min(...corners.map((point) => point.x)),
    minY: Math.min(...corners.map((point) => point.y)),
    maxX: Math.max(...corners.map((point) => point.x)),
    maxY: Math.max(...corners.map((point) => point.y)),
  };
}

export function layersOverlap(layers: StudioLayer[]): boolean {
  const boxes = layers.map((layer) => bounds(layer.layout));
  for (let i = 0; i < boxes.length; i += 1) {
    for (let j = i + 1; j < boxes.length; j += 1) {
      const a = boxes[i];
      const b = boxes[j];
      const separated = a.maxX < b.minX || b.maxX < a.minX || a.maxY < b.minY || b.maxY < a.minY;
      if (!separated) return true;
    }
  }
  return false;
}

export function hasContent(layers: StudioLayer[]): boolean {
  return layers.some((layer) => {
    if (layer.type === "text") return Boolean(layer.text.trim());
    if (layer.type === "motif") return Boolean(layer.motifId);
    return Boolean(layer.artwork);
  });
}

export function trayLineSummary(layers: StudioLayer[], limits: LayerLimits): string {
  const counts = countLayers(layers);
  const parts: string[] = [];
  if (counts.texts) parts.push(`${counts.texts} text`);
  if (counts.motifs) parts.push(`${counts.motifs} motif${counts.motifs === 1 ? "" : "s"}`);
  if (counts.uploads) parts.push(`${counts.uploads} upload${counts.uploads === 1 ? "" : "s"}`);
  const extraTexts = Math.max(0, counts.texts - limits.includedTextLayers);
  const extraMotifs = Math.max(0, counts.motifs - limits.includedMotifLayers);
  const extras = extraTexts + extraMotifs;
  const fee = extraTexts * limits.extraTextLayerPriceAud + extraMotifs * limits.extraMotifLayerPriceAud;
  const summary = parts.join(", ") || "No layers";
  if (!extras) return summary;
  return `${summary} - ${extras} extras +$${fee}`;
}

export type QuoteRow = { label: string; value: string };

export function studioFeeKey(sku: string | null, layers: StudioLayer[]): string {
  return designFeeKey(sku, {
    texts: layers
      .filter((layer): layer is StudioText => layer.type === "text" && Boolean(layer.text.trim()))
      .map((layer) => ({ text: layer.text, font: { id: layer.fontId } })),
    motifs: layers
      .filter((layer): layer is StudioMotif => layer.type === "motif")
      .map((layer) => ({ motifId: layer.motifId })),
    uploads: layers
      .filter((layer): layer is StudioUpload => layer.type === "upload" && Boolean(layer.artwork || layer.artworkHash))
      .map((layer) => ({ artworkHash: layer.artworkHash || layer.artwork })),
  });
}

export function layerLines(layers: StudioLayer[]): string[] {
  const lines: string[] = [];
  let textIndex = 0;
  for (const layer of layers) {
    if (layer.type === "text" && layer.text.trim()) {
      textIndex += 1;
      const font = fontById(layer.fontId)?.label ?? layer.fontId;
      lines.push(`Text ${textIndex}: "${layer.text.trim().replace(/\s+/g, " ")}" (${font})`);
    } else if (layer.type === "motif") {
      lines.push(`Motif: ${motifById(layer.motifId)?.label ?? layer.motifId}`);
    } else if (layer.type === "upload" && (layer.artwork || layer.artworkHash)) {
      lines.push(`Artwork: ${layer.name || "Uploaded artwork"}`);
    }
  }
  return lines;
}

export function quoteLayers(input: {
  layers: StudioLayer[];
  unitCents: number | null;
  sku: string | null;
  quantity: number;
  giftWrap: boolean;
  itemName: string;
  limits?: LayerLimits;
  config?: PricingConfig;
}): { rows: QuoteRow[]; totalLabel: string; totalCents: number | null; extraCount: number } {
  const limits = input.limits ?? defaultLimits();
  const config = input.config ?? pricingConfig();
  const counts = countLayers(input.layers);
  const boxes = input.layers.flatMap((layer) => {
    if (layer.type === "text" && !layer.text.trim()) return [];
    if (layer.type === "upload" && !layer.artwork) return [];
    return [layer.layout];
  });
  const fingerprints = input.layers
    .filter((layer): layer is StudioUpload => layer.type === "upload" && Boolean(layer.artworkHash || layer.artwork))
    .map((layer) => layer.artworkHash || layer.artwork || "");
  const priced = priceOrder(
    [
      {
        unitCents: input.unitCents,
        sku: input.sku,
        quantity: input.quantity,
        areaMm2: unionArtworkAreaMm2(boxes),
        giftWrap: input.giftWrap,
        textCount: counts.texts,
        motifCount: counts.motifs,
        uploadFingerprints: fingerprints,
        designKey: studioFeeKey(input.sku, input.layers),
      },
    ],
    config,
  );
  const line = priced.lines[0];
  const quote = line.quote || input.unitCents == null;
  const extraTexts = Math.max(0, counts.texts - limits.includedTextLayers);
  const extraMotifs = Math.max(0, counts.motifs - limits.includedMotifLayers);
  const extraCount = extraTexts + extraMotifs;
  const rows: QuoteRow[] = [];
  if (!quote && line.baseCents != null) rows.push({ label: input.itemName, value: money(line.baseCents) });
  if (quote && extraCount > 0) {
    rows.push({ label: `Extra layers: ${extraCount} (added to your quote)`, value: "" });
  } else {
    if (line.textFeeCents > 0) rows.push({ label: `Extra text x${extraTexts}`, value: `+${money(line.textFeeCents)}` });
    if (line.motifFeeCents > 0) rows.push({ label: `Extra motif x${extraMotifs}`, value: `+${money(line.motifFeeCents)}` });
  }
  if (priced.uploadCents > 0) rows.push({ label: "Custom artwork", value: `+${money(priced.uploadCents)}` });
  if (line.coverageCents > 0) rows.push({ label: `${line.coverage.label} coverage`, value: `+${money(line.coverageCents)}` });
  if (line.wrapCents > 0) rows.push({ label: "Gift wrap", value: `+${money(line.wrapCents)}` });
  const totalLabel = quote
    ? priced.rangedCents > 0
      ? `Quote + ${money(priced.rangedCents)} AUD`
      : "Quote"
    : `${money(priced.rangedCents)} AUD`;
  rows.push({ label: "Item total", value: totalLabel });
  return { rows, totalLabel, totalCents: quote ? null : priced.rangedCents, extraCount };
}

function money(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

export function badgeFor(layer: StudioLayer, layers: StudioLayer[], limits: LayerLimits): { label: string; extra: boolean } | null {
  if (layer.type === "upload") return null;
  const same = layers.filter((item) => item.type === layer.type);
  const index = same.findIndex((item) => item.id === layer.id);
  if (layer.type === "text" && !layer.text.trim() && index > 0) return null;
  const included = layer.type === "text" ? limits.includedTextLayers : limits.includedMotifLayers;
  const price = layer.type === "text" ? limits.extraTextLayerPriceAud : limits.extraMotifLayerPriceAud;
  if (index < included) return { label: "Included", extra: false };
  return { label: `+$${price}`, extra: true };
}
