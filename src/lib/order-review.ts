export type ReviewTrayLine = {
  id: string;
  name: string;
  total: string;
  summary: string;
  previewPng: string;
  payload: Record<string, unknown>;
};

export type PieceTarget = {
  key: string;
  name: string;
  orderSku: string | null;
  bundleId: string | null;
};

export type TraySnapshot<T> = {
  id: string;
  pieceKey: string;
  name: string;
  snapshot: T;
};

export type TraySession<T> = {
  lines: TraySnapshot<T>[];
  activeId: string | null;
  pieceKey: string;
  pieceName: string;
  draft: T;
};

/** Add to order leaves no row selected. The canvas draft stays, unlinked. */
export function saveCurrentItem<T>(session: TraySession<T>, nextId: string): TraySession<T> {
  if (session.activeId) {
    return {
      ...session,
      activeId: null,
      lines: session.lines.map((line) =>
        line.id === session.activeId
          ? { ...line, pieceKey: session.pieceKey, name: session.pieceName, snapshot: session.draft }
          : line,
      ),
    };
  }
  return {
    ...session,
    activeId: null,
    lines: [
      ...session.lines,
      { id: nextId, pieceKey: session.pieceKey, name: session.pieceName, snapshot: session.draft },
    ],
  };
}

/**
 * A piece change updates the row only while that row is being edited.
 * Otherwise only the unlinked draft moves.
 */
export function changePiece<T>(
  session: TraySession<T>,
  pieceKey: string,
  pieceName: string,
  draft: T,
): TraySession<T> {
  if (!session.activeId) {
    return { ...session, pieceKey, pieceName, draft };
  }
  return {
    ...session,
    pieceKey,
    pieceName,
    draft,
    lines: session.lines.map((line) =>
      line.id === session.activeId ? { ...line, pieceKey, name: pieceName, snapshot: draft } : line,
    ),
  };
}

/** Opening a row edits it. Opening the row already being edited deselects it. */
export function editTrayLine<T>(session: TraySession<T>, id: string): TraySession<T> {
  if (session.activeId === id) return stopEditing(session);
  const line = session.lines.find((item) => item.id === id);
  if (!line) return session;
  return {
    ...session,
    activeId: id,
    pieceKey: line.pieceKey,
    pieceName: line.name,
    draft: line.snapshot,
  };
}

/** Esc or Done editing. The draft stays on the canvas and is no longer linked. */
export function stopEditing<T>(session: TraySession<T>): TraySession<T> {
  return { ...session, activeId: null };
}

export function orderButtonLabel(activeId: string | null): "Update item" | "Add to order" {
  return activeId ? "Update item" : "Add to order";
}

/**
 * Changing the piece while a tray line is selected updates that line.
 * The previous piece is not left behind as a second line.
 */
export function applyPieceToTray<T extends { id: string; name: string; choiceKey: string; line: Record<string, unknown> }>(
  tray: T[],
  activeTrayId: string | null,
  next: PieceTarget,
): { tray: T[]; activeTrayId: string | null } {
  if (!activeTrayId) return { tray, activeTrayId: null };
  return {
    activeTrayId,
    tray: tray.map((line) =>
      line.id === activeTrayId
        ? {
            ...line,
            name: next.name,
            choiceKey: next.key,
            line: { ...line.line, itemSku: next.orderSku, bundleId: next.bundleId },
          }
        : line,
    ),
  };
}

export type ReviewDraft = {
  name: string;
  total: string;
  summary: string;
  previewPng: string;
  payload: Record<string, unknown>;
  hasContent: boolean;
};

/**
 * The lines Review & Send will show and submit.
 * A selected tray line is replaced by the on-screen design.
 * A new design that is not a tray line is added, so the proof matches the order.
 */
export function collectOrderLines(input: {
  tray: ReviewTrayLine[];
  activeTrayId: string | null;
  draft: ReviewDraft | null;
  /** True when the unlinked canvas is unchanged since it was saved to the tray (Add, Update or Done editing). */
  draftAlreadySaved?: boolean;
}): ReviewTrayLine[] {
  const tray = input.tray.map((line) => ({ ...line, payload: { ...line.payload } }));
  const draft = input.draft;
  if (input.activeTrayId && draft) {
    // An emptied open row is never dropped: Review keeps the last saved version (QA-D1).
    // The studio asks Keep editing / Discard before it gets here.
    if (!draft.hasContent) return tray;
    const next: ReviewTrayLine = {
      id: input.activeTrayId,
      name: draft.name,
      total: draft.total,
      summary: draft.summary,
      previewPng: draft.previewPng,
      payload: { ...draft.payload, previewPng: draft.previewPng },
    };
    const index = tray.findIndex((line) => line.id === input.activeTrayId);
    if (index >= 0) tray[index] = next;
    else tray.push(next);
    return tray;
  }
  if (draft?.hasContent && !input.draftAlreadySaved) {
    tray.push({
      id: "draft",
      name: draft.name,
      total: draft.total,
      summary: draft.summary,
      previewPng: draft.previewPng,
      payload: { ...draft.payload, previewPng: draft.previewPng },
    });
  }
  return tray;
}

