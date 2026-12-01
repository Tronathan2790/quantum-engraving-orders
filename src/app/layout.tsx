import type { Metadata } from "next";
import { Fraunces, Outfit } from "next/font/google";

import { Toaster } from "@/components/ui/sonner";

import "./globals.css";

const outfit = Outfit({
  subsets: ["latin"],
  variable: "--font-outfit",
});

const fraunces = Fraunces({
  subsets: ["latin"],
  variable: "--font-fraunces",
});

export const metadata: Metadata = {
  title: "Quantum Engraving | Laser Engraving in Mildura, VIC",
  description:
    "Precision custom laser engraving in Mildura, VIC 3500, Australia. Custom gifts, homewares, drinkware, and local business engraving with transparent AUD pricing and local pickup.",
  robots: { index: true, follow: true },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${outfit.variable} ${fraunces.variable} dark h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        {children}
        <Toaster theme="dark" position="bottom-center" />
      </body>
    </html>
  );
}
