import { randomBytes } from "node:crypto";

import { fontById, motifById } from "@/lib/catalog";
import { DEFAULT_DESIGN_LINK_HOURS, MAX_PREVIEW_BYTES, PAYID } from "@/lib/config";
import { databaseDialect, getDb, type Sql } from "@/lib/db";
import { describeBox, placementStatus, pngDataUrlBytes, webhookTotalAud } from "@/lib/design-geometry";
import { confirmationFromOrder, isDesignToken, type DesignLinkView } from "@/lib/design-view";
import { RETIRED_SET_MESSAGE } from "@/lib/deal-copy";
import {
  bundleById,
  byoBlank,
  byoMaterial,
  clampQuantity,
  defaultByoBlank,
  isChoicePublished,
  isKnownDesignItem,
  makeByoDetails,
  publishFlagsFromEnv,
  requestedDesignKey,
  resolveChoice,
  resolvePublicSelection,
  setBySku,
} from "@/lib/offers";
import { getOrder, insertOrder } from "@/lib/orders";
import { designTotals, messengerHandoffBlock, priceGuideLine } from "@/lib/pricing";
import { artworkBoxes, designFeeKey, layerLimitError, normalizeDesignSpecs } from "@/lib/design-layers";
import { pricingConfig } from "@/lib/pricing-config";
import { hashEngravingArtwork, priceOrder, unionArtworkAreaMm2 } from "@/lib/pricing-rules";
import type { StoredOrderLine } from "@/lib/types";
import type { ByoDetails, DesignSpecs, MotifLayerSpec, Order, OrderChannel, TextLayerSpec, UploadLayerSpec } from "@/lib/types";
import type { CreateDesignLinkInput, PublicDesignSessionInput, SubmitDesignInput } from "@/lib/validation";
import { deliverDesignerWebhook } from "@/lib/webhook";

export class DesignLinkNotFoundError extends Error {
  constructor() {
    super("Design link not found");
    this.name = "DesignLinkNotFoundError";
  }
}

export class DesignLinkExpiredError extends Error {
  constructor() {
    super("This design link has expired");
    this.name = "DesignLinkExpiredError";
  }
}

export class DesignLinkUsedError extends Error {
  readonly orderId: string | null;
  constructor(orderId: string | null) {
    super("This design link has already been used");
    this.name = "DesignLinkUsedError";
    this.orderId = orderId;
  }
}

export class DesignLinkInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DesignLinkInputError";
  }
}

type DesignLinkRow = {
  token: string;
  customer_name: string;
  customer_psid: string | null;
  messenger_thread_id: string | null;
  preselected_item_id: string | null;
  status: string;
  order_id: string | null;
  created_at: unknown;
  used_at: unknown;
  expires_at: unknown;
  channel?: string | null;
  initial_quantity?: number | string | null;
  bundle_id?: string | null;
};

function asIso(value: unknown): string | null {
  if (value == null) return null;
  if (value instanceof Date) return value.toISOString();
  const text = String(value);
  if (/^\d{4}-\d{2}-\d{2}T/.test(text)) {
    const parsed = new Date(text);
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString();
  }
  return text;
}

function isExpired(row: DesignLinkRow, now = Date.now()): boolean {
  if (row.status === "expired") return true;
  const expiresAt = asIso(row.expires_at);
  if (!expiresAt) return false;
  return new Date(expiresAt).getTime() <= now;
}

function expiryPredicate(): string {
  if (databaseDialect() === "postgres") {
    return "(expires_at IS NULL OR expires_at > ?::timestamptz)";
  }
  return "(expires_at IS NULL OR expires_at > ?)";
}

export function createDesignToken(): string {
  return randomBytes(24).toString("base64url");
}

