"use client";

import { useEffect } from "react";

import { normalizeDesignSpecs } from "@/lib/design-layers";
import { BYO_FLAG } from "@/lib/pricing";
import type { Order } from "@/lib/types";

export function JobSlip({
  order,
  autoprint,
  lineNumber = 1,
}: {
  order: Order;
  autoprint: boolean;
  lineNumber?: number;
}) {
  const specs = order.designSpecs;
  const byo = specs?.byo ?? null;
  const paid = order.payIdStatus === "paid";

  useEffect(() => {
    if (!autoprint) return;
    const timer = window.setTimeout(() => window.print(), 300);
    return () => window.clearTimeout(timer);
  }, [autoprint]);

  return (
    <article className="job-slip mx-auto max-w-[148mm] bg-white px-4 py-6 text-[#111]">
      <style>{`
        .job-slip { color: #111; background: #fff; font-family: Arial, sans-serif; }
        @media print {
          @page { size: A5 portrait; margin: 8mm; }
          body { background: #fff !important; color: #111 !important; }
          .no-print { display: none !important; }
        }
      `}</style>
      <p className="text-xs tracking-[0.14em] uppercase">Quantum Engraving - Mildura workshop</p>
      <h1 className="mt-1 text-2xl">Workshop Job Slip</h1>
      <p className="mt-1 text-sm">Line {lineNumber}</p>
      <div className="mt-4 flex items-start justify-between gap-4">
        <p className="font-mono text-3xl tabular-nums">{order.orderNumber}</p>
        <p className="border-2 border-black px-2 py-1 text-sm font-bold">{paid ? "PAID" : "UNPAID"}</p>
      </div>
      <dl className="mt-4 space-y-1 text-sm">
        <Row label="Customer" value={order.customerName} />
        <Row label="Phone / Channel" value={channelLine(order)} />
        <Row label="Item and SKU" value={`${order.itemName}${order.itemSku ? ` - ${order.itemSku}` : ""}`} />
        <Row label="Qty" value={String(order.quantity)} />
      </dl>
      <p className={`mt-4 border-2 border-black px-3 py-2 text-sm font-bold ${order.giftWrap ? "" : ""}`}>
        {order.giftWrap ? "GIFT WRAP - YES" : "GIFT WRAP - NO"}
      </p>
      {byo ? (
        <div className="mt-4 text-sm">
          <p className="font-bold">{BYO_FLAG}</p>
          <p className="mt-1">Description: {byo.description}</p>
          <p>Material: {byo.materialLabel}</p>
          <p>
            Approximate engravable area: {byo.engravableMm.width} x {byo.engravableMm.height} mm
          </p>
          <p>Item photo: {byo.photoAttached ? "attached" : "not attached"}</p>
        </div>
      ) : null}
      {specs ? (
        <div className="mt-4 text-sm">
          <LayerList specs={normalizeDesignSpecs(specs)} />
          <p>
            Safe-area check: {specs.safeAreaStatus === "outside" ? "OUTSIDE SAFE AREA" : "inside bounds"}
          </p>
        </div>
      ) : (
        <p className="mt-4 text-sm">No millimetre layout on this legacy text-only job.</p>
      )}
      {order.engravingText && !specs ? <p className="mt-2 text-sm">Notes: {order.engravingText}</p> : null}
      {order.notes ? <p className="mt-2 text-sm">Customer note: {order.notes}</p> : null}
      {order.designPreviewPng ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={order.designPreviewPng}
          alt=""
          className="mt-4 w-[32mm] border border-black object-contain grayscale"
        />
      ) : null}
      <p className="mt-6 text-sm">
        [ ] Blank prepped &nbsp; [ ] Engraved &nbsp; [ ] Inspected &nbsp; [ ] Wrapped &nbsp; [ ] Ready for pickup
      </p>
      <button type="button" className="no-print mt-6 h-10 rounded border border-black px-3 text-sm" onClick={() => window.print()}>
        Print job slip
      </button>
    </article>
  );
}

function LayerList({ specs }: { specs: ReturnType<typeof normalizeDesignSpecs> }) {
  return (
    <>
      {specs.texts.length === 0 ? <p>Engraving text: (none)</p> : null}
      {specs.texts.map((layer, index) => (
        <div key={layer.id}>
          <p>
            Text {index + 1}: {layer.text}
          </p>
          <p>Font: {layer.font.label}</p>
          <p>Alignment: center</p>
          <p>
            Text size {layer.layout.widthMm.toFixed(1)} x {layer.layout.heightMm.toFixed(1)} mm, rotation{" "}
            {layer.layout.rotationDeg.toFixed(0)} deg
          </p>
        </div>
      ))}
      {specs.motifs.length === 0 && specs.uploads.length === 0 ? <p>Motif: none</p> : null}
      {specs.motifs.map((layer, index) => (
        <p key={layer.id}>
          Motif {index + 1} {layer.label}: {layer.layout.widthMm.toFixed(1)} x {layer.layout.heightMm.toFixed(1)} mm at{" "}
          {(layer.layout.cxMm - layer.layout.widthMm / 2).toFixed(1)}, {(layer.layout.cyMm - layer.layout.heightMm / 2).toFixed(1)} mm
        </p>
      ))}
      {specs.uploads.map((layer, index) => (
        <p key={layer.id}>
          Upload {index + 1}: {layer.layout.widthMm.toFixed(1)} x {layer.layout.heightMm.toFixed(1)} mm at{" "}
          {(layer.layout.cxMm - layer.layout.widthMm / 2).toFixed(1)}, {(layer.layout.cyMm - layer.layout.heightMm / 2).toFixed(1)} mm
        </p>
      ))}
    </>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex gap-2">
      <dt className="w-36 shrink-0">{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

function channelLine(order: Order): string {
  if (order.customerPsid) return `Messenger ${order.customerPsid}`;
  if (order.messengerThreadId) return `Messenger ${order.messengerThreadId}`;
  if (order.customerEmail) return order.customerEmail;
  if (order.channel === "website") return "Website";
  if (order.channel === "messenger") return "Messenger";
  return "Walk-in";
}
