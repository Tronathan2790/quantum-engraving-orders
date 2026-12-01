import type { Metadata } from "next";

import { Dashboard } from "@/components/dashboard";

export const metadata: Metadata = {
  title: "Workshop Orders | Quantum Engraving",
  description: "Workshop order tracker for Quantum Engraving in Mildura.",
  robots: { index: false, follow: false },
};

export default function AdminPage() {
  return <Dashboard />;
}