export async function createDesignLink(input: CreateDesignLinkInput): Promise<{
  token: string;
  expiresAt: string;
}> {
  if (input.preselectedItemId && !isKnownDesignItem(input.preselectedItemId)) {
    throw new DesignLinkInputError("Unknown item");
  }
  const db = await getDb();
  const token = createDesignToken();
  const now = new Date();
  const hours = input.expiresInHours ?? DEFAULT_DESIGN_LINK_HOURS;
  const expiresAt = new Date(now.getTime() + hours * 60 * 60 * 1000).toISOString();
  await db.run(
    `INSERT INTO design_links (
      token, customer_name, customer_psid, messenger_thread_id, preselected_item_id,
      status, order_id, created_at, used_at, expires_at
    ) VALUES (?, ?, ?, ?, ?, 'active', NULL, ?, NULL, ?)`,
    [
      token,
      input.customerName,
      input.customerPsid ?? null,
      input.messengerThreadId ?? null,
      input.preselectedItemId ?? null,
      now.toISOString(),
      expiresAt,
    ],
  );
  return { token, expiresAt };
}

export async function createPublicDesignSession(input: PublicDesignSessionInput): Promise<{
  token: string;
  expiresAt: string;
  key: string;
  quantity: number;
}> {
  const requested = requestedDesignKey(input);
  const deals = publishFlagsFromEnv().deals === true;
  // With bundle deals on, old bundle links (e.g. ?bundle=host-gift) open the first single
  // item instead of failing. With them off, bundles behave exactly as before.
  const retiredBundle = deals && requested ? bundleById(requested)?.retired === true : false;
  if (requested && !retiredBundle && isKnownDesignItem(requested) && !isChoicePublished(requested)) {
    throw new DesignLinkInputError("That set is not available yet");
  }
  const selection = resolvePublicSelection(
    {
      item: input.item,
      sku: input.sku,
      qty: input.qty,
      bundle: input.bundle,
    },
    deals,
  );
  if (!isChoicePublished(selection.key)) throw new DesignLinkInputError("That item is not available yet");
  const db = await getDb();
  const token = createDesignToken();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000).toISOString();
  const bundleId = bundleById(selection.key) ? selection.key : null;
  await db.run(
    `INSERT INTO design_links (
      token, customer_name, customer_psid, messenger_thread_id, preselected_item_id,
      status, order_id, created_at, used_at, expires_at, channel, initial_quantity, bundle_id
    ) VALUES (?, '', NULL, NULL, ?, 'active', NULL, ?, NULL, ?, 'website', ?, ?)`,
    [token, selection.key, now.toISOString(), expiresAt, selection.quantity, bundleId],
  );
  return { token, expiresAt, key: selection.key, quantity: selection.quantity };
}

async function readLink(db: Sql, token: string): Promise<DesignLinkRow | undefined> {
  return db.get<DesignLinkRow>("SELECT * FROM design_links WHERE token = ?", [token]);
}

export async function getDesignLinkView(token: string): Promise<DesignLinkView> {
  if (!isDesignToken(token)) return { state: "missing" };
  const db = await getDb();
  const row = await readLink(db, token);
  if (!row) return { state: "missing" };

  if (row.status === "active" && isExpired(row)) {
    await db.run("UPDATE design_links SET status = 'expired' WHERE token = ? AND status = 'active'", [token]);
    return { state: "expired" };
  }
  if (row.status === "expired" || isExpired(row)) return { state: "expired" };

  if (row.status === "used") {
    if (!row.order_id) return { state: "expired" };
    const order = await getOrder(String(row.order_id));
    if (!order) return { state: "expired" };
    return { state: "used", confirmation: confirmationFromOrder(order) };
  }

  return {
    state: "active",
    customerName: String(row.customer_name),
    preselectedItemId: row.preselected_item_id == null ? null : String(row.preselected_item_id),
    initialQuantity: clampQuantity(
      row.initial_quantity == null || row.initial_quantity === "" ? 1 : Number(row.initial_quantity),
    ),
    expiresAt: asIso(row.expires_at),
    publish: publishFlagsFromEnv(),
  };
}

