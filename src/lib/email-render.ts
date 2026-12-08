import { blankBySku } from "@/lib/catalog";
import { lineDealNote, orderDealSummary } from "@/lib/deal-copy";
import { normalizeDesignSpecs } from "@/lib/design-layers";
import { pricingConfig } from "@/lib/pricing-config";
import { giftWrapFeeCents } from "@/lib/pricing-rules";
import { orderConfirmationTemplate, paidInvoiceTemplate } from "@/emails/templates";
import {
  CONTACT_EMAIL,
  FACEBOOK_LABEL,
  FACEBOOK_URL,
  PAYID,
  PAYID_NAME,
  WEBSITE_URL,
} from "@/lib/config";
import type { DesignSpecs, Order, StoredOrderLine } from "@/lib/types";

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

function configuredWrapCents(): number {
  return giftWrapFeeCents();
}

function wrapAmount(cents: number): string {
  return `+$${(cents / 100).toFixed(2)} AUD`;
}

function wrapShortAud(): string {
  const aud = pricingConfig().giftWrapFeeAud;
  const shown = Number.isInteger(aud) ? String(aud) : aud.toFixed(2);
  return `$${shown} AUD`;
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
  if (order.priceDisplay?.includes("+ Quote")) return order.priceDisplay;
  if (order.amountDueCents != null) return money(order.amountDueCents, withCode);
  if (order.designSpecs) return order.giftWrap ? `Quote + ${wrapShortAud()}` : "Quote";
  return money(Math.round(order.priceAud * 100), withCode);
}

