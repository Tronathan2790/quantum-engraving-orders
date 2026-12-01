"use client";

import { useEffect, useState } from "react";

import { Confirmation } from "@/components/designer/confirmation";
import { DesignStudio } from "@/components/designer/design-studio";
import { DesignerShell, LinkClosed } from "@/components/designer/designer-shell";
import { confirmationFromOrder, type DesignLinkView } from "@/lib/design-view";
import type { Order } from "@/lib/types";

export function DesignExperience({ token }: { token: string }) {
  const [view, setView] = useState<DesignLinkView | null>(null);
  const [failed, setFailed] = useState(false);
  const [ordered, setOrdered] = useState<Order | null>(null);

  useEffect(() => {
    let cancelled = false;
    void fetch(`/api/design/${encodeURIComponent(token)}`, { cache: "no-store" })
      .then(async (response) => {
        const body = (await response.json()) as DesignLinkView;
        if (!cancelled) setView(body);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  if (ordered) return <Confirmation confirmation={confirmationFromOrder(ordered)} />;
  if (failed || view?.state === "missing" || view?.state === "expired") {
    return <LinkClosed title={view?.state === "expired" ? "This link has expired" : "Link unavailable"} />;
  }
  if (view?.state === "used") return <Confirmation confirmation={view.confirmation} />;
  if (view?.state === "active") {
    return (
      <DesignStudio
        token={token}
        customerName={view.customerName}
        preselectedItemId={view.preselectedItemId}
        initialQuantity={view.initialQuantity}
        publish={view.publish}
        onOrdered={setOrdered}
      />
    );
  }

  return (
    <DesignerShell>
      <div className="mt-8 h-64 animate-pulse rounded-2xl border border-[#eccd8c]/15 bg-[#211912]" />
    </DesignerShell>
  );
}
