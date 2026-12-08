"use client";

import { forwardRef, useEffect, useImperativeHandle, useRef, type CSSProperties, type PointerEvent } from "react";

import type { Blank, EtchMode } from "@/lib/catalog";
import { monogramLetter } from "@/lib/catalog";
import { canonicalStageSize, safeRect, type LayerBox } from "@/lib/design-geometry";
import { pngDataUrlBytes } from "@/lib/design-geometry";
import { MAX_PREVIEW_BYTES, PREVIEW_PNG_MAX_CHARS } from "@/lib/config";

import { drawMotif } from "@/components/designer/draw-motif";
import { paintForLayer, type MotifLayerKind, type MotifPreview } from "@/lib/motif-preview";

export type StageHandle = {
  exportPng: () => Promise<string>;
};

type Face = { x: number; y: number; w: number; h: number; scale: number };

export type StageLayer = {
  id: string;
  kind: "text" | "motif" | "upload";
  text: string;
  fontFamily: string;
  motifId: string | null;
  box: LayerBox;
  image: HTMLImageElement | null;
  mask: HTMLCanvasElement | null;
};

type Drag =
  | { kind: "move"; id: string; origin: LayerBox; startPx: { x: number; y: number } }
  | { kind: "resize"; id: string; origin: LayerBox; startDist: number }
  | { kind: "rotate"; id: string; origin: LayerBox; startAngle: number };

const ETCH: Record<EtchMode, string> = {
  "frosted-glass": "rgba(255,255,255,0.94)",
  "char-wood": "#f3e2c4",
  "silver-reveal": "#f5f7f8",
  leather: "#f0d2b0",
  acrylic: "#f3efe6",
  other: "#f6f1e7",
};

export const EngravingStage = forwardRef<
  StageHandle,
  {
    blank: Blank;
    itemPhoto?: HTMLImageElement | null;
    layers: StageLayer[];
    selectedId: string | null;
    motifPreview?: MotifPreview;
    baseImage?: HTMLImageElement | null;
    showGuides: boolean;
    onSelect: (id: string) => void;
    onLayout: (id: string, box: LayerBox) => void;
    onRemove: (id: string) => void;
  }
