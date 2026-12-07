import { describe, expect, it } from "vitest";

import { mergeArtworkPayloads, packSharedArtwork, scaledEdge } from "@/lib/artwork-payload";

describe("shared artwork payload", () => {
  it("keeps one 3 MB upload under 4.5 MB when three lines share it", () => {
    const bytes = "A".repeat(3 * 1024 * 1024);
    const hash = "b".repeat(64);
    const lines = [0, 1, 2].map(() => ({ uploads: [{ artworkHash: hash }] }));
    const packed = packSharedArtwork(lines, { [hash]: bytes });
    const json = JSON.stringify(packed);
    expect(json.length).toBeLessThan(4.5 * 1024 * 1024);
    expect(json.split(bytes).length - 1).toBe(1);
    const repeated = JSON.stringify(lines.map(() => ({ engravingArtwork: bytes })));
    expect(repeated.length).toBeGreaterThan(4.5 * 1024 * 1024);

    const merged = mergeArtworkPayloads([
      { text: "One", artwork: { [hash]: bytes }, engravingArtwork: bytes },
      { text: "Two", artwork: { [hash]: bytes }, engravingArtwork: bytes },
      { text: "Three", artwork: { [hash]: bytes }, engravingArtwork: bytes },
    ]);
    const mergedJson = JSON.stringify(merged);
    expect(mergedJson.length).toBeLessThan(4.5 * 1024 * 1024);
    expect(mergedJson).not.toContain("engravingArtwork");
    const items = merged.items as unknown[];
    expect(items).toHaveLength(3);
  });

  it("scales the longest edge down to 2000 pixels", () => {
    expect(scaledEdge(4000, 3000)).toEqual({ width: 2000, height: 1500 });
    expect(scaledEdge(800, 600)).toEqual({ width: 800, height: 600 });
  });
});
