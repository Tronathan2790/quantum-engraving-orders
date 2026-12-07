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
}): ReviewTrayLine[] {
  const tray = input.tray.map((line) => ({ ...line, payload: { ...line.payload } }));
  const draft = input.draft;
  if (input.activeTrayId && draft) {
    if (!draft.hasContent) return tray.filter((line) => line.id !== input.activeTrayId);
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
  if (draft?.hasContent) {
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
