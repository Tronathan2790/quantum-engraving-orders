import { Suspense } from "react";

import { DesignExperience } from "@/components/designer/design-experience";
import { DesignerShell } from "@/components/designer/designer-shell";

export default function DesignPage({ params }: { params: Promise<{ token: string }> }) {
  return (
    <Suspense
      fallback={
        <DesignerShell>
          <div className="mt-8 h-64 animate-pulse rounded-2xl border border-[#eccd8c]/15 bg-[#211912]" />
        </DesignerShell>
      }
    >
      <TokenGate params={params} />
    </Suspense>
  );
}

async function TokenGate({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <DesignExperience token={token} />;
}
