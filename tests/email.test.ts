import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

import { POST as createLink } from "@/app/api/design-links/route";
import { POST as submitDesign } from "@/app/api/design/[token]/submit/route";
import { GET as previewPng } from "@/app/api/email/preview/[token]/route";
import { POST as sendEmail } from "@/app/api/orders/[id]/email/route";
import { POST as markPayment } from "@/app/api/orders/[id]/payment/route";
import { PATCH } from "@/app/api/orders/[id]/route";
import { POST } from "@/app/api/orders/route";
import { orderConfirmationTemplate, paidInvoiceTemplate } from "@/emails/templates";
import { BLANKS } from "@/lib/catalog";
import {
  EMAIL_EVENTS_INDEX,
  POSTGRES_EMAIL_ALTERS,
  POSTGRES_EMAIL_EVENTS,
  PREVIEW_TOKEN_INDEX,
  getDb,
  resetDbForTests,
} from "@/lib/db";
import { initialLayers } from "@/lib/design-geometry";
import { deliverOrderEmail, listOrderEmailEvents } from "@/lib/email";
import {
  businessAbn,
  escapeHtml,
  gstRegistered,
  publicBaseUrl,
  renderOrderConfirmation,
  renderPaidInvoice,
  sanitizeHeader,
} from "@/lib/email-render";
import { proxy } from "@/proxy";
import { resetRateLimitsForTests } from "@/lib/rate-limit";
import type { Order } from "@/lib/types";
import { createOrderSchema, optionalEmail, updateOrderSchema } from "@/lib/validation";

const TINY_PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

function request(pathName: string, init: RequestInit = {}) {
  return new Request(new URL(pathName, "http://localhost"), init);
}

function bearer(init: RequestInit = {}): RequestInit {
  return {
    ...init,
    headers: { ...(init.headers ?? {}), authorization: "Bearer test-key" },
  };
}

function jsonBody(pathName: string, body: unknown, init: RequestInit = {}) {
  return request(pathName, {
    ...bearer(init),
    method: init.method ?? "POST",
    headers: {
      "content-type": "application/json",
      ...(bearer(init).headers ?? {}),
    },
    body: JSON.stringify(body),
  });
}

const sample = {
  customerName: "Amelia Brooks",
  itemName: "Brass pet tag",
  quantity: 1,
  priceAud: 24,
  paymentStatus: "pending_payment" as const,
};

function nonAscii(value: string): string[] {
  return [...value].filter((char) => char.charCodeAt(0) > 127);
}

function orderFixture(overrides: Partial<Order> = {}): Order {
  return {
    id: "order-1",
    orderNumber: "QE-1042",
    customerName: "Sarah Murray",
    customerEmail: "sarah@example.com",
    customerPsid: null,
    messengerThreadId: null,
    itemSku: "QE-BB-L",
    itemName: "Bamboo Board (44 x 28 cm large)",
    quantity: 1,
    engravingText: "The Murrays\nest. 2026",
    notes: null,
    priceAud: 49,
    paymentStatus: "pending_payment",
    paymentReference: "QE-1042",
    payIdStatus: "unpaid",
    amountDueCents: 4900,
    paidAt: "2026-12-01T20:30:00.000Z",
    designSpecs: {
      itemSku: "QE-BB-L",
      text: "The Murrays\nest. 2026",
      font: { id: "great-vibes", label: "Elegant Calligraphy", family: "Great Vibes" },
      motif: { id: "botanical-wreath", label: "Botanical Wreath", threshold: null },
      layout: {
        text: { cxMm: 220, cyMm: 140, widthMm: 160, heightMm: 16, rotationDeg: 0 },
        motif: { cxMm: 220, cyMm: 180, widthMm: 110, heightMm: 110, rotationDeg: 0 },
      },
      safeAreaStatus: "inside",
      customerNote: null,
    },
    designPreviewPng: TINY_PNG,
    previewPublicToken: "ab".repeat(32),
    engravingDetails: null,
    giftWrap: false,
    giftWrapPriceAud: 0,
    channel: null,
    reviewNudgeSentAt: null,
    reviewNudgeDueAt: null,
    orderItems: null,
    priceDisplay: null,
    confirmationEmailStatus: null,
    confirmationEmailSentAt: null,
    invoiceEmailStatus: null,
    invoiceEmailSentAt: null,
    lastEmailError: null,
    status: "pending",
    pickupNote: null,
    webhookStatus: null,
    webhookError: null,
    createdAt: "2026-12-01T20:00:00.000Z",
    updatedAt: "2026-12-01T20:00:00.000Z",
    completedAt: null,
    ...overrides,
  };
}

describe("email validation", () => {
  it("trims, lowercases, and rejects header injection", () => {
    expect(optionalEmail().parse("  Sarah@Example.com  ")).toBe("sarah@example.com");
    expect(optionalEmail().parse("")).toBeNull();
    expect(optionalEmail().parse(null)).toBeNull();
    expect(optionalEmail().parse(undefined)).toBeUndefined();
    expect(sanitizeHeader("sarah@example.com\r\nBcc: evil@example.com")).toBe("sarah@example.comBcc: evil@example.com");

    for (const attack of [
      "sarah@example.com\r\nBcc: evil@example.com",
      "sarah@example.com\nBcc: evil@example.com",
      "\r\nBcc: evil@example.com",
      "sarah@example.com\u0000",
    ]) {
      expect(createOrderSchema.safeParse({ ...sample, customerEmail: attack }).success).toBe(false);
      expect(updateOrderSchema.safeParse({ customerEmail: attack }).success).toBe(false);
    }

    expect(createOrderSchema.safeParse({ ...sample, customerEmail: "not-an-email" }).success).toBe(false);
    expect(updateOrderSchema.safeParse({ customerEmail: "not-an-email" }).success).toBe(false);
    expect(createOrderSchema.safeParse({ ...sample }).success).toBe(true);
    expect(createOrderSchema.safeParse({ ...sample, customerEmail: null }).success).toBe(true);
    const parsed = createOrderSchema.parse({ ...sample, customerEmail: "  Sarah@Example.com " });
    expect(parsed.customerEmail).toBe("sarah@example.com");
  });
});

