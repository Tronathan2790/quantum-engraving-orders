import { blankBySku } from "@/lib/catalog";
import { orderConfirmationTemplate, paidInvoiceTemplate } from "@/emails/templates";
import {
  CONTACT_EMAIL,
  FACEBOOK_LABEL,
  FACEBOOK_URL,
  PAYID,
  PAYID_NAME,
  WEBSITE_URL,
} from "@/lib/config";
import type { DesignSpecs, Order } from "@/lib/types";

const HEADER_BREAK = /[\r\n\u0000]/g;

export function sanitizeHeader(value: string): string {
  return value.replace(HEADER_BREAK, "").trim();
}

export function escapeHtml(value: string): string {
  return value
    .replace(/[&<>"']/g, (char) => {
      switch (char) {
        case "&":
          return "&amp;";
        case "<":
          return "&lt;";
        case ">":
          return "&gt;";
        case '"':
          return "&quot;";
        default:
          return "&#39;";
      }
    })
    .replace(/[^\t\n\r\x20-\x7E]/g, (char) => `&#${char.codePointAt(0)};`);
}

export function formatPayId(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 10) return `${digits.slice(0, 4)} ${digits.slice(4, 7)} ${digits.slice(7)}`;
  return sanitizeHeader(raw);
}

export function businessAbn(): string | null {
  const clean = sanitizeHeader(process.env.BUSINESS_ABN ?? "");
  return clean.length > 0 ? clean : null;
}

export function gstRegistered(): boolean {
  return process.env.GST_REGISTERED?.trim() === "true";
}

export function publicBaseUrl(): string {
  const configured = process.env.PUBLIC_BASE_URL?.trim() || process.env.NEXT_PUBLIC_APP_URL?.trim();
  const fallback = WEBSITE_URL;
  if (!configured) return fallback;
  try {
    const url = new URL(configured);
    const host = url.hostname.replace(/^\[|\]$/g, "");
    const local = host === "localhost" || host === "127.0.0.1" || host === "::1";
    if (url.protocol === "https:") return url.origin;
    if (url.protocol === "http:" && local) return url.origin;
    return fallback;
  } catch {
    return fallback;
  }
}

export type RenderedEmail = {
  subject: string;
  html: string;
  text: string;
};

function template(name: "order-confirmation.html" | "paid-invoice-receipt.html"): string {
  return name === "order-confirmation.html" ? orderConfirmationTemplate : paidInvoiceTemplate;
}

