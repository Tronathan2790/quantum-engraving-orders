import type { Blank } from "@/lib/catalog";
import { safeRect } from "@/lib/design-geometry";
import { normalizeDesignSpecs } from "@/lib/design-layers";
import type { DesignSpecs, MmLayout } from "@/lib/types";

/** xTool Studio SVG import DPI. 1 inch = 25.4 mm. */
export const XTOOL_SVG_DPI = 96;
export const MM_PER_INCH = 25.4;

export function mmToSvgUnits(mm: number): number {
  return (mm * XTOOL_SVG_DPI) / MM_PER_INCH;
}

export function formatSvgNumber(value: number): string {
  const rounded = Math.round(value * 1000) / 1000;
  if (Object.is(rounded, -0)) return "0";
  return String(rounded);
}

type Stroke = [number, number, number, number];

/** Unit grid, y down. Each glyph is a set of centre-line strokes outlined into filled paths. */
const GLYPHS: Record<string, Stroke[]> = {
  A: [[1, 13, 5, 1], [5, 1, 9, 13], [3, 8, 7, 8]],
  B: [[1, 1, 1, 13], [1, 1, 6, 1], [6, 1, 7, 4], [7, 4, 1, 7], [1, 7, 7, 7], [7, 7, 8, 10], [8, 10, 1, 13]],
  C: [[8, 2, 2, 2], [2, 2, 1, 7], [1, 7, 2, 12], [2, 12, 8, 12]],
  D: [[1, 1, 1, 13], [1, 1, 6, 2], [6, 2, 8, 7], [8, 7, 6, 12], [6, 12, 1, 13]],
  E: [[8, 1, 1, 1], [1, 1, 1, 13], [1, 13, 8, 13], [1, 7, 6, 7]],
  F: [[8, 1, 1, 1], [1, 1, 1, 13], [1, 7, 6, 7]],
  G: [[8, 3, 3, 1], [3, 1, 1, 7], [1, 7, 3, 13], [3, 13, 8, 11], [8, 11, 8, 7], [5, 7, 8, 7]],
  H: [[1, 1, 1, 13], [8, 1, 8, 13], [1, 7, 8, 7]],
  I: [[2, 1, 6, 1], [4, 1, 4, 13], [2, 13, 6, 13]],
  J: [[2, 1, 8, 1], [6, 1, 6, 11], [6, 11, 3, 13], [3, 13, 1, 10]],
  K: [[1, 1, 1, 13], [7, 1, 1, 7], [1, 7, 8, 13]],
  L: [[1, 1, 1, 13], [1, 13, 8, 13]],
  M: [[1, 13, 1, 1], [1, 1, 5, 8], [5, 8, 9, 1], [9, 1, 9, 13]],
  N: [[1, 13, 1, 1], [1, 1, 8, 13], [8, 13, 8, 1]],
  O: [[2, 1, 7, 1], [7, 1, 9, 7], [9, 7, 7, 13], [7, 13, 2, 13], [2, 13, 1, 7], [1, 7, 2, 1]],
  P: [[1, 13, 1, 1], [1, 1, 7, 1], [7, 1, 8, 4], [8, 4, 1, 7]],
  Q: [[2, 1, 7, 1], [7, 1, 9, 6], [9, 6, 7, 12], [7, 12, 2, 12], [2, 12, 1, 6], [1, 6, 2, 1], [5, 9, 9, 14]],
  R: [[1, 13, 1, 1], [1, 1, 7, 1], [7, 1, 8, 4], [8, 4, 1, 7], [4, 7, 8, 13]],
  S: [[8, 2, 2, 1], [2, 1, 1, 4], [1, 4, 7, 7], [7, 7, 8, 10], [8, 10, 2, 13], [2, 13, 1, 12]],
  T: [[1, 1, 9, 1], [5, 1, 5, 13]],
  U: [[1, 1, 1, 11], [1, 11, 3, 13], [3, 13, 7, 13], [7, 13, 9, 11], [9, 11, 9, 1]],
  V: [[1, 1, 5, 13], [5, 13, 9, 1]],
  W: [[1, 1, 3, 13], [3, 13, 5, 6], [5, 6, 7, 13], [7, 13, 9, 1]],
  X: [[1, 1, 9, 13], [9, 1, 1, 13]],
  Y: [[1, 1, 5, 7], [9, 1, 5, 7], [5, 7, 5, 13]],
  Z: [[1, 1, 9, 1], [9, 1, 1, 13], [1, 13, 9, 13]],
  "0": [[2, 1, 7, 1], [7, 1, 9, 7], [9, 7, 7, 13], [7, 13, 2, 13], [2, 13, 1, 7], [1, 7, 2, 1]],
  "1": [[3, 3, 5, 1], [5, 1, 5, 13], [2, 13, 8, 13]],
  "2": [[1, 3, 3, 1], [3, 1, 8, 1], [8, 1, 8, 6], [8, 6, 1, 13], [1, 13, 9, 13]],
  "3": [[1, 2, 7, 1], [7, 1, 8, 5], [8, 5, 4, 7], [4, 7, 8, 8], [8, 8, 8, 12], [8, 12, 2, 13], [2, 13, 1, 11]],
  "4": [[7, 1, 1, 9], [1, 9, 9, 9], [7, 1, 7, 13]],
  "5": [[8, 1, 1, 1], [1, 1, 1, 7], [1, 7, 7, 7], [7, 7, 8, 10], [8, 10, 2, 13], [2, 13, 1, 11]],
  "6": [[7, 2, 3, 1], [3, 1, 1, 8], [1, 8, 3, 13], [3, 13, 7, 13], [7, 13, 8, 9], [8, 9, 2, 8]],
  "7": [[1, 1, 9, 1], [9, 1, 4, 13]],
  "8": [[3, 1, 6, 1], [6, 1, 8, 3], [8, 3, 2, 6], [2, 6, 1, 10], [1, 10, 3, 13], [3, 13, 7, 13], [7, 13, 8, 10], [8, 10, 6, 7], [6, 7, 2, 4], [2, 4, 3, 1]],
  "9": [[2, 6, 7, 5], [7, 5, 8, 2], [8, 2, 6, 1], [6, 1, 2, 1], [2, 1, 1, 4], [1, 4, 3, 6], [7, 5, 7, 13]],
  " ": [],
  "-": [[2, 7, 8, 7]],
  ".": [[4, 12, 5, 13]],
  "&": [[7, 2, 3, 1], [3, 1, 1, 4], [1, 4, 8, 13], [2, 9, 7, 13]],
  "'": [[4, 1, 5, 3]],
  "/": [[8, 1, 2, 13]],
};

