"use client";

import { useState } from "react";
import { Loader2Icon } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { DEFAULT_PICKUP_NOTE } from "@/lib/config";
import {
  formatAud,
  formatSydney,
  PAYMENT_LABEL,
  shortId,
  STATUS_LABEL,
  webhookLabel,
} from "@/lib/format";
import type { Order } from "@/lib/types";

export function OrderCard({
  order,
  fresh,
  webhookConfigured,
  onChange,
  onBusy,
  onUnauthorized,
}: {
  order: Order;
  fresh: boolean;
  webhookConfigured: boolean;
  onChange: (order: Order, event: "completed" | "updated" | "retried") => void;
  onBusy: (busy: boolean) => void;
  onUnauthorized: () => void;
}) {
  const [pickupNote, setPickupNote] = useState(order.pickupNote ?? DEFAULT_PICKUP_NOTE);
  const [saving, setSaving] = useState<"complete" | "retry" | "progress" | "paid" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const active = order.status !== "completed";
  const messenger = order.customerPsid || order.messengerThreadId;

  async function patch(body: Record<string, unknown>, kind: NonNullable<typeof saving>) {
    setSaving(kind);
    setError(null);
    onBusy(true);
    try {
      const response = await fetch(`/api/orders/${order.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      return await readOrder(response, onUnauthorized);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Update failed");
      return null;
    } finally {
      onBusy(false);
      setSaving(null);
    }
  }

  async function complete() {
    const note = pickupNote.trim();
    const updated = await patch(
      { status: "completed", pickupNote: note.length > 0 ? note : null },
      "complete",
    );
    if (updated) onChange(updated, "completed");
  }

  async function retry() {
    setSaving("retry");
    setError(null);
    onBusy(true);
    try {
      const response = await fetch(`/api/orders/${order.id}/retry`, { method: "POST" });
      const updated = await readOrder(response, onUnauthorized);
      if (updated) onChange(updated, "retried");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Notification failed");
    } finally {
      onBusy(false);
      setSaving(null);
    }
  }

  return (
    <article
      className={`relative overflow-hidden rounded-2xl border bg-card/90 shadow-[0_24px_50px_-36px_rgba(0,0,0,0.9)] ${
        fresh ? "border-primary ring-2 ring-primary/50" : "border-border"
      }`}
      aria-labelledby={`order-${order.id}-title`}
    >
      <div
        className={`absolute inset-y-0 left-0 w-1 ${active ? "bg-primary" : "bg-good"}`}
        aria-hidden="true"
      />
      <div className="space-y-4 p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3 pl-2">
          <div className="min-w-0">
            <p className="font-mono text-xs tracking-[0.18em] text-brass">{order.orderNumber}</p>
            <h2 id={`order-${order.id}-title`} className="mt-1 text-xl font-semibold tracking-tight">
              {order.customerName}
            </h2>
          </div>
          <div className="flex flex-wrap justify-end gap-1.5">
            <Badge variant="outline" className="h-6 border-border">
              {STATUS_LABEL[order.status]}
            </Badge>
            <Badge
              variant="outline"
              className={
                order.paymentStatus === "paid_upfront"
                  ? "h-6 border-good/40 bg-good/15 text-good"
                  : "h-6 border-primary/40 bg-primary/15 text-primary"
              }
            >
              {PAYMENT_LABEL[order.paymentStatus]}
            </Badge>
          </div>
        </div>

        <div className="flex flex-wrap items-end justify-between gap-2 pl-2">
          <p className="min-w-0 text-sm">
            <span className="text-muted-foreground">Item / SKU · </span>
            <span className="font-medium">{order.itemName}</span>
            {order.itemSku ? <span className="text-muted-foreground"> · {order.itemSku}</span> : null}
          </p>
          <p className="text-sm">
            <span className="text-muted-foreground">Qty </span>
            <span className="font-semibold tabular-nums">{order.quantity}</span>
            <span className="mx-2 text-border">|</span>
            <span className="font-semibold tabular-nums">{formatAud(order.priceAud)}</span>
          </p>
        </div>

        <div className="rounded-xl border border-brass/25 bg-[oklch(0.27_0.03_65)] px-4 py-3">
          <p className="text-[10px] font-medium tracking-[0.22em] text-brass uppercase">Engraving</p>
          <p className="mt-1 font-display text-lg leading-snug whitespace-pre-wrap text-brass">
            {order.engravingText || "No engraving text on this job."}
          </p>
        </div>

        {order.notes ? (
          <p className="pl-2 text-sm leading-6 text-muted-foreground">
            <span className="font-medium text-foreground">Notes · </span>
            {order.notes}
          </p>
        ) : null}

        <div className="flex flex-wrap items-center gap-2 pl-2 text-xs text-muted-foreground">
          {messenger ? (
            <Badge variant="outline" className="h-6 border-border font-normal">
              Messenger
              {order.customerPsid ? ` · ${shortId(order.customerPsid)}` : ""}
              {!order.customerPsid && order.messengerThreadId
                ? ` · ${shortId(order.messengerThreadId)}`
                : ""}
            </Badge>
          ) : (
            <Badge variant="outline" className="h-6 border-border font-normal">
              Walk-in
            </Badge>
          )}
          <span>Created {formatSydney(order.createdAt)}</span>
          {order.completedAt ? <span>Completed {formatSydney(order.completedAt)}</span> : null}
        </div>

        {active ? (
          <div className="space-y-3 border-t border-border pt-4 pl-2">
            <div className="space-y-1.5">
              <Label htmlFor={`pickup-${order.id}`}>Pickup / collection message</Label>
              <Textarea
                id={`pickup-${order.id}`}
                value={pickupNote}
                maxLength={500}
                rows={2}
                onChange={(event) => setPickupNote(event.target.value)}
              />
            </div>
            <div className="flex flex-wrap gap-2">
              {order.status === "pending" ? (
                <Button
                  type="button"
                  variant="outline"
                  className="h-10"
                  disabled={saving !== null}
                  onClick={async () => {
                    const updated = await patch({ status: "in_progress" }, "progress");
                    if (updated) onChange(updated, "updated");
                  }}
                >
                  {saving === "progress" ? "Starting…" : "Start engraving"}
                </Button>
              ) : null}
              {order.paymentStatus === "pending_payment" ? (
                <Button
                  type="button"
                  variant="outline"
                  className="h-10"
                  disabled={saving !== null}
                  onClick={async () => {
                    const updated = await patch({ paymentStatus: "paid_upfront" }, "paid");
                    if (updated) onChange(updated, "updated");
                  }}
                >
                  {saving === "paid" ? "Saving…" : "Mark paid"}
                </Button>
              ) : null}
            </div>
            <Button
              type="button"
              className="h-12 w-full text-base font-semibold shadow-[0_12px_30px_-14px_oklch(0.8_0.14_75/0.9)]"
              disabled={saving !== null}
              onClick={complete}
            >
              {saving === "complete" ? (
                <>
                  <Loader2Icon className="animate-spin" />
                  {webhookConfigured ? "Notifying customer…" : "Marking completed…"}
                </>
              ) : (
                "Mark Completed"
              )}
            </Button>
          </div>
        ) : (
          <div className="space-y-3 border-t border-border pt-4 pl-2">
            <p className="text-sm">
              <span className="text-muted-foreground">Pickup note · </span>
              {order.pickupNote || "No pickup note"}
            </p>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <p
                className={`text-sm font-medium ${
                  order.webhookStatus === "sent"
                    ? "text-good"
                    : order.webhookStatus === "failed"
                      ? "text-destructive"
                      : "text-muted-foreground"
                }`}
              >
                {webhookLabel(order.webhookStatus)}
              </p>
              {order.webhookStatus === "failed" ? (
                <Button
                  type="button"
                  variant="outline"
                  className="h-10"
                  disabled={saving !== null}
                  onClick={retry}
                >
                  {saving === "retry" ? "Sending…" : "Retry Notification"}
                </Button>
              ) : null}
            </div>
            {order.webhookStatus === "failed" && order.webhookError ? (
              <p className="text-xs leading-5 text-destructive">{order.webhookError}</p>
            ) : null}
          </div>
        )}

        {error ? (
          <p role="alert" className="pl-2 text-sm text-destructive">
            {error}
          </p>
        ) : null}
      </div>
    </article>
  );
}

async function readOrder(
  response: Response,
  onUnauthorized: () => void,
): Promise<Order | null> {
  if (response.status === 401) {
    onUnauthorized();
    return null;
  }
  const data = (await response.json().catch(() => null)) as (Order & { error?: string }) | null;
  if (!response.ok || !data || !("id" in data)) {
    throw new Error(data?.error ?? "Update failed");
  }
  return data;
}
