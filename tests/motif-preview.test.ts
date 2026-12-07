import { describe, expect, it } from "vitest";

import { BLANKS } from "@/lib/catalog";
import { initialLayers } from "@/lib/design-geometry";
import {
  ADJUST_LABEL,
  COLOUR_NOTE,
  COLOUR_SUBTITLE,
  DEFAULT_ETCH,
  ENGRAVED_NOTE,
  ENGRAVED_SUBTITLE,
  etchAlpha,
  motifCopy,
  outputFor,
  paintForLayer,
  paintMotifLayers,
  previewAfterAdjust,
  previewFor,
  rememberPreview,
  showMotifToggle,
  type MotifAdjust,
  type PreviewMemory,
} from "@/lib/motif-preview";
import { buildXtoolSvg } from "@/lib/xtool-svg";

const empty: PreviewMemory = { items: {}, lines: {} };

describe("motif preview toggle", () => {
  it("shows the toggle only for a customer upload", () => {
    expect(showMotifToggle("custom")).toBe(true);
    expect(showMotifToggle("hearts")).toBe(false);
    expect(showMotifToggle("monogram")).toBe(false);
    expect(showMotifToggle(null)).toBe(false);
    expect(showMotifToggle(undefined)).toBe(false);
  });

  it("keeps the approved copy in ASCII", () => {
    expect(COLOUR_NOTE).toBe("Colour shown for placement only. Your piece is laser engraved in one tone.");
    expect(ENGRAVED_NOTE).toBe("Approximate engraved result. Final tone depends on the material.");
    expect(COLOUR_SUBTITLE).toBe("Shown in colour - engraves in one tone");
    expect(ENGRAVED_SUBTITLE).toBe("Approximate engraved result");
    expect(ADJUST_LABEL).toBe("Adjusts the engraved look");
    for (const line of motifCopy()) {
      expect(line).toMatch(/^[\t\n\r\x20-\x7E]*$/);
    }
  });

  it("switches to engraved look when threshold, contrast, or invert is touched", () => {
    const scope = { itemKey: "QE-BB-L", lineId: null as string | null };
    let memory = rememberPreview(empty, scope, "colour");
    for (const adjust of ["threshold", "contrast", "invert"] as const satisfies readonly MotifAdjust[]) {
      memory = rememberPreview(empty, scope, "colour");
      memory = previewAfterAdjust(memory, scope, adjust);
      expect(previewFor(memory, scope)).toBe("engraved");
    }
    memory = rememberPreview(memory, scope, "colour");
    expect(previewFor(memory, scope)).toBe("colour");
  });

  it("remembers colour or engraved look per tray line without crossing lines", () => {
    const board = { itemKey: "QE-BB-L", lineId: "line_1" };
    const coaster = { itemKey: "QE-MDF3-C1", lineId: "line_2" };
    let memory = rememberPreview(empty, board, "colour");
    memory = rememberPreview(memory, coaster, "engraved");
    expect(previewFor(memory, board)).toBe("colour");
    expect(previewFor(memory, coaster)).toBe("engraved");

    memory = previewAfterAdjust(memory, board, "threshold");
    expect(previewFor(memory, board)).toBe("engraved");
    expect(previewFor(memory, coaster)).toBe("engraved");

    memory = rememberPreview(memory, coaster, "colour");
    expect(previewFor(memory, board)).toBe("engraved");
    expect(previewFor(memory, coaster)).toBe("colour");
    expect(previewFor(memory, { itemKey: "QE-BB-L", lineId: null })).toBe("colour");
  });

  it("remembers the draft choice per item and lets a line override it", () => {
    const draft = { itemKey: "QE-BB-L", lineId: null as string | null };
    let memory = rememberPreview(empty, draft, "engraved");
    expect(previewFor(memory, draft)).toBe("engraved");
    expect(previewFor(memory, { itemKey: "QE-BO-1", lineId: null })).toBe("colour");

    memory = rememberPreview(memory, { itemKey: "QE-BB-L", lineId: "line_9" }, "colour");
    expect(previewFor(memory, { itemKey: "QE-BB-L", lineId: "line_9" })).toBe("colour");
    expect(previewFor(memory, draft)).toBe("engraved");
  });
});

describe("engraved exports", () => {
  it("paints uploads in colour only on the live canvas", () => {
    const layers = [
      { id: "logo", kind: "upload" as const },
      { id: "hearts", kind: "builtin" as const },
      { id: "second-logo", kind: "upload" as const },
    ];
    expect(paintMotifLayers(layers, "colour", "edit").map((layer) => layer.paint)).toEqual(["colour", "etch", "colour"]);
    expect(paintMotifLayers(layers, "engraved", "edit").map((layer) => layer.paint)).toEqual(["etch", "etch", "etch"]);
    expect(paintMotifLayers(layers, "colour", "export").map((layer) => layer.paint)).toEqual(["etch", "etch", "etch"]);
    expect(paintForLayer("builtin", "colour", "edit")).toBe("etch");
    expect(paintForLayer("upload", "colour", "export")).toBe("etch");
  });

  it("keeps tray, proof, svg, and job slip on the engraved output", () => {
    expect(outputFor("live")).toBe("edit");
    for (const destination of ["tray", "proof", "svg", "slip"] as const) {
      expect(outputFor(destination)).toBe("export");
      expect(paintForLayer("upload", "colour", outputFor(destination))).toBe("etch");
    }
  });

  it("leaves the xTool SVG as an engraved path, not a colour image", () => {
    const board = BLANKS.find((item) => item.sku === "QE-BB-L");
    if (!board) throw new Error("missing board");
    const layers = initialLayers(board);
    const svg = buildXtoolSvg(board, {
      itemSku: board.sku,
      text: "Hi",
      font: { id: "outfit", label: "Clean Modern Sans", family: "Outfit" },
      motif: { id: "custom", label: "Uploaded artwork", threshold: 150 },
      layout: { text: layers.text, motif: layers.motif },
      safeAreaStatus: "inside",
      customerNote: null,
    });
    expect(svg).toContain('id="engrave"');
    expect(svg).toContain("<rect");
    expect(svg).not.toContain("<image");
    expect(svg).not.toContain("data:image");
    expect(svg).not.toMatch(/#[fF]2[aA][fF]48/);
  });

  it("keeps the default etch mask identical to a plain threshold", () => {
    expect(DEFAULT_ETCH).toEqual({ threshold: 150, contrast: 100, invert: false });
    for (const luma of [0, 100, 149, 150, 200, 255]) {
      const plain = luma < 150 ? 255 : 0;
      expect(etchAlpha(luma, DEFAULT_ETCH)).toBe(plain);
    }
    expect(etchAlpha(100, { ...DEFAULT_ETCH, invert: true })).toBe(0);
    expect(etchAlpha(200, { ...DEFAULT_ETCH, invert: true })).toBe(255);
    expect(etchAlpha(140, { threshold: 150, contrast: 100, invert: false })).toBe(255);
    expect(etchAlpha(140, { threshold: 150, contrast: 200, invert: false })).toBe(0);
  });
});
