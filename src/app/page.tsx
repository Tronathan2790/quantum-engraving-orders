import type { Metadata } from "next";
import Link from "next/link";

import { Mark } from "@/components/brand";

export const metadata: Metadata = {
  title: "Precision Custom Laser Engraving in Mildura, VIC | Quantum Engraving",
  description:
    "Quantum Engraving in Mildura, VIC 3500, Australia engraves custom gifts, homewares, drinkware, and local business items on an xTool M2 Ultra. Transparent AUD pricing, PayID, and local pickup.",
  robots: { index: true, follow: true },
  openGraph: {
    title: "Precision Custom Laser Engraving in Mildura, VIC",
    description:
      "Custom gifts, homewares, drinkware, and local business engraving in Mildura, VIC. Transparent AUD pricing and local pickup.",
    type: "website",
    locale: "en_AU",
    siteName: "Quantum Engraving",
  },
};

const products = [
  {
    name: "Engraved Wine Glass (Halo 300 ml)",
    note: "Names, dates, and short lines on a 300 ml glass.",
    price: "$19 AUD",
  },
  {
    name: "Engraved Bamboo Chopping Board (44 x 28 cm large)",
    note: "A large board for a family name, a recipe line, or a house gift.",
    price: "$49 AUD",
  },
  {
    name: "Engraved Insulated Tumbler (Marquee 1.2 L)",
    note: "A 1.2 L tumbler for a name, a logo, or a short message.",
    price: "$49 AUD",
  },
  {
    name: "Engraved Timber Coaster (100 x 100 mm)",
    note: "A square timber coaster for a monogram or a short line.",
    price: "$15 AUD",
  },
  {
    name: "Custom Bottle Opener & Bring-Your-Own Items",
    note: "Bottle openers and items you bring in. We quote the job before engraving.",
    price: "Custom Quote",
  },
] as const;

const steps = [
  {
    number: "1",
    title: "Message Quantum-Engraving Mildura on Facebook",
    body: "Tell us the item, the wording, and when you would like to collect it in Mildura.",
  },
  {
    number: "2",
    title: "Preview and position your custom text/artwork with our interactive designer link",
    body: "We send a private designer link so you can place your text and artwork on the item before we engrave it.",
  },
  {
    number: "3",
    title: "Pay upfront via PayID and collect locally in Mildura, usually same day",
    body: "After you confirm the design, pay by PayID and pick up from our Mildura workshop. Most jobs are ready the same day.",
  },
] as const;

const businessJsonLd = {
  "@context": "https://schema.org",
  "@type": "LocalBusiness",
  name: "Quantum Engraving",
  description:
    "Precision custom laser engraving in Mildura, VIC 3500, Australia. Custom gifts, homewares, drinkware, and local business engraving.",
  telephone: "+61466716023",
  email: "quantum.engravings@gmail.com",
  currenciesAccepted: "AUD",
  paymentAccepted: "PayID",
  address: {
    "@type": "PostalAddress",
    addressLocality: "Mildura",
    addressRegion: "VIC",
    postalCode: "3500",
    addressCountry: "AU",
  },
  areaServed: "Mildura, VIC, Australia",
  sameAs: ["https://www.facebook.com/1191214420747962"],
};

const linkClass =
  "text-sm text-[#f4efe6] transition hover:text-[#f2af48] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f2af48]";