function itemOnlyCents(order: Order): number | null {
  const wrap = order.giftWrap ? configuredWrapCents() : 0;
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

function flattenEngraving(raw: string): string {
  const flat = raw
    .replace(/\r\n/g, "\n")
    .replace(/[\r\u0000]/g, "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .join(" / ");
  return flat ? `"${flat}"` : "";
}

function quotedEngraving(order: Order): string {
  return flattenEngraving(order.designSpecs?.text || order.engravingText || "");
}

function lineTextLabel(text: string): string {
  return flattenEngraving(text) || "(none)";
}

function lineEngravingCopy(line: StoredOrderLine): string {
  const design = line.specs ? normalizeDesignSpecs(line.specs) : null;
  const texts = design?.texts.filter((layer) => layer.text.trim()) ?? [];
  if (texts.length <= 1) return lineTextLabel(texts[0]?.text ?? line.text);
  return texts
    .map((layer, index) => `${index + 1}. ${lineTextLabel(layer.text)} (${layer.font.label})`)
    .join("; ");
}

function lineAddonNotes(line: StoredOrderLine): string[] {
  const notes: string[] = [];
  if (line.coverageCents > 0) {
    notes.push(`Size (${line.coverageLabel}): +$${(line.coverageCents / 100).toFixed(2)} AUD`);
  }
  const extra = (line.specs?.pricing?.textFeeCents ?? 0) + (line.specs?.pricing?.motifFeeCents ?? 0);
  if (extra > 0) notes.push(`Extra layers: +$${(extra / 100).toFixed(2)} AUD`);
  const deal = lineDealNote(
    line.specs?.pricing?.dealLabel,
    line.specs?.pricing?.dealCents ?? 0,
    line.specs?.pricing?.dealShared === true,
  );
  if (deal) notes.push(deal);
  return notes;
}

/** Total bundle-deal saving on the order (already taken off the line totals). */
function orderDealCents(order: Order): number {
  return (order.orderItems ?? []).reduce((sum, line) => sum + (line.specs?.pricing?.dealCents ?? 0), 0);
}

function dealSummary(order: Order): string | null {
  // Name the deal only when the order has exactly one: a single line, or one deal shared
  // across lines. Separate deals on different designs are listed per line instead, even
  // when they carry the same label (QD-12: A2+A2 and B2+B2 are two deals "for 4").
  const dealLines = (order.orderItems ?? []).filter((line) => (line.specs?.pricing?.dealCents ?? 0) > 0);
  const labels = new Set(dealLines.map((line) => line.specs?.pricing?.dealLabel).filter(Boolean));
  const groups = new Set(dealLines.map((line) => line.specs?.pricing?.dealGroup ?? null));
  const single =
    labels.size === 1 &&
    groups.size === 1 &&
    (dealLines.length === 1 || dealLines.every((line) => line.specs?.pricing?.dealShared === true));
  return orderDealSummary(orderDealCents(order), payableLabel(order), single ? (dealLines[0].specs?.pricing?.dealLabel ?? null) : null);
}

function multiItem(order: Order): boolean {
  return (order.orderItems?.length ?? 0) > 1;
}

function workshopVerb(order: Order): "is" | "are" {
  const name = itemShortName(order);
  if (multiItem(order) || /\bitems\b/i.test(name)) return "are";
  return "is";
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

function lineMoney(cents: number | null, quote: boolean, wrapCents: number): string {
  if (!quote && cents != null) return `$${(cents / 100).toFixed(2)} AUD`;
  if (wrapCents > 0) return `Quote + $${(wrapCents / 100).toFixed(2)} AUD`;
  return "Quote";
}

function lineUnitLabel(line: StoredOrderLine): string {
  if (line.quote || line.baseCents == null) return "Quote";
  return money(Math.round(line.baseCents / Math.max(1, line.quantity)));
}

function lineImageDetail(line: StoredOrderLine): string | null {
  const design = line.specs ? normalizeDesignSpecs(line.specs) : null;
  if (!design) return line.motifLabel;
  const names = [...design.motifs.map((layer) => layer.label), ...design.uploads.map((layer) => layer.label)];
  if (names.length === 0) return lineMotifDetail(line);
  if (names.length === 1 && design.uploads.length === 0) return lineMotifDetail(line);
  return names.join(", ");
}

function lineFontDetail(line: StoredOrderLine): string | null {
  if (line.specs) return fontLine(line.specs);
  return line.fontLabel || null;
}

function lineMotifDetail(line: StoredOrderLine): string | null {
  if (line.specs?.motif) return motifLine(line.specs);
  return line.motifLabel;
}

function trayRowsHtml(order: Order): string {
  const lines = order.orderItems ?? [];
  if (lines.length < 2) return "";
  const upload = order.designSpecs?.pricing?.uploadCents ?? 0;
  const rows = lines
    .map((line, index) => {
      const title = `${index + 1}. ${line.name}${line.sku ? ` (${line.sku})` : ""}`;
      const font = lineFontDetail(line);
      const extras = [
        `Qty ${line.quantity}`,
        `Text: ${lineEngravingCopy(line)}`,
        font ? `Font: ${font}` : null,
        lineImageDetail(line) ? `Image: ${lineImageDetail(line)}` : null,
        ...lineAddonNotes(line),
        line.giftWrap ? `Gift wrap ${wrapAmount(line.wrapCents || configuredWrapCents())}` : null,
      ].filter((part): part is string => Boolean(part));
      return `<p style="margin:0 0 8px 0;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:20px;color:#140e0a;"><strong>${escapeHtml(title)}</strong><br><span style="color:#5c4e42;">${escapeHtml(extras.join(" | "))} | ${escapeHtml(lineMoney(line.lineCents, line.quote, line.wrapCents))}</span></p>`;
    })
    .join("");
  const uploadNote =
    upload > 0
      ? `<p style="margin:0 0 8px 0;font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#140e0a;">Custom artwork upload +$${(upload / 100).toFixed(2)} AUD</p>`
      : "";
  return `<p style="margin:0 0 6px 0;font-family:Arial,Helvetica,sans-serif;font-size:13px;letter-spacing:0.04em;text-transform:uppercase;color:#8a7362;">Order items</p>${rows}${uploadNote}`;
}

function extraLayerRows(specs: DesignSpecs): Array<{ label: string; value: string }> {
  const design = normalizeDesignSpecs(specs);
  const rows: Array<{ label: string; value: string }> = [];
  design.texts.slice(1).forEach((layer, index) => {
    rows.push({
      label: `Text ${index + 2}`,
      value: `${lineTextLabel(layer.text)} (${layer.font.label})`,
    });
  });
  design.motifs.slice(1).forEach((layer, index) => {
    rows.push({ label: `Motif ${index + 2}`, value: layer.label });
  });
  design.uploads.forEach((layer, index) => {
    const mirrored = specs.motif?.id === "custom" || specs.motif?.id === "upload";
    if (mirrored && index === 0 && design.motifs.length === 0) return;
    rows.push({
      label: design.uploads.length > 1 ? `Artwork ${index + 1}` : "Artwork",
      value: layer.label,
    });
  });
  return rows;
}

function detailRows(order: Order): string {
  const rows: Array<{ label: string; value: string }> = [];
  if (!multiItem(order)) {
    const quoted = quotedEngraving(order);
    if (quoted) rows.push({ label: "Text", value: quoted });
    if (order.designSpecs) {
      const font = fontLine(order.designSpecs);
      const motif = motifLine(order.designSpecs);
      const safe = safeLine(order);
      if (font) rows.push({ label: "Font", value: font });
      if (motif) rows.push({ label: "Motif", value: motif });
      if (safe) rows.push({ label: "Safe area", value: safe });
      rows.push(...extraLayerRows(order.designSpecs));
    }
  }
  if (order.giftWrap) {
    const cents = order.giftWrapPriceAud ? Math.round(order.giftWrapPriceAud * 100) : configuredWrapCents();
    rows.push({ label: "Gift-ready wrap", value: wrapAmount(cents) });
  }
  const deal = dealSummary(order);
  if (deal) {
    const split = deal.indexOf(": ");
    rows.push({ label: deal.slice(0, split), value: deal.slice(split + 2) });
  }
  return (
    trayRowsHtml(order) +
    rows
    .map((row, index) => {
      const margin = index === rows.length - 1 ? "0" : "0 0 4px 0";
      return `<p style="margin:${margin};padding:0;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:19px;color:#211912;"><strong style="color:#5c4e42;font-weight:normal;">${escapeHtml(row.label)}:</strong> ${escapeHtml(row.value)}</p>`;
    })
    .join("\n")
  );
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
            `   Text: ${lineEngravingCopy(line)}`,
            `   Font: ${lineFontDetail(line) ?? line.fontLabel}`,
            `   Image: ${lineImageDetail(line) ?? "none"}`,
            ...lineAddonNotes(line).map((note) => `   ${note}`),
            `   Gift wrap: ${line.giftWrap ? `Yes - ${wrapAmount(line.wrapCents || configuredWrapCents())}` : "No"}`,
          ].join("\n");
        })
      : []),
    order.designSpecs?.pricing?.coverageCents
      ? `Coverage (${order.designSpecs.pricing.coverageLabel}): +$${(order.designSpecs.pricing.coverageCents / 100).toFixed(2)} AUD`
      : null,
    order.designSpecs?.pricing?.uploadCents
      ? `Custom artwork: +$${(order.designSpecs.pricing.uploadCents / 100).toFixed(2)} AUD`
      : null,
    order.giftWrap ? `Gift-ready wrap: ${wrapAmount(order.giftWrapPriceAud ? Math.round(order.giftWrapPriceAud * 100) : configuredWrapCents())}` : null,
    dealSummary(order),
    skuLine(order),
    multiItem(order) ? null : quoted ? `Engraving: ${quoted}` : null,
    ...(multiItem(order) || !order.designSpecs
      ? []
      : [
          fontLine(order.designSpecs) ? `Font: ${fontLine(order.designSpecs)}` : null,
          motifLine(order.designSpecs) ? `Motif: ${motifLine(order.designSpecs)}` : null,
          ...extraLayerRows(order.designSpecs).map((row) => `${row.label}: ${row.value}`),
        ].filter((line): line is string => Boolean(line))),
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

