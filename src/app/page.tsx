import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";

import { Mark } from "@/components/brand";
import { publishedGalleryItems } from "@/lib/gallery";
import { googleReviewUrl } from "@/lib/reviews";

export const metadata: Metadata = {
  title: "Precision Custom Laser Engraving in Mildura, VIC | Quantum Engraving",
  description:
    "Quantum Engraving in Mildura, VIC 3500, Australia engraves custom gifts, homewares, drinkware, and local business items on an xTool M2 20W. Transparent AUD pricing, PayID, and local pickup.",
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
    title: "Start a design on the website",
    body: "Open the designer, pick a blank (or your own item), and place your text and artwork. Prefer to chat first? Message us on Facebook.",
  },
  {
    number: "2",
    title: "Preview and confirm your layout",
    body: "Check the live preview, send the order, and we will reply with your PayID reference.",
  },
  {
    number: "3",
    title: "Pay by PayID and collect in Mildura, usually same day",
    body: "PayID 0466 716 023, reference QE-xxxx. Engraving begins once payment is received. Pickup in Mildura, VIC.",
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

const designButtonClass =
  "inline-flex h-12 min-h-12 items-center justify-center rounded-full bg-[#f2af48] px-6 text-base font-bold text-[#140e0a] transition hover:bg-[#eccd8c] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2af48]";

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
            <a href="#gallery" className={linkClass}>
              Our work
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
              href="/design"
              className="hidden h-9 min-h-9 items-center justify-center rounded-full bg-[#f2af48] px-4 text-sm font-bold text-[#140e0a] transition hover:bg-[#eccd8c] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2af48] lg:inline-flex"
            >
              Design here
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

      <main id="content" className="relative mx-auto flex w-full max-w-6xl flex-1 flex-col px-4 pb-24 lg:pb-0">
        <section className="grid gap-10 py-14 sm:py-20 lg:grid-cols-[minmax(0,1.4fr)_minmax(16rem,0.8fr)] lg:items-end">
          <div>
            <p className="text-[11px] font-medium tracking-[0.22em] text-[#eccd8c] uppercase">
              Mildura, VIC laser workshop
            </p>
            <h1 className="mt-4 max-w-3xl font-display text-4xl leading-[1.05] text-[#f4efe6] sm:text-6xl">
              Precision Custom Laser Engraving in Mildura, VIC
            </h1>
            <p className="mt-5 max-w-2xl text-base leading-7 text-[#e7d7c3] sm:text-lg">
              Custom gifts, homewares, drinkware, and local business engraving crafted on our xTool M2 20W,
              usually same-day turnaround with local Mildura pickup.
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Link href="/design" className={designButtonClass}>
                Design here
              </Link>
              <a
                href="#pricing"
                className="inline-flex h-12 items-center justify-center rounded-full border border-[#eccd8c]/45 px-6 text-base font-medium text-[#eccd8c] transition hover:border-[#f2af48] hover:text-[#f2af48] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2af48]"
              >
                View Pricing
              </a>
            </div>
            <p className="mt-4 text-sm text-[#e7d7c3]">
              Prefer to chat first?{" "}
              <a
                href="https://m.me/1191214420747962"
                className="font-medium text-[#f2af48] underline-offset-4 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2af48]"
              >
                Message us on Facebook
              </a>
            </p>
          </div>
          <aside className="rounded-3xl border border-[#eccd8c]/20 bg-[#211912] p-6 shadow-[0_30px_80px_-40px_rgba(0,0,0,0.85)]">
            <p className="text-[11px] font-medium tracking-[0.18em] text-[#eccd8c] uppercase">Workshop</p>
            <dl className="mt-4 space-y-4 text-sm leading-6">
              <div>
                <dt className="text-[#cbb89a]">Machine</dt>
                <dd className="text-base text-[#f4efe6]">xTool M2 20W</dd>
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

        <Suspense fallback={<section className="scroll-mt-24 border-t border-[#eccd8c]/15 py-14" />}>
          <WorkshopGallery />
        </Suspense>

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
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-[#eccd8c]/15 bg-[#140e0a]/95 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur lg:hidden">
        <Link href="/design" className={`${designButtonClass} w-full`}>
          Design here
        </Link>
      </div>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(businessJsonLd) }} />
    </div>
  );
}

async function WorkshopGallery() {
  await connection();
  const gallery = publishedGalleryItems();
  const googleReview = googleReviewUrl();
  return (
    <section id="gallery" className="scroll-mt-24 border-t border-[#eccd8c]/15 py-14 sm:py-16">
      <div className="max-w-2xl">
        <p className="text-[11px] font-medium tracking-[0.22em] text-[#eccd8c] uppercase">Made in Mildura</p>
        <h2 className="mt-3 font-display text-3xl leading-tight text-balance sm:text-5xl">
          Recent work from our Mildura workshop
        </h2>
        <p className="mt-4 text-base leading-7 text-[#e7d7c3]">
          A few recently collected pieces from the workshop. Every job is engraved to order.
        </p>
      </div>
      {gallery.length > 0 ? (
        <ul className="mt-8 grid grid-cols-2 gap-4 lg:grid-cols-3">
          {gallery.map((item) => (
            <li key={item.id} className="overflow-hidden rounded-3xl border border-[#eccd8c]/20 bg-[#211912]">
              {/* Real workshop photos are served from /public/gallery. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={item.image} alt={item.alt} className="aspect-[4/3] w-full object-cover" />
              <div className="p-4">
                <p className="inline-flex rounded-full bg-[#2f2721] px-2 py-1 text-[10px] font-medium tracking-[0.14em] text-[#eccd8c] uppercase">
                  {item.itemType}
                </p>
                <p className="mt-2 text-sm text-[#f4efe6]">{item.caption}</p>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <div className="mt-8 rounded-3xl border border-dashed border-[#eccd8c]/30 px-6 py-10 text-[#b6a996]">
          <h3 className="font-display text-2xl text-[#f4efe6]">Workshop photos coming soon</h3>
          <p className="mt-3 max-w-xl text-sm leading-6">
            Finished pieces from our Mildura workshop will appear here. In the meantime, start a design or message us
            on Facebook.
          </p>
          <div className="mt-5 flex flex-wrap gap-4 text-sm">
            <Link href="/design" className="font-semibold text-[#f2af48] underline-offset-4 hover:underline">
              Design here
            </Link>
            <a href="https://m.me/1191214420747962" className="font-semibold text-[#f2af48] underline-offset-4 hover:underline">
              Message us on Facebook
            </a>
          </div>
        </div>
      )}
      <div className="mt-6 rounded-3xl border border-[#eccd8c]/20 bg-[#241b14] p-6">
        <h3 className="font-display text-2xl">Picked up a piece? Leave an honest review</h3>
        <p className="mt-2 max-w-xl text-sm leading-6 text-[#e7d7c3]">
          If you have a moment, an honest review helps other Mildura locals find us. Tell it as it was.
        </p>
        <div className="mt-4 flex flex-wrap gap-3">
          <a href="https://www.facebook.com/1191214420747962/reviews" className={designButtonClass}>
            Review on Facebook
          </a>
          {googleReview ? (
            <a
              href={googleReview}
              className="inline-flex min-h-10 items-center justify-center rounded-full border border-[#eccd8c]/45 px-5 text-sm font-semibold text-[#eccd8c]"
            >
              Review on Google
            </a>
          ) : null}
        </div>
      </div>
    </section>
  );
}
