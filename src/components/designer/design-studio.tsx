"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { EngravingStage, type StageHandle, type StageLayer } from "@/components/designer/engraving-stage";
import { DesignerShell } from "@/components/designer/designer-shell";
import { drawMotif } from "@/components/designer/draw-motif";
import { CANVAS_FONT_FAMILY } from "@/app/design/font-loader";
import { FONT_GROUPS, MOTIF_CATEGORIES, monogramLetter, motifById } from "@/lib/catalog";
import {
  ARTWORK_SEND_TOO_LARGE,
  ARTWORK_STILL_TOO_LARGE,
  downscaleArtwork,
  mergeArtworkPayloads,
  orderBodyTooLarge,
} from "@/lib/artwork-payload";
import { serializeDesignLine } from "@/lib/design-payload";
import {
  applyPieceToTray,
  collectOrderLines,
  discardTrayEdit,
  editExitCopy,
  draftSignature,
  planEditExit,
  removeClearsCanvas,
  removeTrayLine,
  restoreTrayLine,
  reviewNeedsEmptyPrompt,
  REMOVE_ACTIVE_COPY,
  TRAY_UNDO_MS,
  type EditExitChoice,
  type EditExitVia,
  type ReviewTrayLine,
} from "@/lib/order-review";
import { pricingConfig, type PricingConfig } from "@/lib/pricing-config";
import { priceOrder, unionArtworkAreaMm2 } from "@/lib/pricing-rules";
import {
  placementStatus,
  type LayerBox,
} from "@/lib/design-geometry";
import { proposeFit, remapForPiece, sameLayers, SWITCH_COPY } from "@/lib/piece-layout";
import {
  BYO_KEY,
  BYO_MATERIALS,
  byoBlank,
  byoMaterial,
  designerChoices,
  isKnownDesignItem,
  resolveChoice,
  singleItemSelection,
  type PublishFlags,
} from "@/lib/offers";
import {
  DEAL_HINT,
  SINGLE_ITEMS_NOTE,
  TRAY_DEAL_NOTE,
  dealPriceBreaksNote,
  dealReviewNote,
  isRetiredOfferKey,
  retiredOfferNotice,
} from "@/lib/deal-copy";
import { blankSelectionKey, createBlankImageSession, displayedBlank, loadHtmlImage } from "@/lib/blank-image";
import {
  ADJUST_LABEL,
  COLOUR_NOTE,
  COLOUR_SUBTITLE,
  ENGRAVED_NOTE,
  ENGRAVED_SUBTITLE,
  VISIBLE_BADGE,
  etchAlpha,
  previewAfterAdjust,
  previewFor,
  rememberPreview,
  showMotifToggle,
  type EtchAdjustments,
  type MotifAdjust,
  type MotifPreview,
  type PreviewMemory,
} from "@/lib/motif-preview";
import { visualForKey } from "@/lib/item-visuals";
import { messengerHandoffBlock } from "@/lib/pricing";
import {
  addCard,
  addLayer,
  badgeFor,
  countLayers,
  defaultLimits,
  framingLine,
  hasContent,
  layerLabel,
  layersOverlap,
  legacyDraft,
  limitsFromCatalog,
  moveLayer,
  layerLines,
  quoteLayers,
  removeLayer,
  studioFeeKey,
  selectionAfterRemove,
  trayLineSummary,
  undoRemove,
  updateLayer,
  type RemovedLayer,
  type StudioLayer,
  type StudioUpload,
} from "@/lib/studio-layers";
import { safeRect } from "@/lib/design-geometry";
import type { ByoMaterial, Order } from "@/lib/types";

type TrayLine = {
  id: string;
  name: string;
  total: string;
  choiceKey: string;
  motifView: MotifPreview;
  studioLayers: StudioLayer[];
  line: Record<string, unknown>;
};

const photoIds = new WeakMap<HTMLImageElement, number>();
let photoSerial = 0;

function photoStamp(photo: HTMLImageElement): number {
  const existing = photoIds.get(photo);
  if (existing != null) return existing;
  const next = photoSerial + 1;
  photoSerial = next;
  photoIds.set(photo, next);
  return next;
}

