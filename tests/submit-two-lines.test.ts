import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { POST as publicSubmit } from "@/app/api/design/submit/route";
import { mergeArtworkPayloads } from "@/lib/artwork-payload";
import { blankBySku } from "@/lib/catalog";
import { serializeDesignLine } from "@/lib/design-payload";
import { resetDbForTests } from "@/lib/db";
import { resetRateLimitsForTests } from "@/lib/rate-limit";
import { addLayer, defaultLimits, legacyDraft, removeLayer, updateLayer } from "@/lib/studio-layers";
import { designSubmitFailure, submitDesignSchemaWithItems } from "@/lib/validation";

const TINY_PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

function twoTextBoard(first: string, second: string) {
  const blank = blankBySku("QE-BB-L");
  if (!blank) throw new Error("missing board");
  const seeded = legacyDraft(blank);
  const motif = seeded.layers.find((layer) => layer.type === "motif");
  if (!motif) throw new Error("missing motif");
  const withoutMotif = removeLayer(seeded.layers, motif.id);
  if (!withoutMotif) throw new Error("motif was not removed");
  const named = updateLayer(withoutMotif.layers, withoutMotif.layers[0].id, { text: first });
  const added = addLayer(named, "text", blank, defaultLimits());
  if ("error" in added) throw new Error(added.error);
  const layers = updateLayer(added.layers, added.selectedId, { text: second });
  return serializeDesignLine({
    customerName: "Sarah Murray",
    customerEmail: null,
    itemSku: "QE-BB-L",
    bundleId: null,
    byo: null,
    giftWrap: false,
    layers,
    customerNote: null,
    quantity: 1,
    previewPng: TINY_PNG,
  });
}

describe("two-line designer submit", () => {
  beforeEach(async () => {
    await resetDbForTests();
    process.env.SQLITE_PATH = ":memory:";
    delete process.env.ORDER_COMPLETED_WEBHOOK_URL;
    resetRateLimitsForTests();
    vi.stubGlobal("fetch", vi.fn(async () => new Response("ok", { status: 200 })));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("accepts Anna and Ben on QE-BB-L with two texts and the motif removed", async () => {
    const anna = twoTextBoard("Anna", "Second");
    const ben = twoTextBoard("Ben", "Second");
    expect(anna.motifs).toEqual([]);
    expect(ben.motifs).toEqual([]);
    expect(anna.motifId).toBeNull();
    expect(anna.uploads).toEqual([]);
    expect(anna.artwork).toBeUndefined();
    expect(anna.texts).toHaveLength(2);
    const body = mergeArtworkPayloads([anna, ben]);
    const parsed = submitDesignSchemaWithItems.safeParse(body);
    expect(parsed.success).toBe(true);

    const response = await publicSubmit(
      new Request("http://localhost/api/design/submit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      }),
    );
    const payload = (await response.json()) as { error?: string; order?: { amountDueCents: number; orderItems: Array<{ text: string }> } };
    expect(response.status).toBe(201);
    expect(payload.order?.orderItems.map((line) => line.text)).toEqual(["Anna", "Ben"]);
    expect(payload.order?.amountDueCents).toBe(10600);
  });

  it("names the field when a proof is over the schema limit", () => {
    const line = twoTextBoard("Anna", "Second");
    const parsed = submitDesignSchemaWithItems.safeParse({
      ...line,
      previewPng: `data:image/png;base64,${"A".repeat(520_001)}`,
    });
    expect(parsed.success).toBe(false);
    if (parsed.success) return;
    const failure = designSubmitFailure(parsed.error);
    expect(failure.error).not.toBe("Invalid design");
    expect(failure.reason).toBe("too_big");
    expect(failure.path).toBe("previewPng");
    expect(failure.error).toContain("proof image");
  });
});
