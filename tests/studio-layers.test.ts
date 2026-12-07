import { describe, expect, it } from "vitest";

import { blankBySku } from "@/lib/catalog";
import { pricingConfig } from "@/lib/pricing-config";
import { priceOrder, unionArtworkAreaMm2 } from "@/lib/pricing-rules";
import {
  addCard,
  addLayer,
  badgeFor,
  defaultLimits,
  framingLine,
  hasContent,
  layersOverlap,
  legacyDraft,
  limitsFromCatalog,
  quoteLayers,
  removeLayer,
  trayLineSummary,
  undoRemove,
  updateLayer,
} from "@/lib/studio-layers";

const board = blankBySku("QE-BB-L");
if (!board) throw new Error("missing board");

describe("studio layers", () => {
  it("loads a legacy single text and motif in creation order", () => {
    const draft = legacyDraft(board);
    expect(draft.layers.map((layer) => layer.type)).toEqual(["text", "motif"]);
    expect(draft.selectedId).toBe(draft.layers[0].id);
    expect(hasContent(draft.layers)).toBe(true);
  });

  it("adds a text centred 6mm from the last layer and selects it", () => {
    const draft = legacyDraft(board);
    const added = addLayer(draft.layers, "text", board, defaultLimits());
    if ("error" in added) throw new Error(added.error);
    const created = added.layers[added.layers.length - 1];
    const previous = draft.layers[draft.layers.length - 1];
    expect(added.selectedId).toBe(created.id);
    expect(created.type).toBe("text");
    expect(created.layout.cxMm).toBeCloseTo(previous.layout.cxMm + 6, 5);
    expect(created.layout.cyMm).toBeCloseTo(previous.layout.cyMm + 6, 5);
    expect(addCard("text", draft.layers, defaultLimits()).label).toBe("+ Add text");
    const filled = updateLayer(draft.layers, draft.layers[0].id, { text: "Hello" });
    expect(addCard("text", filled, defaultLimits()).label).toBe("+ Add text (+$4)");
    expect(addCard("motif", [{ ...draft.layers[0] }], defaultLimits()).label).toBe("+ Add motif");
  });

  it("removes a layer, renumbers, and undoes within the snapshot", () => {
    let current = legacyDraft(board).layers;
    const second = addLayer(current, "text", board, defaultLimits());
    if ("error" in second) throw new Error(second.error);
    current = updateLayer(second.layers, second.selectedId, { text: "Second" });
    const removed = removeLayer(current, second.selectedId);
    if (!removed) throw new Error("missing layer");
    expect(removed.removed.label).toBe("Text 2");
    expect(removed.layers).toHaveLength(2);
    const restored = undoRemove(removed.layers, removed.removed);
    expect(restored).toHaveLength(3);
    expect(restored[removed.removed.index].id).toBe(second.selectedId);
  });

  it("disables add cards at the server limits", () => {
    let current = legacyDraft(board).layers;
    for (let index = 0; index < 3; index += 1) {
      const added = addLayer(current, "text", board, defaultLimits());
      if ("error" in added) throw new Error(added.error);
      current = added.layers;
    }
    expect(addCard("text", current, defaultLimits()).disabled).toBe(true);
    expect(addCard("text", current, defaultLimits()).reason).toBe("Up to 4 text lines per piece");
    const blocked = addLayer(current, "text", board, defaultLimits());
    expect("error" in blocked).toBe(true);
    const motifs = addLayer(current, "motif", board, defaultLimits());
    if ("error" in motifs) throw new Error(motifs.error);
    const more = addLayer(motifs.layers, "motif", board, defaultLimits());
    if ("error" in more) throw new Error(more.error);
    expect(addCard("motif", more.layers, defaultLimits()).reason).toBe("Up to 3 motifs per piece");
    const upload = addLayer(more.layers, "upload", board, defaultLimits());
    expect("error" in upload).toBe(false);
  });

  it("matches the server quote and hides a free first text", () => {
    const draft = legacyDraft(board);
    const withCopy = updateLayer(draft.layers, draft.layers[0].id, { text: "Hello" });
    const quote = quoteLayers({
      layers: withCopy,
      unitCents: 4900,
      sku: "QE-BB-L",
      quantity: 1,
      giftWrap: false,
      itemName: "Bamboo Board",
    });
    const server = priceOrder([
      {
        unitCents: 4900,
        sku: "QE-BB-L",
        quantity: 1,
        areaMm2: unionArtworkAreaMm2(withCopy.filter((layer) => layer.type !== "text" || layer.text.trim()).map((layer) => layer.layout)),
        giftWrap: false,
        textCount: 1,
        motifCount: 1,
        designKey: "draft",
      },
    ]);
    expect(quote.totalCents).toBe(server.rangedCents);
    expect(quote.rows.some((row) => row.label.startsWith("Extra text"))).toBe(false);
    expect(quote.rows.find((row) => row.label === "Item total")?.value).toBe(`$${(server.rangedCents / 100).toFixed(2)} AUD`);
    expect(badgeFor(withCopy[0], withCopy, defaultLimits())?.label).toBe("Included");

    const extra = addLayer(withCopy, "text", board, defaultLimits());
    if ("error" in extra) throw new Error(extra.error);
    const two = updateLayer(extra.layers, extra.selectedId, { text: "Again" });
    const again = quoteLayers({
      layers: two,
      unitCents: 4900,
      sku: "QE-BB-L",
      quantity: 1,
      giftWrap: false,
      itemName: "Bamboo Board",
    });
    expect(again.rows.find((row) => row.label === "Extra text x1")?.value).toBe("+$4.00");
    const catalogQuote = quoteLayers({
      layers: two,
      unitCents: 4900,
      sku: "QE-BB-L",
      quantity: 1,
      giftWrap: false,
      itemName: "Bamboo Board",
      config: { ...pricingConfig(), extraTextFeeAud: 9 },
    });
    expect(catalogQuote.rows.find((row) => row.label === "Extra text x1")?.value).toBe("+$9.00");
    const serverAgain = priceOrder([
      {
        unitCents: 4900,
        sku: "QE-BB-L",
        quantity: 1,
        areaMm2: unionArtworkAreaMm2(two.filter((layer) => layer.type !== "text" || layer.text.trim()).map((layer) => layer.layout)),
        giftWrap: false,
        textCount: 2,
        motifCount: 1,
        designKey: "draft",
      },
    ]);
    expect(again.totalCents).toBe(serverAgain.rangedCents);
    expect(trayLineSummary(two, defaultLimits())).toBe("2 text, 1 motif - 1 extras +$4");
    expect(layersOverlap(draft.layers) || layersOverlap(two)).toBe(true);
  });

  it("reads Design Lead names and the existing config keys", () => {
    const limits = limitsFromCatalog({ maxTextLayers: 4, extraTextLayerPriceAud: 4, includedTextLayers: 1 });
    expect(limits.maxTextPerPiece).toBe(4);
    expect(framingLine(limits)).toContain("Your first text and first motif are included.");
    expect(limitsFromCatalog({ maxTextPerPiece: 6 }).maxTextLayers).toBe(6);
  });
});
