export type MotifPreview = "colour" | "engraved";

export type MotifLayerKind = "builtin" | "upload";

export type MotifAdjust = "threshold" | "contrast" | "invert";

export type ArtworkDestination = "live" | "tray" | "proof" | "svg" | "slip";

export type EtchAdjustments = {
  threshold: number;
  contrast: number;
  invert: boolean;
};

export type PreviewMemory = {
  items: Record<string, MotifPreview>;
  lines: Record<string, MotifPreview>;
};

export type PreviewScope = {
  itemKey: string;
  lineId: string | null;
};

export const COLOUR_NOTE = "Colour shown for placement only. Your piece is laser engraved in one tone.";
export const ENGRAVED_NOTE = "Approximate engraved result. Final tone depends on the material.";
export const COLOUR_SUBTITLE = "Shown in colour - engraves in one tone";
export const ENGRAVED_SUBTITLE = "Approximate engraved result";
export const ADJUST_LABEL = "Adjusts the engraved look";
export const VISIBLE_BADGE = "Visible on preview";

export const DEFAULT_ETCH: EtchAdjustments = {
  threshold: 150,
  contrast: 100,
  invert: false,
};

const COPY = [COLOUR_NOTE, ENGRAVED_NOTE, COLOUR_SUBTITLE, ENGRAVED_SUBTITLE, ADJUST_LABEL, VISIBLE_BADGE, "Colour", "Engraved look"];

export function motifCopy(): readonly string[] {
  return COPY;
}

/** Customer uploads are the only motifs with a colour / engraved toggle. */
export function showMotifToggle(motifId: string | null | undefined): boolean {
  return motifId === "custom";
}

export function outputFor(destination: ArtworkDestination): "edit" | "export" {
  return destination === "live" ? "edit" : "export";
}

/**
 * Built-in motifs and text stay etch-tinted.
 * A colour upload is a live-preview placement aid. Proofs, tray thumbnails,
 * SVG, and the job slip always use the engraved mask.
 */
export function paintForLayer(
  kind: MotifLayerKind,
  preview: MotifPreview,
  output: "edit" | "export",
): "etch" | "colour" {
  if (kind !== "upload") return "etch";
  if (output === "export") return "etch";
  return preview === "colour" ? "colour" : "etch";
}

export function paintMotifLayers<T extends { kind: MotifLayerKind }>(
  layers: T[],
  preview: MotifPreview,
  output: "edit" | "export",
): Array<T & { paint: "etch" | "colour" }> {
  return layers.map((layer) => ({ ...layer, paint: paintForLayer(layer.kind, preview, output) }));
}

export function previewFor(memory: PreviewMemory, scope: PreviewScope): MotifPreview {
  if (scope.lineId && Object.prototype.hasOwnProperty.call(memory.lines, scope.lineId)) {
    return memory.lines[scope.lineId] ?? "colour";
  }
  return memory.items[scope.itemKey] ?? "colour";
}

export function rememberPreview(memory: PreviewMemory, scope: PreviewScope, view: MotifPreview): PreviewMemory {
  if (scope.lineId) {
    return { items: memory.items, lines: { ...memory.lines, [scope.lineId]: view } };
  }
  return { items: { ...memory.items, [scope.itemKey]: view }, lines: memory.lines };
}

/** Threshold, contrast, and invert edit the mask, so the preview follows that mask. */
export function previewAfterAdjust(memory: PreviewMemory, scope: PreviewScope, _adjust: MotifAdjust): PreviewMemory {
  return rememberPreview(memory, scope, "engraved");
}

/** Luma 0-255 becomes mask alpha. Contrast 100 and invert off match a plain threshold. */
export function etchAlpha(luma: number, adjust: EtchAdjustments): number {
  const factor = adjust.contrast / 100;
  let value = (luma - 128) * factor + 128;
  if (adjust.invert) value = 255 - value;
  value = Math.min(255, Math.max(0, value));
  return value < adjust.threshold ? 255 : 0;
}
