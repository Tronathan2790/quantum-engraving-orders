import type { Blank } from "@/lib/catalog";

export type LayerBox = {
  cxMm: number;
  cyMm: number;
  widthMm: number;
  heightMm: number;
  rotationDeg: number;
};

export type SafeAreaStatus = "inside" | "outside";

const EDGE_TOLERANCE_MM = 0.25;

export function safeRect(blank: Blank): { x: number; y: number; w: number; h: number } {
  return {
    x: (blank.faceWidthMm - blank.safeWidthMm) / 2,
    y: (blank.faceHeightMm - blank.safeHeightMm) / 2,
    w: blank.safeWidthMm,
    h: blank.safeHeightMm,
  };
}

export function layerCorners(box: LayerBox): Array<{ x: number; y: number }> {
  const rad = (box.rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const hw = box.widthMm / 2;
  const hh = box.heightMm / 2;
  return [
    [-hw, -hh],
    [hw, -hh],
    [hw, hh],
    [-hw, hh],
  ].map(([dx, dy]) => ({
    x: box.cxMm + dx * cos - dy * sin,
    y: box.cyMm + dx * sin + dy * cos,
  }));
}

/**
 * Every rotated corner must sit inside the safe rectangle. On a round face it must
 * also sit inside the face circle itself, with no extra margin (QE Design Lead, 8 Dec).
 */
export function boxOutsideSafe(blank: Blank, box: LayerBox): boolean {
  const safe = safeRect(blank);
  const corners = layerCorners(box);
  const outsideRect = corners.some(
    (point) =>
      point.x < safe.x - EDGE_TOLERANCE_MM ||
      point.y < safe.y - EDGE_TOLERANCE_MM ||
      point.x > safe.x + safe.w + EDGE_TOLERANCE_MM ||
      point.y > safe.y + safe.h + EDGE_TOLERANCE_MM,
  );
  if (outsideRect || blank.shape !== "round") return outsideRect;
  const radius = Math.min(blank.faceWidthMm, blank.faceHeightMm) / 2;
  const cx = blank.faceWidthMm / 2;
  const cy = blank.faceHeightMm / 2;
  return corners.some((point) => Math.hypot(point.x - cx, point.y - cy) > radius + EDGE_TOLERANCE_MM);
}

export function placementStatus(
  blank: Blank,
  text: LayerBox | null,
  motif: LayerBox | null,
  extra: Array<LayerBox | null | undefined> = [],
): SafeAreaStatus {
  const boxes = [text, motif, ...extra];
  if (boxes.some((box) => box && boxOutsideSafe(blank, box))) return "outside";
  return "inside";
}

export function initialLayers(blank: Blank): { text: LayerBox; motif: LayerBox } {
  const safe = safeRect(blank);
  const cy = safe.y + safe.h / 2;

  if (blank.safeHeightMm < 30) {
    const motifSize = Math.min(blank.safeHeightMm - 4, blank.safeWidthMm * 0.4, 14);
    const gap = 2;
    const textWidth = Math.max(4, blank.safeWidthMm - motifSize - gap - 2);
    return {
      text: {
        cxMm: safe.x + 1 + textWidth / 2,
        cyMm: cy,
        widthMm: textWidth,
        heightMm: blank.safeHeightMm - 2,
        rotationDeg: 0,
      },
      motif: {
        cxMm: safe.x + blank.safeWidthMm - 1 - motifSize / 2,
        cyMm: cy,
        widthMm: motifSize,
        heightMm: motifSize,
        rotationDeg: 0,
      },
    };
  }

  const textWidth = blank.safeWidthMm * 0.88;
  const textHeight = Math.min(blank.safeHeightMm * 0.32, 28);
  const motifSize = Math.min(blank.safeWidthMm, blank.safeHeightMm) * 0.38;
  return {
    text: {
      cxMm: safe.x + safe.w / 2,
      cyMm: safe.y + safe.h * 0.3,
      widthMm: textWidth,
      heightMm: textHeight,
      rotationDeg: 0,
    },
    motif: {
      cxMm: safe.x + safe.w / 2,
      cyMm: safe.y + safe.h * 0.7,
      widthMm: motifSize,
      heightMm: motifSize,
      rotationDeg: 0,
    },
  };
}

export function canonicalStageSize(blank: Blank, width = 600): { width: number; height: number } {
  const innerW = width * 0.84;
  const faceH = innerW / (blank.faceWidthMm / blank.faceHeightMm);
  const height = Math.round(Math.max(200, Math.min(760, faceH + 80)));
  return { width, height };
}

function mm(value: number): string {
  return value.toFixed(1);
}

export function describeBox(label: string, box: LayerBox | null): string {
  if (!box) return `${label}: none`;
  return `${label}: center ${mm(box.cxMm)}, ${mm(box.cyMm)} mm, size ${mm(box.widthMm)} x ${mm(box.heightMm)} mm, rotation ${mm(box.rotationDeg)} deg`;
}

export function formatWholeAud(cents: number): string {
  const dollars = cents / 100;
  if (Number.isInteger(dollars)) return `$${dollars}`;
  return `$${dollars.toFixed(2)}`;
}

/** Live price line, for example "$49 x 2 = $98 AUD" or "Quote on review". */
export function livePriceLabel(unitCents: number | null, quantity: number): string {
  if (unitCents == null) return "Quote on review";
  const total = unitCents * quantity;
  if (quantity === 1) return `${formatWholeAud(total)} AUD`;
  return `${formatWholeAud(unitCents)} x ${quantity} = ${formatWholeAud(total)} AUD`;
}

export function webhookTotalAud(cents: number | null): string {
  if (cents == null) return "Quote on review";
  return `$${(cents / 100).toFixed(2)} AUD`;
}

const PNG_DATA_URL = /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/;

export function pngDataUrlBytes(dataUrl: string): number | null {
  if (!PNG_DATA_URL.test(dataUrl)) return null;
  const b64 = dataUrl.slice("data:image/png;base64,".length);
  const padding = b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0;
  return Math.floor((b64.length * 3) / 4) - padding;
}
