"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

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
import type { Order, PaymentStatus } from "@/lib/types";

const emptyForm = {
  customerName: "",
  customerEmail: "",
  itemName: "",
  itemSku: "",
  quantity: "1",
  engravingText: "",
  notes: "",
  priceAud: "",
  customerPsid: "",
  messengerThreadId: "",
};

export function NewOrderDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (order: Order) => void;
}) {
  const router = useRouter();
  const [form, setForm] = useState(emptyForm);
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>("pending_payment");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  function update(field: keyof typeof emptyForm, value: string) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const quantity = Number(form.quantity);
    const priceAud = Number(form.priceAud);
    if (!form.customerName.trim()) {
      setError("Customer name is required.");
      return;
    }
    if (!form.itemName.trim()) {
      setError("Item name is required.");
      return;
    }
    if (!Number.isInteger(quantity) || quantity < 1) {
      setError("Quantity needs to be a whole number of at least 1.");
      return;
    }
    if (form.priceAud.trim() === "" || !Number.isFinite(priceAud) || priceAud < 0) {
      setError("Enter a price in AUD.");
      return;
    }

    setSaving(true);
    try {
      const response = await fetch("/api/orders", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          customerName: form.customerName.trim(),
          customerEmail: form.customerEmail.trim() ? form.customerEmail.trim() : null,
          itemName: form.itemName.trim(),
          itemSku: form.itemSku.trim() || null,
          quantity,
          engravingText: form.engravingText.trim() || null,
          notes: form.notes.trim() || null,
          priceAud,
          paymentStatus,
          customerPsid: form.customerPsid.trim() || null,
          messengerThreadId: form.messengerThreadId.trim() || null,
        }),
      });
      const data = (await response.json().catch(() => null)) as
        | (Order & { error?: string; fields?: { customerEmail?: string[] } })
        | null;
      if (response.status === 401) {
        router.push("/login");
        router.refresh();
        return;
      }
      if (!response.ok || !data || !("id" in data)) {
        setError(data?.fields?.customerEmail?.[0] ?? data?.error ?? "Couldn't save that order.");
        return;
      }
      setForm(emptyForm);
      setPaymentStatus("pending_payment");
      onOpenChange(false);
      onCreated(data);
    } catch {
      setError("Couldn't reach the bench. Try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (saving) return;
        onOpenChange(next);
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="font-display text-2xl">New order</DialogTitle>
          <DialogDescription>
            Walk-in, phone job, or anything that didn&apos;t come through Messenger.
          </DialogDescription>
        </DialogHeader>
        <form className="grid gap-3" onSubmit={onSubmit}>
          <Field label="Customer name" id="new-customer">
            <Input
              id="new-customer"
              value={form.customerName}
              onChange={(event) => update("customerName", event.target.value)}
              className="h-10"
              required
            />
          </Field>
          <Field label="Email (optional)" id="new-email">
            <Input
              id="new-email"
              type="email"
              autoComplete="email"
              value={form.customerEmail}
              onChange={(event) => update("customerEmail", event.target.value)}
              className="h-10"
              placeholder="Leave blank for walk-in or Messenger jobs"
            />
          </Field>
          <p className="text-xs leading-5 text-muted-foreground">
            Adding an email does not send a confirmation. Use Send Confirmation on the order card.
          </p>
          <div className="grid gap-3 sm:grid-cols-[1fr_7rem]">
            <Field label="Item" id="new-item">
              <Input
                id="new-item"
                value={form.itemName}
                onChange={(event) => update("itemName", event.target.value)}
                className="h-10"
                placeholder="Brass pet tag"
                required
              />
            </Field>
            <Field label="Qty" id="new-qty">
              <Input
                id="new-qty"
                inputMode="numeric"
                min={1}
                value={form.quantity}
                onChange={(event) => update("quantity", event.target.value)}
                className="h-10"
                required
              />
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="SKU" id="new-sku">
              <Input
                id="new-sku"
                value={form.itemSku}
                onChange={(event) => update("itemSku", event.target.value)}
                className="h-10"
                placeholder="PT-BRASS"
              />
            </Field>
            <Field label="Price (AUD)" id="new-price">
              <Input
                id="new-price"
                inputMode="decimal"
                value={form.priceAud}
                onChange={(event) => update("priceAud", event.target.value)}
                className="h-10"
                placeholder="24.00"
                required
              />
            </Field>
          </div>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Payment</legend>
            <div className="grid grid-cols-2 gap-2">
              <Button
                type="button"
                variant={paymentStatus === "paid_upfront" ? "default" : "outline"}
                className="h-10"
                aria-pressed={paymentStatus === "paid_upfront"}
                onClick={() => setPaymentStatus("paid_upfront")}
              >
                Paid Upfront
              </Button>
              <Button
                type="button"
                variant={paymentStatus === "pending_payment" ? "default" : "outline"}
                className="h-10"
                aria-pressed={paymentStatus === "pending_payment"}
                onClick={() => setPaymentStatus("pending_payment")}
              >
                Pending Payment
              </Button>
            </div>
          </fieldset>
          <Field label="Engraving text" id="new-engraving">
            <Textarea
              id="new-engraving"
              value={form.engravingText}
              onChange={(event) => update("engravingText", event.target.value)}
              placeholder="Milo & Luna"
              rows={3}
            />
          </Field>
          <Field label="Notes" id="new-notes">
            <Textarea
              id="new-notes"
              value={form.notes}
              onChange={(event) => update("notes", event.target.value)}
              placeholder="Heart on the back, keep the ring attached"
              rows={2}
            />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Messenger PSID" id="new-psid">
              <Input
                id="new-psid"
                value={form.customerPsid}
                onChange={(event) => update("customerPsid", event.target.value)}
                className="h-10"
              />
            </Field>
            <Field label="Thread id" id="new-thread">
              <Input
                id="new-thread"
                value={form.messengerThreadId}
                onChange={(event) => update("messengerThreadId", event.target.value)}
                className="h-10"
              />
            </Field>
          </div>
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
          <Button type="submit" className="h-11 text-base" disabled={saving}>
            {saving ? "Saving…" : "Add to the bench"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Field({
  label,
  id,
  children,
}: {
  label: string;
  id: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  );
}
