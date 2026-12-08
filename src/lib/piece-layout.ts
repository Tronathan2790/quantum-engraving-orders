import type { Blank } from "@/lib/catalog";
import { boxOutsideSafe, initialLayers, layerCorners, safeRect, type LayerBox } from "@/lib/design-geometry";

/** Offset for each new layer from the one before (designer-v2 spec). */
export const PLACEMENT_OFFSET_MM = 6;
/** Smallest box the canvas allows; a fit that needs smaller is not possible. */
const MIN_WIDTH_MM = 4;
const MIN_HEIGHT_MM = 3;

type Sized = Pick<LayerBox, "widthMm" | "heightMm" | "rotationDeg">;
type Placed = { id?: string; type: string; layout: LayerBox };

/** Ids of the starter layers the studio creates itself (legacyDraft). */
const STARTER_IDS: Record<string, string> = { text: "text-1", motif: "motif-1" };

export function boxFits(blank: Blank, box: LayerBox): boolean {
  return !boxOutsideSafe(blank, box);
}

export function safeCentre(blank: Blank): { x: number; y: number } {
  const safe = safeRect(blank);
  return { x: safe.x + safe.w / 2, y: safe.y + safe.h / 2 };
}

/**
 * A new layer: the first goes in the centre of the safe area. Later ones try the
 * previous centre +6/+6 mm, then -6/-6 mm, then the safe-area centre. If none fits,
 * it stays visibly centred at full size and the safe-area warning shows (never a silent shrink).
 */
export function placeNewBox(blank: Blank, size: Sized, previous: LayerBox | null): LayerBox {
  const centre = safeCentre(blank);
  const centred: LayerBox = { ...size, cxMm: centre.x, cyMm: centre.y };
  if (!previous) return centred;
  const candidates: LayerBox[] = [PLACEMENT_OFFSET_MM, -PLACEMENT_OFFSET_MM].map((offset) => ({
    ...size,
    cxMm: previous.cxMm + offset,
    cyMm: previous.cyMm + offset,
  }));
  return [...candidates, centred].find((box) => boxFits(blank, box)) ?? centred;
}

/**
 * Upload sizing (spec §2.4): centred, fitted uniformly in a square 60% of the shorter
 * safe side, at least 8 mm, and never more than 96% of the safe width or height.
 */
export function uploadBox(
  blank: Pick<Blank, "safeWidthMm" | "safeHeightMm">,
  aspect: number,
  at: { cxMm: number; cyMm: number; rotationDeg: number },
): LayerBox {
  const ratio = Math.max(0.05, Number.isFinite(aspect) && aspect > 0 ? aspect : 1);
  const cap = Math.max(8, Math.min(blank.safeWidthMm, blank.safeHeightMm) * 0.6);
  let widthMm = cap;
  let heightMm = cap / ratio;
  if (heightMm > cap) {
    heightMm = cap;
    widthMm = cap * ratio;
  }
  widthMm = Math.min(widthMm, blank.safeWidthMm * 0.96);
  heightMm = widthMm / ratio;
  if (heightMm > blank.safeHeightMm * 0.96) {
    heightMm = blank.safeHeightMm * 0.96;
    widthMm = heightMm * ratio;
  }
  return { ...at, widthMm: Math.max(8, widthMm), heightMm: Math.max(8, heightMm) };
}

/**
 * Switching piece keeps each layer's mm size, rotation and the arrangement, and moves
 * the whole group by the change in safe-area centre. Nothing is scaled or clamped, so
 * a layer may end up outside; the studio then warns and offers Preview fit / Undo switch.
 * Uploads move the same way (spec 2.6 re-centring is unresolved, see below). The untouched
 * starter layout (nothing placed by the customer) takes the new piece's starter layout instead.
 */
function sameBox(a: LayerBox, b: LayerBox): boolean {
  const near = (x: number, y: number) => Math.abs(x - y) < 0.01;
  return near(a.cxMm, b.cxMm) && near(a.cyMm, b.cyMm) && near(a.widthMm, b.widthMm) && near(a.heightMm, b.heightMm) && near(a.rotationDeg, b.rotationDeg);
}

/**
 * True when nobody has placed anything yet: the layers are only the studio's own starter
 * text and/or starter motif, still exactly where the studio put them (typing text does not
 * move it). Added layers and uploads never count, so they are never reset (Design Lead, 8 Dec).
 */
export function isStarterLayout(blank: Blank, layers: readonly Placed[]): boolean {
  if (!layers.length) return false;
  const starter = initialLayers(blank);
  const kinds = layers.map((layer) => layer.type);
  if (kinds.filter((kind) => kind === "text").length > 1 || kinds.filter((kind) => kind === "motif").length > 1) return false;
  if (layers.some((layer) => layer.id !== undefined && layer.id !== STARTER_IDS[layer.type])) return false;
  return layers.every(
    (layer) =>
      (layer.type === "text" && sameBox(layer.layout, starter.text)) ||
      (layer.type === "motif" && sameBox(layer.layout, starter.motif)),
  );
}