function resolveSubmittedLayers(
  input: SubmitDesignInput,
  fallbackFont: TextLayerSpec["font"],
): { texts: TextLayerSpec[]; motifs: MotifLayerSpec[]; uploads: UploadLayerSpec[] } {
  const texts: TextLayerSpec[] = [];
  if (input.texts) {
    input.texts.forEach((layer, index) => {
      if (!layer.text.trim()) return;
      const font = fontById(layer.fontId);
      if (!font) throw new DesignLinkInputError("Unknown font");
      texts.push({
        id: `text-${index + 1}`,
        text: layer.text,
        font: { id: font.id, label: font.label, family: font.family },
        layout: layer.layout,
      });
    });
  } else if (input.text.trim()) {
    if (!input.layout.text) throw new DesignLinkInputError("Text placement is missing");
    texts.push({ id: "text-1", text: input.text, font: fallbackFont, layout: input.layout.text });
  }

  const motifs: MotifLayerSpec[] = [];
  if (input.motifs) {
    input.motifs.forEach((layer, index) => {
      if (layer.motifId === "custom" || layer.motifId === "upload") {
        throw new DesignLinkInputError("Uploads are not motifs. Send custom artwork as an upload layer.");
      }
      const motif = motifById(layer.motifId);
      if (!motif) throw new DesignLinkInputError("Unknown motif");
      motifs.push({ id: `motif-${index + 1}`, motifId: motif.id, label: motif.label, layout: layer.layout });
    });
  } else if (input.motifId && input.motifId !== "custom" && input.motifId !== "upload") {
    const motif = motifById(input.motifId);
    if (!motif) throw new DesignLinkInputError("Unknown motif");
    if (!input.layout.motif) throw new DesignLinkInputError("Motif placement is missing");
    motifs.push({ id: "motif-1", motifId: motif.id, label: motif.label, layout: input.layout.motif });
  } else if (input.motifId && !motifById(input.motifId)) {
    throw new DesignLinkInputError("Unknown motif");
  }

  const uploads: UploadLayerSpec[] = [];
  if (input.uploads) {
    input.uploads.forEach((layer, index) => {
      uploads.push({
        id: `upload-${index + 1}`,
        label: "Uploaded artwork",
        layout: layer.layout,
        threshold: layer.etchThreshold ?? null,
        artworkHash: submittedArtworkHash(layer, input.artwork),
      });
    });
  } else if (input.motifId === "custom" || input.motifId === "upload") {
    if (!input.layout.motif) throw new DesignLinkInputError("Motif placement is missing");
    uploads.push({
      id: "upload-1",
      label: "Uploaded artwork",
      layout: input.layout.motif,
      threshold: input.etchThreshold ?? null,
      artworkHash: hashEngravingArtwork(input.engravingArtwork),
    });
  }

  const limit = layerLimitError(texts.length, motifs.length, uploads.length);
  if (limit) throw new DesignLinkInputError(limit);
  return { texts, motifs, uploads };
}

function submittedArtworkHash(
  layer: { artworkHash?: string | null; engravingArtwork?: string | null },
  artwork: Record<string, string> | undefined,
): string | null {
  if (layer.artworkHash) {
    const data = artwork?.[layer.artworkHash];
    if (data) {
      const hash = hashEngravingArtwork(data);
      if (hash !== layer.artworkHash) {
        throw new DesignLinkInputError("Custom artwork did not match its fingerprint");
      }
      return hash;
    }
  }
  return hashEngravingArtwork(layer.engravingArtwork);
}


/**
 * With bundle deals on, customers buy single items and the cart applies the deals. A
 * stale page can still send a set SKU or a bundle id: a same-item set (e.g. QE-WG-4)
 * becomes its single item with the set's piece count as quantity, and the cart prices it
 * at the same pack price (one line, one design). Mixed sets and bundles are refused with
 * a clear message. Only called when the switch is on; off, sets and bundles sell as before.
 */
