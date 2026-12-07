import { describe, expect, it } from "vitest";

import {
  applyPieceToTray,
  changePiece,
  collectOrderLines,
  editTrayLine,
  orderButtonLabel,
  saveCurrentItem,
  stopEditing,
  type TraySession,
} from "@/lib/order-review";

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

  it("two adds with a piece switch between them make two lines, and editing updates one", () => {
    let session: TraySession<{ text: string; sku: string }> = {
      lines: [],
      activeId: null,
      pieceKey: "QE-BB-L",
      pieceName: "Bamboo Board",
      draft: { text: "Anna", sku: "QE-BB-L" },
    };
    session = saveCurrentItem(session, "line_1");
    expect(session.activeId).toBeNull();
    expect(orderButtonLabel(session.activeId)).toBe("Add to order");
    session = changePiece(session, "QE-BB-R", "Round Board", { text: "Ben", sku: "QE-BB-R" });
    expect(session.lines).toHaveLength(1);
    expect(session.lines[0].snapshot).toEqual({ text: "Anna", sku: "QE-BB-L" });
    session = saveCurrentItem(session, "line_2");
    expect(session.lines.map((line) => line.snapshot.text)).toEqual(["Anna", "Ben"]);
    expect(session.lines.map((line) => line.pieceKey)).toEqual(["QE-BB-L", "QE-BB-R"]);
    expect(session.activeId).toBeNull();

    session = editTrayLine(session, "line_1");
    expect(session.activeId).toBe("line_1");
    expect(orderButtonLabel(session.activeId)).toBe("Update item");
    session = changePiece(session, "QE-BB-M", "Bamboo Board", { text: "Annie", sku: "QE-BB-M" });
    expect(session.lines).toHaveLength(1 + 1);
    expect(session.lines[0].pieceKey).toBe("QE-BB-M");
    expect(session.lines[0].snapshot.text).toBe("Annie");
    expect(session.lines[1].pieceKey).toBe("QE-BB-R");

    session = stopEditing(session);
    expect(session.activeId).toBeNull();
    const saved = session.lines[0].pieceKey;
    session = changePiece(session, "QE-BB-L", "Bamboo Board", { text: "Next", sku: "QE-BB-L" });
    expect(session.lines[0].pieceKey).toBe(saved);
    expect(session.lines).toHaveLength(2);

    session = editTrayLine(session, "line_2");
    session = editTrayLine(session, "line_2");
    expect(session.activeId).toBeNull();

    const review = collectOrderLines({
      tray: session.lines.map((line) => ({
        id: line.id,
        name: line.name,
        total: "$1",
        summary: line.snapshot.text,
        previewPng: "data:image/png;base64,QU5OQQ==",
        payload: { text: line.snapshot.text, itemSku: line.snapshot.sku },
      })),
      activeTrayId: null,
      draft: {
        name: "Bamboo Board",
        total: "$1",
        summary: "Next",
        previewPng: "data:image/png;base64,TkVYVA==",
        payload: { text: "Next", itemSku: "QE-BB-L" },
        hasContent: true,
      },
    });
    expect(review.map((line) => line.payload.text)).toEqual(["Annie", "Ben", "Next"]);
  });
});