>(function EngravingStage(
  {
    blank,
    itemPhoto = null,
    layers,
    selectedId,
    motifPreview = "colour",
    baseImage = null,
    showGuides,
    onSelect,
    onLayout,
    onRemove,
  },
  ref,
) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dragRef = useRef<Drag | null>(null);
  const propsRef = useRef({
    blank,
    itemPhoto,
    layers,
    selectedId,
    motifPreview,
    baseImage,
    showGuides,
    onSelect,
    onLayout,
    onRemove,
  });
  propsRef.current = {
    blank,
    itemPhoto,
    layers,
    selectedId,
    motifPreview,
    baseImage,
    showGuides,
    onSelect,
    onLayout,
    onRemove,
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let frame = 0;
    const paint = () => {
      const current = propsRef.current;
      const bounds = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const width = Math.max(1, Math.round(bounds.width * dpr));
      const height = Math.max(1, Math.round(bounds.height * dpr));
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      drawStage(ctx, bounds.width, bounds.height, dpr, current, "edit");
    };
    const schedule = () => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(paint);
    };
    schedule();
    const observer = new ResizeObserver(schedule);
    observer.observe(canvas);
    const onFonts = () => schedule();
    document.fonts.addEventListener("loadingdone", onFonts);
    void document.fonts.ready.then(onFonts);
    return () => {
      window.cancelAnimationFrame(frame);
      observer.disconnect();
      document.fonts.removeEventListener("loadingdone", onFonts);
    };
  }, [
    blank,
    itemPhoto,
    baseImage,
    layers,
    selectedId,
    motifPreview,
    showGuides,
  ]);

  useImperativeHandle(ref, () => ({
    async exportPng() {
      await document.fonts.ready;
      const families = propsRef.current.layers.map((layer) => layer.fontFamily).filter(Boolean);
      await Promise.all(families.map((family) => document.fonts.load(`500 64px ${family}`).catch(() => undefined)));
      let width = 600;
      let url = "";
      while (width >= 96) {
        const size = canonicalStageSize(propsRef.current.blank, width);
        const canvas = document.createElement("canvas");
        canvas.width = size.width;
        canvas.height = size.height;
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("Preview failed");
        drawStage(ctx, size.width, size.height, 1, propsRef.current, "export");
        url = canvas.toDataURL("image/png");
        const bytes = pngDataUrlBytes(url);
        if (bytes != null && bytes <= MAX_PREVIEW_BYTES && url.length <= PREVIEW_PNG_MAX_CHARS) return url;
        width = Math.round(width * 0.75);
      }
      if (!url) throw new Error("Preview failed");
      if (url.length > PREVIEW_PNG_MAX_CHARS) throw new Error("The proof image is too large to send.");
      return url;
    },
  }));

  function pointFrom(event: PointerEvent<HTMLCanvasElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    return {
      x: event.clientX - bounds.left,
      y: event.clientY - bounds.top,
    };
  }

  function onPointerDown(event: PointerEvent<HTMLCanvasElement>) {
    const current = propsRef.current;
    const point = pointFrom(event);
    const face = faceRect(event.currentTarget.clientWidth, event.currentTarget.clientHeight, current.blank);
    const hit = hitTest(point, face, current.layers, current.selectedId);
    if (!hit) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    if (hit.handle === "remove") {
      current.onRemove(hit.id);
      return;
    }
    current.onSelect(hit.id);
    const origin = current.layers.find((layer) => layer.id === hit.id)?.box;
    if (!origin) return;
    if (hit.handle === "move") {
      dragRef.current = { kind: "move", id: hit.id, origin, startPx: point };
      return;
    }
    const geom = layerGeometry(origin, face);
    if (hit.handle === "resize") {
      dragRef.current = {
        kind: "resize",
        id: hit.id,
        origin,
        startDist: Math.max(12, Math.hypot(point.x - geom.cx, point.y - geom.cy)),
      };
      return;
    }
    dragRef.current = {
      kind: "rotate",
      id: hit.id,
      origin,
      startAngle: Math.atan2(point.y - geom.cy, point.x - geom.cx),
    };
  }

  function onPointerMove(event: PointerEvent<HTMLCanvasElement>) {
    const drag = dragRef.current;
    if (!drag) return;
    event.preventDefault();
    const current = propsRef.current;
    const point = pointFrom(event);
    const face = faceRect(event.currentTarget.clientWidth, event.currentTarget.clientHeight, current.blank);
    const geom = layerGeometry(drag.origin, face);
    let next: LayerBox = drag.origin;
    if (drag.kind === "move") {
      next = {
        ...drag.origin,
        cxMm: drag.origin.cxMm + (point.x - drag.startPx.x) / face.scale,
        cyMm: drag.origin.cyMm + (point.y - drag.startPx.y) / face.scale,
      };
    } else if (drag.kind === "resize") {
      const dist = Math.hypot(point.x - geom.cx, point.y - geom.cy);
      const scale = dist / drag.startDist;
      next = {
        ...drag.origin,
        widthMm: drag.origin.widthMm * scale,
        heightMm: drag.origin.heightMm * scale,
      };
    } else {
      const angle = Math.atan2(point.y - geom.cy, point.x - geom.cx);
      next = {
        ...drag.origin,
        rotationDeg: drag.origin.rotationDeg + ((angle - drag.startAngle) * 180) / Math.PI,
      };
    }
    current.onLayout(drag.id, clampBox(next, current.blank));
  }

  function endDrag() {
    dragRef.current = null;
  }

  const size = canonicalStageSize(blank);

  return (
    // Phones: fill the fixed-height canvas box so the whole face fits (QA-M1). Desktop: keep the piece's
    // aspect ratio, but never taller than the space above the sticky Review bar (QA-D2); the face then
    // fits by height and is centred.
    <div
      className="relative h-full w-full lg:h-auto lg:max-h-[calc(100dvh-13rem)] lg:[aspect-ratio:var(--stage-aspect)]"
      style={{ "--stage-aspect": `${size.width} / ${size.height}` } as CSSProperties}
    >
      <canvas
        ref={canvasRef}
        aria-label="Engraving preview. Drag a layer to move it. Use the corner handle to resize and the top handle to rotate."
        className="absolute inset-0 h-full w-full touch-none"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
      />
    </div>
  );
});

