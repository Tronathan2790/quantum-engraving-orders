import type { Metadata } from "next";
import Link from "next/link";

import { Mark } from "@/components/brand";

export const metadata: Metadata = {
  title: "Privacy Policy | Quantum Engraving",
  description:
    "Privacy Policy for Quantum Engraving in Mildura, VIC, Australia. Covers Facebook Messenger and the custom engraving designer.",
  robots: { index: true, follow: true },
};

const collected = [
  "Name",
  "Messenger user ID",
  "Engraving text and artwork",
  "Order and pickup details",
];

const uses = [
  "Prepare quotes",
  "Produce custom engraved items",
  "Confirm PayID payment",
  "Notify you when orders are ready for pickup",
];

export default function PrivacyPage() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col px-4 py-10 sm:py-16">
      <header className="flex items-center gap-3 border-b border-border pb-6">
        <Mark className="size-11 shrink-0" />
        <div>
          <p className="text-[11px] font-medium tracking-[0.22em] text-brass uppercase">
            Mildura, VIC, Australia
          </p>
          <Link href="/" className="font-display text-3xl leading-none sm:text-4xl">
            Quantum Engraving
          </Link>
          <p className="mt-2 text-sm">
            <Link href="/" className="text-brass underline-offset-4 hover:underline">
              Back to the storefront
            </Link>
          </p>
        </div>
      </header>

      <article className="mt-8 rounded-3xl border border-border bg-card/80 p-6 shadow-[0_30px_80px_-40px_rgba(0,0,0,0.85)] sm:p-8">
        <h1 className="font-display text-4xl leading-tight">Privacy Policy</h1>
        <p className="mt-4 text-sm leading-6 text-muted-foreground">
          Quantum Engraving (Mildura, VIC, Australia) explains in this Privacy Policy what
          information is collected when you message Quantum-Engraving Mildura on Facebook Messenger
          or use the custom engraving designer.
        </p>

        <h2 className="mt-8 font-display text-2xl">Information we collect</h2>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">
          When you message Quantum-Engraving Mildura on Facebook Messenger, or when you use the
          custom engraving designer, we collect:
        </p>
        <ul className="mt-4 list-disc space-y-2 pl-5 text-sm leading-6 marker:text-primary">
          {collected.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>

        <h2 className="mt-8 font-display text-2xl">How we use it</h2>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">
          That information is used solely to prepare quotes, produce custom engraved items, confirm
          PayID payment, and notify you when orders are ready for pickup.
        </p>
        <ul className="mt-4 list-disc space-y-2 pl-5 text-sm leading-6 marker:text-primary">
          {uses.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>

        <h2 className="mt-8 font-display text-2xl">Third parties</h2>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">
          Your information is never sold to third parties.
        </p>

        <h2 className="mt-8 font-display text-2xl">Data deletion</h2>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">
          You can request data deletion at any time by messaging the Quantum-Engraving Mildura
          Facebook Page.
        </p>

        <h2 className="mt-8 font-display text-2xl">Contact</h2>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">
          Quantum Engraving is in Mildura, VIC 3500, Australia. For privacy questions, email{" "}
          <a
            href="mailto:quantum.engravings@gmail.com"
            className="text-brass underline-offset-4 hover:underline"
          >
            quantum.engravings@gmail.com
          </a>{" "}
          or call{" "}
          <a href="tel:+61466716023" className="text-brass underline-offset-4 hover:underline">
            0466 716 023
          </a>
          .
        </p>

        <p className="mt-8 border-t border-border pt-5 text-xs tracking-[0.16em] text-brass uppercase">
          Quantum Engraving, Mildura, VIC, Australia
        </p>
      </article>
    </main>
  );
}
