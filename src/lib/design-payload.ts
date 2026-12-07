import type { LayerBox } from "@/lib/design-geometry";
import type { StudioLayer, StudioText, StudioUpload } from "@/lib/studio-layers";

export type DesignLinePayload = {
  customerName: string;
  customerEmail: string | null;
  itemSku: string | null;
  bundleId: string | null;
  byo: {
    description: string;
    material: string;
    engravableWidthMm: number;
    engravableHeightMm: number;
    photoAttached: boolean;
  } | null;
  giftWrap: boolean;
  text: string;
  fontId: string;
  motifId: string | null;
  etchThreshold: number | null;
  layout: { text: LayerBox | null; motif: LayerBox | null };
  texts: Array<{ text: string; fontId: string; layout: LayerBox }>;
  motifs: Array<{ motifId: string; layout: LayerBox }>;
  uploads: Array<{ layout: LayerBox; etchThreshold: number | null; artworkHash?: string; engravingArtwork?: string | null }>;
  artwork?: Record<string, string>;
  customerNote: string | null;
  quantity: number;
  previewPng: string;
  uploadFingerprint: null;
};

function isBox(value: LayerBox | null | undefined): value is LayerBox {
  return Boolean(
    value &&
      Number.isFinite(value.cxMm) &&
      Number.isFinite(value.cyMm) &&
      Number.isFinite(value.widthMm) &&
      Number.isFinite(value.heightMm) &&
      Number.isFinite(value.rotationDeg),
  );
}

/** The body one designer line sends. Empty artwork is omitted. A deleted motif is not sent. */
export function serializeDesignLine(input: {
  customerName: string;
  customerEmail: string | null;
  itemSku: string | null;
  bundleId: string | null;
  byo: DesignLinePayload["byo"];
  giftWrap: boolean;
  layers: StudioLayer[];
  customerNote: string | null;
  quantity: number;
  previewPng: string;
}): DesignLinePayload {
  const texts = input.layers
    .filter((layer): layer is StudioText => layer.type === "text" && Boolean(layer.text.trim()) && isBox(layer.layout))
    .map((layer) => ({ text: layer.text, fontId: layer.fontId, layout: layer.layout }));
  const motifs = input.layers
    .filter((layer): layer is Extract<StudioLayer, { type: "motif" }> => layer.type === "motif" && Boolean(layer.motifId) && isBox(layer.layout))
    .map((layer) => ({ motifId: layer.motifId, layout: layer.layout }));
  const uploadLayers = input.layers.filter(
    (layer): layer is StudioUpload => layer.type === "upload" && Boolean(layer.artwork) && isBox(layer.layout),
  );
  const artwork: Record<string, string> = {};
  const uploads = uploadLayers.map((layer) => {
    if (layer.artworkHash && layer.artwork) artwork[layer.artworkHash] = layer.artwork;
    return {
      layout: layer.layout,
      etchThreshold: layer.threshold,
      ...(layer.artworkHash ? { artworkHash: layer.artworkHash } : { engravingArtwork: layer.artwork }),
    };
  });
  const firstText = texts[0];
  const firstMotif = motifs[0];
  const firstUpload = uploadLayers[0];
  const line: DesignLinePayload = {
    customerName: input.customerName,
    customerEmail: input.customerEmail,
    itemSku: input.itemSku,
    bundleId: input.bundleId,
    byo: input.byo,
    giftWrap: input.giftWrap,
    text: firstText?.text ?? "",
    fontId: firstText?.fontId ?? "great-vibes",
    motifId: firstMotif?.motifId ?? (firstUpload ? "custom" : null),
    etchThreshold: firstUpload?.threshold ?? null,
    layout: {
      text: firstText?.layout ?? null,
      motif: firstMotif?.layout ?? firstUpload?.layout ?? null,
    },
    texts,
    motifs,
    uploads,
    customerNote: input.customerNote,
    quantity: input.quantity,
    previewPng: input.previewPng,
    uploadFingerprint: null,
  };
  if (Object.keys(artwork).length > 0) line.artwork = artwork;
  return line;
}