function faceRect(width: number, height: number, blank: Blank): Face {
  const padX = width * 0.08;
  const padY = height * 0.1;
  const scale = Math.min((width - padX * 2) / blank.faceWidthMm, (height - padY * 2) / blank.faceHeightMm);
  const w = blank.faceWidthMm * scale;
  const h = blank.faceHeightMm * scale;
  return { x: (width - w) / 2, y: (height - h) / 2, w, h, scale };
}

function layerGeometry(box: LayerBox, face: Face) {
  return {
    cx: face.x + box.cxMm * face.scale,
    cy: face.y + box.cyMm * face.scale,
    w: box.widthMm * face.scale,
    h: box.heightMm * face.scale,
    rot: (box.rotationDeg * Math.PI) / 180,
  };
}

/** Font size and drawn width of a text layer: 78% of the box height, shrunk to fit 94% of its width. */
function fitText(ctx: CanvasRenderingContext2D, shown: string, family: string, width: number, height: number) {
  let size = Math.max(8, height * 0.78);
  ctx.font = `500 ${size}px ${family}`;
  const measured = ctx.measureText(shown).width;
  if (measured > width * 0.94) {
    size *= (width * 0.94) / Math.max(measured, 1);
    ctx.font = `500 ${size}px ${family}`;
    return { size, width: width * 0.94 };
  }
  return { size, width: measured };
}

let measureContext: CanvasRenderingContext2D | null = null;

/**
 * The frame the customer grabs. A text box can be much wider than its words, so the
 * frame and handles hug the drawn text instead (QA-H1). The layout box is unchanged.
 */
function frameGeometry(layer: StageLayer, face: Face) {
  const geom = layerGeometry(layer.box, face);
  if (layer.kind !== "text" || typeof document === "undefined") return geom;
  measureContext ??= document.createElement("canvas").getContext("2d");
  if (!measureContext) return geom;
  const shown = layer.text.trim() || "Your text";
  const { width } = fitText(measureContext, shown, layer.fontFamily || "serif", geom.w, geom.h);
  return { ...geom, w: Math.min(geom.w, Math.max(width + 12, 24)) };
}

function clampBox(box: LayerBox, blank: Blank): LayerBox {
  const widthMm = clamp(box.widthMm, 4, blank.faceWidthMm);
  const heightMm = clamp(box.heightMm, 3, blank.faceHeightMm);
  return {
    rotationDeg: box.rotationDeg,
    widthMm,
    heightMm,
    cxMm: clamp(box.cxMm, widthMm / 5, blank.faceWidthMm - widthMm / 5),
    cyMm: clamp(box.cyMm, heightMm / 5, blank.faceHeightMm - heightMm / 5),
  };
}

function clamp(value: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.min(max, Math.max(min, value));
}

function hitTest(
  point: { x: number; y: number },
  face: Face,
  layers: StageLayer[],
  selectedId: string | null,
): { id: string; handle: "move" | "resize" | "rotate" | "remove" } | null {
  const selected = layers.find((layer) => layer.id === selectedId);
  if (selected) {
    const handle = hitHandles(point, frameGeometry(selected, face));
    if (handle) return { id: selected.id, handle };
  }
  for (let index = layers.length - 1; index >= 0; index -= 1) {
    const layer = layers[index];
    if (insideLayer(point, frameGeometry(layer, face))) return { id: layer.id, handle: "move" };
  }
  return null;
}

function hitHandles(
  point: { x: number; y: number },
  geom: ReturnType<typeof layerGeometry>,
): "resize" | "rotate" | "remove" | null {
  const radius = 22;
  const rotate = localPoint(geom, 0, -geom.h / 2 - 26);
  if (Math.hypot(point.x - rotate.x, point.y - rotate.y) <= radius) return "rotate";
  const remove = localPoint(geom, geom.w / 2, -geom.h / 2);
  if (Math.hypot(point.x - remove.x, point.y - remove.y) <= radius) return "remove";
  const scale = localPoint(geom, geom.w / 2, geom.h / 2);
  if (Math.hypot(point.x - scale.x, point.y - scale.y) <= radius) return "resize";
  return null;
}

function insideLayer(point: { x: number; y: number }, geom: ReturnType<typeof layerGeometry>): boolean {
  const cos = Math.cos(-geom.rot);
  const sin = Math.sin(-geom.rot);
  const dx = point.x - geom.cx;
  const dy = point.y - geom.cy;
  const x = dx * cos - dy * sin;
  const y = dx * sin + dy * cos;
  return Math.abs(x) <= geom.w / 2 + 6 && Math.abs(y) <= geom.h / 2 + 6;
}