function invoiceItemRow(name: string, summary: string, qty: string, unit: string, total: string): string {
  const summaryHtml = summary
    ? `<br>\n                        <span style="font-size:12px;line-height:18px;color:#5c4e42;">${escapeHtml(summary)}</span>`
    : "";
  return `<tr>
                      <td valign="top" style="padding:14px 8px 14px 12px;border-top:1px solid #e8d9c4;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:20px;color:#140e0a;background-color:#ffffff;">
                        <strong>${escapeHtml(name)}</strong>${summaryHtml}
                      </td>
                      <td valign="top" align="center" class="num" style="padding:14px 6px;border-top:1px solid #e8d9c4;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:20px;color:#140e0a;text-align:center;background-color:#ffffff;">
                        ${escapeHtml(qty)}
                      </td>
                      <td valign="top" align="right" class="num" style="padding:14px 8px;border-top:1px solid #e8d9c4;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:20px;color:#140e0a;text-align:right;background-color:#ffffff;">
                        ${escapeHtml(unit)}
                      </td>
                      <td valign="top" align="right" class="num" style="padding:14px 12px 14px 8px;border-top:1px solid #e8d9c4;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:20px;font-weight:bold;color:#140e0a;text-align:right;background-color:#ffffff;">
                        ${escapeHtml(total)}
                      </td>
                    </tr>`;
}

function honestUnitCents(order: Order): number | null {
  if (multiItem(order)) return unitCents(order);
  const line = order.orderItems?.[0];
  const base = line?.baseCents ?? order.designSpecs?.pricing?.baseCents ?? null;
  const qty = Math.max(1, line?.quantity ?? order.quantity);
  if (base != null) return Math.round(base / qty);
  return unitCents(order);
}

