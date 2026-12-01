"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { EngravingStage, type StageHandle } from "@/components/designer/engraving-stage";
import { DesignerShell } from "@/components/designer/designer-shell";
import { drawMotif } from "@/components/designer/draw-motif";
import { CANVAS_FONT_FAMILY } from "@/app/design/font-loader";
import {
  BLANKS,
  FONT_GROUPS,
  MOTIF_CATEGORIES,
  blankBySku,
  monogramLetter,
  type Blank,
} from "@/lib/catalog";
import {
  initialLayers,
  livePriceLabel,
  placementStatus,
  type LayerBox,
} from "@/lib/design-geometry";
import type { Order } from "@/lib/types";

export function DesignStudio({
  customerName,
  preselectedItemId,
  token,
  onOrdered,
}: {
  customerName: string;
  preselectedItemId: string | null;
  token: string;
  onOrdered: (order: Order) => void;
}) {
  const starting = blankBySku(preselectedItemId ?? "") ?? BLANKS[0];
  const seeded = initialLayers(starting);
  const [sku, setSku] = useState(starting.sku);
  const [text, setText] = useState("");
  const [fontId, setFontId] = useState("great-vibes");
  const [motifId, setMotifId] = useState<string | null>("hearts");
  const [threshold, setThreshold] = useState(150);
  const [customImage, setCustomImage] = useState<HTMLImageElement | null>(null);
  const [quantity, setQuantity] = useState(1);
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

  const blank = blankBySku(sku) ?? BLANKS[0];
  const fontFamily = CANVAS_FONT_FAMILY[fontId] ?? "serif";
  const customMask = useMemo(() => {
    if (!customImage || typeof document === "undefined") return null;
    return maskFromImage(customImage, threshold);
  }, [customImage, threshold]);
  const status = placementStatus(
    blank,
    text.trim() ? textLayer : null,
    motifId ? motifLayer : null,
  );
  const price = livePriceLabel(blank.priceCents, quantity);
  const canSubmit = Boolean(text.trim() || (motifId && (motifId !== "custom" || customMask)));

  function chooseBlank(next: Blank) {
    const layers = initialLayers(next);
    setSku(next.sku);
    setTextLayer(layers.text);
    setMotifLayer(layers.motif);
  }

  async function onUpload(file: File | undefined) {
    setError(null);
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setError("Upload a PNG, JPG, or other image file.");
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setError("That image is too large. Use a file under 8 MB.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const image = new Image();
      image.onload = () => {
        setCustomImage(image);
        setMotifId("custom");
        setSelected("motif");
      };
      image.onerror = () => setError("That image could not be read.");
      image.src = String(reader.result ?? "");
    };
    reader.onerror = () => setError("That image could not be read.");
    reader.readAsDataURL(file);
  }

  async function proceed() {
    if (!canSubmit || saving) return;
    setSaving(true);
    setError(null);
    try {
      const previewPng = await stageRef.current?.exportPng();
      if (!previewPng) throw new Error("Preview failed");
      const response = await fetch(`/api/design/${token}/submit`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          customerName: name.trim() || customerName,
          customerEmail: email.trim() ? email.trim() : null,
          itemSku: blank.sku,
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

  return (
    <DesignerShell>
      <p className="mt-4 text-sm leading-6 text-[#eccd8c]">
        Hello {name.trim() || "there"}. Drag, resize, and rotate the text and motif on the piece.
      </p>

      <section className="mt-4" aria-label="Choose a piece">
        <h2 className="text-[11px] font-medium tracking-[0.18em] text-[#eccd8c] uppercase">Choose a piece</h2>
        <div className="mt-2 flex gap-2 overflow-x-auto pb-1">
          {BLANKS.map((item) => {
            const active = item.sku === blank.sku;
            const priceLabel = item.priceCents == null ? "Quote" : `$${item.priceCents / 100}`;
            return (
              <button
                key={item.sku}
                type="button"
                onClick={() => chooseBlank(item)}
                className={`min-w-[9.5rem] rounded-xl border px-3 py-2 text-left ${
                  active ? "border-[#f2af48] bg-[#f2af48]/10" : "border-[#eccd8c]/20 bg-[#211912]"
                }`}
              >
                <span className="block text-sm font-medium">{item.name}</span>
                <span className="mt-0.5 block text-xs text-[#eccd8c]">
                  {item.detail} - {priceLabel}
                </span>
              </button>
            );
          })}
        </div>
        <p className="mt-2 text-xs text-[#eccd8c]">
          {blank.sku} | Face {blank.faceWidthMm} x {blank.faceHeightMm} mm | Safe area {blank.safeWidthMm} x{" "}
          {blank.safeHeightMm} mm
        </p>
      </section>

      <section className="mt-4 overflow-hidden rounded-2xl border border-[#eccd8c]/25 bg-[#211912] p-2">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 px-1">
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setSelected("text")}
              className={chip(selected === "text")}
            >
              Text
            </button>
            <button
              type="button"
              onClick={() => motifId && setSelected("motif")}
              className={chip(selected === "motif")}
              disabled={!motifId}
            >
              Motif
            </button>
          </div>
          <button type="button" onClick={() => setGuides((value) => !value)} className={chip(guides)}>
            {guides ? "Guides on" : "Guides off"}
          </button>
        </div>
        <EngravingStage
          ref={stageRef}
          blank={blank}
          text={text}
          fontFamily={fontFamily}
          motifId={motifId}
          customMask={customMask}
          showGuides={guides}
          textLayer={textLayer}
          motifLayer={motifLayer}
          selected={selected}
          onSelect={setSelected}
          onTextLayer={setTextLayer}
          onMotifLayer={setMotifLayer}
        />
      </section>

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

      <section className="mt-5 rounded-2xl border border-[#eccd8c]/20 bg-[#211912] p-3">
        <label className="text-sm font-medium" htmlFor="design-upload">
          Upload a logo
          <input
            id="design-upload"
            type="file"
            accept="image/*"
            className="mt-2 block w-full text-sm text-[#eccd8c]"
            onChange={(event) => void onUpload(event.target.files?.[0])}
          />
        </label>
        {motifId === "custom" ? (
          <label className="mt-3 block text-sm" htmlFor="etch-threshold">
            Etch threshold: {threshold}
            <input
              id="etch-threshold"
              type="range"
              min={1}
              max={254}
              value={threshold}
              onChange={(event) => setThreshold(Number(event.target.value))}
              className="mt-2 w-full accent-[#f2af48]"
            />
            <span className="mt-1 block text-xs text-[#eccd8c]">Dark parts of the image become the etch.</span>
          </label>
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
            <button type="button" className="h-8 w-8 rounded-lg text-lg" aria-label="Increase quantity" onClick={() => setQuantity((value) => Math.min(99, value + 1))}>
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

      <div className="sticky bottom-0 -mx-4 mt-5 border-t border-[#eccd8c]/20 bg-[#140e0a]/95 px-4 py-3 backdrop-blur">
        <p className="text-sm font-medium text-[#f2af48]">{price}</p>
        <button
          type="button"
          disabled={!canSubmit || saving}
          onClick={() => void proceed()}
          className="mt-2 h-12 w-full rounded-xl bg-[#f2af48] text-base font-semibold text-[#211912] disabled:opacity-50"
        >
          {saving ? "Sending..." : "Proceed with Order"}
        </button>
      </div>
    </DesignerShell>
  );
}

function chip(active: boolean): string {
  return `h-8 rounded-lg border px-3 text-xs ${
    active ? "border-[#f2af48] bg-[#f2af48]/15 text-[#f2af48]" : "border-[#eccd8c]/25 text-[#eccd8c]"
  }`;
}

function mm(value: number): string {
  return value.toFixed(1);
}

function maskFromImage(image: HTMLImageElement, threshold: number): HTMLCanvasElement {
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
    const ink = luma < threshold ? 255 : 0;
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
