import { describe, expect, it } from "vitest";

import { applyPieceToTray, collectOrderLines } from "@/lib/order-review";

const anna = {
  id: "line_1",
  name: "Round Board",
  total: "$29.00 AUD",
  summary: "1 text",
  previewPng: "data:image/png;base64,QU5OQQ==",
  payload: { text: "Anna", previewPng: "data:image/png;base64,QU5OQQ==" },
};

describe("review lines", () => {
  it("submits the on-screen design as well as the saved tray line", () => {
    const lines = collectOrderLines({
      tray: [anna],
      activeTrayId: null,
      draft: {
        name: "Round Board",
        total: "$29.00 AUD",
        summary: "1 text",
        previewPng: "data:image/png;base64,QkVO",
        payload: { text: "Ben" },
        hasContent: true,
      },
    });
    expect(lines.map((line) => line.payload.text)).toEqual(["Anna", "Ben"]);
    expect(lines.map((line) => line.previewPng)).toEqual([
      "data:image/png;base64,QU5OQQ==",
      "data:image/png;base64,QkVO",
    ]);
  });

  it("writes an edit of the selected tray line back into the order", () => {
    const lines = collectOrderLines({
      tray: [anna],
      activeTrayId: "line_1",
      draft: {
        name: "Round Board",
        total: "$29.00 AUD",
        summary: "1 text",
        previewPng: "data:image/png;base64,QU5OSUU=",
        payload: { text: "Annie" },
        hasContent: true,
      },
    });
    expect(lines).toHaveLength(1);
    expect(lines[0].payload.text).toBe("Annie");
    expect(lines[0].previewPng).toBe("data:image/png;base64,QU5OSUU=");
    expect(lines[0].payload.previewPng).toBe("data:image/png;base64,QU5OSUU=");
  });

  it("updates the selected tray line when the piece changes", () => {
    const tray = [
      {
        id: "line_1",
        name: "Bamboo Board",
        choiceKey: "QE-BB-L",
        line: { itemSku: "QE-BB-L", text: "Anna", previewPng: "data:image/png;base64,QU5OQQ==" },
      },
    ];
    const moved = applyPieceToTray(tray, "line_1", {
      key: "QE-BB-R",
      name: "Round Board",
      orderSku: "QE-BB-R",
      bundleId: null,
    });
    expect(moved.activeTrayId).toBe("line_1");
    expect(moved.tray).toHaveLength(1);
    expect(moved.tray[0].name).toBe("Round Board");
    expect(moved.tray[0].line.itemSku).toBe("QE-BB-R");
    expect(moved.tray[0].line.text).toBe("Anna");

    const lines = collectOrderLines({
      tray: [
        {
          id: "line_1",
          name: moved.tray[0].name,
          total: "$37.00 AUD",
          summary: "1 text",
          previewPng: "data:image/png;base64,QU5OSUU=",
          payload: { text: "Annie", itemSku: "QE-BB-R", previewPng: "data:image/png;base64,QU5OSUU=" },
        },
      ],
      activeTrayId: moved.activeTrayId,
      draft: {
        name: "Round Board",
        total: "$37.00 AUD",
        summary: "1 text",
        previewPng: "data:image/png;base64,QU5OSUU=",
        payload: { text: "Annie", itemSku: "QE-BB-R" },
        hasContent: true,
      },
    });
    expect(lines).toHaveLength(1);
    expect(lines[0].payload.text).toBe("Annie");
    expect(lines[0].payload.itemSku).toBe("QE-BB-R");
    expect(lines.map((line) => line.payload.itemSku)).not.toContain("QE-BB-L");
  });
});