describe("email templates", () => {
  beforeEach(() => {
    delete process.env.BUSINESS_ABN;
    delete process.env.GST_REGISTERED;
    process.env.PUBLIC_BASE_URL = "https://quantum-engraving.test";
  });

  afterEach(() => {
    delete process.env.BUSINESS_ABN;
    delete process.env.GST_REGISTERED;
    delete process.env.PUBLIC_BASE_URL;
  });

  it("escapes customer content and keeps the HTML ASCII", () => {
    const nasty = orderFixture({
      customerName: `<script>alert("x")</script> & Co`,
      itemSku: null,
      itemName: `<img src=x onerror=alert(1)>`,
      engravingText: `a<b>'"&\ndata:image/png;base64,AAAA`,
      designSpecs: null,
      designPreviewPng: null,
      previewPublicToken: null,
    });
    const rendered = renderOrderConfirmation(nasty);
    expect(rendered.html).not.toContain("<script");
    expect(rendered.html).not.toContain("<img src=x");
    expect(rendered.html).not.toMatch(/src\s*=\s*["']data:/i);
    expect(rendered.html).toContain("&lt;script&gt;");
    expect(rendered.html).toContain("&amp;");
    expect(rendered.html).toContain("&#39;");
    expect(rendered.html).toContain("&quot;");
    expect(rendered.html).toContain("data:image/png;base64,AAAA");
    expect(rendered.html).not.toContain("{{");
    expect(nonAscii(rendered.html)).toEqual([]);
    expect(rendered.subject).toBe("Order QE-1042 received - pay via PayID to start engraving");
    expect(rendered.text).toContain("QE-1042");
    expect(rendered.text).toContain("0466 716 023");
    expect(rendered.text).toContain("$49.00 AUD");

    const accented = renderOrderConfirmation(orderFixture({ customerName: "José Murray" }));
    expect(accented.html).toContain("Jos&#233;");
    expect(nonAscii(accented.html)).toEqual([]);
    expect(escapeHtml(`<&>"'`)).toBe("&lt;&amp;&gt;&quot;&#39;");
  });

  it("renders the confirmation from catalogue data and omits a missing preview", () => {
    const withPreview = renderOrderConfirmation(orderFixture());
    expect(withPreview.html).toContain("Bamboo Board (44 x 28 cm large)");
    expect(withPreview.html).toContain("QE-BB-L  |  Qty 1");
    expect(withPreview.html).toContain("&quot;The Murrays / est. 2026&quot;");
    expect(withPreview.html).toContain("Elegant Calligraphy (16 mm)");
    expect(withPreview.html).toContain("Botanical Wreath (110 x 110 mm)");
    expect(withPreview.html).toContain("180 x 120 mm");
    expect(withPreview.html).toContain("https://quantum-engraving.test/api/email/preview/" + "ab".repeat(32) + ".png");
    expect(withPreview.html).toContain("https://quantum-engraving.test/email/logo-laser-emblem-144.png");
    expect(withPreview.html).toContain("ORDER RECEIVED");
    expect(withPreview.html).toContain("#f2af48");
    expect(withPreview.html).not.toContain("data:image");
    expect(withPreview.html).toContain("Pay $49.00 AUD to Quantum Engraving (PayID 0466 716 023) using reference QE-1042");
    expect(nonAscii(withPreview.html)).toEqual([]);
    expect(orderConfirmationTemplate).toBe(readFileSync("src/emails/order-confirmation.html", "utf8"));
    expect(nonAscii(readFileSync("src/emails/order-confirmation.html", "utf8"))).toEqual([]);

    const without = renderOrderConfirmation(
      orderFixture({ designPreviewPng: null, previewPublicToken: null, designSpecs: null, engravingText: "Milo" }),
    );
    expect(without.html).not.toContain("/api/email/preview/");
    expect(without.html).not.toContain("width=\"200\"");
    expect(without.html).toContain("QE-1042");
    expect(without.html).toContain("&quot;Milo&quot;");
  });

  it("toggles the ABN line and invoice heading from env", () => {
    expect(businessAbn()).toBeNull();
    expect(gstRegistered()).toBe(false);
    const plain = renderPaidInvoice(orderFixture());
    expect(plain.subject).toBe("Invoice / receipt QE-1042 - paid");
    expect(plain.html).toContain("INVOICE / RECEIPT");
    expect(plain.html).not.toMatch(/tax invoice/i);
    expect(plain.html).not.toMatch(/\bGST\b/);
    expect(plain.html).toContain("Total Paid (AUD)");
    expect(plain.html).toContain("$0.00");
    expect(plain.html).toContain("2 Dec 2026");
    expect(plain.html).not.toContain("ABN");
    expect(plain.text).toContain("Total Paid (AUD)");
    expect(plain.text).not.toMatch(/\bGST\b/);
    expect(nonAscii(plain.html)).toEqual([]);
    expect(paidInvoiceTemplate).toBe(readFileSync("src/emails/paid-invoice-receipt.html", "utf8"));
    expect(nonAscii(readFileSync("src/emails/paid-invoice-receipt.html", "utf8"))).toEqual([]);

    process.env.BUSINESS_ABN = "  18 360 168 512  ";
    const withAbn = renderPaidInvoice(orderFixture());
    expect(withAbn.html).toContain("ABN: 18 360 168 512");
    expect(withAbn.html).toContain("INVOICE / RECEIPT");
    expect(withAbn.html).not.toMatch(/tax invoice/i);
    expect(withAbn.text).toContain("ABN: 18 360 168 512");

    process.env.GST_REGISTERED = "true";
    const tax = renderPaidInvoice(orderFixture());
    expect(tax.subject).toBe("Tax invoice / receipt QE-1042 - paid");
    expect(tax.html).toContain("TAX INVOICE / RECEIPT");
    expect(tax.html).toContain("ABN: 18 360 168 512");
    expect(tax.html).toContain("Total Paid (AUD)");
    expect(tax.html).not.toMatch(/\bGST\b/);
    expect(tax.text).toContain("TAX INVOICE / RECEIPT");

    process.env.GST_REGISTERED = "false";
    const stillPlain = renderPaidInvoice(orderFixture());
    expect(stillPlain.html).not.toMatch(/tax invoice/i);
  });

  it("itemizes tray lines in the confirmation and the paid receipt", () => {
    const specs = orderFixture().designSpecs;
    if (!specs) throw new Error("missing specs");
    const nasty = `QA BYO <script>alert("x")</script>`;
    const order = orderFixture({
      itemSku: null,
      itemName: "2 engraved items",
      quantity: 2,
      giftWrap: true,
      giftWrapPriceAud: 7,
      amountDueCents: 5600,
      priceAud: 56,
      priceDisplay: "$56.00 AUD + Quote",
      engravingText: "QA Test",
      designSpecs: { ...specs, text: "QA Test" },
      orderItems: [
        {
          lineId: "line_1",
          sku: "QE-BB-L",
          name: "Bamboo Board (44 x 28 cm large)",
          quantity: 1,
          text: "QA Test",
          fontLabel: "Elegant Calligraphy",
          motifLabel: null,
          giftWrap: false,
          baseCents: 4900,
          coverageCents: 0,
          coverageLabel: "Small",
          wrapCents: 0,
          lineCents: 4900,
          quote: false,
          previewPng: null,
          byo: null,
          specs: { ...specs, text: "QA Test" },
        },
        {
          lineId: "line_2",
          sku: null,
          name: "Your Own Item",
          quantity: 1,
          text: nasty,
          fontLabel: "Elegant Calligraphy",
          motifLabel: null,
          giftWrap: true,
          baseCents: null,
          coverageCents: 0,
          coverageLabel: "",
          wrapCents: 700,
          lineCents: null,
          quote: true,
          previewPng: null,
          byo: null,
          specs: { ...specs, itemSku: "BYO", text: nasty, motif: null },
        },
      ],
    });

    const confirmation = renderOrderConfirmation(order);
    expect(confirmation.html).toContain("Text: &quot;QA Test&quot;");
    expect(confirmation.html).toContain("Text: &quot;QA BYO");
    expect(confirmation.html).toContain("&lt;script&gt;");
    expect(confirmation.html).not.toContain("<script");
    expect(confirmation.html).not.toContain(">Text:</strong>");
    expect(confirmation.text).toContain('Text: "QA Test"');
    expect(confirmation.text).toContain('Text: "QA BYO');
    expect(confirmation.text).not.toMatch(/^Engraving:/m);
    expect(confirmation.text).toContain("Quote + $7.00 AUD");

    const receipt = renderPaidInvoice(order);
    expect(receipt.text.match(/Qty:/g)).toHaveLength(2);
    expect(receipt.text.match(/Unit price:/g)).toHaveLength(2);
    expect(receipt.text.match(/Line total:/g)).toHaveLength(2);
    expect(receipt.text).not.toContain("Qty: 2");
    expect(receipt.text).not.toContain("Unit price: $24.50");
    expect(receipt.text).toContain("Qty: 1");
    expect(receipt.text).toContain("Unit price: $49.00");
    expect(receipt.text).toContain("Unit price: Quote");
    expect(receipt.text).toContain("Line total: $49.00 AUD");
    expect(receipt.text).toContain("Line total: Quote + $7.00 AUD");
    expect(receipt.text).toContain('Text: "QA Test"');
    expect(receipt.text).toContain('Text: "QA BYO');
    expect(receipt.html).toContain("Text: &quot;QA Test&quot;");
    expect(receipt.html).toContain("&lt;script&gt;");
    expect(receipt.html).not.toContain("<script");
    expect(receipt.html).toContain("Your 2 engraved items are now in the Quantum Engraving workshop queue");
    expect(receipt.html).not.toContain("items is now");
    expect(receipt.html).toContain("Total Paid (AUD)");
    expect(receipt.text).toContain("Total Paid (AUD): $56.00 AUD + Quote");

    const single = renderPaidInvoice(orderFixture());
    expect(single.text).toContain("Qty: 1");
    expect(single.text).toContain("Unit price: $49.00");
    expect(single.text).not.toContain("Line total:");
    expect(single.html).toContain("Your bamboo board is now");
    expect(single.html).not.toContain("bamboo board are now");
  });

  it("names every layer and itemises fees so the unit plus add-ons match", () => {
    const layout = {
      text: { cxMm: 40, cyMm: 40, widthMm: 30, heightMm: 10, rotationDeg: 0 },
      motif: { cxMm: 40, cyMm: 70, widthMm: 20, heightMm: 20, rotationDeg: 0 },
    };
    const specs = {
      ...orderFixture().designSpecs!,
      text: "Hello",
      font: { id: "great-vibes", label: "Elegant Calligraphy", family: "Great Vibes" },
      motif: { id: "hearts", label: "Hearts", threshold: null },
      layout,
      texts: [
        {
          id: "text-1",
          text: "Hello",
          font: { id: "great-vibes", label: "Elegant Calligraphy", family: "Great Vibes" },
          layout: layout.text,
        },
        {
          id: "text-2",
          text: "Again",
          font: { id: "outfit", label: "Clean Sans", family: "Outfit" },
          layout: { ...layout.text, cyMm: 55 },
        },
      ],
      motifs: [{ id: "motif-1", motifId: "hearts", label: "Hearts", layout: layout.motif }],
      pricing: {
        areaMm2: 1200,
        coverageLabel: "Medium" as const,
        coverageCents: 800,
        uploadCents: 1200,
        textFeeCents: 400,
        motifFeeCents: 0,
        wrapCents: 0,
        baseCents: 3900,
      },
    };
    const line = {
      lineId: "line_1",
      sku: "QE-BB-M",
      name: "Bamboo Board (24 x 24 cm)",
      quantity: 1,
      text: "Hello",
      fontLabel: "Elegant Calligraphy",
      motifLabel: "Hearts",
      giftWrap: false,
      baseCents: 3900,
      coverageCents: 800,
      coverageLabel: "Medium",
      wrapCents: 0,
      lineCents: 5100,
      quote: false,
      previewPng: null,
      byo: null,
      specs,
    };
    const order = orderFixture({
      itemSku: "QE-BB-M",
      itemName: "Bamboo Board (24 x 24 cm)",
      amountDueCents: 6300,
      priceAud: 63,
      designSpecs: specs,
      orderItems: [line],
    });
    const confirmation = renderOrderConfirmation(order);
    const receipt = renderPaidInvoice(order);
    for (const mail of [confirmation, receipt]) {
      expect(mail.text).toContain("Elegant Calligraphy");
      expect(mail.text).toContain("Clean Sans");
      expect(mail.text).toContain("Hearts");
      expect(mail.text).not.toContain("great-vibes");
      expect(mail.text).not.toContain("outfit");
      expect(mail.html).toContain("Clean Sans");
      expect(mail.html).toContain("Hearts");
    }
    expect(receipt.text).toContain("Unit price: $39.00");
    expect(receipt.text).toContain("Size (Medium): +$8.00 AUD");
    expect(receipt.text).toContain("Extra layers: +$4.00 AUD");
    expect(receipt.text).toContain("Artwork: +$12.00 AUD");
    expect(3900 + 800 + 400 + 1200).toBe(order.amountDueCents);
  });

  it("keeps email image links on https except for localhost", () => {
    process.env.PUBLIC_BASE_URL = "http://example.com";
    expect(publicBaseUrl()).toBe("https://quantum-engraving.com");
    process.env.PUBLIC_BASE_URL = "http://localhost:43123";
    expect(publicBaseUrl()).toBe("http://localhost:43123");
    process.env.PUBLIC_BASE_URL = "http://127.0.0.1:43123";
    expect(publicBaseUrl()).toBe("http://127.0.0.1:43123");
    process.env.PUBLIC_BASE_URL = "https://quantum-engraving.test/ignored";
    expect(publicBaseUrl()).toBe("https://quantum-engraving.test");
  });
});

describe("schema migration", () => {
  it("publishes idempotent Postgres email SQL", () => {
    expect(POSTGRES_EMAIL_ALTERS).toEqual([
      "ALTER TABLE orders ADD COLUMN IF NOT EXISTS customer_email TEXT",
      "ALTER TABLE orders ADD COLUMN IF NOT EXISTS preview_public_token TEXT",
      "ALTER TABLE orders ADD COLUMN IF NOT EXISTS confirmation_email_sent_at TIMESTAMPTZ",
      "ALTER TABLE orders ADD COLUMN IF NOT EXISTS invoice_email_sent_at TIMESTAMPTZ",
      "ALTER TABLE orders ADD COLUMN IF NOT EXISTS confirmation_email_status TEXT",
      "ALTER TABLE orders ADD COLUMN IF NOT EXISTS invoice_email_status TEXT",
      "ALTER TABLE orders ADD COLUMN IF NOT EXISTS last_email_error TEXT",
    ]);
    expect(POSTGRES_EMAIL_EVENTS).toContain("CREATE TABLE IF NOT EXISTS order_email_events");
    expect(POSTGRES_EMAIL_EVENTS).toContain("REFERENCES orders(id)");
    expect(EMAIL_EVENTS_INDEX).toContain("order_id, created_at DESC");
    expect(PREVIEW_TOKEN_INDEX).toContain("UNIQUE INDEX IF NOT EXISTS");
  });

  it("adds email columns to an existing SQLite database and backfills preview tokens", async () => {
    const directory = mkdtempSync(path.join(tmpdir(), "qe-email-"));
    const filename = path.join(directory, "orders.db");
    const seeded = new DatabaseSync(filename);
    seeded.exec(`
      CREATE TABLE orders (
        id TEXT PRIMARY KEY,
        order_number TEXT NOT NULL UNIQUE,
        customer_name TEXT NOT NULL,
        customer_psid TEXT,
        messenger_thread_id TEXT,
        item_sku TEXT,
        item_name TEXT NOT NULL,
        quantity INTEGER NOT NULL,
        engraving_text TEXT,
        notes TEXT,
        price_cents INTEGER NOT NULL,
        payment_status TEXT NOT NULL,
        status TEXT NOT NULL,
        pickup_note TEXT,
        webhook_status TEXT,
        webhook_error TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        completed_at TEXT,
        payment_reference TEXT,
        payid_status TEXT NOT NULL DEFAULT 'unpaid',
        amount_due_cents INTEGER,
        paid_at TEXT,
        design_specs TEXT,
        design_preview_png TEXT,
        engraving_details TEXT
      )
    `);
    seeded.exec(
      `INSERT INTO orders (
        id, order_number, customer_name, item_name, quantity, price_cents, payment_status, status,
        created_at, updated_at, design_preview_png
      ) VALUES ('with-preview', 'QE-9', 'Old Customer', 'Board', 1, 4900, 'pending_payment', 'pending',
        '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z', '${TINY_PNG}')`,
    );
    seeded.exec(
      `INSERT INTO orders (
        id, order_number, customer_name, item_name, quantity, price_cents, payment_status, status, created_at, updated_at
      ) VALUES ('no-preview', 'QE-8', 'Walk In', 'Tag', 1, 1000, 'pending_payment', 'pending',
        '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z')`,
    );
    seeded.close();

    await resetDbForTests();
    process.env.SQLITE_PATH = filename;
    try {
      const db = await getDb();
      const columns = await db.all<{ name: string }>("PRAGMA table_info(orders)");
      const names = new Set(columns.map((column) => column.name));
      for (const column of [
        "customer_email",
        "preview_public_token",
        "confirmation_email_sent_at",
        "invoice_email_sent_at",
        "confirmation_email_status",
        "invoice_email_status",
        "last_email_error",
      ]) {
        expect(names.has(column)).toBe(true);
      }
      const events = await db.get<{ name: string }>(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'order_email_events'",
      );
      expect(events?.name).toBe("order_email_events");
      const preview = await db.get<{ customer_email: string | null; preview_public_token: string | null }>(
        "SELECT customer_email, preview_public_token FROM orders WHERE id = 'with-preview'",
      );
      const plain = await db.get<{ customer_email: string | null; preview_public_token: string | null }>(
        "SELECT customer_email, preview_public_token FROM orders WHERE id = 'no-preview'",
      );
      expect(preview?.customer_email).toBeNull();
      expect(preview?.preview_public_token).toMatch(/^[a-f0-9]{64}$/);
      expect(plain?.customer_email).toBeNull();
      expect(plain?.preview_public_token).toBeNull();

      await resetDbForTests();
      const again = await getDb();
      const stable = await again.get<{ preview_public_token: string }>(
        "SELECT preview_public_token FROM orders WHERE id = 'with-preview'",
      );
      expect(stable?.preview_public_token).toBe(preview?.preview_public_token);
    } finally {
      await resetDbForTests();
      rmSync(directory, { recursive: true, force: true });
    }
  });
});

describe("transactional email delivery", () => {
  beforeEach(async () => {
    await resetDbForTests();
    resetRateLimitsForTests();
    process.env.SQLITE_PATH = ":memory:";
    process.env.ORDERS_API_KEY = "test-key";
    process.env.DASHBOARD_PASSWORD = "test-pass";
    process.env.SESSION_SECRET = "test-session-secret";
    process.env.PUBLIC_BASE_URL = "https://quantum-engraving.test";
    delete process.env.ORDER_COMPLETED_WEBHOOK_URL;
    delete process.env.ORDER_COMPLETED_WEBHOOK_SECRET;
    delete process.env.RESEND_API_KEY;
    delete process.env.BUSINESS_ABN;
    delete process.env.GST_REGISTERED;
    delete process.env.EMAIL_FROM;
    delete process.env.EMAIL_REPLY_TO;
    process.env.PUBLISH_WINE_GLASS = "true";
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "info").mockImplementation(() => {});
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ id: "msg_test" })));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    delete process.env.RESEND_API_KEY;
    delete process.env.PUBLIC_BASE_URL;
    delete process.env.PUBLISH_WINE_GLASS;
  });

  async function create(overrides: Record<string, unknown> = {}) {
    const response = await POST(jsonBody("/api/orders", { ...sample, ...overrides }));
    const body = (await response.json()) as Order & { error?: string };
    return { response, body };
  }

  function resendCalls() {
    return vi.mocked(fetch).mock.calls.filter((call) => String(call[0]).includes("api.resend.com"));
  }

  it("keeps the preview route public and orders protected", () => {
    const token = `${"ab".repeat(32)}.png`;
    const preview = proxy(new NextRequest(`http://localhost/api/email/preview/${token}`));
    expect(preview.status).toBe(200);
    expect(preview.headers.get("location")).toBeNull();
    const emblem = proxy(new NextRequest("http://localhost/email/logo-laser-emblem-144.png"));
    expect(emblem.status).toBe(200);
    const orders = proxy(new NextRequest("http://localhost/api/orders"));
    expect(orders.status).toBe(307);
    expect(orders.headers.get("location")).toBe("http://localhost/login");
    const bytes = readFileSync("public/email/logo-laser-emblem-144.png");
    expect([...bytes.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  });

  it("serves a tokenised preview and hides invalid or empty previews", async () => {
    const { payload } = await issueLink();
    const submitted = await submitDesign(
      request(`/api/design/${payload.token}/submit`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(designBody()),
      }),
      { params: Promise.resolve({ token: payload.token }) },
    );
    expect(submitted.status).toBe(201);
    const order = ((await submitted.json()) as { order: Order }).order;
    expect(order.previewPublicToken).toMatch(/^[a-f0-9]{64}$/);
    expect(order.customerEmail).toBeNull();
    expect(order.confirmationEmailStatus).toBe("skipped");
    expect(resendCalls()).toHaveLength(0);

    const token = order.previewPublicToken ?? "";
    const ok = await previewPng(request(`/api/email/preview/${token}.png`), {
      params: Promise.resolve({ token: `${token}.png` }),
    });
    expect(ok.status).toBe(200);
    expect(ok.headers.get("content-type")).toBe("image/png");
    expect(ok.headers.get("x-content-type-options")).toBe("nosniff");
    expect(ok.headers.get("cache-control")).toBe("private, max-age=3600");
    const bytes = Buffer.from(await ok.arrayBuffer());
    expect([...bytes.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

    const bare = await previewPng(request(`/api/email/preview/${token}`), {
      params: Promise.resolve({ token }),
    });
    expect(bare.status).toBe(200);

    const missing = await previewPng(request("/api/email/preview/abcd"), {
      params: Promise.resolve({ token: "abcd" }),
    });
    expect(missing.status).toBe(404);
    expect(await missing.text()).toBe("");

    const guessed = await previewPng(request(`/api/email/preview/${"cd".repeat(32)}`), {
      params: Promise.resolve({ token: "cd".repeat(32) }),
    });
    expect(guessed.status).toBe(404);

    const db = await getDb();
    await db.run("UPDATE orders SET design_preview_png = NULL WHERE id = ?", [order.id]);
    const gone = await previewPng(request(`/api/email/preview/${token}.png`), {
      params: Promise.resolve({ token: `${token}.png` }),
    });
    expect(gone.status).toBe(404);
  });

  it("rate limits preview token spraying", async () => {
    const headers = { "x-forwarded-for": "203.0.113.9" };
    for (let index = 0; index < 60; index += 1) {
      const response = await previewPng(request("/api/email/preview/nope", { headers }), {
        params: Promise.resolve({ token: "nope" }),
      });
      expect(response.status).toBe(404);
    }
    const blocked = await previewPng(request("/api/email/preview/nope", { headers }), {
      params: Promise.resolve({ token: "nope" }),
    });
    expect(blocked.status).toBe(429);
  });

  it("does not auto-send an admin order and rejects a broken address", async () => {
    process.env.RESEND_API_KEY = "re_test_key";
    const created = await create({ customerEmail: "  Sarah@Example.com " });
    expect(created.response.status).toBe(201);
    expect(created.body.customerEmail).toBe("sarah@example.com");
    expect(created.body.confirmationEmailStatus).toBeNull();
    expect(resendCalls()).toHaveLength(0);

    const injected = await create({ customerEmail: "sarah@example.com\r\nBcc: evil@example.com" });
    expect(injected.response.status).toBe(400);
    expect(resendCalls()).toHaveLength(0);

    const denied = await sendEmail(
      request(`/api/orders/${created.body.id}/email`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ kind: "confirmation" }),
      }),
      { params: Promise.resolve({ id: created.body.id }) },
    );
    expect(denied.status).toBe(401);

    const sent = await sendEmail(
      jsonBody(`/api/orders/${created.body.id}/email`, { kind: "confirmation" }),
      { params: Promise.resolve({ id: created.body.id }) },
    );
    expect(sent.status).toBe(200);
    const emailed = (await sent.json()) as Order;
    expect(emailed.confirmationEmailStatus).toBe("sent");
    expect(emailed.confirmationEmailSentAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(resendCalls()).toHaveLength(1);
    const payload = JSON.parse(String(resendCalls()[0][1]?.body)) as {
      to: string[];
      subject: string;
      html: string;
      text: string;
      reply_to: string;
    };
    expect(payload.to).toEqual(["sarah@example.com"]);
    expect(payload.subject).toBe(`Order ${emailed.orderNumber} received - pay via PayID to start engraving`);
    expect(payload.subject).not.toMatch(/[\r\n]/);
    expect(payload.html).not.toContain("data:image");
    expect(payload.text).toContain(emailed.orderNumber);
    expect(payload.reply_to).toBe("quantum.engravings@gmail.com");

    const duplicate = await sendEmail(
      jsonBody(`/api/orders/${created.body.id}/email`, { kind: "confirmation" }),
      { params: Promise.resolve({ id: created.body.id }) },
    );
    expect(duplicate.status).toBe(409);
    expect(resendCalls()).toHaveLength(1);

    const again = await sendEmail(
      jsonBody(`/api/orders/${created.body.id}/email`, { kind: "confirmation", resend: true }),
      { params: Promise.resolve({ id: created.body.id }) },
    );
    expect(again.status).toBe(200);
    const events = await listOrderEmailEvents(created.body.id);
    expect(events.map((event) => event.kind)).toEqual(["confirmation", "confirmation_resend"]);
    expect(events.every((event) => event.status === "sent")).toBe(true);
  });

  it("auto-sends a designer confirmation once and records a provider failure without failing the order", async () => {
    process.env.RESEND_API_KEY = "re_test_key";
    const { payload } = await issueLink();
    const submitted = await submitDesign(
      request(`/api/design/${payload.token}/submit`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(designBody({ customerEmail: "  Amelia@Example.com " })),
      }),
      { params: Promise.resolve({ token: payload.token }) },
    );
    expect(submitted.status).toBe(201);
    const created = ((await submitted.json()) as { order: Order }).order;
    expect(created.customerEmail).toBe("amelia@example.com");
    expect(created.confirmationEmailStatus).toBe("sent");
    expect(resendCalls()).toHaveLength(1);

    const second = await submitDesign(
      request(`/api/design/${payload.token}/submit`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(designBody({ customerEmail: "amelia@example.com" })),
      }),
      { params: Promise.resolve({ token: payload.token }) },
    );
    expect(second.status).toBe(409);
    expect(resendCalls()).toHaveLength(1);

    delete process.env.RESEND_API_KEY;
    const quiet = await issueLink();
    const skipped = await submitDesign(
      request(`/api/design/${quiet.payload.token}/submit`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(designBody()),
      }),
      { params: Promise.resolve({ token: quiet.payload.token }) },
    );
    expect(skipped.status).toBe(201);
    expect(((await skipped.json()) as { order: Order }).order.confirmationEmailStatus).toBe("skipped");

    const failing = await issueLink();
    const broken = await submitDesign(
      request(`/api/design/${failing.payload.token}/submit`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(designBody({ customerEmail: "amelia@example.com" })),
      }),
      { params: Promise.resolve({ token: failing.payload.token }) },
    );
    expect(broken.status).toBe(201);
    const failedOrder = ((await broken.json()) as { order: Order }).order;
    expect(failedOrder.confirmationEmailStatus).toBe("failed");
    expect(failedOrder.confirmationEmailSentAt).toBeNull();
    expect(failedOrder.lastEmailError).toBe("Email is not configured");
    const events = await listOrderEmailEvents(failedOrder.id);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ kind: "confirmation", status: "failed", error: "Email is not configured" });
  });

  it("sends one receipt on Mark Paid and keeps payment when Resend fails", async () => {
    process.env.RESEND_API_KEY = "re_test_key";
    vi.mocked(fetch).mockImplementation(async () => Response.json({ message: "provider down" }, { status: 500 }));
    const { body } = await create({ customerEmail: "sarah@example.com" });
    const tooSoon = await sendEmail(
      jsonBody(`/api/orders/${body.id}/email`, { kind: "invoice" }),
      { params: Promise.resolve({ id: body.id }) },
    );
    expect(tooSoon.status).toBe(409);
    const paid = await markPayment(
      jsonBody(`/api/orders/${body.id}/payment`, { paymentStatus: "paid" }),
      { params: Promise.resolve({ id: body.id }) },
    );
    expect(paid.status).toBe(200);
    const paidOrder = (await paid.json()) as Order;
    expect(paidOrder.payIdStatus).toBe("paid");
    expect(paidOrder.invoiceEmailStatus).toBe("failed");
    expect(paidOrder.invoiceEmailSentAt).toBeNull();
    expect(paidOrder.lastEmailError).toContain("provider down");
    expect(resendCalls()).toHaveLength(1);

    vi.mocked(fetch).mockImplementation(async () => Response.json({ id: "msg_receipt" }));
    const retried = await sendEmail(
      jsonBody(`/api/orders/${body.id}/email`, { kind: "invoice" }),
      { params: Promise.resolve({ id: body.id }) },
    );
    expect(retried.status).toBe(200);
    const receipt = (await retried.json()) as Order;
    expect(receipt.invoiceEmailStatus).toBe("sent");
    expect(receipt.payIdStatus).toBe("paid");
    const sentAt = receipt.invoiceEmailSentAt;

    const unpaid = await markPayment(
      jsonBody(`/api/orders/${body.id}/payment`, { paymentStatus: "unpaid" }),
      { params: Promise.resolve({ id: body.id }) },
    );
    const unpaidOrder = (await unpaid.json()) as Order;
    expect(unpaidOrder.payIdStatus).toBe("unpaid");
    expect(unpaidOrder.invoiceEmailSentAt).toBe(sentAt);
    expect(resendCalls()).toHaveLength(2);

    const paidAgain = await markPayment(
      jsonBody(`/api/orders/${body.id}/payment`, { paymentStatus: "paid" }),
      { params: Promise.resolve({ id: body.id }) },
    );
    const second = (await paidAgain.json()) as Order;
    expect(second.payIdStatus).toBe("paid");
    expect(second.invoiceEmailSentAt).toBe(sentAt);
    expect(resendCalls()).toHaveLength(2);

    const early = await sendEmail(
      jsonBody(`/api/orders/${body.id}/email`, { kind: "invoice", resend: true }),
      { params: Promise.resolve({ id: body.id }) },
    );
    expect(early.status).toBe(200);
    const events = await listOrderEmailEvents(body.id);
    expect(events.map((event) => `${event.kind}:${event.status}`)).toEqual([
      "invoice:failed",
      "invoice:sent",
      "invoice_resend:sent",
    ]);
    expect(resendCalls()).toHaveLength(3);

    const noEmail = await create();
    const paidQuiet = await markPayment(
      jsonBody(`/api/orders/${noEmail.body.id}/payment`, { paymentStatus: "paid" }),
      { params: Promise.resolve({ id: noEmail.body.id }) },
    );
    const quietOrder = (await paidQuiet.json()) as Order;
    expect(quietOrder.payIdStatus).toBe("paid");
    expect(quietOrder.invoiceEmailStatus).toBe("skipped");
    expect(resendCalls()).toHaveLength(3);

    const patched = await PATCH(
      jsonBody(`/api/orders/${noEmail.body.id}`, { customerEmail: "Later@Example.com" }, { method: "PATCH" }),
      { params: Promise.resolve({ id: noEmail.body.id }) },
    );
    expect(((await patched.json()) as Order).customerEmail).toBe("later@example.com");
  });

  it("does not double-send when the first send is still in flight", async () => {
    process.env.RESEND_API_KEY = "re_test_key";
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let calls = 0;
    vi.mocked(fetch).mockImplementation(async (url) => {
      if (String(url).includes("api.resend.com")) {
        calls += 1;
        await gate;
        return Response.json({ id: `msg_${calls}` });
      }
      return new Response("ok", { status: 200 });
    });
    const { body } = await create({ customerEmail: "sarah@example.com" });
    const pending = Promise.all([
      deliverOrderEmail(body.id, "confirmation", { mode: "manual", resend: false }),
      deliverOrderEmail(body.id, "confirmation", { mode: "manual", resend: false }),
    ]);
    await vi.waitFor(() => {
      if (calls < 1) throw new Error("waiting for the provider");
    });
    expect(calls).toBe(1);
    release();
    const [first, second] = await pending;
    expect(calls).toBe(1);
    expect([first.confirmationEmailStatus, second.confirmationEmailStatus]).toContain("sent");

    let releaseReceipt: () => void = () => {};
    const receiptGate = new Promise<void>((resolve) => {
      releaseReceipt = resolve;
    });
    calls = 0;
    vi.mocked(fetch).mockImplementation(async () => {
      calls += 1;
      await receiptGate;
      return Response.json({ id: "msg_receipt" });
    });
    vi.mocked(fetch).mockImplementation(async () => Response.json({ id: "msg_paid" }));
    const paid = await markPayment(jsonBody(`/api/orders/${body.id}/payment`, { paymentStatus: "paid" }), {
      params: Promise.resolve({ id: body.id }),
    });
    expect(((await paid.json()) as Order).invoiceEmailStatus).toBe("sent");
    calls = 0;
    vi.mocked(fetch).mockImplementation(async () => {
      calls += 1;
      await receiptGate;
      return Response.json({ id: "msg_receipt" });
    });
    const resends = Promise.all([
      deliverOrderEmail(body.id, "invoice", { mode: "manual", resend: true }),
      deliverOrderEmail(body.id, "invoice", { mode: "manual", resend: true }),
    ]);
    await vi.waitFor(() => {
      if (calls < 1) throw new Error("waiting for the receipt");
    });
    expect(calls).toBe(1);
    releaseReceipt();
    await resends;
    expect(calls).toBe(1);
  });

  it("rejects an email that is not an address on create, edit, and designer submit", async () => {
    const created = await create({ customerEmail: "not-an-email" });
    expect(created.response.status).toBe(400);

    const order = await create();
    const edited = await PATCH(
      jsonBody(`/api/orders/${order.body.id}`, { customerEmail: "not-an-email" }, { method: "PATCH" }),
      { params: Promise.resolve({ id: order.body.id }) },
    );
    expect(edited.status).toBe(400);
    expect(((await edited.json()) as Order).customerEmail).toBeUndefined();

    const { payload } = await issueLink();
    const submitted = await submitDesign(
      request(`/api/design/${payload.token}/submit`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(designBody({ customerEmail: "not-an-email" })),
      }),
      { params: Promise.resolve({ token: payload.token }) },
    );
    expect(submitted.status).toBe(400);
  });

  it("reclaims a sending lock older than two minutes and leaves a fresh lock alone", async () => {
    process.env.RESEND_API_KEY = "re_test_key";
    const { body } = await create({ customerEmail: "sarah@example.com" });
    const db = await getDb();
    await db.run(
      "UPDATE orders SET confirmation_email_status = 'sending', updated_at = ? WHERE id = ?",
      [new Date().toISOString(), body.id],
    );
    const blocked = await deliverOrderEmail(body.id, "confirmation", { mode: "manual", resend: false });
    expect(blocked.confirmationEmailStatus).toBe("sending");
    expect(resendCalls()).toHaveLength(0);

    const stale = new Date(Date.now() - 2 * 60 * 1000 - 5_000).toISOString();
    await db.run(
      "UPDATE orders SET confirmation_email_status = 'sending', confirmation_email_sent_at = NULL, updated_at = ? WHERE id = ?",
      [stale, body.id],
    );
    const reclaimed = await deliverOrderEmail(body.id, "confirmation", { mode: "manual", resend: false });
    expect(reclaimed.confirmationEmailStatus).toBe("sent");
    expect(reclaimed.confirmationEmailSentAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(resendCalls()).toHaveLength(1);
  });

  it("records a failure when the Resend request times out", async () => {
    process.env.RESEND_API_KEY = "re_test_key";
    vi.spyOn(AbortSignal, "timeout").mockReturnValue(
      AbortSignal.abort(new DOMException("The operation was aborted due to timeout", "TimeoutError")),
    );
    vi.mocked(fetch).mockImplementation(async (_url, init) => {
      if (init?.signal?.aborted) throw init.signal.reason;
      return Response.json({ id: "msg_late" });
    });
    const { body } = await create({ customerEmail: "sarah@example.com" });
    const result = await deliverOrderEmail(body.id, "confirmation", { mode: "manual", resend: false });
    expect(result.confirmationEmailStatus).toBe("failed");
    expect(result.confirmationEmailSentAt).toBeNull();
    expect(result.lastEmailError).toBe("Email provider timed out");
    const events = await listOrderEmailEvents(body.id);
    expect(events[0]).toMatchObject({ kind: "confirmation", status: "failed", error: "Email provider timed out" });
  });

  it("keeps the original sent time when a later resend fails", async () => {
    process.env.RESEND_API_KEY = "re_test_key";
    const { body } = await create({ customerEmail: "sarah@example.com" });
    const sent = await deliverOrderEmail(body.id, "confirmation", { mode: "manual", resend: false });
    expect(sent.confirmationEmailStatus).toBe("sent");
    const sentAt = sent.confirmationEmailSentAt;
    vi.mocked(fetch).mockImplementation(async () => Response.json({ message: "provider down" }, { status: 500 }));
    const again = await deliverOrderEmail(body.id, "confirmation", { mode: "manual", resend: true });
    expect(again.confirmationEmailSentAt).toBe(sentAt);
    expect(again.confirmationEmailStatus).toBe("sent");
    expect(again.lastEmailError).toContain("provider down");
    const events = await listOrderEmailEvents(body.id);
    expect(events).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: "confirmation", status: "sent" }),
        expect.objectContaining({ kind: "confirmation_resend", status: "failed" }),
      ]),
    );
    expect(events).toHaveLength(2);
  });
});

async function issueLink() {
  const response = await createLink(
    request("/api/design-links", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer test-key" },
      body: JSON.stringify({ customerName: "Amelia Brooks", preselectedItemId: "QE-WG-1" }),
    }),
  );
  const payload = (await response.json()) as { token: string };
  return { payload };
}

function designBody(overrides: Record<string, unknown> = {}) {
  const blank = BLANKS[0];
  const layers = initialLayers(blank);
  return {
    customerName: "Amelia Brooks",
    itemSku: blank.sku,
    text: "Amelia",
    fontId: "great-vibes",
    motifId: "hearts",
    layout: { text: layers.text, motif: layers.motif },
    quantity: 1,
    previewPng: TINY_PNG,
    ...overrides,
  };
}