function localPoint(geom: ReturnType<typeof layerGeometry>, dx: number, dy: number) {
  const cos = Math.cos(geom.rot);
  const sin = Math.sin(geom.rot);
  return { x: geom.cx + dx * cos - dy * sin, y: geom.cy + dx * sin + dy * cos };
}

type DrawInput = {
  blank: Blank;
  itemPhoto: HTMLImageElement | null;
  layers: StageLayer[];
  selectedId: string | null;
  motifPreview: MotifPreview;
  baseImage: HTMLImageElement | null;
  showGuides: boolean;
};

function drawStage(
  ctx: CanvasRenderingContext2D,
  cssWidth: number,
  cssHeight: number,
  dpr: number,
  input: DrawInput,
  mode: "edit" | "export",
) {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssWidth, cssHeight);
  const face = faceRect(cssWidth, cssHeight, input.blank);
  const productPhoto = input.baseImage ?? input.itemPhoto;
  drawMaterial(ctx, cssWidth, cssHeight, face, input.blank, productPhoto);
  const etch = productPhoto && input.blank.etch === "char-wood" ? "#2a1810" : ETCH[input.blank.etch];
  ctx.save();
  ctx.beginPath();
  ctx.rect(face.x, face.y, face.w, face.h);
  ctx.clip();
  const letter = monogramLetter(input.layers.filter((layer) => layer.kind === "text").map((layer) => layer.text).join(" "));
  for (const layer of input.layers) {
    if (layer.kind !== "text" && mode === "export" && layer.kind === "motif" && !layer.motifId) continue;
    drawLayer(ctx, face, layer.box, () => {
      if (layer.kind === "text") {
        if (!layer.text.trim() && mode !== "edit") return;
        drawEngravedText(ctx, input, face, mode, layer);
        return;
      }
      const kind: MotifLayerKind = layer.kind === "upload" ? "upload" : "builtin";
      const paint = paintForLayer(kind, input.motifPreview, mode);
      if (paint === "colour" && layer.image) {
        drawColourUpload(ctx, layer.image, layer.box, face);
        return;
      }
      if (layer.kind === "upload" && layer.mask) {
        drawMask(ctx, layer.mask, layer.box, face, etch);
        return;
      }
      if (layer.motifId && layer.motifId !== "custom") {
        ctx.fillStyle = etch;
        ctx.strokeStyle = etch;
        drawMotif(ctx, layer.motifId, layer.box.widthMm * face.scale, layer.box.heightMm * face.scale, letter, layer.fontFamily || "serif");
      }
    });
  }
  if (mode === "edit" && input.showGuides) {
    drawGuide(ctx, face, input.blank);
    for (const layer of input.layers) {
      if (layer.id === input.selectedId) continue;
      drawFaintOutline(ctx, frameGeometry(layer, face));
    }
  }
  ctx.restore();

  if (mode === "edit") {
    const selected = input.layers.find((layer) => layer.id === input.selectedId);
    if (selected) drawSelection(ctx, frameGeometry(selected, face));
  }
}

function drawLayer(ctx: CanvasRenderingContext2D, face: Face, box: LayerBox, paint: () => void) {
  const geom = layerGeometry(box, face);
  ctx.save();
  ctx.translate(geom.cx, geom.cy);
  ctx.rotate(geom.rot);
  paint();
  ctx.restore();
}

function drawEngravedText(
  ctx: CanvasRenderingContext2D,
  input: DrawInput,
  face: Face,
  mode: "edit" | "export",
  layer: { text: string; fontFamily: string; box: LayerBox },
) {
  const content = layer.text.trim();
  const shown = content || (mode === "edit" ? "Your text" : "");
  if (!shown) return;
  const width = layer.box.widthMm * face.scale;
  const height = layer.box.heightMm * face.scale;
  const family = layer.fontFamily || "serif";
  const etch = input.baseImage && input.blank.etch === "char-wood" ? "#2a1810" : ETCH[input.blank.etch];
  ctx.fillStyle = content ? etch : "rgba(243,226,196,0.45)";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  fitText(ctx, shown, family, width, height);
  ctx.fillText(shown, 0, 0);
}

