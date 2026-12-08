import { blankBySku } from "@/lib/catalog";
import { bundleById, setById, setBySku } from "@/lib/offers";
import { ladderTotalCents, quantityDeals, quantityLadders } from "@/lib/quantity-deals";

/**
 * Customer copy for retired sets and automatic quantity deals (QE Design Lead review,
 * 2026-12-08). Deal copy that mentions savings or price breaks is only shown when
 * PUBLISH_BUNDLE_DEALS is on, so nothing promises a saving the cart will not give.
 */

export const RETIRED_SET_MESSAGE = "This set is no longer available as a set. Add the items you'd like individually.";

export const DEAL_HINT =
  "Quantity deals apply automatically at eligible quantities when you order the same item with the same design.";

export const SINGLE_ITEMS_NOTE = "Each item is sold individually.";

export const TRAY_DEAL_NOTE =
  "Each tray price is for that row on its own. Matching items with the same design are combined at Review.";

export const DEAL_EXTRAS_NOTE = "Extra design and gift-wrap charges may apply.";

const MAX_QUANTITY = 24;

function money(cents: number): string {
  return `$${(cents / 100).toFixed(2)} AUD`;
}

function dollars(cents: number): string {
  return cents % 100 === 0 ? `$${cents / 100}` : `$${(cents / 100).toFixed(2)}`;
}

/**
 * The existing approved price breaks for one single item, from its same-item packs in
 * src/data/sets.json, with the saving against single prices. Empty for items with no
 * pack (most items): the caller then shows no breaks rather than implying one exists.
 */
export function dealPriceBreaks(sku: string | null | undefined): Array<{ qty: number; priceCents: number; saveCents: number }> {
  const blank = sku ? blankBySku(sku) : undefined;
  if (!blank || blank.priceCents == null) return [];
  const unit = blank.priceCents;
  const ladder = quantityLadders().find((item) => item.sku === blank.sku);
  if (ladder) {
    if (ladder.totalsCents[0] !== unit) return [];
    return ladder.totalsCents
      .map((_, index) => index + 1)
      .filter((qty) => qty > 1)
      .map((qty) => ({ qty, priceCents: ladderTotalCents(ladder, qty), saveCents: qty * unit - ladderTotalCents(ladder, qty) }))
      .filter((brk) => brk.saveCents > 0);
  }
  return quantityDeals()
    .filter((deal) => deal.items.length === 1 && deal.items[0].sku === blank.sku)
    .map((deal) => ({ qty: deal.items[0].qty, priceCents: deal.priceCents, saveCents: deal.items[0].qty * unit - deal.priceCents }))
    .filter((brk) => brk.qty > 1 && brk.saveCents > 0)
    .sort((a, b) => a.qty - b.qty);
}

/**
 * "Same-design price breaks: 2 for $29 (save $9), 4 for $49 (save $27)." or null. States
 * the shared-setup assumption: one design, repeated on every piece.
 */
export function dealPriceBreaksNote(sku: string | null | undefined): string | null {
  const breaks = dealPriceBreaks(sku);
  if (!breaks.length) return null;
  const say = (brk: (typeof breaks)[number]) => `${brk.qty} for ${dollars(brk.priceCents)} (save ${dollars(brk.saveCents)})`;
  // A ladder that settles into one price per piece (coasters: $7.25 from 4) is shown as
  // "4 or more for $7.25 each" instead of listing every quantity up to 24.
  const flatFrom = breaks.findIndex((brk, index) => {
    if (breaks.length - index < 2 || brk.priceCents % brk.qty !== 0) return false;
    const each = brk.priceCents / brk.qty;
    return breaks.slice(index).every((later) => later.priceCents === later.qty * each);
  });
  const parts =
    flatFrom < 0
      ? breaks.map(say)
      : [
          ...breaks.slice(0, flatFrom).map(say),
          `${breaks[flatFrom].qty} or more for ${dollars(breaks[flatFrom].priceCents / breaks[flatFrom].qty)} each (${breaks[flatFrom].qty} for ${dollars(breaks[flatFrom].priceCents)}, save ${dollars(breaks[flatFrom].saveCents)})`,
        ];
  return `Same-design price breaks (one design repeated on every piece): ${parts.join(", ")}.`;
}