function applyTemplate(source: string, vars: Record<string, string>): string {
  const expanded = source.replace(/\{\{#if ([a-z0-9_]+)\}\}([\s\S]*?)\{\{\/if\}\}/g, (_match, key: string, inner: string) =>
    vars[key] ? inner : "",
  );
  const html = expanded.replace(/\{\{([a-z0-9_]+)\}\}/g, (_match, key: string) => vars[key] ?? "");
  if (html.includes("{{")) throw new Error("Email template placeholder was not filled");
  return html;
}

function oneLine(value: string): string {
  return value.replace(/[\r\n\u0000]+/g, " ").replace(/[ \t]+/g, " ").trim();
}

function money(cents: number | null, withCode = false): string {
  if (cents == null) return "Quote";
  const amount = `$${(cents / 100).toFixed(2)}`;
  return withCode ? `${amount} AUD` : amount;
}

function chargeCents(order: Order): number | null {
  if (order.amountDueCents != null) return order.amountDueCents;
  if (order.designSpecs) return null;
  return Math.round(order.priceAud * 100);
}

function payableLabel(order: Order, withCode = false): string {
  if (order.amountDueCents != null) return money(order.amountDueCents, withCode);
  if (order.designSpecs) return order.giftWrap ? "Quote + $7 AUD" : "Quote";
  return money(Math.round(order.priceAud * 100), withCode);
}

function itemOnlyCents(order: Order): number | null {
  const wrap = order.giftWrap ? 700 : 0;
  if (order.amountDueCents != null) return Math.max(0, order.amountDueCents - wrap);
  if (order.designSpecs) return null;
  return Math.round(order.priceAud * 100);
}

function unitCents(order: Order): number | null {
  const total = itemOnlyCents(order);
  if (total == null) return null;
  const quantity = order.quantity > 0 ? order.quantity : 1;
  return Math.round(total / quantity);
}

function itemName(order: Order): string {
  const blank = order.itemSku ? blankBySku(order.itemSku) : undefined;
  if (blank) return `${blank.name} (${blank.detail})`;
  return oneLine(order.itemName);
}

function itemShortName(order: Order): string {
  const blank = order.itemSku ? blankBySku(order.itemSku) : undefined;
  return oneLine(blank?.name ?? order.itemName).toLowerCase();
}

function firstName(name: string): string {
  const [first] = oneLine(name).split(" ");
  return first || "there";
}

function quotedEngraving(order: Order): string {
  const raw = order.designSpecs?.text || order.engravingText || "";
  const flat = raw
    .replace(/\r\n/g, "\n")
    .replace(/[\r\u0000]/g, "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .join(" / ");
  return flat ? `"${flat}"` : "";
}

function fontLine(specs: DesignSpecs): string | null {
  if (!specs.layout.text) return specs.font.label;
  const parts = [`${Math.round(specs.layout.text.heightMm)} mm`];
  if (Math.abs(specs.layout.text.rotationDeg) >= 0.5) {
    parts.push(`rotated ${Math.round(specs.layout.text.rotationDeg)} deg`);
  }
  return `${specs.font.label} (${parts.join(", ")})`;
}

function motifLine(specs: DesignSpecs): string | null {
  if (!specs.motif) return null;
  const name = specs.motif.id === "custom" ? "uploaded logo" : specs.motif.label;
  const box = specs.layout.motif;
  if (!box) return name;
  return `${name} (${Math.round(box.widthMm)} x ${Math.round(box.heightMm)} mm)`;
}

function safeLine(order: Order): string | null {
  const blank = order.itemSku ? blankBySku(order.itemSku) : undefined;
  if (!blank || !order.designSpecs) return null;
  let line = `${blank.safeWidthMm} x ${blank.safeHeightMm} mm`;
  const text = order.designSpecs.layout.text;
  const motif = order.designSpecs.layout.motif;
  if (text && Math.abs(text.rotationDeg) >= 0.5) line += `, text rotated ${Math.round(text.rotationDeg)} deg`;
  if (motif && Math.abs(motif.rotationDeg) >= 0.5) line += `, motif rotated ${Math.round(motif.rotationDeg)} deg`;
  return line;
}

function summaryLine(order: Order): string {
  const quoted = quotedEngraving(order);
  const font = order.designSpecs ? fontLine(order.designSpecs) : null;
  const motif = order.designSpecs?.motif
    ? order.designSpecs.motif.id === "custom"
      ? "uploaded logo"
      : order.designSpecs.motif.label
    : null;
  const extra = [font, motif].filter((part): part is string => Boolean(part)).join(" + ");
  if (quoted && extra) return `${quoted} - ${extra}`;
  return quoted || extra;
}

function detailRows(order: Order): string {
  const rows: Array<{ label: string; value: string }> = [];
  const quoted = quotedEngraving(order);
  if (quoted) rows.push({ label: "Text", value: quoted });
  if (order.designSpecs) {
    const font = fontLine(order.designSpecs);
    const motif = motifLine(order.designSpecs);
    const safe = safeLine(order);
    if (font) rows.push({ label: "Font", value: font });
    if (motif) rows.push({ label: "Motif", value: motif });
    if (safe) rows.push({ label: "Safe area", value: safe });
  }
  if (order.giftWrap) rows.push({ label: "Gift-ready wrap", value: "+$7.00 AUD" });
  return rows
    .map((row, index) => {
      const margin = index === rows.length - 1 ? "0" : "0 0 4px 0";
      return `<p style="margin:${margin};padding:0;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:19px;color:#211912;"><strong style="color:#5c4e42;font-weight:normal;">${escapeHtml(row.label)}:</strong> ${escapeHtml(row.value)}</p>`;
    })
    .join("\n");
}

export function formatEmailDate(iso: string): string {
  const parts = new Intl.DateTimeFormat("en-AU", {
    timeZone: "Australia/Sydney",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).formatToParts(new Date(iso));
  const read = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? "";
  return `${read("day")} ${read("month")} ${read("year")}`.replace(/[^\x20-\x7E]/g, " ");
}

function visibleEmail(): string {
  return sanitizeHeader(process.env.EMAIL_REPLY_TO?.trim() || CONTACT_EMAIL);
}

function sharedVars(order: Order): Record<string, string> {
  const base = publicBaseUrl();
  const showPreview = Boolean(order.designPreviewPng && order.previewPublicToken);
  const previewUrl = showPreview
    ? `${base}/api/email/preview/${order.previewPublicToken}.png`
    : "";
  const name = itemName(order);
  return {
    logo_url: escapeHtml(`${base}/email/logo-laser-emblem-144.png`),
    email_address: escapeHtml(visibleEmail()),
    phone_display: escapeHtml(formatPayId(PAYID)),
    website_url: escapeHtml(WEBSITE_URL),
    facebook_url: escapeHtml(FACEBOOK_URL),
    facebook_label: escapeHtml(FACEBOOK_LABEL),
    customer_first_name: escapeHtml(firstName(order.customerName)),
    order_ref: escapeHtml(oneLine(order.orderNumber)),
    item_name: escapeHtml(name),
    preview: showPreview ? "1" : "",
    text_only: showPreview ? "" : "1",
    preview_image_url: escapeHtml(previewUrl),
    preview_alt: escapeHtml(`Engraving preview: ${name}`),
  };
}

function skuLine(order: Order): string {
  return order.itemSku ? `${order.itemSku}  |  Qty ${order.quantity}` : `Qty ${order.quantity}`;
}

export function renderOrderConfirmation(order: Order): RenderedEmail {
  const ref = oneLine(order.orderNumber);
  const total = payableLabel(order, true);
  const payid = formatPayId(PAYID);
  const subject = sanitizeHeader(`Order ${ref} received - pay via PayID to start engraving`);
  const preheader = oneLine(
    `Pay ${total} to Quantum Engraving (PayID ${payid}) using reference ${ref}. Usually same-day once paid, Mildura pickup.`,
  );
  const html = applyTemplate(template("order-confirmation.html"), {
    ...sharedVars(order),
    document_title: escapeHtml(subject),
    preheader: escapeHtml(preheader),
    payid_display: escapeHtml(payid),
    account_name: escapeHtml(PAYID_NAME),
    total_aud: escapeHtml(total),
    sku_line: escapeHtml(skuLine(order)),
    detail_rows: detailRows(order),
  });
  const quoted = quotedEngraving(order);
  const text = [
    `Order ${ref} received`,
    "",
    `Hi ${firstName(order.customerName)}, thanks for your order.`,
    "",
    "Pay via PayID to start engraving.",
    `PayID (Mobile): ${payid}`,
    `Account Name: ${PAYID_NAME}`,
    `Amount: ${total}`,
    `Reference: ${ref}`,
    "",
    `Item: ${itemName(order)}`,
    ...(order.orderItems && order.orderItems.length > 1
      ? order.orderItems.map((line, index) => {
          const total = line.quote
            ? line.wrapCents
              ? `Quote + $${(line.wrapCents / 100).toFixed(2)} AUD`
              : "Quote"
            : `$${((line.lineCents ?? 0) / 100).toFixed(2)} AUD`;
          return [
            `${index + 1}. ${line.name}${line.sku ? ` (${line.sku})` : ""} x ${line.quantity} - ${total}`,
            `   Text: ${line.text || "(none)"}`,
            `   Font: ${line.fontLabel}`,
            `   Image: ${line.motifLabel ?? "none"}`,
            `   Gift wrap: ${line.giftWrap ? "Yes - +$7 AUD" : "No"}`,
          ].join("\n");
        })
      : []),
    order.designSpecs?.pricing?.coverageCents
      ? `Coverage (${order.designSpecs.pricing.coverageLabel}): +$${(order.designSpecs.pricing.coverageCents / 100).toFixed(2)} AUD`
      : null,
    order.designSpecs?.pricing?.uploadCents
      ? `Custom artwork: +$${(order.designSpecs.pricing.uploadCents / 100).toFixed(2)} AUD`
      : null,
    order.giftWrap ? "Gift-ready wrap: +$7.00 AUD" : null,
    skuLine(order),
    quoted ? `Engraving: ${quoted}` : null,
    "",
    "Engraving begins as soon as your PayID payment is received.",
    "Usually same-day turnaround once paid. Local pickup in Mildura, VIC.",
    "",
    "Quantum Engraving",
    visibleEmail(),
    payid,
    WEBSITE_URL,
  ]
    .filter((line): line is string => line != null)
    .join("\n");
  return { subject, html, text };
}

export function invoiceHeading(): string {
  return gstRegistered() ? "TAX INVOICE / RECEIPT" : "INVOICE / RECEIPT";
}

export function renderPaidInvoice(order: Order): RenderedEmail {
  const ref = oneLine(order.orderNumber);
  const gst = gstRegistered();
  const heading = invoiceHeading();
  const subject = sanitizeHeader(`${gst ? "Tax invoice / receipt" : "Invoice / receipt"} ${ref} - paid`);
  const shortName = itemShortName(order);
  const preheader = oneLine(
    `Payment received. Your ${shortName} is now in the Quantum Engraving workshop queue for Mildura pickup.`,
  );
  const abn = businessAbn();
  const total = chargeCents(order);
  const itemTotal = itemOnlyCents(order);
  const unit = unitCents(order);
  const totalText = payableLabel(order);
  const summary = summaryLine(order);
  const legal = gst
    ? "This tax invoice / receipt confirms payment has been received for the order above."
    : "This invoice / receipt confirms payment has been received for the order above.";
  const payid = formatPayId(PAYID);
  const html = applyTemplate(template("paid-invoice-receipt.html"), {
    ...sharedVars(order),
    document_title: escapeHtml(subject),
    preheader: escapeHtml(preheader),
    invoice_title: escapeHtml(heading),
    abn: abn ? escapeHtml(abn) : "",
    date_paid: escapeHtml(formatEmailDate(order.paidAt ?? new Date().toISOString())),
    payment_method: escapeHtml(`PayID (${payid})`),
    billed_to: escapeHtml(oneLine(order.customerName)),
    summary: summary ? escapeHtml(summary) : "",
    qty: escapeHtml(String(order.quantity)),
    unit_price: escapeHtml(money(unit)),
    line_total: escapeHtml(money(itemTotal)),
    gift_wrap: order.giftWrap ? "1" : "",
    subtotal: escapeHtml(totalText),
    total_paid: escapeHtml(totalText),
    balance_due: escapeHtml("$0.00"),
    legal_line: escapeHtml(legal),
  });
  const text = [
    heading,
    abn ? `ABN: ${abn}` : null,
    `Invoice / Order: ${ref}`,
    `Date paid: ${formatEmailDate(order.paidAt ?? new Date().toISOString())}`,
    `Payment method: PayID (${payid})`,
    `Billed to: ${oneLine(order.customerName)}`,
    "",
    `Item: ${itemName(order)}`,
    summary ? summary : null,
    `Qty: ${order.quantity}`,
    `Unit price: ${money(unit)}`,
    order.giftWrap ? "Gift-ready wrap: +$7.00 AUD" : null,
    `Subtotal: ${totalText}`,
    `Total Paid (AUD): ${totalText}`,
    "Balance Due (AUD): $0.00",
    "",
    "Your order is now in the workshop queue. We will message or email you when it is ready for pickup in Mildura (usually same-day turnaround).",
    "",
    "Quantum Engraving",
    visibleEmail(),
    payid,
    WEBSITE_URL,
  ]
    .filter((line): line is string => line != null)
    .join("\n");
  return { subject, html, text };
}
