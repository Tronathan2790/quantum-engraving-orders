"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";

import { Confirmation } from "@/components/designer/confirmation";
import { DesignStudio } from "@/components/designer/design-studio";
import { DesignerShell } from "@/components/designer/designer-shell";
import { confirmationFromOrder } from "@/lib/design-view";
import { isRetiredOfferKey } from "@/lib/deal-copy";
import { isChoicePublished, resolvePublicSelection, type PublishFlags } from "@/lib/offers";
import type { Order } from "@/lib/types";

const CLOSED_FLAGS: PublishFlags = { wine: false, tumbler: false, slate: false, pet: false };

export function PublicDesign() {
  const search = useSearchParams();
  const [publish, setPublish] = useState<PublishFlags>(CLOSED_FLAGS);
  const [ready, setReady] = useState(false);
  const [ordered, setOrdered] = useState<Order | null>(null);

  useEffect(() => {
    let cancelled = false;
    void fetch("/api/design/catalog", { cache: "no-store" })
      .then(async (response) => {
        const body = (await response.json()) as { publish?: PublishFlags };
        if (!cancelled && body.publish) setPublish(body.publish);
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (ordered) return <Confirmation confirmation={confirmationFromOrder(ordered)} />;
  if (!ready) {
    return (
      <DesignerShell>
        <div className="mt-8 h-64 animate-pulse rounded-2xl border border-[#eccd8c]/15 bg-[#211912]" />
      </DesignerShell>
    );
  }

  const qty = Number(search.get("qty"));
  const selection = resolvePublicSelection(
    {
      item: search.get("item"),
      sku: search.get("sku"),
      bundle: search.get("bundle"),
      qty: Number.isFinite(qty) ? qty : null,
    },
    publish.deals === true,
  );
  const published = isChoicePublished(selection.key, publish);
  const key = published ? selection.key : "QE-BB-L";
  // With bundle deals on, an old set or bundle link (?bundle=, ?sku=, ?item=) shows a notice
  // naming the old offer; if its item is not on sale, the fallback board opens at quantity 1
  // with no notice. Off, links behave exactly as before.
  const dealsOn = publish.deals === true;
  const retired =
    !dealsOn ? null :
    [search.get("bundle"), search.get("sku"), search.get("item")]
      .map((value) => value?.trim() ?? "")
      .find((value) => value && isRetiredOfferKey(value)) ?? null;
  const legacyOfferKey = published ? retired : null;
  const quantity = !published && retired ? 1 : selection.quantity;

  return (
    <DesignStudio
      customerName=""
      preselectedItemId={key}
      initialQuantity={quantity}
      legacyOfferKey={legacyOfferKey}
      publish={publish}
      token=""
      onOrdered={setOrdered}
    />
  );
}