export function singleItemLine<T extends { itemSku?: string | null; bundleId?: string | null; quantity: number; byo?: unknown }>(
  line: T,
): T {
  if (line.byo) return line;
  if (line.bundleId) throw new DesignLinkInputError(RETIRED_SET_MESSAGE);
  const set = line.itemSku ? setBySku(line.itemSku) : undefined;
  if (!set) return line;
  const sameType = set.dealItems.length === 1 ? set.dealItems[0] : null;
  if (!sameType) throw new DesignLinkInputError(RETIRED_SET_MESSAGE);
  const quantity = line.quantity * sameType.qty;
  if (quantity > 24) throw new DesignLinkInputError("Quantity must be 24 or fewer");
  return { ...line, itemSku: sameType.sku, quantity };
}

function buildSpecs(input: SubmitDesignInput): {
  specs: DesignSpecs;
  details: string;
  itemName: string;
  orderSku: string | null;
  unitCents: number | null;
  quoteLabel: string;
  byo: ByoDetails | null;
  blank: ReturnType<typeof resolveChoice>["blank"];
} {
  const giftWrap = input.giftWrap === true;
  let byo: ByoDetails | null = null;
  let choice = resolveChoice(input.itemSku ?? "", defaultByoBlank());

  if (input.byo) {
    const material = byoMaterial(input.byo.material);
    if (!material) throw new DesignLinkInputError("Unknown material");
    byo = makeByoDetails({
      description: input.byo.description,
      material: material.id,
      widthMm: input.byo.engravableWidthMm,
      heightMm: input.byo.engravableHeightMm,
      photoAttached: input.byo.photoAttached,
    });
    choice = resolveChoice("byo", byoBlank(byo.engravableMm.width, byo.engravableMm.height, material.etch));
  } else if (input.bundleId) {
    if (!bundleById(input.bundleId)) throw new DesignLinkInputError("Unknown bundle");
    choice = resolveChoice(input.bundleId, defaultByoBlank());
    if (choice.kind !== "bundle") throw new DesignLinkInputError("Unknown bundle");
  } else if (input.itemSku && (setBySku(input.itemSku) || choice.kind === "blank") && choice.key === input.itemSku) {
    choice = resolveChoice(input.itemSku, defaultByoBlank());
  } else {
    throw new DesignLinkInputError("Unknown item");
  }
  if (!byo && !isChoicePublished(choice.key)) {
    throw new DesignLinkInputError("That item is not available yet");
  }

  const font = fontById(input.fontId);
  if (!font) throw new DesignLinkInputError("Unknown font");

  const layers = resolveSubmittedLayers(input, { id: font.id, label: font.label, family: font.family });
  const text = layers.texts[0]?.text ?? "";
  const motif = layers.motifs[0]
    ? { id: layers.motifs[0].motifId, label: layers.motifs[0].label, threshold: null as number | null }
    : layers.uploads[0]
      ? { id: "custom", label: layers.uploads[0].label, threshold: layers.uploads[0].threshold }
      : null;
  if (!layers.texts.length && !layers.motifs.length && !layers.uploads.length) {
    throw new DesignLinkInputError("Add engraving text or a motif");
  }

  const bytes = pngDataUrlBytes(input.previewPng);
  if (bytes == null) throw new DesignLinkInputError("Preview must be a PNG image");
  if (bytes > MAX_PREVIEW_BYTES) throw new DesignLinkInputError("Preview image is too large");

  const note = input.customerNote?.trim() ? input.customerNote.trim() : null;
  const blank = choice.blank;
  const boxes = [
    ...layers.texts.map((layer) => layer.layout),
    ...layers.motifs.map((layer) => layer.layout),
    ...layers.uploads.map((layer) => layer.layout),
  ];
  const specs: DesignSpecs = {
    itemSku: byo ? "BYO" : (choice.orderSku ?? blank.sku),
    text,
    font: layers.texts[0]?.font ?? { id: font.id, label: font.label, family: font.family },
    motif,
    texts: layers.texts,
    motifs: layers.motifs,
    uploads: layers.uploads,
    layout: {
      text: layers.texts[0]?.layout ?? null,
      motif: layers.motifs[0]?.layout ?? layers.uploads[0]?.layout ?? null,
    },
    safeAreaStatus: placementStatus(blank, boxes[0] ?? null, boxes[1] ?? null, boxes.slice(2)),
    customerNote: note,
    giftWrap,
    giftWrapPriceAud: giftWrap ? pricingConfig().giftWrapFeeAud : 0,
    byo,
    bundle: choice.bundle,
  };
  const wrapAud = pricingConfig().giftWrapFeeAud;
  const wrapShown = Number.isInteger(wrapAud) ? String(wrapAud) : wrapAud.toFixed(2);
  const details = [
    ...layers.texts.map((layer, index) => `Text ${index + 1}: ${layer.text} (${layer.font.label})`),
    ...layers.motifs.map((layer) => `Motif: ${layer.label}`),
    ...layers.uploads.map((layer) => `Artwork: ${layer.label}`),
    describeBox("Text box", specs.layout.text),
    describeBox("Motif box", specs.layout.motif),
    `Safe area: ${specs.safeAreaStatus}`,
    giftWrap ? `Gift wrap: Yes - +$${wrapShown} AUD` : "Gift wrap: No",
    byo ? byo.flag : null,
    byo ? `Description: ${byo.description}` : null,
    byo ? `Material: ${byo.materialLabel}` : null,
  ]
    .filter(Boolean)
    .join(" | ");
  const itemName =
    choice.kind === "blank" ? `${blank.name} (${blank.detail})` : choice.kind === "byo" ? "Your Own Item" : choice.name;
  return {
    specs,
    details,
    itemName,
    orderSku: choice.orderSku,
    unitCents: choice.unitCents,
    quoteLabel: choice.quoteLabel,
    byo,
    blank,
  };
}

