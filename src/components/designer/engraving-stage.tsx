"use client";

import { forwardRef, useEffect, useImperativeHandle, useRef, type PointerEvent } from "react";

import type { Blank, EtchMode } from "@/lib/catalog";
import { monogramLetter } from "@/lib/catalog";
import { canonicalStageSize, safeRect, type LayerBox } from "@/lib/design-geometry";
import { pngDataUrlBytes } from "@/lib/design-geometry";
import { MAX_PREVIEW_BYTES } from "@/lib/config";

import { drawMotif } from "@/components/designer/draw-motif";
import { paintForLayer, type MotifLayerKind, type MotifPreview } from "@/lib/motif-preview";

export type StageHandle = {
  exportPng: () => Promise<string>;
};

type LayerName = "text" | "motif";

type Face = { x: number; y: number; w: number; h: number; scale: number };

type Drag =
  | {
      kind: "move";
      layer: LayerName;
      origin: LayerBox;
      startPx: { x: number; y: number };
    }
  | {
      kind: "resize";
      layer: LayerName;
      origin: LayerBox;
      startDist: number;
    }
  | {
      kind: "rotate";
      layer: LayerName;
      origin: LayerBox;
      startAngle: number;
    };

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
    text: string;
    fontFamily: string;
    motifId: string | null;
    customMask: HTMLCanvasElement | null;
    customImage?: HTMLImageElement | null;
    motifPreview?: MotifPreview;
    baseImage?: HTMLImageElement | null;
    showGuides: boolean;
    textLayer: LayerBox;
    motifLayer: LayerBox;
    selected: LayerName;
    onSelect: (layer: LayerName) => void;
    onTextLayer: (box: LayerBox) => void;
    onMotifLayer: (box: LayerBox) => void;
  }
