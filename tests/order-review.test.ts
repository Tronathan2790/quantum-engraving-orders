import { describe, expect, it } from "vitest";

import { collectOrderLines } from "@/lib/order-review";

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
});