/**
 * Identifies what is on the canvas, so Review can tell a design that is already
 * in the tray from a new one. The proof image is left out because it is re-rendered.
 */
export function draftSignature(input: {
  pieceKey: string;
  layers: unknown;
  quantity: number;
  giftWrap: boolean;
  byo?: unknown;
}): string {
  return JSON.stringify([input.pieceKey, input.quantity, input.giftWrap, input.byo ?? null, input.layers]);
}

/** How the customer is leaving edit mode: the Done editing button, or Esc / tapping a tray row. */
export type EditExitVia = "done" | "away";
export type EditExitChoice = "save" | "discard" | "keep";
export type EditExitPlan =
  | { kind: "leave" }
  | { kind: "save" }
  | { kind: "ask"; options: EditExitChoice[] };

/**
 * Jason's rule for leaving edit mode (8 Dec 2026):
 * - Done editing saves.
 * - Esc or tapping away with unsaved changes asks Save / Discard / Keep editing.
 * - An empty design is never saved and never silently swapped back: ask Keep editing / Discard.
 * - Nothing changed: just leave.
 */
export function planEditExit(input: { via: EditExitVia; hasContent: boolean; unsaved: boolean }): EditExitPlan {
  if (!input.hasContent) return { kind: "ask", options: ["keep", "discard"] };
  if (input.via === "done") return { kind: "save" };
  if (!input.unsaved) return { kind: "leave" };
  return { kind: "ask", options: ["save", "discard", "keep"] };
}

/** Discard puts the row back exactly as it was when editing began (piece, price, design and proof). */
export function discardTrayEdit<T extends { id: string }>(tray: T[], before: T): T[] {
  return tray.map((line) => (line.id === before.id ? before : line));
}

/** The line under Discard. QE Design Lead, 8 Dec 2026: Discard always restores the last saved version. */
export const DISCARD_RESTORES_NOTE = "Discard changes? Your last saved design will be restored.";

/**
 * Words for the leave-edit prompt. Discard restores the last saved design and keeps
 * the tray row as it was, even when the canvas was emptied. After tapping another row,
 * Discard opens that row; Keep editing stays on this one.
 */
export function editExitCopy(options: EditExitChoice[]): { title: string; body: string; discardNote: string } {
  if (options.includes("save")) {
    return {
      title: "Save changes to this item?",
      body: "You changed this item since it was added to your order.",
      discardNote: DISCARD_RESTORES_NOTE,
    };
  }
  return {
    title: "This item is empty",
    body: "There is no text or motif on it, so it can't be saved.",
    discardNote: DISCARD_RESTORES_NOTE,
  };
}

/**
 * Review with the open row emptied asks Keep editing / Discard first (Jason's empty-edit
 * rule, QA-D1). Discard restores the saved row and then continues to Review.
 */
export function reviewNeedsEmptyPrompt(input: { activeTrayId: string | null; hasContent: boolean }): boolean {
  return Boolean(input.activeTrayId) && !input.hasContent;
}

/** Confirmation before a Remove that clears the canvas: the row being edited, or its unchanged saved design on screen (spec 6.1). */
export const REMOVE_ACTIVE_COPY = {
  title: "Remove this item?",
  body: "Its design and any unsaved changes on the canvas will be cleared.",
  confirm: "Remove item",
  cancel: "Cancel",
} as const;

/** How long the tray Undo stays up after Remove. */
export const TRAY_UNDO_MS = 5000;

export type RemovedTrayLine<T> = { line: T; index: number };

/** Remove takes the row out of the order. Returns where it was, for Undo. */
export function removeTrayLine<T extends { id: string }>(
  tray: T[],
  id: string,
): { tray: T[]; removed: RemovedTrayLine<T> | null } {
  const index = tray.findIndex((line) => line.id === id);
  if (index < 0) return { tray, removed: null };
  return { tray: tray.filter((line) => line.id !== id), removed: { line: tray[index], index } };
}

/** Undo puts the row back in its old place, once. */
export function restoreTrayLine<T extends { id: string }>(tray: T[], removed: RemovedTrayLine<T>): T[] {
  if (tray.some((line) => line.id === removed.line.id)) return tray;
  const next = [...tray];
  next.splice(Math.min(Math.max(0, removed.index), next.length), 0, removed.line);
  return next;
}

/**
 * Remove clears the canvas when the canvas is that row: the row is open for editing, or
 * the canvas is still exactly what was saved to it (so Review would add it back, QA-D3).
 * A different design on the canvas is left alone.
 */
export function removeClearsCanvas(input: {
  lineId: string;
  activeTrayId: string | null;
  savedDraft: { lineId: string; signature: string } | null;
  canvasSignature: string;
}): boolean {
  if (input.activeTrayId === input.lineId) return true;
  if (input.activeTrayId) return false;
  return input.savedDraft?.lineId === input.lineId && input.savedDraft.signature === input.canvasSignature;
}
