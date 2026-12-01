"use client";

import { useState } from "react";

import { DesignerShell } from "@/components/designer/designer-shell";
import type { OrderConfirmation } from "@/lib/design-view";

export function Confirmation({ confirmation }: { confirmation: OrderConfirmation }) {
  return (
    <DesignerShell>
      <div className="animate-in fade-in mt-6 space-y-4 duration-300">
        <div className="rounded-2xl border border-[#eccd8c]/25 bg-[#211912] px-4 py-5">
          <p className="text-[11px] font-medium tracking-[0.2em] text-[#eccd8c] uppercase">Order received</p>
          <h2 className="mt-1 font-display text-3xl text-[#f2af48]">Ready for PayID</h2>
          <p className="mt-3 text-sm leading-6">
            Payment via PayID is required before work begins. Use the order reference in the payment description.
          </p>
        </div>

        <CopyRow label="Order reference" value={confirmation.paymentReference} />

        <div className="rounded-2xl border border-[#eccd8c]/20 bg-[#211912] px-4 py-4 text-sm">
          <p>
            <span className="text-[#eccd8c]">Item: </span>
            {confirmation.itemName}
            {confirmation.itemSku ? ` (${confirmation.itemSku})` : ""}
          </p>
          <p className="mt-1">
            <span className="text-[#eccd8c]">Quantity: </span>
            {confirmation.quantity}
          </p>
          {confirmation.giftWrap ? (
            <p className="mt-1">
              <span className="text-[#eccd8c]">Gift-ready wrap: </span>
              $7.00 AUD
            </p>
          ) : null}
          <p className="mt-1">
            <span className="text-[#eccd8c]">Total: </span>
            <span className="font-semibold text-[#f2af48]">{confirmation.totalLabel}</span>
          </p>
          {confirmation.engravingText ? (
            <p className="mt-3 font-display text-xl leading-snug text-[#eccd8c]">{confirmation.engravingText}</p>
          ) : null}
        </div>

        <div className="rounded-2xl border border-[#f2af48]/40 bg-[#211912] px-4 py-4">
          <p className="text-[11px] font-medium tracking-[0.2em] text-[#eccd8c] uppercase">PayID</p>
          <p className="mt-1 text-sm text-[#eccd8c]">Account name: {confirmation.payidName}</p>
          <CopyRow label="PayID" value={confirmation.payid} />
        </div>

        {confirmation.previewPng ? (
          <figure className="overflow-hidden rounded-2xl border border-[#eccd8c]/20 bg-[#211912]">
            {/* Data URLs are generated in the browser for this one order. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={confirmation.previewPng} alt="Engraving preview" className="w-full" />
          </figure>
        ) : null}
      </div>
    </DesignerShell>
  );
}

function CopyRow({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      const input = document.createElement("textarea");
      input.value = value;
      input.setAttribute("readonly", "true");
      document.body.appendChild(input);
      input.select();
      document.execCommand("copy");
      input.remove();
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  }

  return (
    <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-[#eccd8c]/20 bg-[#140e0a] px-3 py-3">
      <div className="min-w-0">
        <p className="text-[10px] tracking-[0.16em] text-[#eccd8c] uppercase">{label}</p>
        <p className="truncate font-mono text-lg text-[#f2af48]">{value}</p>
      </div>
      <button
        type="button"
        onClick={() => void copy()}
        className="h-10 shrink-0 rounded-lg border border-[#f2af48]/50 px-3 text-sm font-medium text-[#f2af48]"
      >
        {copied ? "Copied" : "Copy"}
      </button>
    </div>
  );
}