function webhookEngraving(
  lines: Array<{ built: { itemName: string; specs: DesignSpecs } }>,
): { engravingText: string | null; fontLabel: string; motifLabel: string | null; layerLines: string[] } {
  const texts: string[] = [];
  const fonts: string[] = [];
  const motifs: string[] = [];
  const layerLines: string[] = [];
  for (const line of lines) {
    const design = normalizeDesignSpecs(line.built.specs);
    if (lines.length > 1) layerLines.push(line.built.itemName);
    for (const layer of design.texts) {
      const text = layer.text.trim().replace(/\s+/g, " ");
      if (!text) continue;
      texts.push(text);
      fonts.push(layer.font.label);
      layerLines.push(`Text: "${text}" (${layer.font.label})`);
    }
    for (const layer of design.motifs) {
      motifs.push(layer.label);
      layerLines.push(`Motif: ${layer.label}`);
    }
    for (const layer of design.uploads) {
      motifs.push(layer.label);
      layerLines.push(`Artwork: ${layer.label}`);
    }
  }
  return {
    engravingText: texts.join(" | ") || null,
    fontLabel: [...new Set(fonts)].join(", ") || lines[0]?.built.specs.font.label || "",
    motifLabel: motifs.length ? motifs.join(", ") : null,
    layerLines,
  };
}

