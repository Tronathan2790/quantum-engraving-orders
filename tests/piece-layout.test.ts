import { describe, expect, it } from "vitest";

import { blankBySku } from "@/lib/catalog";
import { boxOutsideSafe, initialLayers, type LayerBox } from "@/lib/design-geometry";
import { boxFits, isStarterLayout, placeNewBox, proposeFit, remapForPiece, safeCentre, sameLayers, uploadBox } from "@/lib/piece-layout";

const round = blankBySku("QE-BB-R")!;
const large = blankBySku("QE-BB-L")!;

const box = (cxMm: number, cyMm: number, widthMm: number, heightMm: number, rotationDeg = 0): LayerBox => ({
  cxMm,
  cyMm,
  widthMm,
  heightMm,
  rotationDeg,
});

describe("round face checks the face circle as well as the safe square (Design Lead, 8 Dec)", () => {
  it("the whole 140 mm safe square fits the 200 mm circle", () => {
    expect(round.shape).toBe("round");
    expect(boxOutsideSafe(round, box(100, 100, 140, 140))).toBe(false);
  });

  it("a rotated box inside the safe square but past the circle is outside", () => {
    // 140 x 140 rotated 45 deg: corners reach 99 mm * sqrt(2) from the centre, past both limits.
    expect(boxOutsideSafe(round, box(100, 100, 140, 140, 45))).toBe(true);
  });

  it("rectangular pieces are unchanged by the circle rule", () => {
    expect(boxOutsideSafe(large, box(220, 140, 180, 120))).toBe(false);
  });
});

describe("new layer placement: centre, then +6/+6, then -6/-6, then centre", () => {
  const size = { widthMm: 40, heightMm: 20, rotationDeg: 0 };

  it("the first layer is centred in the safe area", () => {
    const placed = placeNewBox(round, size, null);
    expect([placed.cxMm, placed.cyMm]).toEqual([100, 100]);
  });

  it("the next layer is offset +6 mm when that fits", () => {
    const placed = placeNewBox(round, size, box(100, 100, 40, 20));
    expect([placed.cxMm, placed.cyMm]).toEqual([106, 106]);
  });

  it("falls back to -6 mm, then to the centre, never shrinking the layer", () => {
    const nearEdge = box(148, 148, 40, 20);
    const back = placeNewBox(round, size, nearEdge);
    expect([back.cxMm, back.cyMm]).toEqual([142, 142]);
    const huge = { widthMm: 140, heightMm: 140, rotationDeg: 0 };
    const centred = placeNewBox(round, huge, box(100, 100, 140, 140));
    expect([centred.cxMm, centred.cyMm, centred.widthMm]).toEqual([100, 100, 140]);
  });
});

describe("piece switch keeps the design and moves it as a group", () => {
  const layers = [
    { type: "text", layout: box(200, 110, 150, 28) },
    { type: "text", layout: box(200, 145, 90, 20, 10) },
    { type: "motif", layout: box(260, 175, 40, 40) },
  ];

  it("keeps mm size, rotation and spacing, and keeps the offset from the safe-area centre", () => {
    const moved = remapForPiece(large, round, layers);
    const from = safeCentre(large);
    const to = safeCentre(round);
    moved.forEach((layer, index) => {
      const before = layers[index].layout;
      expect(layer.layout.widthMm).toBe(before.widthMm);
      expect(layer.layout.heightMm).toBe(before.heightMm);
      expect(layer.layout.rotationDeg).toBe(before.rotationDeg);
      expect(layer.layout.cxMm - to.x).toBeCloseTo(before.cxMm - from.x, 6);
      expect(layer.layout.cyMm - to.y).toBeCloseTo(before.cyMm - from.y, 6);
    });
  });

  it("does not scale or clamp, so the safe-area warning can show", () => {
    const moved = remapForPiece(large, round, layers);
    expect(moved.some((layer) => !boxFits(round, layer.layout))).toBe(true);
  });

  it("switching back restores the exact layout", () => {
    const there = remapForPiece(large, round, layers);
    const back = remapForPiece(round, large, there);
    back.forEach((layer, index) => {
      expect(layer.layout.cxMm).toBeCloseTo(layers[index].layout.cxMm, 9);
      expect(layer.layout.cyMm).toBeCloseTo(layers[index].layout.cyMm, 9);
    });
  });

  it("an upload keeps its size and moves with the group (spec 2.6 re-centring waits for Jason)", () => {
    const placed = box(150, 100, 100, 50, 15);
    const [upload] = remapForPiece(large, round, [{ type: "upload", layout: placed }]);
    const shift = { x: safeCentre(round).x - safeCentre(large).x, y: safeCentre(round).y - safeCentre(large).y };
    expect(upload.layout).toEqual({ ...placed, cxMm: placed.cxMm + shift.x, cyMm: placed.cyMm + shift.y });
    // New uploads are still placed at 60% of the shorter safe side (spec 2.4).
    expect(uploadBox(round, 1, { cxMm: 100, cyMm: 100, rotationDeg: 0 }).widthMm).toBeCloseTo(84, 6);
  });
});

