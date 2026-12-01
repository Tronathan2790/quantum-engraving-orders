import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { JobSlip } from "@/components/job-slip";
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
  searchParams: Promise<{ autoprint?: string }>;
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
  searchParams: Promise<{ autoprint?: string }>;
}) {
  const { id } = await params;
  const query = await searchParams;
  const order = await getOrder(id);
  if (!order) notFound();
  return <JobSlip order={order} autoprint={query.autoprint === "1"} />;
}