export default function HomePage() {
  return (
    <div className="relative flex min-h-screen flex-1 flex-col bg-[#140e0a] text-[#f4efe6]">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[32rem] bg-[radial-gradient(ellipse_at_top_right,rgba(242,175,72,0.18),transparent_58%)]"
      />
      <a
        href="#content"
        className="sr-only focus:not-sr-only focus:absolute focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-[#211912] focus:px-3 focus:py-2"
      >
        Skip to content
      </a>

      <header className="relative z-20 border-b border-[#eccd8c]/15 bg-[#140e0a]/95 backdrop-blur">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
          <Link href="/" className="flex items-center gap-3 rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f2af48]">
            <Mark className="size-11 shrink-0" />
            <span>
              <span className="block text-[11px] font-medium tracking-[0.22em] text-[#eccd8c] uppercase">
                Mildura, VIC
              </span>
              <span className="block font-display text-2xl leading-none sm:text-[1.7rem]">Quantum Engraving</span>
            </span>
          </Link>
          <nav aria-label="Primary" className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <a href="#pricing" className={linkClass}>
              Services & Pricing
            </a>
            <a href="#how-it-works" className={linkClass}>
              How It Works
            </a>
            <a href="#contact" className={linkClass}>
              Contact
            </a>
            <Link href="/privacy" className={linkClass}>
              Privacy Policy
            </Link>
            <Link
              href="/admin"
              className="text-sm text-[#cbb89a] transition hover:text-[#f2af48] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f2af48] sm:border-l sm:border-[#eccd8c]/25 sm:pl-4"
            >
              Workshop Login
            </Link>
          </nav>
        </div>
      </header>

      <main id="content" className="relative mx-auto flex w-full max-w-6xl flex-1 flex-col px-4">
        <section className="grid gap-10 py-14 sm:py-20 lg:grid-cols-[minmax(0,1.4fr)_minmax(16rem,0.8fr)] lg:items-end">
          <div>
            <p className="text-[11px] font-medium tracking-[0.22em] text-[#eccd8c] uppercase">
              Mildura, VIC laser workshop
            </p>
            <h1 className="mt-4 max-w-3xl font-display text-4xl leading-[1.05] text-[#f4efe6] sm:text-6xl">
              Precision Custom Laser Engraving in Mildura, VIC
            </h1>
            <p className="mt-5 max-w-2xl text-base leading-7 text-[#e7d7c3] sm:text-lg">
              Custom gifts, homewares, drinkware, and local business engraving crafted on our xTool M2 Ultra,
              usually same-day turnaround with local Mildura pickup.
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <a
                href="https://m.me/1191214420747962"
                className="inline-flex h-12 items-center justify-center rounded-full bg-[#f2af48] px-6 text-base font-semibold text-[#211912] transition hover:bg-[#eccd8c] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2af48]"
              >
                Message Us on Facebook
              </a>
              <a
                href="#pricing"
                className="inline-flex h-12 items-center justify-center rounded-full border border-[#eccd8c]/45 px-6 text-base font-medium text-[#eccd8c] transition hover:border-[#f2af48] hover:text-[#f2af48] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2af48]"
              >
                View Pricing
              </a>
            </div>
          </div>
          <aside className="rounded-3xl border border-[#eccd8c]/20 bg-[#211912] p-6 shadow-[0_30px_80px_-40px_rgba(0,0,0,0.85)]">
            <p className="text-[11px] font-medium tracking-[0.18em] text-[#eccd8c] uppercase">Workshop</p>
            <dl className="mt-4 space-y-4 text-sm leading-6">
              <div>
                <dt className="text-[#cbb89a]">Machine</dt>
                <dd className="text-base text-[#f4efe6]">xTool M2 Ultra</dd>
              </div>
              <div>
                <dt className="text-[#cbb89a]">Turnaround</dt>
                <dd className="text-base text-[#f4efe6]">Usually same day</dd>
              </div>
              <div>
                <dt className="text-[#cbb89a]">Pickup</dt>
                <dd className="text-base text-[#f4efe6]">Local Mildura pickup</dd>
              </div>
              <div>
                <dt className="text-[#cbb89a]">Payment</dt>
                <dd className="text-base text-[#f4efe6]">PayID, upfront, in AUD</dd>
              </div>
            </dl>
          </aside>
        </section>

        <section id="pricing" className="scroll-mt-24 border-t border-[#eccd8c]/15 py-14 sm:py-16">
          <div className="max-w-2xl">
            <p className="text-[11px] font-medium tracking-[0.22em] text-[#eccd8c] uppercase">Mildura launch list</p>
            <h2 className="mt-3 font-display text-3xl leading-tight text-balance sm:text-5xl">
              Services & Local Launch Pricing
            </h2>
            <p className="mt-4 text-base leading-7 text-[#e7d7c3]">
              Clear prices in Australian dollars for local Mildura pickup. Bring-your-own items and extra artwork
              are quoted before you pay.
            </p>
          </div>
          <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-6">
            {products.map((product, index) => (
              <li key={product.name} className={`lg:col-span-2 ${index === 3 ? "lg:col-start-2" : ""}`}>
                <article className="flex h-full flex-col rounded-3xl border border-[#eccd8c]/20 bg-[#211912] p-6">
                  <h3 className="font-display text-2xl leading-tight text-[#f4efe6]">{product.name}</h3>
                  <p className="mt-3 flex-1 text-sm leading-6 text-[#e7d7c3]">{product.note}</p>
                  <p className="mt-6 font-display text-3xl text-[#f2af48]">{product.price}</p>
                </article>
              </li>
            ))}
          </ul>
        </section>

        <section id="how-it-works" className="scroll-mt-24 border-t border-[#eccd8c]/15 py-14 sm:py-16">
          <div className="max-w-2xl">
            <p className="text-[11px] font-medium tracking-[0.22em] text-[#eccd8c] uppercase">From message to pickup</p>
            <h2 className="mt-3 font-display text-3xl leading-tight text-balance sm:text-5xl">How Ordering Works</h2>
          </div>
          <ol className="mt-8 grid gap-4 lg:grid-cols-3">
            {steps.map((step) => (
              <li key={step.number} className="rounded-3xl border border-[#eccd8c]/20 bg-[#211912] p-6">
                <p className="flex size-10 items-center justify-center rounded-full border border-[#f2af48]/50 font-display text-lg text-[#f2af48]">
                  {step.number}
                </p>
                <h3 className="mt-4 font-display text-2xl leading-tight">{step.title}</h3>
                <p className="mt-3 text-sm leading-6 text-[#e7d7c3]">{step.body}</p>
              </li>
            ))}
          </ol>
        </section>

        <section id="contact" className="scroll-mt-24 border-t border-[#eccd8c]/15 py-14 sm:py-16">
          <div className="grid gap-8 rounded-3xl border border-[#eccd8c]/20 bg-[#211912] p-6 sm:p-8 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
            <div>
              <p className="text-[11px] font-medium tracking-[0.22em] text-[#eccd8c] uppercase">Visit and message</p>
              <h2 className="mt-3 font-display text-3xl leading-tight text-balance sm:text-5xl">Contact & Business Info</h2>
              <p className="mt-4 text-base leading-7 text-[#e7d7c3]">
                Quantum Engraving is a local laser engraving workshop in Mildura. Message the Facebook Page to start
                an order, or use the details here for business and privacy questions.
              </p>
            </div>
            <address className="not-italic">
              <dl className="grid gap-5 sm:grid-cols-2">
                <div>
                  <dt className="text-[11px] font-medium tracking-[0.16em] text-[#eccd8c] uppercase">Business name</dt>
                  <dd className="mt-1 text-lg text-[#f4efe6]">Quantum Engraving</dd>
                </div>
                <div>
                  <dt className="text-[11px] font-medium tracking-[0.16em] text-[#eccd8c] uppercase">Location</dt>
                  <dd className="mt-1 text-lg text-[#f4efe6]">Mildura, VIC 3500, Australia</dd>
                </div>
                <div>
                  <dt className="text-[11px] font-medium tracking-[0.16em] text-[#eccd8c] uppercase">Email</dt>
                  <dd className="mt-1 text-lg">
                    <a
                      href="mailto:quantum.engravings@gmail.com"
                      className="text-[#f2af48] underline-offset-4 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2af48]"
                    >
                      quantum.engravings@gmail.com
                    </a>
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] font-medium tracking-[0.16em] text-[#eccd8c] uppercase">Phone</dt>
                  <dd className="mt-1 text-lg">
                    <a
                      href="tel:+61466716023"
                      className="text-[#f2af48] underline-offset-4 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2af48]"
                    >
                      0466 716 023
                    </a>
                  </dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-[11px] font-medium tracking-[0.16em] text-[#eccd8c] uppercase">Facebook</dt>
                  <dd className="mt-1 text-lg">
                    <a
                      href="https://www.facebook.com/1191214420747962"
                      className="text-[#f2af48] underline-offset-4 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2af48]"
                    >
                      Quantum-Engraving Mildura
                    </a>
                  </dd>
                </div>
              </dl>
            </address>
          </div>
        </section>
      </main>

      <footer className="relative border-t border-[#eccd8c]/15">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-10 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="font-display text-2xl">Quantum Engraving</p>
            <p className="mt-2 text-sm text-[#e7d7c3]">Mildura, VIC 3500, Australia</p>
            <p className="mt-4 text-sm text-[#cbb89a]">
              Copyright Quantum Engraving - Mildura, VIC 3500, Australia
            </p>
          </div>
          <nav aria-label="Footer" className="flex flex-wrap gap-x-5 gap-y-2">
            <Link href="/privacy" className={linkClass}>
              Privacy Policy
            </Link>
            <Link href="/admin" className={linkClass}>
              Workshop Admin
            </Link>
          </nav>
        </div>
      </footer>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(businessJsonLd) }} />
    </div>
  );
}
