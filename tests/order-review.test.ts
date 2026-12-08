import { describe, expect, it } from "vitest";

import {
  applyPieceToTray,
  changePiece,
  collectOrderLines,
  discardTrayEdit,
  draftSignature,
  editExitCopy,
  editTrayLine,
  orderButtonLabel,
  planEditExit,
  removeClearsCanvas,
  removeTrayLine,
  restoreTrayLine,
  reviewNeedsEmptyPrompt,
  saveCurrentItem,
  TRAY_UNDO_MS,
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

describe("leaving edit mode and re-reviewing a saved canvas", () => {
  const annaLayers = [{ kind: "text", text: "Anna" }];
  const canvas = (text: string, overrides: Partial<Parameters<typeof draftSignature>[0]> = {}) =>
    draftSignature({ pieceKey: "round-board", layers: [{ kind: "text", text }], quantity: 1, giftWrap: false, ...overrides });
  const draftOf = (text: string) => ({
    name: "Round Board",
    total: "$29.00 AUD",
    summary: "1 text",
    previewPng: `data:image/png;base64,${text}`,
    payload: { text },
    hasContent: true,
  });

  it("Add to order then Review lists the item once", () => {
    const saved = canvas("Anna");
    const lines = collectOrderLines({
      tray: [anna],
      activeTrayId: null,
      draft: draftOf("Anna"),
      draftAlreadySaved: saved === canvas("Anna"),
    });
    expect(lines.map((line) => line.payload.text)).toEqual(["Anna"]);
  });

  it("a canvas changed after Add to order is still submitted as a new line", () => {
    const saved = canvas("Anna");
    const lines = collectOrderLines({
      tray: [anna],
      activeTrayId: null,
      draft: draftOf("Ben"),
      draftAlreadySaved: saved === canvas("Ben"),
    });
    expect(lines.map((line) => line.payload.text)).toEqual(["Anna", "Ben"]);
  });

  it("Done editing saves the edit into its row and Review shows it once", () => {
    // Done editing / Esc / tapping the open row writes the canvas into the row, then unlinks it.
    const edited = { ...anna, payload: { text: "Annie", previewPng: "data:image/png;base64,Annie" } };
    const lines = collectOrderLines({
      tray: [edited],
      activeTrayId: null,
      draft: draftOf("Annie"),
      draftAlreadySaved: canvas("Annie") === canvas("Annie"),
    });
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ id: "line_1", payload: { text: "Annie" } });
  });

  it("the saved-canvas flag never hides the line being edited", () => {
    const lines = collectOrderLines({
      tray: [anna],
      activeTrayId: "line_1",
      draft: draftOf("Annie"),
      draftAlreadySaved: true,
    });
    expect(lines.map((line) => line.payload.text)).toEqual(["Annie"]);
  });

  it("the canvas signature is stable and changes with text, piece, quantity, gift wrap or BYO details", () => {
    const base = draftSignature({ pieceKey: "round-board", layers: annaLayers, quantity: 1, giftWrap: false });
    expect(canvas("Anna")).toBe(base);
    expect(canvas("Annie")).not.toBe(base);
    expect(canvas("Anna", { pieceKey: "slate-heart" })).not.toBe(base);
    expect(canvas("Anna", { quantity: 2 })).not.toBe(base);
    expect(canvas("Anna", { giftWrap: true })).not.toBe(base);
    expect(canvas("Anna", { byo: { description: "Oak box" } })).not.toBe(
      canvas("Anna", { byo: { description: "Pine box" } }),
    );
  });
});

describe("prompt on exit (Jason, 8 Dec)", () => {
  it("Done editing saves without asking", () => {
    expect(planEditExit({ via: "done", hasContent: true, unsaved: true })).toEqual({ kind: "save" });
    expect(planEditExit({ via: "done", hasContent: true, unsaved: false })).toEqual({ kind: "save" });
  });

  it("Esc or tapping away with unsaved changes asks Save / Discard / Keep editing", () => {
    expect(planEditExit({ via: "away", hasContent: true, unsaved: true })).toEqual({
      kind: "ask",
      options: ["save", "discard", "keep"],
    });
  });

  it("Esc or tapping away with nothing changed just leaves", () => {
    expect(planEditExit({ via: "away", hasContent: true, unsaved: false })).toEqual({ kind: "leave" });
  });

  it("an empty design offers only Keep editing / Discard, whichever way the customer leaves", () => {
    for (const via of ["done", "away"] as const) {
      for (const unsaved of [true, false]) {
        expect(planEditExit({ via, hasContent: false, unsaved })).toEqual({ kind: "ask", options: ["keep", "discard"] });
      }
    }
  });

  it("Discard puts the row back as it was, even after a piece switch, and leaves other rows alone", () => {
    const before = { id: "line_1", name: "Bamboo Board", choiceKey: "QE-BB-L", total: "$49.00 AUD", line: { text: "Anna", itemSku: "QE-BB-L" } };
    const ben = { id: "line_2", name: "Round Board", choiceKey: "QE-BB-R", total: "$29.00 AUD", line: { text: "Ben", itemSku: "QE-BB-R" } };
    const switched = applyPieceToTray([before, ben], "line_1", { key: "QE-BB-R", name: "Round Board", orderSku: "QE-BB-R", bundleId: null });
    expect(switched.tray[0].name).toBe("Round Board");
    const restored = discardTrayEdit(switched.tray, before);
    expect(restored).toEqual([before, ben]);
  });
});

