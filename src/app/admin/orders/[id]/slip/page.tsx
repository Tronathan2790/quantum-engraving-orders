import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { JobSlip } from "@/components/job-slip";
import { orderForLine, orderLineCount, parseLineQuery } from "@/lib/order-line";
import { getOrder } from "@/lib/orders";

export const instant = false;

export const metadata: Metadata = {
  title: "Workshop job slip",
  robots: { index: false, follow: false },
};

export default function JobSlipPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ autoprint?: string; line?: string }>;
}) {
  return (
    <Suspense fallback={<p className="p-6 text-sm">Opening slip...</p>}>
      <SlipBody params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function SlipBody({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ autoprint?: string; line?: string }>;
}) {
  const { id } = await params;
  const query = await searchParams;
  const order = await getOrder(id);
  if (!order) notFound();
  const selected = parseLineQuery(query.line, orderLineCount(order));
  if (!selected.ok) notFound();
  const lineOrder = orderForLine(order, selected.index);
  if (!lineOrder) notFound();
  return <JobSlip order={lineOrder} autoprint={query.autoprint === "1"} lineNumber={selected.index + 1} />;
}