function outlineStroke(stroke: Stroke, half: number): string {
  const [x1, y1, x2, y2] = stroke;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const length = Math.hypot(dx, dy) || 1;
  const px = (-dy / length) * half;
  const py = (dx / length) * half;
  const points = [
    [x1 + px, y1 + py],
    [x2 + px, y2 + py],
    [x2 - px, y2 - py],
    [x1 - px, y1 - py],
  ];
  return `M ${points.map((point) => point.map(formatSvgNumber).join(" ")).join(" L ")} Z`;
}

function glyphPaths(char: string): string[] {
  const glyph = GLYPHS[char] ?? GLYPHS[char.toUpperCase()];
  if (!glyph) return [];
  return glyph.map((stroke) => outlineStroke(stroke, 0.7));
}

function textPaths(text: string, box: MmLayout, originX: number, originY: number): string {
  const lines = text.replace(/\r/g, "").split("\n").map((line) => line.trimEnd());
  const usable = lines.length > 0 ? lines : [""];
  const advance = 11;
  const lineHeight = 16;
  const widths = usable.map((line) => Math.max(advance, [...line].length * advance));
  const blockW = Math.max(...widths);
  const blockH = usable.length * lineHeight;
  const scale = Math.min(box.widthMm / blockW, box.heightMm / blockH);
  const parts: string[] = [];
  usable.forEach((line, lineIndex) => {
    const chars = [...line];
    const lineW = chars.length * advance;
    chars.forEach((char, index) => {
      const localX = -lineW / 2 + index * advance + advance / 2;
      const localY = -blockH / 2 + lineIndex * lineHeight + lineHeight / 2;
      const gx = mmToSvgUnits((localX - 5) * scale);
      const gy = mmToSvgUnits((localY - 7) * scale);
      const unit = mmToSvgUnits(scale);
      for (const path of glyphPaths(char)) {
        parts.push(`<path d="${transformPath(path, gx, gy, unit)}" fill="#000000" stroke="none"/>`);
      }
    });
  });
  if (parts.length === 0) return "";
  const cx = mmToSvgUnits(box.cxMm - originX);
  const cy = mmToSvgUnits(box.cyMm - originY);
  return `<g transform="translate(${formatSvgNumber(cx)} ${formatSvgNumber(cy)}) rotate(${formatSvgNumber(box.rotationDeg)})">${parts.join("")}</g>`;
}