>(function EngravingStage(
  {
    blank,
    itemPhoto = null,
    text,
    fontFamily,
    motifId,
    customMask,
    customImage = null,
    motifPreview = "colour",
    baseImage = null,
    showGuides,
    textLayer,
    motifLayer,
    selected,
    onSelect,
    onTextLayer,
    onMotifLayer,
  },
  ref,
) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dragRef = useRef<Drag | null>(null);
  const propsRef = useRef({
    blank,
    itemPhoto,
    text,
    fontFamily,
    motifId,
    customMask,
    customImage,
    motifPreview,
    baseImage,
    showGuides,
    textLayer,
    motifLayer,
    selected,
    onSelect,
    onTextLayer,
    onMotifLayer,
  });
  propsRef.current = {
    blank,
    itemPhoto,
    text,
    fontFamily,
    motifId,
    customMask,
    customImage,
    motifPreview,
    baseImage,
    showGuides,
    textLayer,
    motifLayer,
    selected,
    onSelect,
    onTextLayer,
    onMotifLayer,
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
    text,
    fontFamily,
    motifId,
    customMask,
    customImage,
    motifPreview,
    showGuides,
    textLayer,
    motifLayer,
    selected,
  ]);

  useImperativeHandle(ref, () => ({
    async exportPng() {
      await document.fonts.ready;
      const family = propsRef.current.fontFamily;
      if (family) {
        await document.fonts.load(`500 64px ${family}`).catch(() => undefined);
      }
      let width = 600;
      let url = "";
      while (width >= 240) {
        const size = canonicalStageSize(propsRef.current.blank, width);
        const canvas = document.createElement("canvas");
        canvas.width = size.width;
        canvas.height = size.height;
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("Preview failed");
        drawStage(ctx, size.width, size.height, 1, propsRef.current, "export");
        url = canvas.toDataURL("image/png");
        const bytes = pngDataUrlBytes(url);
        if (bytes != null && bytes <= MAX_PREVIEW_BYTES) return url;
        width = Math.round(width * 0.8);
      }
      if (!url) throw new Error("Preview failed");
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
    const hit = hitTest(point, face, current);
    if (!hit) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    current.onSelect(hit.layer);
    const origin = hit.layer === "text" ? current.textLayer : current.motifLayer;
    if (hit.handle === "move") {
      dragRef.current = { kind: "move", layer: hit.layer, origin, startPx: point };
      return;
    }
    const geom = layerGeometry(origin, face);
    if (hit.handle === "resize") {
      dragRef.current = {
        kind: "resize",
        layer: hit.layer,
        origin,
        startDist: Math.max(12, Math.hypot(point.x - geom.cx, point.y - geom.cy)),
      };
      return;
    }
    dragRef.current = {
      kind: "rotate",
      layer: hit.layer,
      origin,
      startAngle: Math.atan2(point.y - geom.cy, point.x - geom.cx),
    };
  }

  function onPointerMove(event: PointerEvent<HTMLCanvasElement>) {
    const drag = dragRef.current;
    if (!drag) return;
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
    next = clampBox(next, current.blank);
    if (drag.layer === "text") current.onTextLayer(next);
    else current.onMotifLayer(next);
  }

  function endDrag() {
    dragRef.current = null;
  }

  const size = canonicalStageSize(blank);

  return (
    <div className="relative w-full" style={{ aspectRatio: `${size.width} / ${size.height}` }}>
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
  current: {
    textLayer: LayerBox;
    motifLayer: LayerBox;
    motifId: string | null;
    selected: LayerName;
  },
): { layer: LayerName; handle: "move" | "resize" | "rotate" } | null {
  const layers: LayerName[] = current.selected === "text" ? ["text", "motif"] : ["motif", "text"];
  const selectedBox = current.selected === "text" ? current.textLayer : current.motifLayer;
  const selectedActive = current.selected === "text" || current.motifId != null;
  if (selectedActive) {
    const handle = hitHandles(point, layerGeometry(selectedBox, face));
    if (handle) return { layer: current.selected, handle };
  }
  for (const layer of layers) {
    if (layer === "motif" && current.motifId == null) continue;
    const box = layer === "text" ? current.textLayer : current.motifLayer;
    if (insideLayer(point, layerGeometry(box, face))) return { layer, handle: "move" };
  }
  return null;
}

function hitHandles(point: { x: number; y: number }, geom: ReturnType<typeof layerGeometry>): "resize" | "rotate" | null {
  const rotate = localPoint(geom, 0, -geom.h / 2 - 26);
  if (Math.hypot(point.x - rotate.x, point.y - rotate.y) <= 16) return "rotate";
  const corners = [
    localPoint(geom, geom.w / 2, geom.h / 2),
    localPoint(geom, -geom.w / 2, geom.h / 2),
    localPoint(geom, geom.w / 2, -geom.h / 2),
    localPoint(geom, -geom.w / 2, -geom.h / 2),
  ];
  if (corners.some((corner) => Math.hypot(point.x - corner.x, point.y - corner.y) <= 16)) return "resize";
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
  text: string;
  fontFamily: string;
  motifId: string | null;
  customMask: HTMLCanvasElement | null;
  customImage: HTMLImageElement | null;
  motifPreview: MotifPreview;
  baseImage: HTMLImageElement | null;
  showGuides: boolean;
  textLayer: LayerBox;
  motifLayer: LayerBox;
  selected: LayerName;
  extraTextLayers?: Array<{ id: string; text: string; fontFamily: string; box: LayerBox }>;
  extraMotifLayers?: MotifDrawLayer[];
};

type MotifDrawLayer = {
  id: string;
  kind: MotifLayerKind;
  motifId: string;
  box: LayerBox;
  image: HTMLImageElement | null;
  mask: HTMLCanvasElement | null;
};

/** One entry per motif. Extra layers append here when a piece can hold more than one. */
function motifDrawLayers(input: DrawInput): MotifDrawLayer[] {
  const layers: MotifDrawLayer[] = [];
  if (input.motifId) {
    layers.push({
      id: "motif",
      kind: input.motifId === "custom" ? "upload" : "builtin",
      motifId: input.motifId,
      box: input.motifLayer,
      image: input.customImage,
      mask: input.customMask,
    });
  }
  layers.push(...(input.extraMotifLayers ?? []));
  return layers;
}

function textDrawLayers(
  input: DrawInput,
  mode: "edit" | "export",
): Array<{ id: string; text: string; fontFamily: string; box: LayerBox }> {
  const layers: Array<{ id: string; text: string; fontFamily: string; box: LayerBox }> = [];
  if (input.text.trim() || mode === "edit") {
    layers.push({ id: "text", text: input.text, fontFamily: input.fontFamily, box: input.textLayer });
  }
  for (const layer of input.extraTextLayers ?? []) {
    if (!layer.text.trim() && mode !== "edit") continue;
    layers.push(layer);
  }
  return layers;
}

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
  for (const layer of motifDrawLayers(input)) {
    drawLayer(ctx, face, layer.box, () => {
      const paint = paintForLayer(layer.kind, input.motifPreview, mode);
      if (paint === "colour" && layer.image) {
        drawColourUpload(ctx, layer.image, layer.box, face);
        return;
      }
      if (layer.kind === "upload" && layer.mask) {
        drawMask(ctx, layer.mask, layer.box, face, etch);
        return;
      }
      if (layer.kind === "builtin") {
        ctx.fillStyle = etch;
        ctx.strokeStyle = etch;
        drawMotif(
          ctx,
          layer.motifId,
          layer.box.widthMm * face.scale,
          layer.box.heightMm * face.scale,
          monogramLetter(input.text),
          input.fontFamily || "serif",
        );
      }
    });
  }
  for (const layer of textDrawLayers(input, mode)) {
    drawLayer(ctx, face, layer.box, () => {
      drawEngravedText(ctx, input, face, mode, layer);
    });
  }
  if (mode === "edit" && input.showGuides) drawGuide(ctx, face, input.blank);
  ctx.restore();

  if (mode === "edit") {
    const active = input.selected === "text" || input.motifId != null;
    const box = input.selected === "text" ? input.textLayer : input.motifLayer;
    if (active && (input.selected === "text" || input.motifId)) {
      drawHandles(ctx, layerGeometry(box, face));
    }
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
  layer: { text: string; fontFamily: string; box: LayerBox } = {
    text: input.text,
    fontFamily: input.fontFamily,
    box: input.textLayer,
  },
) {
  const content = layer.text.trim();
  const shown = content || (mode === "edit" ? "Your text" : "");
  if (!shown) return;
  const width = layer.box.widthMm * face.scale;
  const height = layer.box.heightMm * face.scale;
  let size = Math.max(8, height * 0.78);
  const family = layer.fontFamily || "serif";
  const etch = input.baseImage && input.blank.etch === "char-wood" ? "#2a1810" : ETCH[input.blank.etch];
  ctx.fillStyle = content ? etch : "rgba(243,226,196,0.45)";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `500 ${size}px ${family}`;
  const measured = ctx.measureText(shown);
  if (measured.width > width * 0.94) {
    size *= (width * 0.94) / Math.max(measured.width, 1);
    ctx.font = `500 ${size}px ${family}`;
  }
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

function drawHandles(ctx: CanvasRenderingContext2D, geom: ReturnType<typeof layerGeometry>) {
  ctx.save();
  ctx.strokeStyle = "#f2af48";
  ctx.fillStyle = "#211912";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  roundedRect(ctx, geom, geom.w, geom.h);
  ctx.stroke();
  const rotate = localPoint(geom, 0, -geom.h / 2 - 26);
  ctx.beginPath();
  ctx.moveTo(geom.cx, geom.cy - Math.cos(geom.rot) * (geom.h / 2));
  const top = localPoint(geom, 0, -geom.h / 2);
  ctx.moveTo(top.x, top.y);
  ctx.lineTo(rotate.x, rotate.y);
  ctx.stroke();
  dot(ctx, rotate.x, rotate.y);
  for (const corner of [
    localPoint(geom, geom.w / 2, geom.h / 2),
    localPoint(geom, -geom.w / 2, geom.h / 2),
    localPoint(geom, geom.w / 2, -geom.h / 2),
    localPoint(geom, -geom.w / 2, -geom.h / 2),
  ]) {
    dot(ctx, corner.x, corner.y);
  }
  ctx.restore();
}

function roundedRect(ctx: CanvasRenderingContext2D, geom: ReturnType<typeof layerGeometry>, w: number, h: number) {
  ctx.save();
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