function drawColourUpload(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement,
  box: LayerBox,
  face: Face,
) {
  const w = box.widthMm * face.scale;
  const h = box.heightMm * face.scale;
  ctx.save();
  ctx.globalAlpha = 1;
  ctx.drawImage(image, -w / 2, -h / 2, w, h);
  ctx.strokeStyle = "#f2af48";
  ctx.lineWidth = 1;
  ctx.setLineDash([3, 2]);
  ctx.strokeRect(-w / 2, -h / 2, w, h);
  ctx.restore();
}

function drawMask(
  ctx: CanvasRenderingContext2D,
  mask: HTMLCanvasElement,
  box: LayerBox,
  face: Face,
  color: string,
) {
  const w = box.widthMm * face.scale;
  const h = box.heightMm * face.scale;
  const scratch = document.createElement("canvas");
  scratch.width = Math.max(1, Math.round(w));
  scratch.height = Math.max(1, Math.round(h));
  const g = scratch.getContext("2d");
  if (!g) return;
  g.drawImage(mask, 0, 0, scratch.width, scratch.height);
  g.globalCompositeOperation = "source-in";
  g.fillStyle = color;
  g.fillRect(0, 0, scratch.width, scratch.height);
  ctx.drawImage(scratch, -w / 2, -h / 2, w, h);
}

function drawGuide(ctx: CanvasRenderingContext2D, face: Face, blank: Blank) {
  const safe = safeRect(blank);
  ctx.save();
  ctx.strokeStyle = "rgba(242,175,72,0.95)";
  ctx.lineWidth = 1.25;
  ctx.setLineDash([5, 4]);
  ctx.strokeRect(face.x + safe.x * face.scale, face.y + safe.y * face.scale, safe.w * face.scale, safe.h * face.scale);
  ctx.restore();
}

function drawFaintOutline(ctx: CanvasRenderingContext2D, geom: ReturnType<typeof layerGeometry>) {
  ctx.save();
  ctx.strokeStyle = "rgba(236,205,140,0.35)";
  ctx.lineWidth = 1;
  roundedRect(ctx, geom, geom.w, geom.h);
  ctx.stroke();
  ctx.restore();
}