export function DesignStudio({
  customerName,
  preselectedItemId,
  initialQuantity = 1,
  legacyOfferKey = null,
  publish = { wine: false, tumbler: false, slate: false, pet: false },
  token,
  onOrdered,
}: {
  customerName: string;
  preselectedItemId: string | null;
  initialQuantity?: number;
  /** Old set or bundle key from a public link, already mapped to its single item. */
  legacyOfferKey?: string | null;
  publish?: PublishFlags;
  token: string;
  onOrdered: (order: Order) => void;
}) {
  const [byoWidth, setByoWidth] = useState("100");
  const [byoHeight, setByoHeight] = useState("80");
  const [byoMaterialId, setByoMaterialId] = useState<ByoMaterial>("wood");
  const [byoDescription, setByoDescription] = useState("");
  const [itemPhoto, setItemPhoto] = useState<HTMLImageElement | null>(null);
  const surface = byoMaterial(byoMaterialId) ?? BYO_MATERIALS[0];
  const byoWidthMm = clampMm(byoWidth, 100);
  const byoHeightMm = clampMm(byoHeight, 80);
  const byoCanvas = byoBlank(byoWidthMm, byoHeightMm, surface.etch);
  // PUBLISH_BUNDLE_DEALS. On: sets and bundles are not picked, an old link opens the
  // single item (a same-item set's piece count becomes the quantity) and the cart applies
  // quantity deals. Off: sets and bundles open and sell as before, and no deal copy shows.
  const dealsOn = publish.deals === true;
  const startingSelection =
    preselectedItemId && isKnownDesignItem(preselectedItemId)
      ? dealsOn
        ? singleItemSelection(preselectedItemId, initialQuantity)
        : { key: preselectedItemId, quantity: initialQuantity }
      : { key: "QE-WG-1", quantity: initialQuantity };
  const starting = resolveChoice(startingSelection.key, byoCanvas);
  const seeded = legacyDraft(starting.blank);
  const [choiceKey, setChoiceKey] = useState(starting.key);
  const [layers, setLayers] = useState<StudioLayer[]>(seeded.layers);
  const [selectedId, setSelectedId] = useState<string | null>(seeded.selectedId);
  const [limits, setLimits] = useState(defaultLimits());
  const [fees, setFees] = useState<PricingConfig>(() => pricingConfig());
  const [undo, setUndo] = useState<RemovedLayer | null>(null);
  const [addSheet, setAddSheet] = useState(false);
  const [itemViews, setItemViews] = useState<Record<string, MotifPreview>>({});
  const imageMap = useRef(new Map<string, HTMLImageElement>());
  const [imageVersion, setImageVersion] = useState(0);
  const [quantity, setQuantity] = useState(Math.min(24, Math.max(1, startingSelection.quantity)));
  const [giftWrap, setGiftWrap] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [reviewLines, setReviewLines] = useState<ReviewTrayLine[] | null>(null);
  const [reviewTotal, setReviewTotal] = useState("");
  const [reviewArtwork, setReviewArtwork] = useState<string | null>(null);
  const [reviewDeal, setReviewDeal] = useState<string | null>(null);
  const retiredKey = !dealsOn
    ? null
    : (legacyOfferKey ?? (isRetiredOfferKey(preselectedItemId) ? preselectedItemId : null));
  const [legacyNoticeOpen, setLegacyNoticeOpen] = useState(Boolean(retiredKey));
  const legacyNotice = legacyNoticeOpen
    ? retiredOfferNotice(
        retiredKey,
        { name: starting.name, quantity: Math.min(24, Math.max(1, startingSelection.quantity)) },
        dealsOn,
      )
    : null;
  const [blankFrame, setBlankFrame] = useState<{ key: string; image: HTMLImageElement | null } | null>(null);
  const [blankFailed, setBlankFailed] = useState(false);
  const [blankLoading, setBlankLoading] = useState(true);
  const [blankRetry, setBlankRetry] = useState(0);
  const [tray, setTray] = useState<TrayLine[]>([]);
  const [activeTrayId, setActiveTrayId] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [name, setName] = useState(customerName);
  const [email, setEmail] = useState("");
  const [nameError, setNameError] = useState<string | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const [guides, setGuides] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const stageRef = useRef<StageHandle>(null);
  const blankSession = useRef(createBlankImageSession<HTMLImageElement>());
  const trayPhotos = useRef(new Map<string, HTMLImageElement>());
  const seenBlankKey = useRef<string | null>(null);
  const traySerial = useRef(0);
  /** Signature of the canvas when it was last written to the tray; Review skips an unchanged canvas. */
  const savedDraft = useRef<{ lineId: string; signature: string } | null>(null);
  /** The row as it was when editing began, for Discard and for spotting unsaved changes. */
  const editBaseline = useRef<{ line: TrayLine; signature: string } | null>(null);
  const [exitPrompt, setExitPrompt] = useState<{ options: EditExitChoice[]; then: TrayLine | null; review?: boolean } | null>(null);
  /** Bumped after "Discard" on the empty-row prompt from Review, so Review runs on the restored canvas. */
  const [reviewKick, setReviewKick] = useState(0);
  /** Confirmation before a Remove that would clear the canvas (spec 6.1). */
  const [removePrompt, setRemovePrompt] = useState<TrayLine | null>(null);
  /** The last removed tray row, for the 5 s Undo. */
  const [trayUndo, setTrayUndo] = useState<{
    line: TrayLine;
    index: number;
    photo: HTMLImageElement | undefined;
    wasActive: boolean;
    baseline: { line: TrayLine; signature: string } | null;
    saved: { lineId: string; signature: string } | null;
    canvas: { choiceKey: string; layers: StudioLayer[]; selectedId: string | null } | null;
  } | null>(null);
  /** The layout before the last piece switch, for Undo switch and switching straight back. */
  const [pieceSwitch, setPieceSwitch] = useState<{
    fromKey: string;
    fromLayers: StudioLayer[];
    toKey: string;
    toLayers: StudioLayer[];
  } | null>(null);
  /** Preview fit: the proposed layout, shown until Apply fit or Cancel. `layers` null = cannot fit. */
  const [fitPreview, setFitPreview] = useState<{ base: StudioLayer[]; layers: StudioLayer[] | null } | null>(null);
  const photoRequest = useRef(0);
  const motifRequest = useRef(0);

  const choice = resolveChoice(choiceKey, byoCanvas);
  // Existing approved same-design price breaks for the selected item (none for most items).
  const priceBreaks = dealsOn && choice.kind === "blank" ? dealPriceBreaksNote(choice.orderSku) : null;
  const blank = choice.blank;
  const choices = designerChoices(publish, byoCanvas);
  const visibleChoices = choices.some((item) => item.key === choice.key) ? choices : [choice, ...choices];
  const selectedLayer = layers.find((layer) => layer.id === selectedId) ?? null;
  const fontId = selectedLayer?.type === "text" ? selectedLayer.fontId : "great-vibes";
  const fontFamily = CANVAS_FONT_FAMILY[fontId] ?? "serif";
  const uploadActive = layers.some((layer) => layer.type === "upload");
  const masks = useMemo(() => {
    const next = new Map<string, HTMLCanvasElement>();
    if (typeof document === "undefined") return next;
    for (const layer of layers) {
      if (layer.type !== "upload") continue;
      const image = imageMap.current.get(layer.id);
      if (!image) continue;
      next.set(layer.id, maskFromImage(image, { threshold: layer.threshold, contrast: layer.contrast, invert: layer.invert }));
    }
    return next;
  }, [layers, imageVersion]);
  const previewingFit = fitPreview !== null && fitPreview.base === layers && fitPreview.layers !== null;
  const shownLayers = previewingFit && fitPreview?.layers ? fitPreview.layers : layers;
  const stageLayers: StageLayer[] = shownLayers.map((layer) => ({
    id: layer.id,
    kind: layer.type,
    text: layer.type === "text" ? layer.text : "",
    fontFamily: layer.type === "text" ? CANVAS_FONT_FAMILY[layer.fontId] ?? "serif" : "serif",
    motifId: layer.type === "motif" ? layer.motifId : layer.type === "upload" ? "custom" : null,
    box: layer.layout,
    image: layer.type === "upload" ? imageMap.current.get(layer.id) ?? null : null,
    mask: layer.type === "upload" ? masks.get(layer.id) ?? null : null,
  }));
  const contentBoxes = layers.flatMap((layer) => {
    if (layer.type === "text" && !layer.text.trim()) return [];
    if (layer.type === "upload" && !layer.artwork) return [];
    return [layer.layout];
  });
  const status = placementStatus(blank, contentBoxes[0] ?? null, contentBoxes[1] ?? null, contentBoxes.slice(2));
  const quote = quoteLayers({
    layers,
    unitCents: choice.unitCents,
    sku: choice.orderSku,
    quantity,
    giftWrap,
    itemName: choice.name,
    limits,
    config: fees,
  });
  const price = quote.totalLabel;
  const canSubmit = hasContent(layers);
  const previewMemory: PreviewMemory = {
    items: itemViews,
    lines: Object.fromEntries(tray.map((line) => [line.id, line.motifView])),
  };
  const previewScope = { itemKey: choice.key, lineId: activeTrayId };
  const motifPreview = previewFor(previewMemory, previewScope);

  function commitPreview(view: MotifPreview) {
    const next = rememberPreview(previewMemory, previewScope, view);
    setItemViews(next.items);
    if (previewScope.lineId) {
      const lineId = previewScope.lineId;
      setTray((current) => current.map((line) => (line.id === lineId ? { ...line, motifView: view } : line)));
    }
  }

  function touchAdjust(adjust: MotifAdjust) {
    const next = previewAfterAdjust(previewMemory, previewScope, adjust);
    setItemViews(next.items);
    if (previewScope.lineId) {
      const lineId = previewScope.lineId;
      setTray((current) => current.map((line) => (line.id === lineId ? { ...line, motifView: "engraved" } : line)));
    }
  }

  function applyChoice(key: string, canvas = byoCanvas) {
    const next = resolveChoice(key, canvas);
    setChoiceKey(next.key);
    setLayers((current) => remapForPiece(blank, next.blank, current));
    setPieceSwitch(null);
    setFitPreview(null);
  }

  /** Puts the canvas on another piece with the given layers. An open tray row follows it. */
  function showOnPiece(next: ReturnType<typeof resolveChoice>, nextLayers: StudioLayer[]) {
    setChoiceKey(next.key);
    setLayers(nextLayers);
    setFitPreview(null);
    if (!activeTrayId) return;
    const nextQuote = quoteLayers({
      layers: nextLayers,
      unitCents: next.unitCents,
      sku: next.orderSku,
      quantity,
      giftWrap,
      itemName: next.name,
      limits,
      config: fees,
    });
    const retargeted = applyPieceToTray(tray, activeTrayId, {
      key: next.key,
      name: next.name,
      orderSku: next.orderSku,
      bundleId: next.bundle?.id ?? null,
    });
    setTray(
      retargeted.tray.map((line) =>
        line.id === activeTrayId ? { ...line, total: nextQuote.totalLabel, studioLayers: nextLayers } : line,
      ),
    );
  }

  /**
   * Piece switch (Design Lead spec): keep mm size, rotation and arrangement, and move the
   * group with the safe-area centre. No silent scale or clamp. Switching straight back
   * restores the earlier layout exactly.
   */
  function selectChoice(key: string) {
    const next = resolveChoice(key, byoCanvas);
    if (next.key === choice.key) return;
    const goingBack = pieceSwitch !== null && pieceSwitch.fromKey === next.key && sameLayers(pieceSwitch.toLayers, layers);
    const moved = goingBack && pieceSwitch ? pieceSwitch.fromLayers : remapForPiece(blank, next.blank, layers);
    setPieceSwitch(goingBack ? null : { fromKey: choice.key, fromLayers: layers, toKey: next.key, toLayers: moved });
    showOnPiece(next, moved);
  }

  function undoPieceSwitch() {
    if (!pieceSwitch) return;
    showOnPiece(resolveChoice(pieceSwitch.fromKey, byoCanvas), pieceSwitch.fromLayers);
    setPieceSwitch(null);
  }

  /** Engraved layers decide the fit; empty text and uploads without artwork just move along. */
  function previewFit() {
    const boxes = proposeFit(
      blank,
      layers.map((layer) => layer.layout),
      layers.map((layer) => !(layer.type === "text" && !layer.text.trim()) && !(layer.type === "upload" && !layer.artwork)),
    );
    setFitPreview({ base: layers, layers: boxes ? layers.map((layer, index) => ({ ...layer, layout: boxes[index] })) : null });
  }

  function applyFit() {
    if (!fitPreview?.layers || fitPreview.base !== layers) return;
    const fitted = fitPreview.layers;
    setLayers(fitted);
    setPieceSwitch((current) => (current ? { ...current, toLayers: fitted } : current));
    setFitPreview(null);
  }

  function currentDraftSignature() {
    return draftSignature({
      pieceKey: choice.key,
      layers,
      quantity,
      giftWrap,
      byo:
        choice.kind === "byo"
          ? { description: byoDescription.trim(), material: surface.id, width: byoWidthMm, height: byoHeightMm }
          : null,
    });
  }

  /** Writes the on-screen design into a tray row (name, piece, price, layers, payload and proof). */
  async function saveCanvasToLine(lineId: string) {
    const preview = await stageRef.current?.exportPng();
    setTray((current) =>
      current.map((item) =>
        item.id === lineId
          ? {
              ...item,
              name: choice.name,
              total: price,
              choiceKey: choice.key,
              studioLayers: layers,
              line: payload(preview ?? String(item.line.previewPng ?? "")),
            }
          : item,
      ),
    );
    savedDraft.current = { lineId, signature: currentDraftSignature() };
  }

  /** Puts a tray row on the canvas. Returns the canvas signature it will have once loaded. */
  function loadTrayLine(line: TrayLine, link: boolean): string {
    const saved = byoFields(line.line);
    let canvas = byoCanvas;
    let byo: { description: string; material: string; width: number; height: number } | null = null;
    if (line.choiceKey === BYO_KEY) {
      let width = byoWidthMm;
      let height = byoHeightMm;
      let material: ByoMaterial = byoMaterialId;
      if (saved) {
        width = clampMm(String(saved.engravableWidthMm ?? byoWidth), byoWidthMm);
        height = clampMm(String(saved.engravableHeightMm ?? byoHeight), byoHeightMm);
        material = saved.material ?? byoMaterialId;
        setByoWidth(String(width));
        setByoHeight(String(height));
        if (saved.material) setByoMaterialId(saved.material);
        canvas = byoBlank(width, height, (byoMaterial(material) ?? BYO_MATERIALS[0]).etch);
      }
      byo = { description: byoDescription.trim(), material: (byoMaterial(material) ?? BYO_MATERIALS[0]).id, width, height };
    }
    setActiveTrayId(link ? line.id : null);
    applyChoice(line.choiceKey, canvas);
    if (line.studioLayers.length) {
      setLayers(line.studioLayers);
      setSelectedId(line.studioLayers[line.studioLayers.length - 1]?.id ?? null);
      for (const layer of line.studioLayers) {
        if (layer.type === "upload" && layer.artwork) rememberUploadImage(layer.id, layer.artwork);
      }
    }
    return draftSignature({ pieceKey: line.choiceKey, layers: line.studioLayers, quantity, giftWrap, byo });
  }

  function openTrayLine(line: TrayLine) {
    const signature = loadTrayLine(line, true);
    editBaseline.current = { line, signature };
  }

  /** Done editing, Esc, or tapping a row while editing. `then` is the row to open next, if any. */
  function requestEditExit(via: EditExitVia, then: TrayLine | null) {
    if (!activeTrayId) return;
    const baseline = editBaseline.current;
    const plan = planEditExit({
      via,
      hasContent: hasContent(layers),
      unsaved: !baseline || baseline.line.id !== activeTrayId || baseline.signature !== currentDraftSignature(),
    });
    if (plan.kind === "ask") {
      setExitPrompt({ options: plan.options, then });
      return;
    }
    void finishEditExit(plan.kind, then);
  }

  async function finishEditExit(choiceMade: "save" | "discard" | "leave", then: TrayLine | null) {
    const activeId = activeTrayId;
    setExitPrompt(null);
    if (!activeId) return;
    const baseline = editBaseline.current?.line.id === activeId ? editBaseline.current : null;
    editBaseline.current = null;
    if (choiceMade === "save") {
      await saveCanvasToLine(activeId);
    } else if (choiceMade === "discard" && baseline) {
      setTray((current) => discardTrayEdit(current, baseline.line));
      if (!then) {
        // The canvas shows the saved row again, unlinked, so Review does not add it twice.
        savedDraft.current = { lineId: activeId, signature: loadTrayLine(baseline.line, false) };
      }
    } else if (choiceMade === "leave") {
      savedDraft.current = { lineId: activeId, signature: currentDraftSignature() };
    }
    if (then) openTrayLine(then);
    else setActiveTrayId(null);
  }

  function showTrayLine(line: TrayLine) {
    if (activeTrayId) {
      requestEditExit("away", line.id === activeTrayId ? null : line);
      return;
    }
    openTrayLine(line);
  }

  /**
   * Remove from the tray. When that row's design is on the canvas (being edited, or the
   * same saved design still shown) it asks first, since the canvas will be cleared
   * (spec 6.1, Design Lead 8 Dec). Other rows go at once, canvas untouched, with Undo.
   */
  function requestRemove(line: TrayLine) {
    if (
      removeClearsCanvas({
        lineId: line.id,
        activeTrayId,
        savedDraft: savedDraft.current,
        canvasSignature: currentDraftSignature(),
      })
    ) {
      setRemovePrompt(line);
      return;
    }
    removeLine(line);
  }

  /**
   * Removing a row takes it out of the order. When the canvas is that row (being edited,
   * or unchanged since it was added) the canvas is cleared too, so Review cannot add it
   * back as a new line (QA-D3). Undo restores both for 5 s.
   */
  function removeLine(line: TrayLine) {
    setRemovePrompt(null);
    const result = removeTrayLine(tray, line.id);
    if (!result.removed) return;
    const wasActive = line.id === activeTrayId;
    const clears = removeClearsCanvas({
      lineId: line.id,
      activeTrayId,
      savedDraft: savedDraft.current,
      canvasSignature: currentDraftSignature(),
    });
    setTrayUndo({
      line: result.removed.line,
      index: result.removed.index,
      photo: trayPhotos.current.get(line.id),
      wasActive,
      baseline: wasActive ? editBaseline.current : null,
      saved: savedDraft.current,
      canvas: clears ? { choiceKey, layers, selectedId } : null,
    });
    trayPhotos.current.delete(line.id);
    setTray(result.tray);
    if (wasActive) {
      editBaseline.current = null;
      setActiveTrayId(null);
    }
    if (savedDraft.current?.lineId === line.id) savedDraft.current = null;
    if (clears) {
      setLayers([]);
      setSelectedId(null);
      setPieceSwitch(null);
      setFitPreview(null);
    }
  }

  /** Puts the removed row back where it was, and its design if the canvas is still empty. */
  function undoTrayRemove() {
    const removed = trayUndo;
    if (!removed) return;
    setTrayUndo(null);
    setTray((current) => restoreTrayLine(current, { line: removed.line, index: removed.index }));
    if (removed.photo) trayPhotos.current.set(removed.line.id, removed.photo);
    if (!removed.canvas || layers.length > 0) return;
    setChoiceKey(removed.canvas.choiceKey);
    setLayers(removed.canvas.layers);
    setSelectedId(removed.canvas.selectedId);
    savedDraft.current = removed.saved;
    if (removed.wasActive && !activeTrayId) {
      setActiveTrayId(removed.line.id);
      editBaseline.current = removed.baseline;
    }
  }

  function commitEngravable() {
    const width = clampMm(byoWidth, 100);
    const height = clampMm(byoHeight, 80);
    setByoWidth(String(width));
    setByoHeight(String(height));
    if (choiceKey === BYO_KEY) {
      const nextBlank = byoBlank(width, height, surface.etch);
      setLayers((current) => remapForPiece(blank, nextBlank, current));
      setFitPreview(null);
    }
  }

  function rememberUploadImage(id: string, src: string) {
    const image = new Image();
    image.onload = () => {
      imageMap.current.set(id, image);
      setImageVersion((value) => value + 1);
    };
    image.src = src;
  }

  function createLayer(kind: "text" | "motif" | "upload") {
    const result = addLayer(layers, kind, blank, limits, fontId);
    if ("error" in result) {
      setError(result.error);
      return;
    }
    setLayers(result.layers);
    setSelectedId(result.selectedId);
    setError(null);
    setAddSheet(false);
  }

  function deleteLayer(id: string) {
    const result = removeLayer(layers, id);
    if (!result) return;
    setLayers(result.layers);
    setSelectedId(selectionAfterRemove(result.layers, result.removed, selectedId ?? ""));
    setUndo(result.removed);
    window.setTimeout(() => setUndo((current) => (current?.layer.id === result.removed.layer.id ? null : current)), 5000);
  }

  function onItemPhoto(file: File | undefined) {
    setError(null);
    const rejected = imageUploadError(file);
    if (!file || rejected) {
      if (rejected) setError(rejected);
      return;
    }
    const requestId = photoRequest.current + 1;
    photoRequest.current = requestId;
    const reader = new FileReader();
    reader.onload = () => {
      const image = new Image();
      image.onload = () => {
        if (photoRequest.current !== requestId) return;
        setItemPhoto(image);
      };
      image.onerror = () => {
        if (photoRequest.current !== requestId) return;
        setError("That image could not be read.");
      };
      image.src = String(reader.result ?? "");
    };
    reader.onerror = () => setError("That image could not be read.");
    reader.readAsDataURL(file);
  }

  async function onUpload(file: File | undefined) {
    setError(null);
    const rejected = imageUploadError(file);
    if (!file || rejected) {
      if (rejected) setError(rejected);
      return;
    }
    let prepared: { dataUrl: string; hash: string };
    try {
      prepared = await downscaleArtwork(file);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : ARTWORK_STILL_TOO_LARGE);
      return;
    }
    const image = new Image();
    image.onload = () => {
      commitPreview("colour");
      setLayers((current) => {
        const selectedUpload = current.find((layer) => layer.id === selectedId && layer.type === "upload");
        const targetId = selectedUpload?.id;
        const patch = {
          artwork: prepared.dataUrl,
          artworkHash: prepared.hash,
          name: file.name,
        };
        if (targetId && selectedUpload) {
          imageMap.current.set(targetId, image);
          return updateLayer(current, targetId, { ...patch, layout: uploadLayout(image, blank, selectedUpload.layout) });
        }
        const created = addLayer(current, "upload", blank, limits, fontId);
        if ("error" in created) {
          setError(created.error);
          return current;
        }
        const id = created.selectedId;
        imageMap.current.set(id, image);
        setSelectedId(id);
        const layout = created.layers.find((layer) => layer.id === id)?.layout ?? created.layers[0].layout;
        return updateLayer(created.layers, id, { ...patch, layout: uploadLayout(image, blank, layout) });
      });
      setImageVersion((value) => value + 1);
    };
    image.onerror = () => setError("That image could not be read.");
    image.src = prepared.dataUrl;
  }

  function payload(previewPng: string) {
    return serializeDesignLine({
      customerName: name.trim() || customerName,
      customerEmail: email.trim() ? email.trim() : null,
      itemSku: choice.kind === "byo" ? null : choice.orderSku,
      bundleId: choice.bundle?.id ?? null,
      byo:
        choice.kind === "byo"
          ? {
              description: byoDescription.trim(),
              material: surface.id,
              engravableWidthMm: byoWidthMm,
              engravableHeightMm: byoHeightMm,
              photoAttached: Boolean(itemPhoto),
            }
          : null,
      giftWrap,
      layers,
      customerNote: note.trim() || null,
      quantity,
      previewPng,
    });
  }

  function requireCustomerName(): boolean {
    if (name.trim() || customerName.trim()) {
      setNameError(null);
      return true;
    }
    const message = "Enter your name so we can label the order.";
    setNameError(message);
    setError(message);
    nameRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    nameRef.current?.focus();
    return false;
  }

  async function openReview() {
    const screenHas = hasContent(layers);
    if ((!screenHas && tray.length === 0) || saving) return;
    if (reviewNeedsEmptyPrompt({ activeTrayId, hasContent: screenHas })) {
      // Never drop the open row silently (QA-D1): Keep editing, or Discard and go on to Review.
      setExitPrompt({ options: ["keep", "discard"], then: null, review: true });
      return;
    }
    if (!requireCustomerName()) return;
    if (choice.kind === "byo" && !byoDescription.trim() && (screenHas || activeTrayId)) {
      setError("Describe the item you are bringing in.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const previewPng = screenHas || activeTrayId ? await stageRef.current?.exportPng() : null;
      if ((screenHas || activeTrayId) && !previewPng) throw new Error("Preview failed");
      const draft = previewPng
        ? {
            name: choice.name,
            total: price,
            summary: trayLineSummary(layers, limits),
            previewPng,
            payload: payload(previewPng),
            hasContent: screenHas,
          }
        : null;
      const collected = collectOrderLines({
        tray: tray.map((line) => ({
          id: line.id,
          name: line.name,
          total: line.total,
          summary: trayLineSummary(line.studioLayers, limits),
          previewPng: typeof line.line.previewPng === "string" ? line.line.previewPng : "",
          payload: line.line,
        })),
        activeTrayId,
        draft,
        // The canvas is still the design saved to a tray line that has not been removed.
        draftAlreadySaved:
          !activeTrayId &&
          savedDraft.current !== null &&
          tray.some((line) => line.id === savedDraft.current?.lineId) &&
          savedDraft.current.signature === currentDraftSignature(),
      });
      if (!collected.length) {
        setError("Add some text or a motif first.");
        return;
      }
      const priced = priceOrder(
        collected.map((line) => {
          const trayLine = tray.find((item) => item.id === line.id);
          const sourceLayers = line.id === activeTrayId || line.id === "draft" ? layers : (trayLine?.studioLayers ?? []);
          const sourceChoice = line.id === activeTrayId || line.id === "draft" ? choice : resolveChoice(trayLine?.choiceKey ?? choice.key, byoCanvas);
          const boxes = sourceLayers.flatMap((layer) => {
            if (layer.type === "text" && !layer.text.trim()) return [];
            if (layer.type === "upload" && !layer.artwork) return [];
            return [layer.layout];
          });
          const counts = countLayers(sourceLayers);
          const hashes = sourceLayers
            .filter((layer): layer is StudioUpload => layer.type === "upload" && Boolean(layer.artworkHash || layer.artwork))
            .map((layer) => layer.artworkHash || layer.artwork || "");
          return {
            unitCents: sourceChoice.unitCents,
            sku: sourceChoice.orderSku,
            quantity: typeof line.payload.quantity === "number" ? line.payload.quantity : quantity,
            areaMm2: unionArtworkAreaMm2(boxes),
            giftWrap: line.payload.giftWrap === true,
            textCount: counts.texts,
            motifCount: counts.motifs,
            uploadFingerprints: hashes,
            designKey: studioFeeKey(sourceChoice.orderSku, sourceLayers),
          };
        }),
        fees,
      );
      const shown = collected.map((line, index) => {
        const priceLine = priced.lines[index];
        const label = priceLine.quote
          ? priceLine.wrapCents > 0
            ? `Quote + $${(priceLine.wrapCents / 100).toFixed(2)} AUD`
            : "Quote"
          : `$${((priceLine.lineCents ?? 0) / 100).toFixed(2)} AUD`;
        return { ...line, total: label };
      });
      setReviewLines(shown);
      setReviewTotal(priced.display);
      setReviewArtwork(priced.uploadCents > 0 ? `Custom artwork +$${(priced.uploadCents / 100).toFixed(2)} AUD, charged once` : null);
      setReviewDeal(dealReviewNote(priced.deals, priced.dealCents));
      setReviewing(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Preview failed");
    } finally {
      setSaving(false);
    }
  }

  async function proceed() {
    if (!reviewLines?.length || saving) return;
    setSaving(true);
    setError(null);
    try {
      const requestBody = mergeArtworkPayloads(reviewLines.map((line) => line.payload));
      const json = JSON.stringify(requestBody);
      if (orderBodyTooLarge(json)) throw new Error(ARTWORK_SEND_TOO_LARGE);
      const response = await fetch(token ? `/api/design/${token}/submit` : "/api/design/submit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: json,
      });
      const body = (await response.json().catch(() => null)) as
        | { order?: Order; error?: string; state?: string; fields?: { customerEmail?: string[] } }
        | null;
      if (response.status === 409 && body?.order) {
        onOrdered(body.order);
        return;
      }
      if (response.status === 410 || response.status === 404) {
        window.location.reload();
        return;
      }
      if (response.status === 413) throw new Error(ARTWORK_SEND_TOO_LARGE);
      if (!response.ok || !body?.order) {
        const tooLarge = /too large|payload|body/i.test(body?.error ?? "");
        throw new Error(body?.fields?.customerEmail?.[0] ?? (tooLarge ? ARTWORK_SEND_TOO_LARGE : body?.error) ?? "The order did not go through. Try again.");
      }
      onOrdered(body.order);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The order did not go through. Try again.");
    } finally {
      setSaving(false);
    }
  }

  const readout = useMemo(
    () =>
      layers.map((layer) => ({
        name: layerLabel(layers, layer.id),
        box: layer.layout,
        active: layer.id === selectedId,
      })),
    [layers, selectedId],
  );

  const activeTray = tray.find((line) => line.id === activeTrayId) ?? null;
  const catalogKey = choice.kind === "byo" ? "byo" : (choice.orderSku ?? choice.key);
  const stagePhoto =
    choice.kind !== "byo" ? null : activeTray ? (trayPhotos.current.get(activeTray.id) ?? null) : itemPhoto;
  const selectionKey = blankSelectionKey(
    activeTray?.id ?? "draft",
    stagePhoto ? `byo-photo:${photoStamp(stagePhoto)}` : catalogKey,
  );
  if (seenBlankKey.current !== selectionKey) {
    seenBlankKey.current = selectionKey;
    blankSession.current.begin(selectionKey);
  }
  const baseImage = stagePhoto ?? displayedBlank(blankSession.current, selectionKey, blankFrame);

  useEffect(() => {
    let cancelled = false;
    void fetch("/api/design/catalog", { cache: "no-store" })
      .then((response) => response.json())
      .then((body: { layers?: Partial<ReturnType<typeof defaultLimits>>; pricing?: PricingConfig }) => {
        if (cancelled) return;
        if (body.layers) setLimits(limitsFromCatalog(body.layers));
        if (body.pricing) setFees(body.pricing);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const session = blankSession.current;
    const token = session.begin(selectionKey);
    setBlankFailed(false);
    const commit = (image: HTMLImageElement | null) => {
      setBlankLoading(false);
      setBlankFrame((current) =>
        current?.key === selectionKey && current.image === image ? current : { key: selectionKey, image },
      );
    };
    if (stagePhoto) {
      session.remember(selectionKey, stagePhoto.src || selectionKey, stagePhoto);
      commit(stagePhoto);
      return;
    }
    const visual = visualForKey(catalogKey);
    if (!visual) {
      commit(null);
      return;
    }
    const cached = session.peek(selectionKey);
    if (cached && cached.src === visual.previewImageUrl) {
      commit(cached.image);
      return;
    }
    setBlankLoading(true);
    let active = true;
    void session.load(token, selectionKey, visual.previewImageUrl, loadHtmlImage).then((result) => {
      if (!active) return;
      if (result.failed) {
        setBlankLoading(false);
        setBlankFailed(true);
        return;
      }
      if (!result.applied || !result.image) return;
      commit(result.image.image);
    });
    return () => {
      active = false;
    };
  }, [selectionKey, catalogKey, stagePhoto, blankRetry]);

  // Esc listens outside React, so it reads the latest handler through a ref.
  // With the exit prompt open, Esc means Keep editing.
  const escapeRef = useRef<() => void>(() => {});
  useEffect(() => {
    escapeRef.current = () => {
      if (removePrompt) setRemovePrompt(null);
      else if (exitPrompt) setExitPrompt(null);
      else requestEditExit("away", null);
    };
  });

  // "Discard" on the empty-row prompt from Review restores the saved row, then Review runs.
  const openReviewRef = useRef(openReview);
  useEffect(() => {
    openReviewRef.current = openReview;
  });
  useEffect(() => {
    if (!reviewKick) return;
    const timer = window.setTimeout(() => void openReviewRef.current(), 0);
    return () => window.clearTimeout(timer);
  }, [reviewKick]);

  useEffect(() => {
    if (!trayUndo) return;
    const timer = window.setTimeout(() => setTrayUndo((current) => (current === trayUndo ? null : current)), TRAY_UNDO_MS);
    return () => window.clearTimeout(timer);
  }, [trayUndo]);

  const removeOpen = removePrompt !== null;
  useEffect(() => {
    if (!activeTrayId && !removeOpen) return;
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      escapeRef.current();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [activeTrayId, removeOpen]);

  return (
    <DesignerShell wide>
      <div className="mt-4 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(440px,1fr)_minmax(380px,460px)] lg:items-start">
      <div className="sticky top-0 z-20 self-start bg-[#140e0a] lg:top-5">
      <section className="overflow-hidden rounded-2xl border border-[#eccd8c]/25 bg-[#211912] p-2">
        <div className="relative h-[200px] min-h-[190px] max-h-[210px] lg:h-auto lg:max-h-none lg:min-h-0">
        {blankLoading && !baseImage ? (
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-[#1c1612]" aria-busy="true" aria-label="Loading piece">
            <div className="absolute inset-0 animate-pulse bg-[linear-gradient(110deg,#1c1612_30%,#3a2e24_45%,#1c1612_60%)] bg-[length:200%_100%]" />
            <span className="relative h-8 w-8 animate-spin rounded-full border-2 border-[#eccd8c]/30 border-t-[#f2af48]" />
          </div>
        ) : null}
        {blankFailed ? (
          <button
            type="button"
            className="absolute bottom-2 left-2 z-20 rounded-lg border border-[#eccd8c]/40 bg-[#140e0a]/90 px-3 py-2 text-xs text-[#f6efe4]"
            onClick={() => setBlankRetry((value) => value + 1)}
          >
            Couldn&apos;t load the piece. Retry
          </button>
        ) : null}
        <EngravingStage
          key={selectionKey}
          ref={stageRef}
          blank={blank}
          itemPhoto={stagePhoto}
          baseImage={baseImage}
          layers={stageLayers}
          selectedId={selectedId}
          motifPreview={motifPreview}
          showGuides={guides}
          onSelect={setSelectedId}
          onLayout={(id, layout) => {
            if (!previewingFit) setLayers((current) => moveLayer(current, id, layout));
          }}
          onRemove={(id) => {
            if (!previewingFit) deleteLayer(id);
          }}
        />
        <div className="pointer-events-none absolute inset-x-1 top-0 z-10 flex items-start justify-between">
          {uploadActive ? (
            <div
              role="group"
              aria-label="Upload preview"
              data-motif-preview={motifPreview}
              className="pointer-events-auto mt-1.5 inline-flex h-8 items-center overflow-visible rounded-lg border border-[#eccd8c]/25 bg-[#140e0a]/85"
            >
              <button type="button" aria-pressed={motifPreview === "colour"} onClick={() => commitPreview("colour")} className="relative flex h-11 items-center lg:h-8">
                <span className={previewSegment(motifPreview === "colour")}>Colour</span>
              </button>
              <button type="button" aria-pressed={motifPreview === "engraved"} onClick={() => commitPreview("engraved")} className="relative flex h-11 items-center lg:h-8">
                <span className={previewSegment(motifPreview === "engraved")}>Engraved look</span>
              </button>
            </div>
          ) : (
            <span />
          )}
          <button type="button" onClick={() => setGuides((value) => !value)} className="pointer-events-auto flex h-11 items-center lg:mt-1.5 lg:h-8">
            <span className={`${chip(guides)} inline-flex items-center`}>{guides ? "Safe guides" : "Guides off"}</span>
          </button>
        </div>
        </div>
      </section>
      {uploadActive ? (
        <p className="mt-2 hidden items-center gap-2 text-xs leading-5 text-[#eccd8c] lg:flex">
          <span>{motifPreview === "colour" ? COLOUR_NOTE : ENGRAVED_NOTE}</span>
          <span className="shrink-0 rounded-full border border-[#eccd8c]/25 px-2 py-0.5">
            Safe {blank.safeWidthMm} x {blank.safeHeightMm} mm
          </span>
          <span className="shrink-0 rounded-full border border-[#eccd8c]/25 px-2 py-0.5">
            {Math.round(selectedLayer?.layout.widthMm ?? 0)} x {Math.round(selectedLayer?.layout.heightMm ?? 0)} mm
          </span>
        </p>
      ) : null}
      <p className="mt-2 hidden text-xs leading-5 text-[#eccd8c] lg:block">{framingLine(limits)}</p>
      <div className="mt-2 flex gap-2 overflow-x-auto [scrollbar-width:none] lg:flex-wrap [&::-webkit-scrollbar]:hidden" aria-label="Layers">
        {layers.map((layer) => {
          const badge = badgeFor(layer, layers, limits);
          const active = layer.id === selectedId;
          return (
            <div key={layer.id} className="relative w-[46%] shrink-0 lg:w-[calc(50%-4px)]">
              <button
                type="button"
                onClick={() => setSelectedId(layer.id)}
                className={`min-h-12 w-full rounded-2xl border-2 px-3 py-2 pr-8 text-left ${active ? "border-[#f2af48] bg-[#f2af48]/14" : "border-[#eccd8c]/20 bg-[#211912]"}`}
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="text-[11px] tracking-[0.14em] text-[#eccd8c] uppercase">{layerLabel(layers, layer.id)}</span>
                  {badge ? (
                    <span className={`rounded px-1.5 py-0.5 text-[10px] ${badge.extra ? "bg-[#f2af48] text-[#211912]" : "text-[#eccd8c]"}`}>{badge.label}</span>
                  ) : null}
                </span>
                <span className="mt-1 block truncate text-sm">{layerCardText(layer)}</span>
                {layer.type === "upload" && motifPreview === "colour" ? (
                  <span className="mt-1 block text-xs leading-4 text-[#eccd8c]">{COLOUR_SUBTITLE}</span>
                ) : null}
              </button>
              <button type="button" aria-label={`Remove ${layerLabel(layers, layer.id)}`} onClick={() => deleteLayer(layer.id)} className="absolute top-1 right-1 flex h-11 w-11 items-center justify-center text-sm text-[#eccd8c]">
                x
              </button>
            </div>
          );
        })}
        <button type="button" disabled={addCard("text", layers, limits).disabled} onClick={() => createLayer("text")} className="hidden min-h-12 w-[calc(50%-4px)] rounded-2xl border-2 border-dashed border-[#eccd8c]/40 px-3 py-2 text-left text-sm text-[#eccd8c] disabled:opacity-50 lg:block">
          {addCard("text", layers, limits).label}
          {addCard("text", layers, limits).reason ? <span className="mt-1 block text-xs">{addCard("text", layers, limits).reason}</span> : null}
        </button>
        <button type="button" disabled={addCard("motif", layers, limits).disabled} onClick={() => createLayer("motif")} className="hidden min-h-12 w-[calc(50%-4px)] rounded-2xl border-2 border-dashed border-[#eccd8c]/40 px-3 py-2 text-left text-sm text-[#eccd8c] disabled:opacity-50 lg:block">
          {addCard("motif", layers, limits).label}
          {addCard("motif", layers, limits).reason ? <span className="mt-1 block text-xs">{addCard("motif", layers, limits).reason}</span> : null}
        </button>
        <button type="button" onClick={() => setAddSheet(true)} className="min-h-12 w-[46%] shrink-0 rounded-2xl border-2 border-dashed border-[#eccd8c]/40 px-3 py-2 text-left text-sm text-[#eccd8c] lg:hidden">
          + Add
        </button>
      </div>
      </div>
      <div>

      <section className="mt-4" aria-label="Choose a piece">
        {legacyNotice ? (
          <div role="status" className="mb-3 rounded-xl border border-[#f2af48]/50 bg-[#f2af48]/10 px-3 py-2 text-sm text-[#eccd8c]">
            <p>{legacyNotice}</p>
            <button type="button" className="mt-1 inline-flex min-h-11 items-center underline" onClick={() => setLegacyNoticeOpen(false)}>
              Got it
            </button>
          </div>
        ) : null}
        <h2 className="text-[11px] font-medium tracking-[0.18em] text-[#eccd8c] uppercase">Choose a piece</h2>
        {dealsOn ? <p className="mt-1 text-xs leading-5 text-[#eccd8c]">{`${SINGLE_ITEMS_NOTE} ${DEAL_HINT}`}</p> : null}
        <div className="mt-2 grid grid-cols-2 gap-2">
          {visibleChoices.map((item) => {
            const active = item.key === choice.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => selectChoice(item.key)}
                className={`min-h-11 rounded-xl border px-3 py-2 text-left ${
                  active ? "border-[#f2af48] bg-[#f2af48]/10" : "border-[#eccd8c]/20 bg-[#211912]"
                }`}
              >
                <span className="flex items-center gap-2">
                  {visualForKey(item.kind === "byo" ? "byo" : item.orderSku ?? item.key) ? (
                    <img
                      src={visualForKey(item.kind === "byo" ? "byo" : item.orderSku ?? item.key)?.thumbnailUrl}
                      alt=""
                      className="h-14 w-14 shrink-0 rounded-lg object-cover"
                    />
                  ) : null}
                  <span>
                    <span className="block text-sm font-medium">{item.name}</span>
                    <span className="mt-0.5 block text-xs text-[#eccd8c]">
                      {item.detail} - {item.priceLabel}
                    </span>
                  </span>
                </span>
              </button>
            );
          })}
        </div>
        <p className="mt-2 text-xs text-[#eccd8c]">
          {choice.kind === "byo" ? "Your Own Item" : choice.orderSku ?? choice.name} | Face {blank.faceWidthMm} x{" "}
          {blank.faceHeightMm} mm | Safe area {blank.safeWidthMm} x {blank.safeHeightMm} mm
        </p>
        {choice.note ? <p className="mt-2 text-xs leading-5 text-[#eccd8c]">{choice.note}</p> : null}
      </section>

      {choice.kind === "byo" ? (
        <section className="mt-4 rounded-2xl border border-[#eccd8c]/25 bg-[#211912] p-3" aria-label="Your item">
          <p className="text-[11px] font-medium tracking-[0.18em] text-[#eccd8c] uppercase">Your item</p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <label className="text-sm font-medium" htmlFor="byo-photo">
              Upload item photo
              <input
                id="byoItemPhotoInput"
                type="file"
                accept="image/*"
                className="mt-2 block w-full text-xs text-[#eccd8c]"
                onChange={(event) => onItemPhoto(event.target.files?.[0])}
              />
            </label>
            <button
              type="button"
              className="min-h-11 rounded-xl border border-[#eccd8c]/30 px-3 text-sm"
              onClick={() => setItemPhoto(null)}
            >
              Clear photo
            </button>
          </div>
          <p className="mt-2 text-xs leading-5 text-[#eccd8c]">
            {itemPhoto
              ? "Your photo is on the preview. Guides and engraving sit on top."
              : "No photo yet - a placeholder blank is shown so you can lay out the design."}
          </p>
          <p className="mt-4 text-sm font-medium">Material / surface type</p>
          <div className="mt-2 grid grid-cols-2 gap-2">
            {BYO_MATERIALS.map((material) => (
              <button
                key={material.id}
                type="button"
                onClick={() => setByoMaterialId(material.id)}
                className={`min-h-11 rounded-xl border px-2 text-sm ${
                  byoMaterialId === material.id ? "border-[#f2af48] bg-[#f2af48]/15" : "border-[#eccd8c]/25"
                }`}
              >
                {material.label}
              </button>
            ))}
          </div>
          <label className="mt-4 block text-sm font-medium" htmlFor="byo-description">
            Item description
            <input
              id="byo-description"
              value={byoDescription}
              maxLength={160}
              onChange={(event) => setByoDescription(event.target.value)}
              placeholder="e.g. Stanley tumbler, heirloom timber box, leather wallet"
              className="mt-1.5 h-11 w-full rounded-xl border border-[#eccd8c]/25 bg-[#140e0a] px-3 outline-none focus:border-[#f2af48]"
            />
          </label>
          <p className="mt-4 text-sm font-medium">Approximate engravable area</p>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <label className="text-xs text-[#eccd8c]" htmlFor="byo-width">
              Width (mm)
              <input
                id="byo-width"
                type="number"
                min={15}
                max={400}
                value={byoWidth}
                onChange={(event) => setByoWidth(event.target.value)}
                onBlur={commitEngravable}
                className="mt-1 h-11 w-full rounded-xl border border-[#eccd8c]/25 bg-[#140e0a] px-3 text-base text-[#f6efe4] outline-none focus:border-[#f2af48]"
              />
            </label>
            <label className="text-xs text-[#eccd8c]" htmlFor="byo-height">
              Height (mm)
              <input
                id="byo-height"
                type="number"
                min={15}
                max={400}
                value={byoHeight}
                onChange={(event) => setByoHeight(event.target.value)}
                onBlur={commitEngravable}
                className="mt-1 h-11 w-full rounded-xl border border-[#eccd8c]/25 bg-[#140e0a] px-3 text-base text-[#f6efe4] outline-none focus:border-[#f2af48]"
              />
            </label>
          </div>
        </section>
      ) : null}

      <div className="mt-3 grid grid-cols-2 gap-2">
        {readout.map((item) => (
          <div
            key={item.name}
            className={`rounded-xl border px-3 py-2 text-xs ${
              item.active ? "border-[#f2af48]/60 bg-[#211912]" : "border-[#eccd8c]/15 bg-[#211912]/70"
            }`}
          >
            <p className="font-medium text-[#f2af48]">{item.name}</p>
            {item.box ? (
              <p className="mt-1 leading-5 text-[#eccd8c]">
                X {mm(item.box.cxMm - item.box.widthMm / 2)} mm
                <br />
                Y {mm(item.box.cyMm - item.box.heightMm / 2)} mm
                <br />
                W {mm(item.box.widthMm)} mm x H {mm(item.box.heightMm)} mm
                <br />
                Rotation {mm(item.box.rotationDeg)} deg
              </p>
            ) : (
              <p className="mt-1 text-[#eccd8c]">No motif selected</p>
            )}
          </div>
        ))}
      </div>

      {previewingFit ? (
        <div role="status" className="mt-3 rounded-xl border border-[#f2af48]/50 bg-[#f2af48]/10 px-3 py-2 text-sm text-[#eccd8c]">
          <p>{SWITCH_COPY.previewing}</p>
          <div className="mt-2 flex gap-2">
            <button type="button" className="h-10 flex-1 rounded-lg bg-[#f2af48] text-xs font-semibold text-[#211912]" onClick={applyFit}>
              {SWITCH_COPY.applyFit}
            </button>
            <button type="button" className="h-10 flex-1 rounded-lg border border-[#eccd8c]/40 text-xs font-semibold" onClick={() => setFitPreview(null)}>
              {SWITCH_COPY.cancel}
            </button>
          </div>
        </div>
      ) : status === "outside" && pieceSwitch?.toKey === choice.key ? (
        <div role="alert" className="mt-3 rounded-xl border border-[#f2af48]/50 bg-[#f2af48]/10 px-3 py-2 text-sm text-[#eccd8c]">
          <p>{SWITCH_COPY.warning}</p>
          {fitPreview?.base === layers && fitPreview.layers === null ? <p className="mt-1 text-[#f6efe4]">{SWITCH_COPY.cannotFit}</p> : null}
          <div className="mt-2 flex gap-2">
            <button type="button" className="h-10 flex-1 rounded-lg border border-[#f2af48] text-xs font-semibold text-[#f2af48]" onClick={previewFit}>
              {SWITCH_COPY.previewFit}
            </button>
            <button type="button" className="h-10 flex-1 rounded-lg border border-[#eccd8c]/40 text-xs font-semibold" onClick={undoPieceSwitch}>
              {SWITCH_COPY.undoSwitch}
            </button>
          </div>
        </div>
      ) : status === "outside" ? (
        <p role="alert" className="mt-3 rounded-xl border border-[#f2af48]/50 bg-[#f2af48]/10 px-3 py-2 text-sm text-[#eccd8c]">
          Outside the safe area. Move the design inside the dashed guide so the laser stays on the finished face.
        </p>
      ) : null}

      <p className="mt-5 text-xs leading-5 text-[#eccd8c] lg:hidden">{framingLine(limits)}</p>
      {selectedLayer ? (
        <h2 className="mt-3 text-sm font-semibold text-[#f2af48]">Editing {layerLabel(layers, selectedLayer.id)}</h2>
      ) : null}
      {layersOverlap(layers) ? (
        <p className="mt-2 text-xs text-[#eccd8c]">This overlaps another layer - both will be engraved.</p>
      ) : null}
      {selectedLayer?.type === "text" ? (
      <label className="mt-3 block text-sm font-medium" htmlFor="design-text">
        Engraving text
        <textarea
          id="design-text"
          value={selectedLayer.text}
          maxLength={160}
          rows={2}
          onChange={(event) => setLayers((current) => updateLayer(current, selectedLayer.id, { text: event.target.value }))}
          placeholder="Names, a date, or a short line"
          className="mt-1.5 w-full rounded-xl border border-[#eccd8c]/25 bg-[#211912] px-3 py-2 text-base outline-none focus:border-[#f2af48]"
        />
      </label>
      ) : null}

      {selectedLayer?.type === "text" ? <section className="mt-5" aria-label="Fonts">
        <h2 className="text-[11px] font-medium tracking-[0.18em] text-[#eccd8c] uppercase">Fonts</h2>
        <div className="mt-3 space-y-4">
          {FONT_GROUPS.map((group) => (
            <div key={group.id}>
              <p className="text-xs text-[#eccd8c]">{group.label}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {group.fonts.map((font) => (
                  <button
                    key={font.id}
                    type="button"
                    onClick={() => selectedLayer?.type === "text" && setLayers((current) => updateLayer(current, selectedLayer.id, { fontId: font.id }))}
                    style={{ fontFamily: CANVAS_FONT_FAMILY[font.id] }}
                    className={`min-h-11 rounded-xl border px-3 py-2 text-left text-base ${
                      fontId === font.id ? "border-[#f2af48] bg-[#f2af48]/15" : "border-[#eccd8c]/20 bg-[#211912]"
                    }`}
                  >
                    {font.label}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section> : null}

      {selectedLayer?.type === "motif" ? <section className="mt-5" aria-label="Motifs">
        <div className="flex items-center justify-between">
          <h2 className="text-[11px] font-medium tracking-[0.18em] text-[#eccd8c] uppercase">Motifs</h2>
        </div>
        <div className="mt-3 space-y-4">
          {MOTIF_CATEGORIES.map((category) => (
            <div key={category.id}>
              <p className="text-xs text-[#eccd8c]">{category.label}</p>
              <div className="mt-2 grid grid-cols-2 gap-2">
                {category.motifs.map((motif) => (
                  <button
                    key={motif.id}
                    type="button"
                    onClick={() => {
                      if (selectedLayer?.type !== "motif") return;
                      setLayers((current) => updateLayer(current, selectedLayer.id, { motifId: motif.id }));
                    }}
                    className={`flex items-center gap-2 rounded-xl border px-2 py-2 text-left text-sm ${
                      selectedLayer.motifId === motif.id ? "border-[#f2af48] bg-[#f2af48]/10" : "border-[#eccd8c]/20 bg-[#211912]"
                    }`}
                  >
                    <MotifThumb id={motif.id} letter={monogramLetter(layers.filter((layer) => layer.type === "text").map((layer) => layer.text).join(" "))} />
                    <span>{motif.label}</span>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section> : null}

      <section className="mt-5 rounded-2xl border border-[#eccd8c]/20 bg-[#211912] p-3" aria-label="Artwork">
        {uploadActive ? (
          <p className="mb-3 text-xs leading-5 text-[#eccd8c] lg:hidden">{motifPreview === "colour" ? COLOUR_NOTE : ENGRAVED_NOTE}</p>
        ) : null}
        <label className="text-sm font-medium" htmlFor="engravingImageInput">
          Upload a logo
          <input
            id="engravingImageInput"
            type="file"
            accept="image/*"
            className="mt-2 block w-full text-sm text-[#eccd8c]"
            onChange={(event) => void onUpload(event.target.files?.[0])}
          />
        </label>
        {selectedLayer?.type === "upload" ? (
          <div className="mt-3">
            <p className="text-xs text-[#eccd8c]">{ADJUST_LABEL}</p>
            <label className="mt-3 block text-sm" htmlFor="etch-threshold">
              Threshold: {selectedLayer.threshold}
              <input
                id="etch-threshold"
                type="range"
                min={1}
                max={254}
                value={selectedLayer.threshold}
                onChange={(event) => {
                  setLayers((current) => updateLayer(current, selectedLayer.id, { threshold: Number(event.target.value) }));
                  touchAdjust("threshold");
                }}
                className="mt-2 w-full accent-[#f2af48]"
              />
            </label>
            <label className="mt-3 block text-sm" htmlFor="etch-contrast">
              Contrast: {selectedLayer.contrast}
              <input
                id="etch-contrast"
                type="range"
                min={0}
                max={200}
                value={selectedLayer.contrast}
                onChange={(event) => {
                  setLayers((current) => updateLayer(current, selectedLayer.id, { contrast: Number(event.target.value) }));
                  touchAdjust("contrast");
                }}
                className="mt-2 w-full accent-[#f2af48]"
              />
            </label>
            <button
              type="button"
              aria-pressed={selectedLayer.invert}
              onClick={() => {
                setLayers((current) => updateLayer(current, selectedLayer.id, { invert: !selectedLayer.invert }));
                touchAdjust("invert");
              }}
              className={`mt-3 ${chip(selectedLayer.invert)}`}
            >
              Invert
            </button>
            <p className="mt-2 text-xs text-[#eccd8c]">Dark parts of the image become the etch.</p>
          </div>
        ) : (
          <p className="mt-2 text-xs text-[#eccd8c]">A custom logo is its own layer. It is not one of the included motifs.</p>
        )}
        {selectedLayer ? (
          <button type="button" className="mt-1 inline-flex min-h-11 items-center text-sm text-[#eccd8c] underline" onClick={() => deleteLayer(selectedLayer.id)}>
            Remove this layer
          </button>
        ) : null}
      </section>

      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        <label className="text-sm font-medium" htmlFor="design-name">
          Your name
          <input
            ref={nameRef}
            id="design-name"
            value={name}
            maxLength={120}
            aria-invalid={nameError ? true : undefined}
            aria-describedby={nameError ? "design-name-error" : undefined}
            onChange={(event) => {
              setName(event.target.value);
              if (event.target.value.trim()) setNameError(null);
            }}
            className={`mt-1.5 h-11 w-full rounded-xl border bg-[#211912] px-3 outline-none focus:border-[#f2af48] ${nameError ? "border-[#e7b0a0]" : "border-[#eccd8c]/25"}`}
          />
          {nameError ? (
            <span id="design-name-error" role="alert" className="mt-1 block text-sm font-normal text-[#e7b0a0]">
              {nameError}
            </span>
          ) : null}
        </label>
        <label className="text-sm font-medium" htmlFor="design-email">
          Email (for PayID details and your receipt)
          <input
            id="design-email"
            type="email"
            inputMode="email"
            autoComplete="email"
            value={email}
            maxLength={254}
            onChange={(event) => setEmail(event.target.value)}
            className="mt-1.5 h-11 w-full rounded-xl border border-[#eccd8c]/25 bg-[#211912] px-3 outline-none focus:border-[#f2af48]"
          />
        </label>
      </div>
      <p className="mt-1.5 text-xs leading-5 text-[#eccd8c]">
        Optional. Messenger or pickup-only customers can leave this blank.
      </p>
      <div className="mt-3 max-w-[11rem]">
          <p className="text-sm font-medium">Quantity</p>
          <div className="mt-1.5 flex items-center justify-between rounded-xl border border-[#eccd8c]/25 bg-[#211912] px-0.5">
            <button type="button" className="h-11 w-11 rounded-lg text-lg" aria-label="Decrease quantity" onClick={() => setQuantity((value) => Math.max(1, value - 1))}>
              -
            </button>
            <span className="font-semibold tabular-nums">{quantity}</span>
            <button type="button" className="h-11 w-11 rounded-lg text-lg" aria-label="Increase quantity" onClick={() => setQuantity((value) => Math.min(24, value + 1))}>
              +
            </button>
          </div>
      </div>
      {dealsOn ? (
        <p className="mt-1.5 text-xs leading-5 text-[#eccd8c]">
          {DEAL_HINT}
          {priceBreaks ? <span className="mt-0.5 block font-medium">{priceBreaks}</span> : null}
        </p>
      ) : null}

      <label className="mt-3 block text-sm font-medium" htmlFor="design-note">
        Note for the workshop
        <textarea
          id="design-note"
          value={note}
          maxLength={500}
          rows={2}
          onChange={(event) => setNote(event.target.value)}
          placeholder="Optional. Colour of ribbon, pickup day, or anything else."
          className="mt-1.5 w-full rounded-xl border border-[#eccd8c]/25 bg-[#211912] px-3 py-2 outline-none focus:border-[#f2af48]"
        />
      </label>

      {error ? (
        <p role="alert" className="mt-3 text-sm text-[#e7b0a0]">
          {error}
        </p>
      ) : null}

      <div
        className={`mt-4 rounded-2xl border p-3 ${
          giftWrap ? "border-[#f2af48] bg-[#f2af48]/10" : "border-[#eccd8c]/20 bg-[#211912]"
        }`}
      >
        <label className="flex min-h-12 cursor-pointer items-center gap-3">
          <input
            type="checkbox"
            className="peer sr-only"
            checked={giftWrap}
            onChange={(event) => setGiftWrap(event.target.checked)}
          />
          <span
            aria-hidden="true"
            className={`relative h-7 w-12 shrink-0 rounded-full transition ${giftWrap ? "bg-[#f2af48]" : "bg-[#2f2721]"}`}
          >
            <span
              className={`absolute top-0.5 left-0.5 h-6 w-6 rounded-full bg-[#140e0a] transition ${giftWrap ? "translate-x-5" : ""}`}
            />
          </span>
          <span>
            <span className="block text-sm font-semibold">Add gift-ready wrap - +{Number.isInteger(fees.giftWrapFeeAud) ? `$${fees.giftWrapFeeAud}` : `$${fees.giftWrapFeeAud.toFixed(2)}`} AUD</span>
            <span className="mt-0.5 block text-xs text-[#eccd8c]">Kraft box, tissue wrap and twine - ready to hand over</span>
          </span>
        </label>
        {giftWrap ? (
          <div className="mt-3 space-y-1 text-sm">
            <p className="flex justify-between">
              <span>Item</span>
              <span>{choice.unitCents == null ? choice.quoteLabel : `$${((choice.unitCents * quantity) / 100).toFixed(2)}`}</span>
            </p>
            <p className="flex justify-between">
              <span>Gift-ready wrap</span>
              <span>${fees.giftWrapFeeAud.toFixed(2)}</span>
            </p>
            <p className="flex justify-between font-semibold text-[#f2af48]">
              <span>Total</span>
              <span>{price}</span>
            </p>
          </div>
        ) : null}
      </div>

      <section className="mt-4 rounded-2xl border border-[#eccd8c]/20 bg-[#211912] p-3" aria-label="Order tray">
        <h2 className="text-[11px] font-medium tracking-[0.18em] text-[#eccd8c] uppercase">Order tray</h2>
        {tray.length === 0 ? <p className="mt-2 text-sm text-[#eccd8c]">No saved items yet.</p> : null}
        {dealsOn && tray.length > 0 ? <p className="mt-1 text-xs leading-5 text-[#eccd8c]">{TRAY_DEAL_NOTE}</p> : null}
        <ul className="mt-2 space-y-2">
          {tray.map((line) => (
            <li key={line.id} className={`rounded-xl px-2 py-1 ${line.id === activeTrayId ? "bg-[#f2af48]/10 ring-1 ring-[#f2af48]" : ""}`}>
              <div className="flex items-center justify-between gap-2 text-sm">
              <button
                type="button"
                onClick={() => showTrayLine(line)}
                aria-pressed={line.id === activeTrayId}
                className={`min-w-0 flex-1 text-left ${line.id === activeTrayId ? "text-[#f2af48]" : ""}`}
              >
                <span className="block truncate">{line.name}</span>
                <span className="block truncate text-xs text-[#eccd8c]">
                  {line.id === activeTrayId ? "Editing" : "Edit"} · {trayLineSummary(line.studioLayers, limits)}
                </span>
              </button>
              <span className="text-[#f2af48]">{line.total}</span>
              <button
                type="button"
                className="text-xs text-[#eccd8c]"
                onClick={() => requestRemove(line)}
              >
                Remove
              </button>
              </div>
              {line.id === activeTrayId ? (
                <button type="button" className="mt-2 h-10 w-full rounded-lg border border-[#f2af48] text-xs font-semibold text-[#f2af48]" onClick={() => requestEditExit("done", null)}>
                  Done editing / Start another item
                </button>
              ) : null}
            </li>
          ))}
        </ul>
        <div className="mt-4 space-y-1 text-sm" aria-label="Price breakdown">
          {quote.rows.map((row) => (
            <p key={row.label} className="flex justify-between gap-3">
              <span className={row.label === "Item total" ? "font-semibold text-[#f2af48]" : "text-[#eccd8c]"}>{row.label}</span>
              <span className={row.label === "Item total" ? "font-semibold text-[#f2af48]" : ""}>{row.value}</span>
            </p>
          ))}
        </div>
        {!canSubmit ? <p className="mt-2 text-xs text-[#eccd8c]">Add some text or a motif first</p> : null}
        <button
          type="button"
          disabled={!canSubmit}
          className="mt-3 h-11 w-full rounded-xl border border-[#f2af48] text-sm font-semibold text-[#f2af48] disabled:opacity-50"
          onClick={() => {
            if (!hasContent(layers)) {
              setError("Add some text or a motif first");
              return;
            }
            void (async () => {
              const preview = await stageRef.current?.exportPng();
              if (!preview) return;
              if (activeTrayId) {
                const activeId = activeTrayId;
                setTray((current) =>
                  current.map((line) =>
                    line.id === activeId
                      ? { ...line, name: choice.name, total: price, studioLayers: layers, line: payload(preview) }
                      : line,
                  ),
                );
                savedDraft.current = { lineId: activeId, signature: currentDraftSignature() };
                editBaseline.current = null;
                setActiveTrayId(null);
                return;
              }
              const id = `line_${traySerial.current + 1}`;
              traySerial.current += 1;
              if (choice.kind === "byo" && itemPhoto) trayPhotos.current.set(id, itemPhoto);
              const motifView = previewFor(previewMemory, { itemKey: choice.key, lineId: null });
              setTray((current) => [
                ...current,
                { id, name: choice.name, total: price, choiceKey: choice.key, motifView, studioLayers: layers, line: payload(preview) },
              ]);
              savedDraft.current = { lineId: id, signature: currentDraftSignature() };
              setActiveTrayId(null);
            })();
          }}
        >
          {activeTrayId ? `Update item - ${price}` : `Add to order - ${price}`}
        </button>
      </section>
      </div>
      </div>

      <div className="sticky bottom-0 z-30 -mx-4 mt-5 flex items-center gap-3 border-t border-[#eccd8c]/20 bg-[#140e0a]/95 px-4 py-2 backdrop-blur lg:block lg:py-3">
        <p className="min-w-0 flex-1 text-sm font-medium text-[#f2af48]">{price}</p>
        <button
          type="button"
          disabled={(tray.length === 0 && !canSubmit) || saving}
          onClick={() => void openReview()}
          className="h-12 shrink-0 rounded-xl bg-[#f2af48] px-5 text-base font-semibold text-[#211912] disabled:opacity-50 lg:mt-2 lg:w-full"
        >
          {saving ? "Preparing..." : "Review and Send"}
        </button>
      </div>

      {undo ? (
        <div className="fixed bottom-24 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-full border border-[#eccd8c]/30 bg-[#211912] px-4 py-2 text-sm">
          <span>{undo.label} removed - Undo</span>
          <button
            type="button"
            className="font-semibold text-[#f2af48]"
            onClick={() => {
              setLayers((current) => undoRemove(current, undo));
              setSelectedId(undo.layer.id);
              setUndo(null);
            }}
          >
            Undo
          </button>
        </div>
      ) : null}
      {trayUndo ? (
        <div role="status" className="fixed bottom-40 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-full border border-[#eccd8c]/30 bg-[#211912] px-4 py-2 text-sm">
          <span>{trayUndo.line.name} removed - Undo</span>
          <button type="button" className="font-semibold text-[#f2af48]" onClick={undoTrayRemove}>
            Undo
          </button>
        </div>
      ) : null}
      {removePrompt ? (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-4 sm:items-center">
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="remove-prompt-title"
            aria-describedby="remove-prompt-body"
            className="w-full max-w-sm rounded-3xl border border-[#eccd8c]/25 bg-[#241b14] p-4"
          >
            <h2 id="remove-prompt-title" className="font-display text-2xl">
              {REMOVE_ACTIVE_COPY.title}
            </h2>
            <p id="remove-prompt-body" className="mt-2 text-sm leading-6 text-[#eccd8c]">
              {REMOVE_ACTIVE_COPY.body}
            </p>
            <div className="mt-4 space-y-2">
              <button
                type="button"
                className="h-11 w-full rounded-xl border border-[#eccd8c]/40 text-sm font-semibold"
                onClick={() => removeLine(removePrompt)}
              >
                {REMOVE_ACTIVE_COPY.confirm}
              </button>
              <button
                type="button"
                autoFocus
                className="h-11 w-full rounded-xl border border-[#f2af48] text-sm font-semibold text-[#f2af48]"
                onClick={() => setRemovePrompt(null)}
              >
                {REMOVE_ACTIVE_COPY.cancel}
              </button>
            </div>
          </div>
        </div>
      ) : null}
      {exitPrompt ? (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-4 sm:items-center">
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="exit-prompt-title"
            aria-describedby="exit-prompt-body exit-prompt-discard"
            className="w-full max-w-sm rounded-3xl border border-[#eccd8c]/25 bg-[#241b14] p-4"
          >
            <h2 id="exit-prompt-title" className="font-display text-2xl">
              {editExitCopy(exitPrompt.options).title}
            </h2>
            <p id="exit-prompt-body" className="mt-2 text-sm leading-6 text-[#eccd8c]">
              {editExitCopy(exitPrompt.options).body}
            </p>
            <p id="exit-prompt-discard" className="mt-2 text-sm leading-6 text-[#f6efe4]">
              {editExitCopy(exitPrompt.options).discardNote}
            </p>
            <div className="mt-4 space-y-2">
              {exitPrompt.options.includes("save") ? (
                <button
                  type="button"
                  className="h-11 w-full rounded-xl border border-[#f2af48] bg-[#f2af48] text-sm font-semibold text-[#140e0a]"
                  onClick={() => void finishEditExit("save", exitPrompt.then)}
                >
                  Save changes
                </button>
              ) : null}
              <button
                type="button"
                aria-describedby="exit-prompt-discard"
                className="h-11 w-full rounded-xl border border-[#eccd8c]/40 text-sm font-semibold"
                onClick={() => {
                  const toReview = exitPrompt.review === true;
                  void finishEditExit("discard", exitPrompt.then).then(() => {
                    if (toReview) setReviewKick((value) => value + 1);
                  });
                }}
              >
                Discard changes
              </button>
              <button
                type="button"
                autoFocus
                className="h-11 w-full rounded-xl border border-[#f2af48] text-sm font-semibold text-[#f2af48]"
                onClick={() => setExitPrompt(null)}
              >
                Keep editing
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {addSheet ? (
        <div className="fixed inset-0 z-50 flex items-end bg-black/50 lg:hidden">
          <div className="w-full rounded-t-3xl bg-[#211912] p-4">
            <button type="button" className="h-12 w-full text-left" onClick={() => createLayer("text")}>{addCard("text", layers, limits).label}</button>
            <button type="button" className="h-12 w-full text-left" onClick={() => createLayer("motif")}>{addCard("motif", layers, limits).label}</button>
            {addCard("text", layers, limits).reason ? <p className="text-xs text-[#eccd8c]">{addCard("text", layers, limits).reason}</p> : null}
            {addCard("motif", layers, limits).reason ? <p className="text-xs text-[#eccd8c]">{addCard("motif", layers, limits).reason}</p> : null}
            <button type="button" className="mt-2 h-12 w-full rounded-xl border border-[#eccd8c]/30" onClick={() => setAddSheet(false)}>Cancel</button>
          </div>
        </div>
      ) : null}

      {reviewing && reviewLines?.length ? (
        <ReviewPanel
          lines={reviewLines}
          price={reviewTotal}
          artworkNote={reviewArtwork}
          dealNote={reviewDeal}
          giftWrapLabel={giftWrap ? `Yes - +${Number.isInteger(fees.giftWrapFeeAud) ? `$${fees.giftWrapFeeAud}` : `$${fees.giftWrapFeeAud.toFixed(2)}`} AUD` : "No"}
          block={messengerHandoffBlock({
            customerName: name.trim() || customerName || "there",
            itemLine: reviewLines.length > 1 ? `${reviewLines.length} engraved items` : reviewLines[0].name,
            quantity: reviewLines.reduce((sum, line) => sum + (typeof line.payload.quantity === "number" ? line.payload.quantity : 1), 0),
            unitCents: choice.unitCents,
            giftWrap,
            quoteLabel: choice.quoteLabel,
            priceLabel: reviewTotal,
            text: "",
            fontLabel: "",
            motifLabel: null,
            layerLines: reviewLines.flatMap((line) => {
              const source = line.id === activeTrayId || line.id === "draft" ? layers : (tray.find((item) => item.id === line.id)?.studioLayers ?? []);
              return [line.name, ...layerLines(source)];
            }),
            textLayout: null,
            motifLayout: null,
            safeArea: `${blank.safeWidthMm} x ${blank.safeHeightMm} mm`,
            faceSize: `${blank.faceWidthMm} x ${blank.faceHeightMm} mm`,
            safeAreaStatus: status,
            customerNote: note.trim() || null,
            byo:
              choice.kind === "byo"
                ? {
                    customerSupplied: true,
                    flag: choice.note ?? "",
                    description: byoDescription.trim(),
                    material: surface.id,
                    materialLabel: surface.label,
                    photoAttached: Boolean(itemPhoto),
                    engravableMm: { width: byoWidthMm, height: byoHeightMm },
                  }
                : null,
          })}
          saving={saving}
          onBack={() => setReviewing(false)}
          onSend={() => void proceed()}
        />
      ) : null}
    </DesignerShell>
  );
}

function ReviewPanel({
  lines,
  price,
  artworkNote,
  dealNote,
  giftWrapLabel,
  block,
  saving,
  onBack,
  onSend,
}: {
  lines: ReviewTrayLine[];
  price: string;
  artworkNote: string | null;
  dealNote: string | null;
  giftWrapLabel: string;
  block: string;
  saving: boolean;
  onBack: () => void;
  onSend: () => void;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-[#140e0a]/95 px-4 py-6">
      <div className="mx-auto w-full max-w-lg rounded-3xl border border-[#eccd8c]/25 bg-[#241b14] p-4">
        <p className="text-[11px] font-medium tracking-[0.18em] text-[#eccd8c] uppercase">Order summary</p>
        <h2 className="mt-1 font-display text-3xl">Ready for Messenger</h2>
        <p className="mt-2 text-sm leading-6 text-[#eccd8c]">These are the pieces that will be submitted.</p>
        <ul className="mt-4 space-y-4">
          {lines.map((line) => (
            <li key={line.id} className="rounded-xl border border-[#eccd8c]/20 p-3">
              <p className="font-semibold">{line.name}</p>
              <p className="text-xs text-[#eccd8c]">{line.summary}</p>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {line.previewPng ? <img src={line.previewPng} alt={`Proof of ${line.name}`} className="mt-2 w-full rounded-xl bg-[#140e0a]" /> : null}
              <p className="mt-2 font-semibold text-[#f2af48]">{line.total}</p>
            </li>
          ))}
        </ul>
        <p className="mt-4 text-sm">
          <span className="text-[#eccd8c]">Gift wrap: </span>
          {giftWrapLabel}
        </p>
        {artworkNote ? <p className="mt-1 text-sm text-[#eccd8c]">{artworkNote}</p> : null}
        {dealNote ? <p className="mt-1 text-sm text-[#eccd8c]">{dealNote}</p> : null}
        <p className="mt-1 font-semibold text-[#f2af48]">{price}</p>
        <label className="mt-4 block text-[11px] font-medium tracking-[0.16em] text-[#eccd8c] uppercase" htmlFor="messenger-block">
          Messenger message
          <textarea id="messenger-block" readOnly value={block} rows={8} className="mt-2 w-full rounded-xl border border-[#eccd8c]/20 bg-[#140e0a] p-3 text-sm normal-case tracking-normal text-[#f6efe4]" />
        </label>
        <button
          type="button"
          className="mt-3 h-12 w-full rounded-xl bg-[#f2af48] text-base font-bold text-[#140e0a]"
          onClick={() => {
            void navigator.clipboard.writeText(block).then(() => {
              setCopied(true);
              window.setTimeout(() => setCopied(false), 1500);
            });
          }}
        >
          {copied ? "Copied" : "Copy order details"}
        </button>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <button type="button" className="min-h-11 rounded-xl border border-[#eccd8c]/30 text-sm" onClick={onBack}>
            Back to designer
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={onSend}
            className="min-h-11 rounded-xl border border-[#f2af48] text-sm font-semibold text-[#f2af48] disabled:opacity-50"
          >
            {saving ? "Sending..." : "Submit to Order Tracker"}
          </button>
        </div>
      </div>
    </div>
  );
}

const ALLOWED_IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);

function imageUploadError(file: File | undefined): string | null {
  if (!file) return null;
  if (!ALLOWED_IMAGE_TYPES.has(file.type)) return "Upload a PNG, JPG, WebP, or GIF image.";
  if (file.size > 8 * 1024 * 1024) return "That image is too large. Use a file under 8 MB.";
  return null;
}

function uploadLayout(image: HTMLImageElement, blank: { faceWidthMm: number; faceHeightMm: number; safeWidthMm: number; safeHeightMm: number }, fallback: { cxMm: number; cyMm: number; widthMm: number; heightMm: number; rotationDeg: number }) {
  const aspect = Math.max(0.05, image.width / Math.max(1, image.height));
  const cap = Math.max(8, Math.min(blank.safeWidthMm, blank.safeHeightMm) * 0.6);
  let widthMm = cap;
  let heightMm = cap / aspect;
  if (heightMm > cap) {
    heightMm = cap;
    widthMm = cap * aspect;
  }
  widthMm = Math.min(widthMm, blank.safeWidthMm * 0.96);
  heightMm = widthMm / aspect;
  if (heightMm > blank.safeHeightMm * 0.96) {
    heightMm = blank.safeHeightMm * 0.96;
    widthMm = heightMm * aspect;
  }
  return {
    ...fallback,
    widthMm: Math.max(8, widthMm),
    heightMm: Math.max(8, heightMm),
  };
}

function layerCardText(layer: StudioLayer): string {
  if (layer.type === "text") return layer.text.trim() || "No text yet";
  if (layer.type === "motif") return motifById(layer.motifId)?.label ?? layer.motifId;
  return layer.name || "Uploaded artwork";
}

function savedArtwork(line: Record<string, unknown>): {
  motifId: string | null;
  threshold: number | null;
  artwork: string | null;
} {
  return {
    motifId: typeof line.motifId === "string" ? line.motifId : null,
    threshold: typeof line.etchThreshold === "number" ? line.etchThreshold : null,
    artwork: typeof line.engravingArtwork === "string" ? line.engravingArtwork : null,
  };
}

function byoFields(line: Record<string, unknown>): {
  engravableWidthMm?: number;
  engravableHeightMm?: number;
  material?: ByoMaterial;
} | null {
  const byo = line.byo;
  if (!byo || typeof byo !== "object") return null;
  const record = byo as Record<string, unknown>;
  const material = typeof record.material === "string" ? record.material : "";
  const known = byoMaterial(material as ByoMaterial);
  return {
    engravableWidthMm: typeof record.engravableWidthMm === "number" ? record.engravableWidthMm : undefined,
    engravableHeightMm: typeof record.engravableHeightMm === "number" ? record.engravableHeightMm : undefined,
    material: known ? known.id : undefined,
  };
}

function clampMm(value: string, fallback: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(400, Math.max(15, Math.round(parsed)));
}

function chip(active: boolean): string {
  return `h-8 rounded-lg border px-3 text-xs ${
    active ? "border-[#f2af48] bg-[#f2af48]/15 text-[#f2af48]" : "border-[#eccd8c]/25 text-[#eccd8c]"
  }`;
}

function previewSegment(active: boolean): string {
  return `flex h-8 items-center px-3 text-xs ${
    active ? "bg-[#f2af48] font-medium text-[#211912]" : "text-[#eccd8c]"
  }`;
}

function mm(value: number): string {
  return value.toFixed(1);
}

function maskFromImage(image: HTMLImageElement, adjust: EtchAdjustments): HTMLCanvasElement {
  const max = 640;
  const scale = Math.min(1, max / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  const frame = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const pixels = frame.data;
  for (let index = 0; index < pixels.length; index += 4) {
    const luma = 0.2126 * pixels[index] + 0.7152 * pixels[index + 1] + 0.0722 * pixels[index + 2];
    const ink = etchAlpha(luma, adjust);
    pixels[index] = 255;
    pixels[index + 1] = 255;
    pixels[index + 2] = 255;
    pixels[index + 3] = ink;
  }
  ctx.putImageData(frame, 0, 0);
  return canvas;
}

function MotifThumb({ id, letter }: { id: string; letter: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    canvas.width = 64;
    canvas.height = 64;
    ctx.clearRect(0, 0, 64, 64);
    ctx.translate(32, 32);
    ctx.fillStyle = "#eccd8c";
    ctx.strokeStyle = "#eccd8c";
    drawMotif(ctx, id, 56, 56, letter, "serif");
  }, [id, letter]);
  return <canvas ref={ref} width={64} height={64} className="h-10 w-10 shrink-0" aria-hidden="true" />;
}