function transformPath(path: string, originX: number, originY: number, scale: number): string {
  return path.replace(/(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g, (_match, xRaw: string, yRaw: string) => {
    const x = Number(xRaw) * scale + originX;
    const y = Number(yRaw) * scale + originY;
    return `${formatSvgNumber(x)} ${formatSvgNumber(y)}`;
  });
}

function motifGroup(motifId: string, box: MmLayout, originX: number, originY: number, letter: string): string {
  const cx = mmToSvgUnits(box.cxMm - originX);
  const cy = mmToSvgUnits(box.cyMm - originY);
  const scale = mmToSvgUnits(Math.min(box.widthMm, box.heightMm)) / 100;
  const paths = motifMarkup(motifId, letter);
  return `<g transform="translate(${formatSvgNumber(cx)} ${formatSvgNumber(cy)}) rotate(${formatSvgNumber(box.rotationDeg)}) scale(${formatSvgNumber(scale)})">${paths}</g>`;
}

function motifMarkup(motifId: string, letter: string): string {
  const stroke = 'fill="none" stroke="#000000" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"';
  const fill = 'fill="#000000" stroke="none"';
  switch (motifId) {
    case "hearts":
      return `<path ${fill} d="M 0 28 C -36 2 -22 -34 0 -12 C 22 -34 36 2 0 28 Z"/>`;
    case "wedding-rings":
      return `<circle cx="-14" cy="2" r="16" ${stroke}/><circle cx="14" cy="2" r="16" ${stroke}/>`;
    case "paw":
      return `<ellipse cx="0" cy="12" rx="16" ry="13" ${fill}/><ellipse cx="-20" cy="-8" rx="7" ry="9" ${fill}/><ellipse cx="-8" cy="-18" rx="7" ry="9" ${fill}/><ellipse cx="8" cy="-18" rx="7" ry="9" ${fill}/><ellipse cx="20" cy="-8" rx="7" ry="9" ${fill}/>`;
    case "monogram":
      return `<circle cx="0" cy="0" r="32" ${stroke}/><circle cx="0" cy="0" r="26" ${stroke}/>${letterPaths(letter)}`;
    case "custom":
      return `<rect x="-36" y="-36" width="72" height="72" ${stroke}/>`;
    default:
      return `<circle cx="0" cy="0" r="28" ${stroke}/><path ${stroke} d="M -16 0 H 16 M 0 -16 V 16"/>`;
  }
}

function letterPaths(letter: string): string {
  const char = (letter.match(/[A-Za-z0-9]/)?.[0] ?? "A").toUpperCase();
  return glyphPaths(char)
    .map((path) => `<path d="${transformPath(path, -18, -22, 3.2)}" fill="#000000" stroke="none"/>`)
    .join("");
}

export function buildXtoolSvg(blank: Blank, raw: DesignSpecs): string {
  const specs = normalizeDesignSpecs(raw);
  const safe = safeRect(blank);
  const width = formatSvgNumber(mmToSvgUnits(safe.w));
  const height = formatSvgNumber(mmToSvgUnits(safe.h));
  const parts: string[] = [];
  const letterSource = specs.texts.map((layer) => layer.text).join(" ") || specs.text;
  const letter = letterSource.match(/[A-Za-z0-9]/)?.[0] ?? "A";
  for (const layer of specs.texts) {
    if (!layer.text.trim()) continue;
    parts.push(textPaths(layer.text, layer.layout, safe.x, safe.y));
  }
  for (const layer of specs.motifs) {
    parts.push(motifGroup(layer.motifId, layer.layout, safe.x, safe.y, letter));
  }
  for (const layer of specs.uploads) {
    parts.push(motifGroup("custom", layer.layout, safe.x, safe.y, letter));
  }
  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" width="${formatSvgNumber(safe.w)}mm" height="${formatSvgNumber(safe.h)}mm" viewBox="0 0 ${width} ${height}">`,
    `<g id="engrave">`,
    parts.join(""),
    `</g>`,
    `</svg>`,
  ].join("");
}