function invoiceItemRows(order: Order): string {
  const lines = order.orderItems ?? [];
  const upload = order.designSpecs?.pricing?.uploadCents ?? 0;
  if (lines.length < 2) {
    const layerNotes = order.designSpecs ? extraLayerRows(order.designSpecs).map((row) => `${row.label}: ${row.value}`) : [];
    const summary = [summaryLine(order), ...layerNotes, ...singleAddonNotes(order)].filter(Boolean).join(" | ");
    return invoiceItemRow(
      itemName(order),
      summary,
      String(order.quantity),
      money(honestUnitCents(order)),
      money(itemOnlyCents(order)),
    );
  }
  const rows = lines.map((line) => {
    const font = lineFontDetail(line);
    const extras = [
      line.sku ? `SKU ${line.sku}` : null,
      `Text: ${lineEngravingCopy(line)}`,
      font ? `Font: ${font}` : null,
      lineImageDetail(line) ? `Image: ${lineImageDetail(line)}` : null,
      ...lineAddonNotes(line),
      line.giftWrap ? `Gift wrap ${wrapAmount(line.wrapCents || configuredWrapCents())}` : null,
    ].filter((part): part is string => Boolean(part));
    return invoiceItemRow(
      line.name,
      extras.join(" | "),
      String(line.quantity),
      lineUnitLabel(line),
      lineMoney(line.lineCents, line.quote, line.wrapCents),
    );
  });
  if (upload > 0) {
    rows.push(invoiceItemRow("Custom artwork upload", "Charged once per unique engraving file", "1", money(upload), money(upload)));
  }
  return rows.join("\n                    ");
}

function singleAddonNotes(order: Order): string[] {
  const line = order.orderItems?.[0];
  const notes = line ? [...lineAddonNotes(line)] : [];
  if (!line) {
    const pricing = order.designSpecs?.pricing;
    if (pricing?.coverageCents) notes.push(`Size (${pricing.coverageLabel}): +$${(pricing.coverageCents / 100).toFixed(2)} AUD`);
    const extra = (pricing?.textFeeCents ?? 0) + (pricing?.motifFeeCents ?? 0);
    if (extra > 0) notes.push(`Extra layers: +$${(extra / 100).toFixed(2)} AUD`);
  }
  const upload = order.designSpecs?.pricing?.uploadCents ?? 0;
  if (upload > 0) notes.push(`Artwork: +$${(upload / 100).toFixed(2)} AUD`);
  return notes;
}

function invoicePlainLine(line: StoredOrderLine, index: number): string {
  const font = lineFontDetail(line);
  const extras = [
    line.sku ? `SKU ${line.sku}` : null,
    lineImageDetail(line) ? `Image: ${lineImageDetail(line)}` : null,
    line.giftWrap ? `Gift wrap ${wrapAmount(line.wrapCents || configuredWrapCents())}` : null,
  ].filter((part): part is string => Boolean(part));
  return [
    `${index + 1}. ${line.name}`,
    `   Qty: ${line.quantity}`,
    `   Unit price: ${lineUnitLabel(line)}`,
    ...lineAddonNotes(line).map((note) => `   ${note}`),
    `   Line total: ${lineMoney(line.lineCents, line.quote, line.wrapCents)}`,
    `   Text: ${lineEngravingCopy(line)}`,
    font ? `   Font: ${font}` : null,
    extras.length ? `   ${extras.join(", ")}` : null,
  ]
    .filter((part): part is string => part != null)
    .join("\n");
}

export function renderPaidInvoice(order: Order): RenderedEmail {
  const ref = oneLine(order.orderNumber);
  const gst = gstRegistered();
  const heading = invoiceHeading();
  const subject = sanitizeHeader(`${gst ? "Tax invoice / receipt" : "Invoice / receipt"} ${ref} - paid`);
  const shortName = itemShortName(order);
  const preheader = oneLine(
    `Payment received. Your ${shortName} ${workshopVerb(order)} now in the Quantum Engraving workshop queue for Mildura pickup.`,
  );
  const abn = businessAbn();
  const total = chargeCents(order);
  const itemTotal = itemOnlyCents(order);
  const unit = honestUnitCents(order);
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
    item_rows: invoiceItemRows(order),
    gift_wrap: order.orderItems && order.orderItems.length > 1 ? "" : order.giftWrap ? "1" : "",
    gift_wrap_amount: escapeHtml(wrapAmount(order.giftWrapPriceAud ? Math.round(order.giftWrapPriceAud * 100) : configuredWrapCents())),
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
    ...(multiItem(order)
      ? (order.orderItems ?? []).map((line, index) => invoicePlainLine(line, index))
      : []),
    order.designSpecs?.pricing?.uploadCents
      ? `Custom artwork: +$${(order.designSpecs.pricing.uploadCents / 100).toFixed(2)} AUD`
      : null,
    multiItem(order) ? null : summary ? summary : null,
    ...(multiItem(order) || !order.designSpecs
      ? []
      : extraLayerRows(order.designSpecs).map((row) => `${row.label}: ${row.value}`)),
    multiItem(order) ? null : `Qty: ${order.quantity}`,
    multiItem(order) ? null : `Unit price: ${money(unit)}`,
    ...(multiItem(order) ? [] : singleAddonNotes(order)),
    multiItem(order) ? null : order.giftWrap ? `Gift-ready wrap: ${wrapAmount(order.giftWrapPriceAud ? Math.round(order.giftWrapPriceAud * 100) : configuredWrapCents())}` : null,
    dealSummary(order),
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
