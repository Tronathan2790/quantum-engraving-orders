import type { LayerBox } from "@/lib/design-geometry";
import { pricingConfig } from "@/lib/pricing-config";
import type { DesignSpecs, MotifLayerSpec, TextLayerSpec, UploadLayerSpec } from "@/lib/types";

export type NormalizedDesign = DesignSpecs & {
  texts: TextLayerSpec[];
  motifs: MotifLayerSpec[];
  uploads: UploadLayerSpec[];
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object";
}

function asLayout(value: unknown): LayerBox | null {
  if (!isRecord(value)) return null;
  const box = value as Partial<LayerBox>;
  if (
    typeof box.cxMm !== "number" ||
    typeof box.cyMm !== "number" ||
    typeof box.widthMm !== "number" ||
    typeof box.heightMm !== "number" ||
    typeof box.rotationDeg !== "number"
  ) {
    return null;
  }
  return {
    cxMm: box.cxMm,
    cyMm: box.cyMm,
    widthMm: box.widthMm,
    heightMm: box.heightMm,
    rotationDeg: box.rotationDeg,
  };
}

function asFont(value: unknown, fallback: DesignSpecs["font"]): TextLayerSpec["font"] {
  if (!isRecord(value)) return fallback;
  const font = value as Partial<TextLayerSpec["font"]>;
  if (typeof font.id !== "string" || typeof font.label !== "string" || typeof font.family !== "string") return fallback;
  return { id: font.id, label: font.label, family: font.family };
}

/** Old single-layer orders have no arrays. New orders keep the first layer in the old fields too. */
export function normalizeDesignSpecs(raw: DesignSpecs): NormalizedDesign {
  const legacyFont = raw.font ?? { id: "great-vibes", label: "Elegant Calligraphy", family: "Great Vibes" };
  const storedTexts = Array.isArray(raw.texts) ? raw.texts : null;
  const texts: TextLayerSpec[] = [];
  if (storedTexts) {
    storedTexts.forEach((layer, index) => {
      if (!layer || typeof layer.text !== "string" || !layer.text.trim()) return;
      const layout = asLayout(layer.layout);
      if (!layout) return;
      texts.push({
        id: layer.id || `text-${index + 1}`,
        text: layer.text,
        font: asFont(layer.font, legacyFont),
        layout,
      });
    });
  } else if (typeof raw.text === "string" && raw.text.trim() && raw.layout?.text) {
    texts.push({
      id: "text-1",
      text: raw.text,
      font: legacyFont,
      layout: raw.layout.text,
    });
  }

  const storedMotifs = Array.isArray(raw.motifs) ? raw.motifs : null;
  const motifs: MotifLayerSpec[] = [];
  if (storedMotifs) {
    storedMotifs.forEach((layer, index) => {
      if (!layer || typeof layer.motifId !== "string" || layer.motifId === "custom" || layer.motifId === "upload") return;
      const layout = asLayout(layer.layout);
      if (!layout) return;
      motifs.push({
        id: layer.id || `motif-${index + 1}`,
        motifId: layer.motifId,
        label: layer.label || layer.motifId,
        layout,
      });
    });
  } else if (raw.motif && raw.motif.id !== "custom" && raw.motif.id !== "upload" && raw.layout?.motif) {
    motifs.push({
      id: "motif-1",
      motifId: raw.motif.id,
      label: raw.motif.label,
      layout: raw.layout.motif,
    });
  }

  const storedUploads = Array.isArray(raw.uploads) ? raw.uploads : null;
  const uploads: UploadLayerSpec[] = [];
  if (storedUploads) {
    storedUploads.forEach((layer, index) => {
      const layout = asLayout(layer?.layout);
      if (!layout) return;
      uploads.push({
        id: layer.id || `upload-${index + 1}`,
        label: layer.label || "Uploaded artwork",
        layout,
        threshold: layer.threshold ?? null,
        artworkHash: layer.artworkHash ?? null,
      });
    });
  } else if ((raw.motif?.id === "custom" || raw.motif?.id === "upload") && raw.layout?.motif) {
    uploads.push({
      id: "upload-1",
      label: raw.motif.label || "Uploaded artwork",
      layout: raw.layout.motif,
      threshold: raw.motif.threshold ?? null,
      artworkHash: null,
    });
  }

  const firstText = texts[0];
  const firstMotif = motifs[0];
  const firstUpload = uploads[0];
  return {
    ...raw,
    text: firstText?.text ?? "",
    font: firstText?.font ?? legacyFont,
    texts,
    motifs,
    uploads,
    layout: {
      text: firstText?.layout ?? null,
      motif: firstMotif?.layout ?? firstUpload?.layout ?? null,
    },
    motif: firstMotif
      ? { id: firstMotif.motifId, label: firstMotif.label, threshold: null }
      : firstUpload
        ? { id: "custom", label: firstUpload.label, threshold: firstUpload.threshold }
        : null,
  };
}

export function artworkBoxes(design: NormalizedDesign): LayerBox[] {
  return [
    ...design.texts.map((layer) => layer.layout),
    ...design.motifs.map((layer) => layer.layout),
    ...design.uploads.map((layer) => layer.layout),
  ];
}

export function designFingerprint(design: NormalizedDesign): string {
  const texts = design.texts
    .filter((layer) => layer.text.trim())
    .map((layer) => `${layer.font.id}\n${layer.text.trim().replace(/\s+/g, " ")}`)
    .sort();
  const motifs = design.motifs.map((layer) => layer.motifId).sort();
  const uploads = design.uploads
    .map((layer) => layer.artworkHash)
    .filter((hash): hash is string => Boolean(hash))
    .sort();
  return JSON.stringify({ texts, motifs, uploads });
}

export function layerLimitError(textCount: number, motifCount: number): string | null {
  const config = pricingConfig();
  if (textCount > config.maxTextPerPiece) {
    return `A piece can have at most ${config.maxTextPerPiece} text layers.`;
  }
  if (motifCount > config.maxMotifsPerPiece) {
    return `A piece can have at most ${config.maxMotifsPerPiece} motifs.`;
  }
  return null;
}