describe("Discard wording and behaviour (QE Design Lead, 8 Dec)", () => {
  it("both prompts say plainly that Discard restores the last saved design", () => {
    for (const options of [["save", "discard", "keep"], ["keep", "discard"]] as const) {
      expect(editExitCopy([...options]).discardNote).toBe("Discard changes? Your last saved design will be restored.");
    }
    expect(editExitCopy(["save", "discard", "keep"]).title).toBe("Save changes to this item?");
    expect(editExitCopy(["keep", "discard"]).title).toBe("This item is empty");
  });

  it("Discard on an emptied canvas keeps the tray row exactly as last saved", () => {
    const saved = { id: "line_1", name: "Round Board", total: "$29.00 AUD", line: { text: "Anna" } };
    const emptied = { ...saved, line: { text: "" } };
    expect(planEditExit({ via: "away", hasContent: false, unsaved: true }).kind).toBe("ask");
    expect(discardTrayEdit([emptied], saved)).toEqual([saved]);
  });
});

describe("QA report residual: edit a tray line, then switch product (already fixed on 2a199cc)", () => {
  it("add Anna, open the row, edit to Annie, pick another piece, Review: Annie on the new piece once, no stale Anna", () => {
    const annaRow = { id: "line_1", name: "Bamboo Board", choiceKey: "QE-BB-L", line: { itemSku: "QE-BB-L", text: "Anna" } };
    const benRow = { id: "line_2", name: "Timber Coaster", choiceKey: "QE-TC", line: { itemSku: "QE-TC", text: "Ben" } };
    // Row 1 is open; the canvas now says Annie. The customer picks Round Board without Update, Done or Review.
    const switched = applyPieceToTray([annaRow, benRow], "line_1", { key: "QE-BB-R", name: "Round Board", orderSku: "QE-BB-R", bundleId: null });
    expect(switched.activeTrayId).toBe("line_1"); // still editing the same row, not a new line
    expect(switched.tray).toHaveLength(2);
    const lines = collectOrderLines({
      tray: switched.tray.map((row) => ({ id: row.id, name: row.name, total: "$1", summary: "", previewPng: "p", payload: row.line })),
      activeTrayId: switched.activeTrayId,
      draft: { name: "Round Board", total: "$29.00 AUD", summary: "1 text", previewPng: "annie", payload: { itemSku: "QE-BB-R", text: "Annie" }, hasContent: true },
    });
    expect(lines.map((line) => [line.id, line.payload.text, line.payload.itemSku])).toEqual([
      ["line_1", "Annie", "QE-BB-R"],
      ["line_2", "Ben", "QE-TC"],
    ]);
    expect(lines.some((line) => line.payload.text === "Anna")).toBe(false);
  });
});

describe("QA-D1: an emptied open row is never dropped from Review", () => {
  const empty = { name: "Round Board", total: "$29.00 AUD", summary: "", previewPng: "blank", payload: { text: "" }, hasContent: false };

  it("Review asks Keep editing / Discard only when the open row is empty", () => {
    expect(reviewNeedsEmptyPrompt({ activeTrayId: "line_1", hasContent: false })).toBe(true);
    expect(reviewNeedsEmptyPrompt({ activeTrayId: "line_1", hasContent: true })).toBe(false);
    expect(reviewNeedsEmptyPrompt({ activeTrayId: null, hasContent: false })).toBe(false);
    expect(planEditExit({ via: "away", hasContent: false, unsaved: true })).toEqual({ kind: "ask", options: ["keep", "discard"] });
  });

  it("the saved line stays in Review with its last saved design and price", () => {
    const lines = collectOrderLines({ tray: [anna], activeTrayId: "line_1", draft: empty });
    expect(lines.map((line) => [line.id, line.payload.text, line.total, line.previewPng])).toEqual([
      ["line_1", "Anna", "$29.00 AUD", anna.previewPng],
    ]);
  });
});

describe("QA-D3: Remove takes the row out of the order, with Undo", () => {
  const rows = [{ id: "line_1" }, { id: "line_2" }, { id: "line_3" }];

  it("removes the row and Undo puts it back in the same place, once", () => {
    const { tray, removed } = removeTrayLine(rows, "line_2");
    expect(tray.map((row) => row.id)).toEqual(["line_1", "line_3"]);
    expect(removed).toEqual({ line: rows[1], index: 1 });
    const back = restoreTrayLine(tray, removed!);
    expect(back.map((row) => row.id)).toEqual(["line_1", "line_2", "line_3"]);
    expect(restoreTrayLine(back, removed!)).toBe(back);
    expect(removeTrayLine(rows, "missing")).toEqual({ tray: rows, removed: null });
    expect(TRAY_UNDO_MS).toBe(5000);
  });

  it("clears the canvas (after a confirm) only when the canvas is that row", () => {
    const saved = { lineId: "line_1", signature: "anna" };
    // Open for editing: always cleared (after the confirm).
    expect(removeClearsCanvas({ lineId: "line_1", activeTrayId: "line_1", savedDraft: null, canvasSignature: "x" })).toBe(true);
    // Just added and unchanged: cleared, so Review cannot add it back as a new line.
    expect(removeClearsCanvas({ lineId: "line_1", activeTrayId: null, savedDraft: saved, canvasSignature: "anna" })).toBe(true);
    // Changed since, another row open, or another row's design: left alone.
    expect(removeClearsCanvas({ lineId: "line_1", activeTrayId: null, savedDraft: saved, canvasSignature: "annie" })).toBe(false);
    expect(removeClearsCanvas({ lineId: "line_1", activeTrayId: "line_2", savedDraft: saved, canvasSignature: "anna" })).toBe(false);
    expect(removeClearsCanvas({ lineId: "line_2", activeTrayId: null, savedDraft: saved, canvasSignature: "anna" })).toBe(false);
  });

  it("after Remove, Review has nothing to send from that row", () => {
    const { tray } = removeTrayLine([anna], "line_1");
    expect(collectOrderLines({ tray, activeTrayId: null, draft: null })).toEqual([]);
  });
});
