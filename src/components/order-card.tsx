"use client";

import { useEffect, useState } from "react";
import { Loader2Icon } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ProductionBar } from "@/components/production-bar";
import { DEFAULT_PICKUP_NOTE } from "@/lib/config";
import { describeBox } from "@/lib/design-geometry";
import { normalizeDesignSpecs } from "@/lib/design-layers";
import {
  formatSydney,
  orderTotalLabel,
  PAYID_LABEL,
  shortId,
  STATUS_LABEL,
  webhookLabel,
} from "@/lib/format";
import type { EmailDeliveryStatus, Order, PayIdStatus } from "@/lib/types";

export function OrderCard({
  order,
  fresh,
  webhookConfigured,
  reviewNudgeDelayHours = 3,
  onChange,
  onBusy,
  onUnauthorized,
}: {
  order: Order;
  fresh: boolean;
  webhookConfigured: boolean;
  reviewNudgeDelayHours?: number;
  onChange: (order: Order, event: "completed" | "updated" | "retried") => void;
  onBusy: (busy: boolean) => void;
  onUnauthorized: () => void;
}) {
  const [pickupNote, setPickupNote] = useState(order.pickupNote ?? DEFAULT_PICKUP_NOTE);
  const [emailDraft, setEmailDraft] = useState(order.customerEmail ?? "");
  const [confirmKind, setConfirmKind] = useState<"confirmation" | "invoice" | null>(null);
  const [saving, setSaving] = useState<"complete" | "retry" | "progress" | "paid" | "email" | "confirmation" | "invoice" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [scheduleNudge, setScheduleNudge] = useState(true);
  const reference = order.paymentReference || order.orderNumber;
  const active = order.status !== "completed";
  const messenger = order.customerPsid || order.messengerThreadId;
  const emailDirty = emailDraft.trim().toLowerCase() !== (order.customerEmail ?? "");

  useEffect(() => {
    setEmailDraft(order.customerEmail ?? "");
  }, [order.customerEmail]);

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
      {
        status: "completed",
        pickupNote: note.length > 0 ? note : null,
        scheduleReviewNudge: scheduleNudge,
      },
      "complete",
    );
    if (updated) onChange(updated, "completed");
  }

  async function copyReference() {
    try {
      await navigator.clipboard.writeText(reference);
    } catch {
      const input = document.createElement("textarea");
      input.value = reference;
      document.body.appendChild(input);
      input.select();
      document.execCommand("copy");
      input.remove();
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  }

  async function markPay(next: PayIdStatus) {
    setSaving("paid");
    setError(null);
    onBusy(true);
    try {
      const response = await fetch(`/api/orders/${order.id}/payment`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ paymentStatus: next }),
      });
      const updated = await readOrder(response, onUnauthorized);
      if (updated) onChange(updated, "updated");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Payment update failed");
    } finally {
      onBusy(false);
      setSaving(null);
    }
  }

  async function saveEmail() {
    const next = emailDraft.trim().toLowerCase();
    const updated = await patch({ customerEmail: next.length > 0 ? next : null }, "email");
    if (updated) onChange(updated, "updated");
  }

  async function sendEmail(kind: "confirmation" | "invoice", resend: boolean) {
    setSaving(kind);
    setError(null);
    onBusy(true);
    try {
      const response = await fetch(`/api/orders/${order.id}/email`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ kind, resend }),
      });
      const updated = await readOrder(response, onUnauthorized);
      if (updated) onChange(updated, "updated");
      setConfirmKind(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Email failed");
    } finally {
      onBusy(false);
      setSaving(null);
    }
  }

  function onConfirmationClick() {
    if (!order.customerEmail || saving !== null || order.confirmationEmailStatus === "sending") return;
    if (order.confirmationEmailStatus === "failed") {
      void sendEmail("confirmation", order.confirmationEmailSentAt != null);
      return;
    }
    if (order.confirmationEmailSentAt) {
      setConfirmKind("confirmation");
      return;
    }
    void sendEmail("confirmation", false);
  }

  function onInvoiceClick() {
    if (!order.customerEmail || order.payIdStatus !== "paid" || saving !== null || order.invoiceEmailStatus === "sending") {
      return;
    }
    if (order.invoiceEmailStatus === "failed") {
      void sendEmail("invoice", order.invoiceEmailSentAt != null);
      return;
    }
    if (order.invoiceEmailSentAt) {
      setConfirmKind("invoice");
      return;
    }
    void sendEmail("invoice", false);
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
            <div className="flex items-center gap-2">
              <p className="font-mono text-xs tracking-[0.18em] text-brass">{reference}</p>
              <button
                type="button"
                onClick={() => void copyReference()}
                className="rounded-md border border-border px-1.5 py-0.5 text-[10px] tracking-wide text-brass uppercase"
              >
                {copied ? "Copied" : "Copy"}
              </button>
            </div>
            <h2 id={`order-${order.id}-title`} className="mt-1 text-xl font-semibold tracking-tight">
              {order.customerName}
            </h2>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-1.5">
            <Badge variant="outline" className="h-6 border-border">
              {STATUS_LABEL[order.status]}
            </Badge>
            {order.giftWrap ? (
              <Badge variant="outline" className="h-6 border-primary/40 bg-primary/15 text-primary">
                Gift wrap
              </Badge>
            ) : null}
            <Badge
              variant="outline"
              className={
                order.payIdStatus === "paid"
                  ? "h-6 border-good/40 bg-good/15 text-good"
                  : "h-6 border-primary/40 bg-primary/15 text-primary"
              }
            >
              {PAYID_LABEL[order.payIdStatus]}
            </Badge>
            <Button
              type="button"
              variant={order.payIdStatus === "paid" ? "ghost" : "outline"}
              className={order.payIdStatus === "paid" ? "h-7 px-2 text-xs text-muted-foreground" : "h-7 px-2 text-xs"}
              disabled={saving !== null}
              onClick={() => void markPay(order.payIdStatus === "paid" ? "unpaid" : "paid")}
            >
              {saving === "paid" ? "Saving..." : order.payIdStatus === "paid" ? "Mark Unpaid" : "Mark Paid"}
            </Button>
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
            <span className="font-semibold tabular-nums">{orderTotalLabel(order)}</span>
          </p>
        </div>
        {order.orderItems && order.orderItems.length > 0 ? (
          <ul className="space-y-2 pl-2 text-sm">
            {order.orderItems.map((line, index) => (
              <li key={line.lineId} className="rounded-lg border border-border px-3 py-2">
                <p>
                  {index + 1}. {line.name}
                  {line.sku ? ` (${line.sku})` : ""} x {line.quantity}
                </p>
                <p className="text-xs text-muted-foreground">
                  {layerSummary(line.specs, line.text, line.motifLabel)}
                  {line.giftWrap ? " · Gift wrap +$7" : ""}
                  {line.coverageCents ? ` · ${line.coverageLabel} +$${(line.coverageCents / 100).toFixed(2)}` : ""}
                </p>
                <p className="font-semibold">
                  {line.quote ? (line.wrapCents ? "Quote + $7 AUD" : "Quote") : `$${((line.lineCents ?? 0) / 100).toFixed(2)} AUD`}
                </p>
              </li>
            ))}
          </ul>
        ) : null}

        {order.designPreviewPng || order.designSpecs ? (
          <div className="flex gap-3 pl-2">
            {order.designPreviewPng ? (
              <button type="button" onClick={() => setPreviewOpen(true)} className="shrink-0">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={order.designPreviewPng}
                  alt={`Engraving preview for ${order.orderNumber}`}
                  className="h-24 w-24 rounded-lg border border-border bg-black/30 object-contain"
                />
              </button>
            ) : null}
            {order.designSpecs ? (
              <div className="min-w-0 text-sm leading-6">
                <LayerReadout specs={normalizeDesignSpecs(order.designSpecs)} />
                <p className={order.designSpecs.safeAreaStatus === "outside" ? "text-primary" : "text-muted-foreground"}>
                  Safe area: {order.designSpecs.safeAreaStatus}
                </p>
              </div>
            ) : null}
          </div>
        ) : null}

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
          {order.channel === "website" ? (
            <Badge variant="outline" className="h-6 border-border font-normal">
              Website
            </Badge>
          ) : messenger ? (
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
          {order.paidAt ? <span>Paid {formatSydney(order.paidAt)}</span> : null}
        </div>

        <ProductionBar
          order={order}
          onUnauthorized={onUnauthorized}
          onNudge={(updated) => onChange(updated, "updated")}
        />
        {order.reviewNudgeSentAt ? (
          <p className="pl-2 text-xs text-muted-foreground">Nudge sent {formatSydney(order.reviewNudgeSentAt)}</p>
        ) : null}
        <section aria-label="Customer email" className="space-y-3 border-t border-border pt-4 pl-2">
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-[14rem] flex-1 space-y-1.5">
              <Label htmlFor={`email-${order.id}`}>Customer email</Label>
              <Input
                id={`email-${order.id}`}
                type="email"
                autoComplete="email"
                value={emailDraft}
                placeholder="Optional"
                onChange={(event) => setEmailDraft(event.target.value)}
                className="h-10"
              />
            </div>
            <Button
              type="button"
              variant="outline"
              className="h-10"
              disabled={saving !== null || !emailDirty}
              onClick={() => void saveEmail()}
            >
              {saving === "email" ? "Saving..." : "Save email"}
            </Button>
          </div>
          {!order.customerEmail ? <p className="text-xs text-muted-foreground">No customer email</p> : null}
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline" className={emailBadgeClass(order.confirmationEmailStatus)}>
              {emailBadgeText("Confirmation", order.confirmationEmailStatus, order.confirmationEmailSentAt)}
            </Badge>
            <Button
              type="button"
              variant="outline"
              className="h-8 px-2 text-xs"
              disabled={saving !== null || !order.customerEmail || order.confirmationEmailStatus === "sending"}
              title={order.customerEmail ? undefined : "Add a customer email first"}
              onClick={onConfirmationClick}
            >
              {confirmationActionLabel(order, saving === "confirmation")}
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline" className={emailBadgeClass(order.invoiceEmailStatus)}>
              {emailBadgeText("Receipt", order.invoiceEmailStatus, order.invoiceEmailSentAt)}
            </Badge>
            <Button
              type="button"
              variant="outline"
              className="h-8 px-2 text-xs"
              disabled={
                saving !== null ||
                !order.customerEmail ||
                order.payIdStatus !== "paid" ||
                order.invoiceEmailStatus === "sending"
              }
              title={
                !order.customerEmail
                  ? "Add a customer email first"
                  : order.payIdStatus !== "paid"
                    ? "Mark the order paid before sending a receipt"
                    : undefined
              }
              onClick={onInvoiceClick}
            >
              {invoiceActionLabel(order, saving === "invoice")}
            </Button>
          </div>
          {order.lastEmailError ? (
            <p className="text-xs leading-5 text-destructive">{order.lastEmailError}</p>
          ) : null}
        </section>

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
            </div>
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={scheduleNudge}
                onChange={(event) => setScheduleNudge(event.target.checked)}
              />
              Send an honest-review nudge in {reviewNudgeDelayHours} hours
            </label>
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
      <Dialog
        open={confirmKind !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmKind(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="font-display text-2xl">
              {confirmKind === "invoice" ? "Resend receipt" : "Send confirmation again"}
            </DialogTitle>
            <DialogDescription>
              {confirmKind === "invoice"
                ? `Send the paid invoice / receipt again to ${order.customerEmail}?`
                : `Send the order confirmation again to ${order.customerEmail}?`}
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setConfirmKind(null)} disabled={saving !== null}>
              Cancel
            </Button>
            <Button
              type="button"
              disabled={saving !== null || confirmKind === null}
              onClick={() => {
                if (confirmKind) void sendEmail(confirmKind, true);
              }}
            >
              {saving === "confirmation" || saving === "invoice" ? "Sending..." : "Send"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
      {order.designPreviewPng ? (
        <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
          <DialogContent className="sm:max-w-lg">
            <DialogHeader>
              <DialogTitle className="font-display text-2xl">{reference}</DialogTitle>
              <DialogDescription>Engraving preview from the customer designer.</DialogDescription>
            </DialogHeader>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={order.designPreviewPng} alt={`Engraving preview for ${order.orderNumber}`} className="w-full rounded-lg" />
            <a
              href={order.designPreviewPng}
              download={`${order.orderNumber}-preview.png`}
              className="inline-flex h-10 items-center justify-center rounded-lg border border-border px-3 text-sm"
            >
              Download PNG
            </a>
          </DialogContent>
        </Dialog>
      ) : null}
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
  const data = (await response.json().catch(() => null)) as
    | (Order & { error?: string; fields?: Record<string, string[] | undefined> })
    | null;
  if (!response.ok || !data || !("id" in data)) {
    const firstField = data?.fields
      ? Object.values(data.fields)
          .flat()
          .find((item) => typeof item === "string")
      : undefined;
    throw new Error(firstField ?? data?.error ?? "Update failed");
  }
  return data;
}

function emailBadgeText(label: string, status: EmailDeliveryStatus | null, sentAt: string | null): string {
  if (status === "sent") return sentAt ? `${label} sent ${formatSydney(sentAt)}` : `${label} sent`;
  if (status === "failed") return `${label} failed`;
  if (status === "sending") return `Sending ${label.toLowerCase()}`;
  return `${label} not sent`;
}

function emailBadgeClass(status: EmailDeliveryStatus | null): string {
  if (status === "sent") return "h-6 border-good/40 bg-good/15 text-good";
  if (status === "failed") return "h-6 border-destructive/40 bg-destructive/10 text-destructive";
  return "h-6 border-border font-normal";
}

function layerSummary(specs: Order["designSpecs"], fallbackText: string, fallbackMotif: string | null): string {
  if (!specs) return `${fallbackText || "No text"} · ${fallbackMotif ?? "No motif"}`;
  const design = normalizeDesignSpecs(specs);
  const parts = [
    ...design.texts.map((layer, index) => `Text ${index + 1}: ${layer.text.trim()}`),
    ...design.motifs.map((layer, index) => `Motif ${index + 1}: ${layer.label}`),
    ...design.uploads.map((layer, index) => `Upload ${index + 1}: ${layer.label}`),
  ];
  if (parts.length === 0) return `${fallbackText || "No text"} · ${fallbackMotif ?? "No motif"}`;
  return parts.join(" · ");
}

function LayerReadout({ specs }: { specs: ReturnType<typeof normalizeDesignSpecs> }) {
  return (
    <>
      {specs.texts.map((layer) => (
        <div key={layer.id}>
          <p>
            <span className="text-muted-foreground">Text: </span>
            {layer.text}
          </p>
          <p>
            <span className="text-muted-foreground">Font: </span>
            {layer.font.label}
          </p>
          <p className="text-xs leading-5 text-muted-foreground">{describeBox("Text", layer.layout)}</p>
        </div>
      ))}
      {specs.motifs.map((layer) => (
        <div key={layer.id}>
          <p>
            <span className="text-muted-foreground">Motif: </span>
            {layer.label}
          </p>
          <p className="text-xs leading-5 text-muted-foreground">{describeBox("Motif", layer.layout)}</p>
        </div>
      ))}
      {specs.uploads.map((layer) => (
        <div key={layer.id}>
          <p>
            <span className="text-muted-foreground">Upload: </span>
            {layer.label}
          </p>
          <p className="text-xs leading-5 text-muted-foreground">{describeBox("Upload", layer.layout)}</p>
        </div>
      ))}
    </>
  );
}

function confirmationActionLabel(order: Order, busy: boolean): string {
  if (busy || order.confirmationEmailStatus === "sending") return "Sending...";
  if (order.confirmationEmailStatus === "failed") return "Retry";
  if (order.confirmationEmailSentAt) return "Send again";
  return "Send Confirmation";
}

function invoiceActionLabel(order: Order, busy: boolean): string {
  if (busy || order.invoiceEmailStatus === "sending") return "Sending...";
  if (order.invoiceEmailStatus === "failed") return "Retry";
  if (order.invoiceEmailSentAt) return "Resend Receipt";
  return "Send Receipt";
}
