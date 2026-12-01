"use client";

import { useState, type ReactNode } from "react";
import { FileCode2Icon, ImageIcon, Loader2Icon, PrinterIcon, SendIcon } from "lucide-react";
import { toast } from "sonner";

import type { Order } from "@/lib/types";

const LEGACY_TITLE = "No designer file on this order - legacy text-only job";

export function ProductionBar({
  order,
  onUnauthorized,
  onNudge,
}: {
  order: Order;
  onUnauthorized: () => void;
  onNudge: (order: Order) => void;
}) {
  const [busy, setBusy] = useState<"svg" | "png" | "slip" | "nudge" | null>(null);
  const canSvg = Boolean(order.designSpecs);
  const canPng = Boolean(order.designPreviewPng);
  const completed = order.status === "completed";

  async function download(kind: "svg" | "png") {
    if ((kind === "svg" && !canSvg) || (kind === "png" && !canPng)) return;
    setBusy(kind);
    try {
      const response = await fetch(`/api/orders/${order.id}/export/${kind}`);
      if (response.status === 401) {
        onUnauthorized();
        return;
      }
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { error?: string } | null;
        throw new Error(body?.error ?? "Could not prepare the file. Try again.");
      }
      const blob = await response.blob();
      const filename = kind === "svg" ? `${order.orderNumber}.svg` : `${order.orderNumber}-proof.png`;
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      toast(`Downloaded ${filename}`);
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Could not prepare the file. Try again.");
    } finally {
      setBusy(null);
    }
  }

  async function nudge() {
    setBusy("nudge");
    try {
      const response = await fetch(`/api/orders/${order.id}/review-nudge`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ resend: Boolean(order.reviewNudgeSentAt) }),
      });
      if (response.status === 401) {
        onUnauthorized();
        return;
      }
      const body = (await response.json().catch(() => null)) as (Order & { error?: string }) | null;
      if (!response.ok || !body || !("id" in body)) {
        throw new Error(body?.error ?? "Could not send the review nudge. Try again.");
      }
      onNudge(body);
      toast(order.reviewNudgeSentAt ? "Review nudge sent again" : "Review nudge sent");
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Could not send the review nudge. Try again.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="flex flex-wrap gap-2 pl-2">
      <ExportButton
        label={busy === "svg" ? "Preparing SVG..." : "SVG (xTool)"}
        disabled={!canSvg || busy !== null}
        title={canSvg ? "Download outlined Plain SVG for xTool Studio" : LEGACY_TITLE}
        onClick={() => void download("svg")}
        icon={busy === "svg" ? <Loader2Icon className="size-4 animate-spin" /> : <FileCode2Icon className="size-4 text-brass" />}
      />
      <ExportButton
        label={busy === "png" ? "Preparing PNG..." : "PNG Proof"}
        disabled={!canPng || busy !== null}
        title={canPng ? "Download the guides-off proof" : LEGACY_TITLE}
        onClick={() => void download("png")}
        icon={busy === "png" ? <Loader2Icon className="size-4 animate-spin" /> : <ImageIcon className="size-4 text-brass" />}
      />
      <ExportButton
        label={busy === "slip" ? "Opening slip..." : "Job Slip"}
        disabled={busy !== null}
        title="Open the printable workshop job slip"
        onClick={() => {
          setBusy("slip");
          window.open(`/admin/orders/${order.id}/slip?autoprint=1`, "_blank", "noopener");
          window.setTimeout(() => setBusy(null), 400);
        }}
        icon={busy === "slip" ? <Loader2Icon className="size-4 animate-spin" /> : <PrinterIcon className="size-4 text-brass" />}
      />
      {completed ? (
        <button
          type="button"
          disabled={busy !== null}
          onClick={() => void nudge()}
          className="inline-flex h-10 items-center gap-2 rounded-lg border border-dashed border-border px-3 text-sm disabled:opacity-40"
        >
          {busy === "nudge" ? <Loader2Icon className="size-4 animate-spin" /> : <SendIcon className="size-4" />}
          {order.reviewNudgeSentAt ? "Send review nudge again" : "Send review nudge"}
        </button>
      ) : null}
    </div>
  );
}

function ExportButton({
  label,
  disabled,
  title,
  onClick,
  icon,
}: {
  label: string;
  disabled: boolean;
  title: string;
  onClick: () => void;
  icon: ReactNode;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      aria-disabled={disabled}
      title={title}
      onClick={onClick}
      className="inline-flex h-10 items-center gap-2 rounded-lg border border-border bg-muted px-3 text-sm disabled:opacity-40"
    >
      {icon}
      {label}
    </button>
  );
}