export async function submitDesignLink(token: string, input: SubmitDesignInput): Promise<Order> {
  if (!isDesignToken(token)) throw new DesignLinkNotFoundError();
  const sources = (
    input.items?.length ? input.items.map((line) => ({ ...input, ...line, items: undefined })) : [input]
  ).map((line) => (publishFlagsFromEnv().deals ? singleItemLine(line) : line));
  const builtLines = sources.map((line) => {
    const built = buildSpecs(line);
    const uploads = built.specs.uploads ?? [];
    const legacyUpload = !line.uploads && (line.motifId === "custom" || line.motifId === "upload");
    const hashes = uploads
      .map((upload) => upload.artworkHash)
      .filter((hash): hash is string => Boolean(hash));
    if ((legacyUpload || uploads.length > 0) && hashes.length !== uploads.length) {
      throw new DesignLinkInputError("Custom artwork must be a PNG, JPEG, WebP, or GIF image");
    }
    return {
      built,
      quantity: line.quantity,
      uploadFingerprints: hashes,
      previewPng: line.previewPng,
      designKey: designFeeKey(built.orderSku, {
        texts: (built.specs.texts ?? []).map((layer) => ({ text: layer.text, font: layer.font })),
        motifs: built.specs.motifs ?? [],
        uploads: built.specs.uploads ?? [],
      }),
    };
  });
  const priced = priceOrder(
    builtLines.map((line) => ({
      unitCents: line.built.unitCents,
      sku: line.built.orderSku,
      quantity: line.quantity,
      areaMm2: unionArtworkAreaMm2(artworkBoxes({
        ...line.built.specs,
        texts: line.built.specs.texts ?? [],
        motifs: line.built.specs.motifs ?? [],
        uploads: line.built.specs.uploads ?? [],
      })),
      giftWrap: line.built.specs.giftWrap === true,
      uploadFingerprints: line.uploadFingerprints,
      textCount: line.built.specs.texts?.length ?? 0,
      motifCount: line.built.specs.motifs?.length ?? 0,
      designKey: line.designKey,
    })),
  );
  const quoteOnly = priced.lines.every((line) => line.quote);
  const amountDueCents = quoteOnly ? null : priced.rangedCents;
  const giftWrap = priced.wrapCents > 0;
  const built = builtLines[0].built;
  const storedLines: StoredOrderLine[] = builtLines.map((line, index) => {
    const price = priced.lines[index];
    const areaMm2 = unionArtworkAreaMm2(artworkBoxes({
      ...line.built.specs,
      texts: line.built.specs.texts ?? [],
      motifs: line.built.specs.motifs ?? [],
      uploads: line.built.specs.uploads ?? [],
    }));
    return {
      lineId: `line_${index + 1}`,
      sku: line.built.orderSku,
      name: line.built.itemName,
      quantity: line.quantity,
      text: line.built.specs.text,
      fontLabel: line.built.specs.font.label,
      motifLabel: line.built.specs.motif?.label ?? (line.uploadFingerprints.length ? "Uploaded artwork" : null),
      giftWrap: line.built.specs.giftWrap === true,
      baseCents: price.baseCents,
      coverageCents: price.coverageCents,
      coverageLabel: price.coverage.label,
      wrapCents: price.wrapCents,
      lineCents: price.lineCents,
      quote: price.quote,
      previewPng: line.previewPng,
      byo: line.built.byo,
      specs: {
        ...line.built.specs,
        pricing: {
          areaMm2,
          coverageLabel: price.coverage.label,
          coverageCents: price.coverageCents,
          uploadCents: index === 0 ? priced.uploadCents : 0,
          textFeeCents: price.textFeeCents,
          motifFeeCents: price.motifFeeCents,
          wrapCents: price.wrapCents,
          baseCents: price.baseCents,
          dealCents: price.dealCents,
          dealLabel: price.dealLabel,
          dealShared: price.dealShared,
          dealGroup: price.dealGroup,
        },
      },
    };
  });
  const totals = designTotals(built.unitCents, builtLines[0].quantity, giftWrap);

  const db = await getDb();
  const now = new Date().toISOString();
  let orderId = "";

  await db.transaction(async (tx) => {
    const claimed = await tx.get<DesignLinkRow>(
      `UPDATE design_links
       SET status = 'used', used_at = ?
       WHERE token = ? AND status = 'active' AND ${expiryPredicate()}
       RETURNING *`,
      [now, token, now],
    );
    if (!claimed) {
      const existing = await readLink(tx, token);
      if (!existing) throw new DesignLinkNotFoundError();
      if (existing.status === "used") throw new DesignLinkUsedError(existing.order_id);
      throw new DesignLinkExpiredError();
    }

    const customerName = input.customerName?.trim() || String(claimed.customer_name).trim();
    if (!customerName) throw new DesignLinkInputError("Your name is required");
    const channel: OrderChannel = claimed.channel === "website" ? "website" : "messenger";
    const engravingText =
      built.specs.text || (built.specs.motif ? `Motif: ${built.specs.motif.label}` : null);

    orderId = await insertOrder(tx, {
      customerName,
      customerPsid: claimed.customer_psid == null ? null : String(claimed.customer_psid),
      messengerThreadId: claimed.messenger_thread_id == null ? null : String(claimed.messenger_thread_id),
      itemSku: builtLines.length > 1 ? null : built.orderSku,
      itemName: builtLines.length > 1 ? `${builtLines.length} engraved items` : built.itemName,
      quantity: builtLines.reduce((sum, line) => sum + line.quantity, 0),
      engravingText,
      notes: built.specs.customerNote,
      priceCents: amountDueCents ?? 0,
      paymentStatus: "pending_payment",
      payIdStatus: "unpaid",
      amountDueCents,
      designSpecs: storedLines[0].specs,
      designPreviewPng: builtLines[0].previewPng,
      engravingDetails: storedLines.map((line) => `${line.name}: ${line.quote ? "Quote" : `$${((line.lineCents ?? 0) / 100).toFixed(2)}`}`).join(" | "),
      giftWrap,
      giftWrapPriceCents: priced.wrapCents,
      channel,
      customerEmail: input.customerEmail ?? null,
      orderItems: storedLines,
      priceDisplay: priced.display,
    });

    await tx.run("UPDATE design_links SET order_id = ? WHERE token = ?", [orderId, token]);
  });

  const order = await getOrder(orderId);
  if (!order) throw new Error("Order insert failed");

  const engraving = webhookEngraving(builtLines);
  try {
    const delivery = await deliverDesignerWebhook({
      id: order.id,
      orderNumber: order.orderNumber,
      paymentReference: order.paymentReference || order.orderNumber,
      customerName: order.customerName,
      customerPsid: order.customerPsid,
      messengerThreadId: order.messengerThreadId,
      itemName: order.itemName,
      itemSku: order.itemSku,
      quantity: order.quantity,
      totalAud: webhookTotalAud(order.amountDueCents),
      amountDueCents: order.amountDueCents,
      payid: PAYID,
      engravingText: engraving.engravingText,
      fontLabel: engraving.fontLabel,
      motifLabel: engraving.motifLabel,
      customerNote: built.specs.customerNote,
    }, {
      channel: order.channel,
      giftWrap: order.giftWrap,
      giftWrapPriceAud: order.giftWrapPriceAud,
      priceGuide: priced.display,
      byo: built.byo,
      messengerBlock: messengerHandoffBlock({
        customerName: order.customerName,
        itemLine: built.byo
          ? `Your Own Item - ${built.byo.flag}`
          : `${order.itemName}${order.itemSku ? ` (${order.itemSku})` : ""}`,
        quantity: order.quantity,
        unitCents: built.unitCents,
        giftWrap: order.giftWrap,
        quoteLabel: built.quoteLabel,
        priceLabel: priced.display,
        text: built.specs.text,
        fontLabel: engraving.fontLabel,
        motifLabel: engraving.motifLabel,
        layerLines: engraving.layerLines,
        textLayout: built.specs.layout.text ? describeBox("text", built.specs.layout.text) : null,
        motifLayout: built.specs.layout.motif ? describeBox("motif", built.specs.layout.motif) : null,
        safeArea: `${built.blank.safeWidthMm} x ${built.blank.safeHeightMm} mm`,
        faceSize: `${built.blank.faceWidthMm} x ${built.blank.faceHeightMm} mm`,
        safeAreaStatus: built.specs.safeAreaStatus,
        customerNote: built.specs.customerNote,
        byo: built.byo,
      }),
    });
    if (delivery.webhookStatus === "failed") {
      console.error("Designer webhook failed", delivery.webhookError);
    }
  } catch (error) {
    console.error("Designer webhook failed", error);
  }

  try {
    const { deliverOrderEmail } = await import("@/lib/email");
    return await deliverOrderEmail(order.id, "confirmation", { mode: "auto" });
  } catch (error) {
    console.error("confirmation email failed", {
      orderNumber: order.orderNumber,
      error: error instanceof Error ? error.name : "error",
    });
    return order;
  }
}