function drawSelection(ctx: CanvasRenderingContext2D, geom: ReturnType<typeof layerGeometry>) {
  ctx.save();
  ctx.strokeStyle = "#f2af48";
  ctx.fillStyle = "#211912";
  ctx.lineWidth = 1;
  ctx.setLineDash([3, 2]);
  roundedRect(ctx, geom, geom.w, geom.h);
  ctx.stroke();
  ctx.setLineDash([]);
  const rotate = localPoint(geom, 0, -geom.h / 2 - 26);
  const top = localPoint(geom, 0, -geom.h / 2);
  ctx.beginPath();
  ctx.moveTo(top.x, top.y);
  ctx.lineTo(rotate.x, rotate.y);
  ctx.stroke();
  dot(ctx, rotate.x, rotate.y);
  dot(ctx, localPoint(geom, geom.w / 2, geom.h / 2).x, localPoint(geom, geom.w / 2, geom.h / 2).y);
  const remove = localPoint(geom, geom.w / 2, -geom.h / 2);
  ctx.beginPath();
  ctx.arc(remove.x, remove.y, 8, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(remove.x - 3, remove.y - 3);
  ctx.lineTo(remove.x + 3, remove.y + 3);
  ctx.moveTo(remove.x + 3, remove.y - 3);
  ctx.lineTo(remove.x - 3, remove.y + 3);
  ctx.stroke();
  ctx.restore();
}

function roundedRect(ctx: CanvasRenderingContext2D, geom: ReturnType<typeof layerGeometry>, w: number, h: number) {
  ctx.save();
  // Start a new path: the face clip and earlier outlines are still on the current path.
  ctx.beginPath();
  ctx.translate(geom.cx, geom.cy);
  ctx.rotate(geom.rot);
  ctx.rect(-w / 2, -h / 2, w, h);
  ctx.restore();
}

function dot(ctx: CanvasRenderingContext2D, x: number, y: number) {
  ctx.beginPath();
  ctx.arc(x, y, 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
}

function drawMaterial(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  face: Face,
  blank: Blank,
  itemPhoto: HTMLImageElement | null,
) {
  ctx.fillStyle = "#140e0a";
  ctx.fillRect(0, 0, width, height);
  const pad = 10;
  const x = face.x - pad;
  const y = face.y - pad;
  const w = face.w + pad * 2;
  const h = face.h + pad * 2;

  if (blank.etch === "frosted-glass") {
    const glass = ctx.createLinearGradient(face.x, face.y, face.x + face.w, face.y + face.h);
    glass.addColorStop(0, "#d5dee6");
    glass.addColorStop(0.45, "#f7fbfd");
    glass.addColorStop(1, "#c5d0d8");
    ctx.fillStyle = glass;
    round(ctx, x, y, w, h, 18);
    ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,0.45)";
    round(ctx, face.x + face.w * 0.12, face.y + 6, face.w * 0.16, face.h - 12, 12);
    ctx.fill();
    paintItemPhoto(ctx, face, itemPhoto);
    return;
  }

  if (blank.etch === "leather") {
    ctx.fillStyle = "#4a2a22";
    round(ctx, x, y, w, h, 16);
    ctx.fill();
    paintItemPhoto(ctx, face, itemPhoto);
    return;
  }
  if (blank.etch === "acrylic") {
    const sheet = ctx.createLinearGradient(face.x, face.y, face.x + face.w, face.y + face.h);
    sheet.addColorStop(0, "#f7f1e6");
    sheet.addColorStop(1, "#d9d0c2");
    ctx.fillStyle = sheet;
    round(ctx, x, y, w, h, 12);
    ctx.fill();
    paintItemPhoto(ctx, face, itemPhoto);
    return;
  }
  if (blank.etch === "other") {
    ctx.fillStyle = "#2a241e";
    round(ctx, x, y, w, h, 12);
    ctx.fill();
    paintItemPhoto(ctx, face, itemPhoto);
    return;
  }
  if (blank.etch === "silver-reveal") {
    const metal = ctx.createLinearGradient(face.x, face.y, face.x + face.w, face.y);
    metal.addColorStop(0, "#2a2e32");
    metal.addColorStop(0.35, "#4a5158");
    metal.addColorStop(0.5, "#6d767e");
    metal.addColorStop(1, "#2c3136");
    ctx.fillStyle = metal;
    round(ctx, x, y, w, h, Math.min(28, h / 2));
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.18)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(face.x + 8, face.y + face.h * 0.22);
    ctx.lineTo(face.x + face.w - 8, face.y + face.h * 0.22);
    ctx.stroke();
    paintItemPhoto(ctx, face, itemPhoto);
    return;
  }

  const wood = ctx.createLinearGradient(face.x, face.y, face.x, face.y + face.h);
  wood.addColorStop(0, "#3a2c20");
  wood.addColorStop(0.5, "#2a1d14");
  wood.addColorStop(1, "#1c130e");
  ctx.fillStyle = wood;
  round(ctx, x, y, w, h, blank.sku === "QE-BO-1" ? 10 : 14);
  ctx.fill();
  ctx.strokeStyle = "rgba(243,226,196,0.08)";
  ctx.lineWidth = 1;
  for (let line = 0; line < 7; line += 1) {
    const yy = face.y + ((line + 1) / 8) * face.h;
    ctx.beginPath();
    ctx.moveTo(face.x + 6, yy);
    ctx.bezierCurveTo(face.x + face.w * 0.3, yy - 3, face.x + face.w * 0.7, yy + 3, face.x + face.w - 6, yy);
    ctx.stroke();
  }

  paintItemPhoto(ctx, face, itemPhoto);
}

function paintItemPhoto(
  ctx: CanvasRenderingContext2D,
  face: Face,
  itemPhoto: HTMLImageElement | null,
) {
  if (!itemPhoto) return;
  const scale = Math.min(face.w / itemPhoto.width, face.h / itemPhoto.height);
  const photoW = itemPhoto.width * scale;
  const photoH = itemPhoto.height * scale;
  ctx.save();
  ctx.beginPath();
  ctx.rect(face.x, face.y, face.w, face.h);
  ctx.clip();
  ctx.drawImage(itemPhoto, face.x + (face.w - photoW) / 2, face.y + (face.h - photoH) / 2, photoW, photoH);
  ctx.restore();
}

function round(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}
