import { Suspense } from "react";

import { PublicDesign } from "@/components/designer/public-design";
import { DesignerShell } from "@/components/designer/designer-shell";

export default function PublicDesignPage() {
  return (
    <Suspense
      fallback={
        <DesignerShell>
          <div className="mt-8 h-64 animate-pulse rounded-2xl border border-[#eccd8c]/15 bg-[#211912]" />
        </DesignerShell>
      }
    >
      <PublicDesign />
    </Suspense>
  );
}
