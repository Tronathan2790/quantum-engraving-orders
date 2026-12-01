"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";

import { DesignerShell } from "@/components/designer/designer-shell";

export function PublicDesign() {
  const router = useRouter();
  const search = useSearchParams();
  const [failed, setFailed] = useState(false);
  const query = search.toString();

  useEffect(() => {
    let cancelled = false;
    const storedKey = `qe-public-design:${query}`;
    const existing = window.sessionStorage.getItem(storedKey);
    if (existing) {
      router.replace(`/design/${existing}`);
      return;
    }
    const qty = Number(search.get("qty"));
    void fetch("/api/design/session", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        item: search.get("item"),
        sku: search.get("sku"),
        bundle: search.get("bundle"),
        qty: Number.isFinite(qty) && qty > 0 ? qty : undefined,
      }),
    })
      .then(async (response) => {
        const body = (await response.json()) as { token?: string; error?: string };
        if (!response.ok || !body.token) throw new Error(body.error ?? "Could not open the designer");
        window.sessionStorage.setItem(storedKey, body.token);
        if (!cancelled) router.replace(`/design/${body.token}`);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [query, router, search]);

  if (failed) {
    return (
      <DesignerShell>
        <p className="mt-8 text-sm text-[#eccd8c]">The designer could not be opened. Refresh and try again.</p>
      </DesignerShell>
    );
  }

  return (
    <DesignerShell>
      <div className="mt-8 h-64 animate-pulse rounded-2xl border border-[#eccd8c]/15 bg-[#211912]" />
    </DesignerShell>
  );
}