/** True for a set or bundle key that old links and pages may still carry. */
export function isRetiredOfferKey(key: string | null | undefined): boolean {
  if (!key) return false;
  return Boolean(setBySku(key) ?? setById(key) ?? bundleById(key));
}

/**
 * Notice for an old set or bundle link. Names the old offer and the item that opened;
 * a same-item set explains the quantity, a mixed set or bundle says the rest must be
 * added individually and that the old price and contents do not carry over.
 */
export function retiredOfferNotice(
  legacyKey: string | null | undefined,
  opened: { name: string; quantity: number },
  dealsOn: boolean,
): string | null {
  if (!legacyKey) return null;
  const set = setBySku(legacyKey) ?? setById(legacyKey);
  const bundle = set ? undefined : bundleById(legacyKey);
  const title = set?.title ?? bundle?.title;
  if (!title) return null;
  const sameItem = set && set.dealItems.length === 1 && set.dealItems[0].qty > 1;
  if (sameItem) {
    const capped = opened.quantity >= MAX_QUANTITY;
    return [
      `${title} is no longer available as a set.`,
      capped
        ? `We've opened ${opened.name} with quantity ${opened.quantity}, the most we take in one order.`
        : `We've opened ${opened.name} with quantity ${opened.quantity}, one for each piece in the old set.`,
      // With deals on the picker already explains quantity pricing; say it once.
      dealsOn ? null : "Each item is priced individually.",
    ]
      .filter(Boolean)
      .join(" ");
  }
  return [
    `${title} is no longer available as a set.`,
    `We've opened ${opened.name}${opened.quantity > 1 ? ` with quantity ${opened.quantity}` : ""}.`,
    "Add any other items you'd like individually.",
    "The old set price and contents don't carry over.",
  ].join(" ");
}

/** Review summary: deal name(s), amount saved, that it is in the total, and the extras. */
export function dealReviewNote(deals: Array<{ title: string; times: number }>, savedCents: number): string | null {
  if (savedCents <= 0 || !deals.length) return null;
  // The same deal on several different designs says so, so one label never stands for
  // a saving that is really several separate deals.
  const grouped = new Map<string, { times: number; designs: number }>();
  for (const deal of deals) {
    const seen = grouped.get(deal.title) ?? { times: 0, designs: 0 };
    grouped.set(deal.title, { times: seen.times + deal.times, designs: seen.designs + 1 });
  }
  const names = [...grouped].map(([title, { times, designs }]) =>
    designs > 1 ? `${title}, for each of ${designs} designs` : times > 1 ? `${title} x${times}` : title,
  );
  return `Quantity deal applied · You save ${money(savedCents)} (${names.join("; ")}). The saving is already taken off the total. ${DEAL_EXTRAS_NOTE}`;
}

/** One order line's part of a deal. A deal split over several lines says so. */
export function lineDealNote(label: string | null | undefined, cents: number, shared: boolean): string | null {
  if (cents <= 0) return null;
  const pack = label ? ` (${label})` : "";
  return shared ? `Share of quantity deal${pack}: -${money(cents)}` : `Quantity deal${pack}: -${money(cents)}`;
}

/** Order-level summary for emails, so the saving and the total read clearly. */
export function orderDealSummary(savedCents: number, totalLabel: string | null, label?: string | null): string | null {
  if (savedCents <= 0) return null;
  return `Quantity deal saving${label ? ` (${label})` : ""}: ${money(savedCents)}${totalLabel ? `, included in your total of ${totalLabel}` : ""}. ${DEAL_EXTRAS_NOTE}`;
}
