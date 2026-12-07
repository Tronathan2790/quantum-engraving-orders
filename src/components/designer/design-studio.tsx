"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { EngravingStage, type StageHandle } from "@/components/designer/engraving-stage";
import { DesignerShell } from "@/components/designer/designer-shell";
import { drawMotif } from "@/components/designer/draw-motif";
import { CANVAS_FONT_FAMILY } from "@/app/design/font-loader";
import { FONT_GROUPS, MOTIF_CATEGORIES, monogramLetter } from "@/lib/catalog";
import {
  initialLayers,
  placementStatus,
  type LayerBox,
} from "@/lib/design-geometry";
import {
  BYO_KEY,
  BYO_MATERIALS,
  byoBlank,
  byoMaterial,
  designerChoices,
  isKnownDesignItem,
  resolveChoice,
  type PublishFlags,
} from "@/lib/offers";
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
import { designTotalLabel, designTotals, messengerHandoffBlock, priceGuideLine } from "@/lib/pricing";
import { priceLine, unionArtworkAreaMm2, uploadFeeCents } from "@/lib/pricing-rules";
import { safeRect } from "@/lib/design-geometry";
import type { ByoMaterial, Order } from "@/lib/types";

type TrayLine = {
  id: string;
  name: string;
  total: string;
  choiceKey: string;
  motifView: MotifPreview;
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
  publish = { wine: false, tumbler: false, slate: false, pet: false },
  token,
  onOrdered,
}: {
  customerName: string;
  preselectedItemId: string | null;
  initialQuantity?: number;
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
  const startingKey =
    preselectedItemId && isKnownDesignItem(preselectedItemId) ? preselectedItemId : "QE-WG-1";
  const starting = resolveChoice(startingKey, byoCanvas);
  const seeded = initialLayers(starting.blank);
  const [choiceKey, setChoiceKey] = useState(starting.key);
  const [text, setText] = useState("");
  const [fontId, setFontId] = useState("great-vibes");
  const [motifId, setMotifId] = useState<string | null>("hearts");
  const [threshold, setThreshold] = useState(150);
  const [contrast, setContrast] = useState(100);
  const [invert, setInvert] = useState(false);
  const [itemViews, setItemViews] = useState<Record<string, MotifPreview>>({});
  const [customImage, setCustomImage] = useState<HTMLImageElement | null>(null);
  const [quantity, setQuantity] = useState(Math.min(24, Math.max(1, initialQuantity)));
  const [giftWrap, setGiftWrap] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [reviewPng, setReviewPng] = useState<string | null>(null);
  const [uploadFingerprint, setUploadFingerprint] = useState<string | null>(null);
  const [engravingArtwork, setEngravingArtwork] = useState<string | null>(null);
  const [blankFrame, setBlankFrame] = useState<{ key: string; image: HTMLImageElement | null } | null>(null);
  const [tray, setTray] = useState<TrayLine[]>([]);
  const [activeTrayId, setActiveTrayId] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [name, setName] = useState(customerName);
  const [email, setEmail] = useState("");
  const [guides, setGuides] = useState(true);
  const [textLayer, setTextLayer] = useState<LayerBox>(seeded.text);
  const [motifLayer, setMotifLayer] = useState<LayerBox>(seeded.motif);
  const [selected, setSelected] = useState<"text" | "motif">("text");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const stageRef = useRef<StageHandle>(null);
  const blankSession = useRef(createBlankImageSession<HTMLImageElement>());
  const trayPhotos = useRef(new Map<string, HTMLImageElement>());
  const seenBlankKey = useRef<string | null>(null);
  const traySerial = useRef(0);
  const photoRequest = useRef(0);
  const motifRequest = useRef(0);

  const choice = resolveChoice(choiceKey, byoCanvas);
  const blank = choice.blank;
  const choices = designerChoices(publish, byoCanvas);
  const visibleChoices = choices.some((item) => item.key === choice.key) ? choices : [choice, ...choices];
  const fontFamily = CANVAS_FONT_FAMILY[fontId] ?? "serif";
  const customMask = useMemo(() => {
    if (!customImage || typeof document === "undefined") return null;
    return maskFromImage(customImage, { threshold, contrast, invert });
  }, [customImage, threshold, contrast, invert]);
  const status = placementStatus(
    blank,
    text.trim() ? textLayer : null,
    motifId ? motifLayer : null,
  );
  const artworkArea = unionArtworkAreaMm2([text.trim() ? textLayer : null, motifId ? motifLayer : null]);
  const linePrice = priceLine({
    unitCents: choice.unitCents,
    sku: choice.orderSku,
    quantity,
    areaMm2: artworkArea,
    giftWrap,
  });
  const uploadCents = uploadFingerprint ? uploadFeeCents() : 0;
  const price = linePrice.quote
    ? giftWrap
      ? "Quote + $7 AUD"
      : choice.quoteLabel
    : `$${(((linePrice.lineCents ?? 0) + uploadCents) / 100).toFixed(2)} AUD`;
  const totals = designTotals(choice.unitCents, quantity, giftWrap);
  const canSubmit = Boolean(text.trim() || (motifId && (motifId !== "custom" || customMask)));
  const previewMemory: PreviewMemory = {
    items: itemViews,
    lines: Object.fromEntries(tray.map((line) => [line.id, line.motifView])),
  };
  const previewScope = { itemKey: choice.key, lineId: activeTrayId };
  const motifPreview = previewFor(previewMemory, previewScope);
  const uploadActive = showMotifToggle(motifId);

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
    const layers = initialLayers(next.blank);
    setChoiceKey(next.key);
    setTextLayer(layers.text);
    setMotifLayer(layers.motif);
  }

  function selectChoice(key: string) {
    setActiveTrayId(null);
    applyChoice(key);
  }

  function showTrayLine(line: TrayLine) {
    const saved = byoFields(line.line);
    let canvas = byoCanvas;
    if (line.choiceKey === BYO_KEY && saved) {
      const width = clampMm(String(saved.engravableWidthMm ?? byoWidth), byoWidthMm);
      const height = clampMm(String(saved.engravableHeightMm ?? byoHeight), byoHeightMm);
      const material = saved.material ?? byoMaterialId;
      setByoWidth(String(width));
      setByoHeight(String(height));
      if (saved.material) setByoMaterialId(saved.material);
      canvas = byoBlank(width, height, (byoMaterial(material) ?? BYO_MATERIALS[0]).etch);
    }
    setActiveTrayId(line.id);
    applyChoice(line.choiceKey, canvas);
    const artwork = savedArtwork(line.line);
    if (artwork.motifId) {
      setMotifId(artwork.motifId);
      setSelected("motif");
    }
    if (artwork.threshold != null) setThreshold(artwork.threshold);
    if (artwork.motifId === "custom" && artwork.artwork) {
      const requestId = motifRequest.current + 1;
      motifRequest.current = requestId;
      const image = new Image();
      const src = artwork.artwork;
      image.onload = () => {
        if (motifRequest.current !== requestId) return;
        setCustomImage(image);
        setEngravingArtwork(src);
      };
      image.src = src;
      return;
    }
    motifRequest.current += 1;
  }

  function commitEngravable() {
    const width = clampMm(byoWidth, 100);
    const height = clampMm(byoHeight, 80);
    setByoWidth(String(width));
    setByoHeight(String(height));
    if (choiceKey === BYO_KEY) {
      const layers = initialLayers(byoBlank(width, height, surface.etch));
      setTextLayer(layers.text);
      setMotifLayer(layers.motif);
    }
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
    const reader = new FileReader();
    reader.onload = () => {
      const image = new Image();
      image.onload = () => {
        setCustomImage(image);
        setMotifId("custom");
        setSelected("motif");
        commitPreview("colour");
        setUploadFingerprint(`${file.name}:${file.size}:${image.width}x${image.height}`);
        setEngravingArtwork(typeof reader.result === "string" ? reader.result : null);
        const aspect = Math.max(0.05, image.width / Math.max(1, image.height));
        const safe = safeRect(blank);
        const cap = Math.max(8, Math.min(safe.w, safe.h) * 0.6);
        let widthMm = cap;
        let heightMm = cap / aspect;
        if (heightMm > cap) {
          heightMm = cap;
          widthMm = cap * aspect;
        }
        widthMm = Math.min(widthMm, safe.w * 0.96);
        heightMm = widthMm / aspect;
        if (heightMm > safe.h * 0.96) {
          heightMm = safe.h * 0.96;
          widthMm = heightMm * aspect;
        }
        setMotifLayer({
          cxMm: safe.x + safe.w / 2,
          cyMm: safe.y + safe.h / 2,
          widthMm: Math.max(8, widthMm),
          heightMm: Math.max(8, heightMm),
          rotationDeg: 0,
        });
      };
      image.onerror = () => setError("That image could not be read.");
      image.src = String(reader.result ?? "");
    };
    reader.onerror = () => setError("That image could not be read.");
    reader.readAsDataURL(file);
  }

  function payload(previewPng: string) {
    return {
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
      text,
      fontId,
      motifId,
      etchThreshold: motifId === "custom" ? threshold : null,
      layout: {
        text: text.trim() ? textLayer : null,
        motif: motifId ? motifLayer : null,
      },
      customerNote: note.trim() || null,
      quantity,
      previewPng,
      uploadFingerprint,
      engravingArtwork: motifId === "custom" ? engravingArtwork : null,
    };
  }

  async function openReview() {
    if (!canSubmit || saving) return;
    if (!(name.trim() || customerName.trim())) {
      setError("Enter your name so we can label the order.");
      return;
    }
    if (choice.kind === "byo" && !byoDescription.trim()) {
      setError("Describe the item you are bringing in.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const previewPng = await stageRef.current?.exportPng();
      if (!previewPng) throw new Error("Preview failed");
      setReviewPng(previewPng);
      setReviewing(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Preview failed");
    } finally {
      setSaving(false);
    }
  }

  async function proceed() {
    if (!canSubmit || saving || !reviewPng) return;
    setSaving(true);
    setError(null);
    try {
      const previewPng = reviewPng;
      const response = await fetch(token ? `/api/design/${token}/submit` : "/api/design/submit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ...payload(previewPng),
          ...(tray.length ? { items: tray.map((line) => line.line) } : {}),
        }),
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
      if (!response.ok || !body?.order) {
        throw new Error(body?.fields?.customerEmail?.[0] ?? body?.error ?? "The order did not go through. Try again.");
      }
      onOrdered(body.order);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The order did not go through. Try again.");
    } finally {
      setSaving(false);
    }
  }

  const readout = useMemo(
    () => [
      { name: "Text", box: textLayer, active: selected === "text" },
      { name: "Motif", box: motifId ? motifLayer : null, active: selected === "motif" },
    ],
    [textLayer, motifLayer, motifId, selected],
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
    const session = blankSession.current;
    const token = session.begin(selectionKey);
    const commit = (image: HTMLImageElement | null) => {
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
    let active = true;
    void session.load(token, selectionKey, visual.previewImageUrl, loadHtmlImage).then((result) => {
      if (!active || !result.applied || !result.image) return;
      commit(result.image.image);
    });
    return () => {
      active = false;
    };
  }, [selectionKey, catalogKey, stagePhoto]);

  return (
    <DesignerShell wide>
      <div className="mt-4 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(440px,1fr)_minmax(380px,460px)] lg:items-start">
      <div className="sticky top-0 z-20 self-start bg-[#140e0a] lg:top-5">
      <section className="overflow-hidden rounded-2xl border border-[#eccd8c]/25 bg-[#211912] p-2">
        <div className="relative h-[200px] min-h-[190px] max-h-[210px] lg:h-auto lg:max-h-none lg:min-h-0">
        <EngravingStage
          key={selectionKey}
          ref={stageRef}
          blank={blank}
          itemPhoto={stagePhoto}
          baseImage={baseImage}
          text={text}
          fontFamily={fontFamily}
          motifId={motifId}
          customMask={customMask}
          customImage={customImage}
          motifPreview={motifPreview}
          showGuides={guides}
          textLayer={textLayer}
          motifLayer={motifLayer}
          selected={selected}
          onSelect={setSelected}
          onTextLayer={setTextLayer}
          onMotifLayer={setMotifLayer}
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
          <button type="button" onClick={() => setGuides((value) => !value)} className={`${chip(guides)} pointer-events-auto mt-1.5`}>
            {guides ? "Safe guides" : "Guides off"}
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
            {Math.round(motifLayer.widthMm)} x {Math.round(motifLayer.heightMm)} mm
          </span>
        </p>
      ) : null}
      <div className="mt-3 grid grid-cols-2 gap-2">
        <button type="button" onClick={() => setSelected("text")} className={`min-h-12 rounded-2xl border-2 px-3 py-2 text-left ${selected === "text" ? "border-[#f2af48] bg-[#f2af48]/14" : "border-[#eccd8c]/20 bg-[#211912]"}`}>
          <span className="block text-[11px] tracking-[0.14em] text-[#eccd8c] uppercase">Text</span>
          <span className="mt-1 block truncate text-sm">{text.trim() || "No text yet"}</span>
        </button>
        <button type="button" onClick={() => setSelected("motif")} className={`min-h-12 rounded-2xl border-2 px-3 py-2 text-left ${selected === "motif" ? "border-[#f2af48] bg-[#f2af48]/14" : "border-[#eccd8c]/20 bg-[#211912]"}`}>
          <span className="flex items-center justify-between gap-2">
            <span className="text-[11px] tracking-[0.14em] text-[#eccd8c] uppercase">Motif</span>
            {motifId ? (
              <span className="rounded border border-[#eccd8c]/30 px-1.5 py-0.5 text-[10px] tracking-wide text-[#eccd8c]">{VISIBLE_BADGE}</span>
            ) : null}
          </span>
          <span className="mt-1 block truncate text-sm">{motifId === "custom" ? uploadFingerprint?.split(":")[0] || "Uploaded artwork" : motifId || "None"}</span>
          {uploadActive && motifPreview === "colour" ? (
            <span className="mt-1 block text-xs leading-4 text-[#eccd8c]">{COLOUR_SUBTITLE}</span>
          ) : null}
          {uploadActive && motifPreview === "engraved" ? (
            <span className="mt-1 block text-xs leading-4 text-[#eccd8c] lg:hidden">{ENGRAVED_SUBTITLE}</span>
          ) : null}
        </button>
      </div>
      <p className="mt-2 text-xs text-[#eccd8c]">{price}</p>
      </div>
      <div>

      <section className="mt-4" aria-label="Choose a piece">
        <h2 className="text-[11px] font-medium tracking-[0.18em] text-[#eccd8c] uppercase">Choose a piece</h2>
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

      {status === "outside" ? (
        <p role="alert" className="mt-3 rounded-xl border border-[#f2af48]/50 bg-[#f2af48]/10 px-3 py-2 text-sm text-[#eccd8c]">
          Outside the safe area. Move the design inside the dashed guide so the laser stays on the finished face.
        </p>
      ) : null}

      <label className="mt-5 block text-sm font-medium" htmlFor="design-text">
        Engraving text
        <textarea
          id="design-text"
          value={text}
          maxLength={160}
          rows={2}
          onChange={(event) => {
            setText(event.target.value);
            setSelected("text");
          }}
          placeholder="Names, a date, or a short line"
          className="mt-1.5 w-full rounded-xl border border-[#eccd8c]/25 bg-[#211912] px-3 py-2 text-base outline-none focus:border-[#f2af48]"
        />
      </label>

      <section className="mt-5" aria-label="Fonts">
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
                    onClick={() => setFontId(font.id)}
                    style={{ fontFamily: CANVAS_FONT_FAMILY[font.id] }}
                    className={`rounded-xl border px-3 py-2 text-left text-base ${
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
      </section>

      <section className="mt-5" aria-label="Motifs">
        <div className="flex items-center justify-between">
          <h2 className="text-[11px] font-medium tracking-[0.18em] text-[#eccd8c] uppercase">Motifs</h2>
          <button type="button" className={chip(motifId == null)} onClick={() => setMotifId(null)}>
            None
          </button>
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
                      setMotifId(motif.id);
                      setSelected("motif");
                      setUploadFingerprint(null);
                      setEngravingArtwork(null);
                    }}
                    className={`flex items-center gap-2 rounded-xl border px-2 py-2 text-left text-sm ${
                      motifId === motif.id ? "border-[#f2af48] bg-[#f2af48]/10" : "border-[#eccd8c]/20 bg-[#211912]"
                    }`}
                  >
                    <MotifThumb id={motif.id} letter={monogramLetter(text)} />
                    <span>{motif.label}</span>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>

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
        {motifId === "custom" ? (
          <div className="mt-3">
            <p className="text-xs text-[#eccd8c]">{ADJUST_LABEL}</p>
            <label className="mt-3 block text-sm" htmlFor="etch-threshold">
              Threshold: {threshold}
              <input
                id="etch-threshold"
                type="range"
                min={1}
                max={254}
                value={threshold}
                onChange={(event) => {
                  setThreshold(Number(event.target.value));
                  touchAdjust("threshold");
                }}
                className="mt-2 w-full accent-[#f2af48]"
              />
            </label>
            <label className="mt-3 block text-sm" htmlFor="etch-contrast">
              Contrast: {contrast}
              <input
                id="etch-contrast"
                type="range"
                min={0}
                max={200}
                value={contrast}
                onChange={(event) => {
                  setContrast(Number(event.target.value));
                  touchAdjust("contrast");
                }}
                className="mt-2 w-full accent-[#f2af48]"
              />
            </label>
            <button
              type="button"
              aria-pressed={invert}
              onClick={() => {
                setInvert((value) => !value);
                touchAdjust("invert");
              }}
              className={`mt-3 ${chip(invert)}`}
            >
              Invert
            </button>
            <p className="mt-2 text-xs text-[#eccd8c]">Dark parts of the image become the etch.</p>
          </div>
        ) : (
          <p className="mt-2 text-xs text-[#eccd8c]">A custom logo is converted to a monochrome laser etch.</p>
        )}
      </section>

      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        <label className="text-sm font-medium" htmlFor="design-name">
          Your name
          <input
            id="design-name"
            value={name}
            maxLength={120}
            onChange={(event) => setName(event.target.value)}
            className="mt-1.5 h-11 w-full rounded-xl border border-[#eccd8c]/25 bg-[#211912] px-3 outline-none focus:border-[#f2af48]"
          />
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
          <div className="mt-1.5 flex h-11 items-center justify-between rounded-xl border border-[#eccd8c]/25 bg-[#211912] px-2">
            <button type="button" className="h-8 w-8 rounded-lg text-lg" aria-label="Decrease quantity" onClick={() => setQuantity((value) => Math.max(1, value - 1))}>
              -
            </button>
            <span className="font-semibold tabular-nums">{quantity}</span>
            <button type="button" className="h-8 w-8 rounded-lg text-lg" aria-label="Increase quantity" onClick={() => setQuantity((value) => Math.min(24, value + 1))}>
              +
            </button>
          </div>
      </div>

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
            <span className="block text-sm font-semibold">Add gift-ready wrap - +$7 AUD</span>
            <span className="mt-0.5 block text-xs text-[#eccd8c]">Kraft box, tissue wrap and twine - ready to hand over</span>
          </span>
        </label>
        {giftWrap ? (
          <div className="mt-3 space-y-1 text-sm">
            <p className="flex justify-between">
              <span>Item</span>
              <span>{totals.itemTotalCents == null ? choice.quoteLabel : `$${(totals.itemTotalCents / 100).toFixed(2)}`}</span>
            </p>
            <p className="flex justify-between">
              <span>Gift-ready wrap</span>
              <span>$7.00</span>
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
        <ul className="mt-2 space-y-2">
          {tray.map((line) => (
            <li key={line.id} className="flex items-center justify-between gap-2 text-sm">
              <button
                type="button"
                onClick={() => showTrayLine(line)}
                aria-pressed={line.id === activeTrayId}
                className={`min-w-0 flex-1 truncate text-left ${line.id === activeTrayId ? "text-[#f2af48]" : ""}`}
              >
                {line.name}
              </button>
              <span className="text-[#f2af48]">{line.total}</span>
              <button
                type="button"
                className="text-xs text-[#eccd8c]"
                onClick={() => {
                  trayPhotos.current.delete(line.id);
                  setActiveTrayId((current) => (current === line.id ? null : current));
                  setTray((current) => current.filter((item) => item.id !== line.id));
                }}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
        <button
          type="button"
          className="mt-3 h-11 w-full rounded-xl border border-[#f2af48] text-sm font-semibold text-[#f2af48]"
          onClick={() => {
            void (async () => {
              const preview = await stageRef.current?.exportPng();
              if (!preview) return;
              const id = `line_${traySerial.current + 1}`;
              traySerial.current += 1;
              if (choice.kind === "byo" && itemPhoto) trayPhotos.current.set(id, itemPhoto);
              const motifView = previewFor(previewMemory, { itemKey: choice.key, lineId: activeTrayId });
              setTray((current) => [
                ...current,
                { id, name: choice.name, total: price, choiceKey: choice.key, motifView, line: payload(preview) },
              ]);
            })();
          }}
        >
          Add to order - {price}
        </button>
      </section>
      </div>
      </div>

      <div className="sticky bottom-0 -mx-4 mt-5 border-t border-[#eccd8c]/20 bg-[#140e0a]/95 px-4 py-3 backdrop-blur">
        <p className="text-sm font-medium text-[#f2af48]">{price}</p>
        <button
          type="button"
          disabled={!canSubmit || saving}
          onClick={() => void openReview()}
          className="mt-2 h-12 w-full rounded-xl bg-[#f2af48] text-base font-semibold text-[#211912] disabled:opacity-50"
        >
          {saving ? "Preparing..." : "Review and Send"}
        </button>
      </div>

      {reviewing && reviewPng ? (
        <ReviewPanel
          png={reviewPng}
          price={price}
          giftWrap={giftWrap}
          guide={priceGuideLine(choice.unitCents, quantity, giftWrap, choice.quoteLabel)}
          block={messengerHandoffBlock({
            customerName: name.trim() || customerName || "there",
            itemLine:
              choice.kind === "byo"
                ? `Your Own Item - ${choice.note ?? "Customer-supplied item (BYO) - Quote & drop-off in Mildura"}`
                : `${choice.name}${choice.orderSku ? ` (${choice.orderSku})` : ""}`,
            quantity,
            unitCents: choice.unitCents,
            giftWrap,
            quoteLabel: choice.quoteLabel,
            text,
            fontLabel: fontId,
            motifLabel: motifId,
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
  png,
  price,
  giftWrap,
  guide,
  block,
  saving,
  onBack,
  onSend,
}: {
  png: string;
  price: string;
  giftWrap: boolean;
  guide: string;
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
        <p className="mt-2 text-sm leading-6 text-[#eccd8c]">Check the preview and layout, then send the order.</p>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={png} alt="Engraving preview" className="mt-4 w-full rounded-xl bg-[#140e0a]" />
        <p className="mt-4 text-sm">
          <span className="text-[#eccd8c]">Gift wrap: </span>
          {giftWrap ? "Yes - +$7 AUD" : "No"}
        </p>
        <p className="mt-1 text-sm">
          <span className="text-[#eccd8c]">Price guide: </span>
          {guide}
        </p>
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
