import type { Metadata } from "next";
import type { ReactNode } from "react";

import { designFontVariables } from "@/app/design/font-loader";

export const metadata: Metadata = {
  title: "Design your engraving | Quantum Engraving",
  description: "One-time custom engraving designer for Quantum Engraving in Mildura.",
  robots: { index: false, follow: false },
};

export default function DesignLayout({ children }: { children: ReactNode }) {
  return <div className={`${designFontVariables} min-h-full`}>{children}</div>;
}