export function remapForPiece<L extends Placed>(from: Blank, to: Blank, layers: L[]): L[] {
  // The studio's own starter layout was never adjusted, so the new piece gets its starter layout.
  if (isStarterLayout(from, layers)) {
    const starter = initialLayers(to);
    return layers.map((layer) => ({ ...layer, layout: layer.type === "text" ? starter.text : starter.motif }));
  }
  const a = safeCentre(from);
  const b = safeCentre(to);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  // Uploads move with the group too. Spec 2.6's re-centre at 60% conflicts with "placement is
  // not lost" and is waiting for Jason, so a customer's upload placement is kept meanwhile.
  return layers.map((layer) => ({ ...layer, layout: { ...layer.layout, cxMm: layer.layout.cxMm + dx, cyMm: layer.layout.cyMm + dy } }));
}

function groupBounds(boxes: LayerBox[]) {
  const points = boxes.flatMap((box) => layerCorners(box));
  const minX = Math.min(...points.map((point) => point.x));
  const minY = Math.min(...points.map((point) => point.y));
  const maxX = Math.max(...points.map((point) => point.x));
  const maxY = Math.max(...points.map((point) => point.y));
  return { minX, minY, maxX, maxY, cx: (minX + maxX) / 2, cy: (minY + maxY) / 2 };
}

function shift(boxes: LayerBox[], dx: number, dy: number): LayerBox[] {
  return boxes.map((box) => ({ ...box, cxMm: box.cxMm + dx, cyMm: box.cyMm + dy }));
}

/**
 * The layout "Preview fit" proposes: first move the group as little as needed, then
 * centre it, and only if that is not enough scale the whole group uniformly. Returns
 * null when even the smallest allowed size cannot fit, so the customer must adjust by hand.
 * `counts` marks the layers that will be engraved; all layers move together.
 */
export function proposeFit(blank: Blank, boxes: LayerBox[], counts: boolean[] = boxes.map(() => true)): LayerBox[] | null {
  const engraved = (list: LayerBox[]) => list.filter((_, index) => counts[index] !== false);
  const fits = (list: LayerBox[]) => engraved(list).every((box) => boxFits(blank, box));
  if (!engraved(boxes).length || fits(boxes)) return boxes;

  const safe = safeRect(blank);
  const bounds = groupBounds(engraved(boxes));
  const width = bounds.maxX - bounds.minX;
  const height = bounds.maxY - bounds.minY;
  if (width <= safe.w && height <= safe.h) {
    const dx = bounds.minX < safe.x ? safe.x - bounds.minX : bounds.maxX > safe.x + safe.w ? safe.x + safe.w - bounds.maxX : 0;
    const dy = bounds.minY < safe.y ? safe.y - bounds.minY : bounds.maxY > safe.y + safe.h ? safe.y + safe.h - bounds.maxY : 0;
    const moved = shift(boxes, dx, dy);
    if (fits(moved)) return moved;
  }
  const centre = safeCentre(blank);
  const centred = shift(boxes, centre.x - bounds.cx, centre.y - bounds.cy);
  if (fits(centred)) return centred;

  const scaled = (factor: number) =>
    boxes.map((box) => ({
      ...box,
      widthMm: box.widthMm * factor,
      heightMm: box.heightMm * factor,
      cxMm: centre.x + (box.cxMm - bounds.cx) * factor,
      cyMm: centre.y + (box.cyMm - bounds.cy) * factor,
    }));
  const smallest = Math.max(...engraved(boxes).map((box) => Math.max(MIN_WIDTH_MM / box.widthMm, MIN_HEIGHT_MM / box.heightMm)));
  if (smallest >= 1 || !fits(scaled(smallest))) return null;
  let lo = smallest;
  let hi = 1;
  for (let step = 0; step < 30; step += 1) {
    const mid = (lo + hi) / 2;
    if (fits(scaled(mid))) lo = mid;
    else hi = mid;
  }
  return scaled(lo);
}

/** Words for the piece-switch warning and fit preview (QE Design Lead, 8 Dec 2026). */
export const SWITCH_COPY = {
  warning: "Some of your design is outside the engraving area. Adjust it or preview a fit.",
  previewFit: "Preview fit",
  undoSwitch: "Undo switch",
  applyFit: "Apply fit",
  cancel: "Cancel",
  previewing: "Showing the proposed fit. Nothing changes until you apply it.",
  // Dev Lead wording, pending Design Lead review.
  cannotFit: "This design is too big to fit automatically. Move or resize the layers by hand.",
} as const;

/** True when two layer lists are the same objects in the same order (nothing edited since). */
export function sameLayers<L>(a: readonly L[], b: readonly L[]): boolean {
  return a.length === b.length && a.every((layer, index) => layer === b[index]);
}