describe("Preview fit", () => {
  it("moves the group without scaling when a move is enough", () => {
    const boxes = [box(160, 100, 40, 20), box(160, 130, 40, 20)];
    const fitted = proposeFit(round, boxes)!;
    expect(fitted.every((item) => boxFits(round, item))).toBe(true);
    expect(fitted.map((item) => item.widthMm)).toEqual([40, 40]);
    expect(fitted[1].cyMm - fitted[0].cyMm).toBeCloseTo(30, 6);
  });

  it("scales the group uniformly only when it is too big, keeping the arrangement", () => {
    const boxes = [box(100, 80, 150, 28), box(100, 130, 150, 28)];
    const fitted = proposeFit(round, boxes)!;
    expect(fitted.every((item) => boxFits(round, item))).toBe(true);
    const factor = fitted[0].widthMm / 150;
    expect(factor).toBeLessThan(1);
    expect(fitted[1].widthMm / 150).toBeCloseTo(factor, 9);
    expect((fitted[1].cyMm - fitted[0].cyMm) / 50).toBeCloseTo(factor, 9);
  });

  it("leaves a design that already fits alone", () => {
    const boxes = [box(100, 100, 40, 20)];
    expect(proposeFit(round, boxes)).toEqual(boxes);
  });

  it("ignores layers that will not be engraved when deciding, but moves them with the group", () => {
    const boxes = [box(160, 100, 40, 20), box(10, 10, 40, 20)];
    const fitted = proposeFit(round, boxes, [true, false])!;
    expect(boxFits(round, fitted[0])).toBe(true);
    expect(fitted[1].cxMm - fitted[0].cxMm).toBeCloseTo(-150, 6);
  });
});

describe("switching straight back", () => {
  it("only counts as untouched when every layer is the same object", () => {
    const a = { type: "text", layout: box(1, 1, 1, 1) };
    const b = { type: "text", layout: box(2, 2, 1, 1) };
    expect(sameLayers([a, b], [a, b])).toBe(true);
    expect(sameLayers([a, b], [a, { ...b }])).toBe(false);
    expect(sameLayers([a], [a, b])).toBe(false);
  });
});

describe("the untouched starter layout follows the piece", () => {
  const starter = initialLayers(large);
  const fresh = [
    { id: "text-1", type: "text", layout: starter.text },
    { id: "motif-1", type: "motif", layout: starter.motif },
  ];

  it("a fresh studio switched to Round Board gets Round Board's starter layout, inside the safe area", () => {
    expect(isStarterLayout(large, fresh)).toBe(true);
    const moved = remapForPiece(large, round, fresh);
    expect(moved.map((layer) => layer.layout)).toEqual([initialLayers(round).text, initialLayers(round).motif]);
    expect(moved.every((layer) => boxFits(round, layer.layout))).toBe(true);
    expect(remapForPiece(round, large, moved).map((layer) => layer.layout)).toEqual([starter.text, starter.motif]);
  });

  it("once anything is moved, sized or rotated, the design keeps its mm size", () => {
    const nudged = [fresh[0], { type: "motif", layout: { ...starter.motif, cxMm: starter.motif.cxMm + 5 } }];
    expect(isStarterLayout(large, nudged)).toBe(false);
    expect(remapForPiece(large, round, nudged)[0].layout.widthMm).toBe(starter.text.widthMm);
    expect(isStarterLayout(large, [...fresh, { id: "text-2", type: "text", layout: starter.text }])).toBe(false);
  });

  it("an added layer or upload is never treated as a starter layer, even at the starter spot", () => {
    expect(isStarterLayout(large, [{ id: "text-m1", type: "text", layout: starter.text }])).toBe(false);
    expect(isStarterLayout(large, [fresh[0], { id: "upload-x", type: "upload", layout: starter.motif }])).toBe(false);
  });
});
