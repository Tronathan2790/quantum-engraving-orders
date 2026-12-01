"use client";

import { useState, type FormEvent, type ReactNode } from "react";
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
import { BLANKS } from "@/lib/catalog";

export function DesignerLinkDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const [customerName, setCustomerName] = useState("");
  const [customerPsid, setCustomerPsid] = useState("");
  const [messengerThreadId, setMessengerThreadId] = useState("");
  const [preselectedItemId, setPreselectedItemId] = useState("");
  const [expiresInHours, setExpiresInHours] = useState("72");
  const [url, setUrl] = useState<string | null>(null);
  const [expiresAt, setExpiresAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setUrl(null);
    if (!customerName.trim()) {
      setError("Customer name is required.");
      return;
    }
    const hours = Number(expiresInHours);
    if (!Number.isFinite(hours) || hours < 1) {
      setError("Expiry needs to be at least 1 hour.");
      return;
    }
    setSaving(true);
    try {
      const response = await fetch("/api/design-links", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          customerName: customerName.trim(),
          customerPsid: customerPsid.trim() || null,
          messengerThreadId: messengerThreadId.trim() || null,
          preselectedItemId: preselectedItemId || null,
          expiresInHours: hours,
        }),
      });
      const data = (await response.json().catch(() => null)) as { url?: string; expiresAt?: string; error?: string } | null;
      if (response.status === 401) {
        router.push("/login");
        router.refresh();
        return;
      }
      if (!response.ok || !data?.url) {
        setError(data?.error ?? "Could not create that link.");
        return;
      }
      setUrl(data.url);
      setExpiresAt(data.expiresAt ?? null);
    } catch {
      setError("Could not reach the bench. Try again.");
    } finally {
      setSaving(false);
    }
  }

  async function copy() {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      const input = document.createElement("textarea");
      input.value = url;
      document.body.appendChild(input);
      input.select();
      document.execCommand("copy");
      input.remove();
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (saving) return;
        if (!next) {
          setUrl(null);
          setError(null);
          setCopied(false);
        }
        onOpenChange(next);
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="font-display text-2xl">New designer link</DialogTitle>
          <DialogDescription>
            One-time link. The customer designs the engraving, then the job lands on this bench.
          </DialogDescription>
        </DialogHeader>
        <form className="grid gap-3" onSubmit={onSubmit}>
          <Field label="Customer name" id="link-name">
            <Input id="link-name" value={customerName} onChange={(event) => setCustomerName(event.target.value)} className="h-10" required />
          </Field>
          <Field label="Piece" id="link-item">
            <select
              id="link-item"
              value={preselectedItemId}
              onChange={(event) => setPreselectedItemId(event.target.value)}
              className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm"
            >
              <option value="">Customer chooses</option>
              {BLANKS.map((blank) => (
                <option key={blank.sku} value={blank.sku}>
                  {blank.name} ({blank.sku})
                </option>
              ))}
            </select>
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Messenger PSID" id="link-psid">
              <Input id="link-psid" value={customerPsid} onChange={(event) => setCustomerPsid(event.target.value)} className="h-10" />
            </Field>
            <Field label="Thread id" id="link-thread">
              <Input id="link-thread" value={messengerThreadId} onChange={(event) => setMessengerThreadId(event.target.value)} className="h-10" />
            </Field>
          </div>
          <Field label="Expires in hours" id="link-hours">
            <Input
              id="link-hours"
              inputMode="numeric"
              value={expiresInHours}
              onChange={(event) => setExpiresInHours(event.target.value)}
              className="h-10"
            />
          </Field>
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
          <Button type="submit" className="h-11" disabled={saving}>
            {saving ? "Creating..." : "Create link"}
          </Button>
        </form>
        {url ? (
          <div className="rounded-xl border border-primary/40 bg-primary/10 p-3">
            <p className="text-xs tracking-[0.14em] text-brass uppercase">One-time link</p>
            <p className="mt-1 break-all font-mono text-sm">{url}</p>
            {expiresAt ? (
              <p className="mt-1 text-xs text-muted-foreground">Expires {expiresAt.replace("T", " ").replace(".000Z", " UTC")}</p>
            ) : null}
            <Button type="button" variant="outline" className="mt-3 h-10" onClick={() => void copy()}>
              {copied ? "Copied" : "Copy link"}
            </Button>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function Field({ label, id, children }: { label: string; id: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  );
}
