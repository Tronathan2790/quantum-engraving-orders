import type { ReactNode } from "react";

import { Mark } from "@/components/brand";

export function DesignerShell({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  return (
    <div className="min-h-full bg-[#140e0a] text-[#f6efe4]">
      <div className={`mx-auto flex w-full flex-col px-4 py-5 pb-8 ${wide ? "max-w-6xl" : "max-w-lg"}`}>
        <header className="flex items-center gap-3">
          <Mark className="size-11 shrink-0" />
          <div>
            <p className="text-[11px] font-medium tracking-[0.22em] text-[#eccd8c] uppercase">Mildura, VIC</p>
            <h1 className="font-display text-3xl leading-none">Quantum Engraving</h1>
          </div>
        </header>
        {children}
      </div>
    </div>
  );
}

export function LinkClosed({ title }: { title: string }) {
  return (
    <DesignerShell>
      <div className="mt-10 rounded-2xl border border-[#eccd8c]/20 bg-[#211912] px-5 py-8 text-center">
        <p className="font-display text-3xl text-[#f2af48]">{title}</p>
        <p className="mt-3 text-sm leading-6 text-[#eccd8c]">
          Message Quantum Engraving on Facebook and we will send a fresh design link.
        </p>
      </div>
    </DesignerShell>
  );
}
