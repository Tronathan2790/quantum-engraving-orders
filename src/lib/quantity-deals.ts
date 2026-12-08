import laddersFile from "@/data/quantity-ladders.json";
import { blankBySku } from "@/lib/catalog";
import { CATALOG_SETS } from "@/lib/offers";

/**
 * Automatic bundle deals in the cart.
 *
 * Customers pick single items. When the cart holds several of the same item with the
 * same design, they are charged at that item's approved pack price (src/data/sets.json,
 * from Finance's pricing report). No deal price is computed or invented here: a deal
 * only ever swaps singles for a pack price a customer could already buy, and only when
 * that is cheaper.
 *
 * - Same-type packs only (QE-WG-2/4/6, QE-MDF3-C4): the cheapest mix of approved packs
 *   and single prices for the quantity (5 glasses = Set of 4 + 1 single).
 * - Mixed sets (the 3-board family QE-BB-SET) are out of scope and never applied.
 * - Sets with autoDeal false (board family, slate) are never applied.
 *
 * "Same design" uses the design content (text, fonts, motifs, artwork), not the piece
 * or its layout. The approved set prices assume the artwork is set up once and
 * repeated, so items with different designs are priced as singles.
 *
 * Price ladders (src/data/quantity-ladders.json) give an item a total for each quantity
 * (e.g. coasters 1-10). A ladder replaces that item's packs, so the two never stack.
 * Above the ladder's last step the cheapest split into ladder steps is charged, which
 * is what separate orders of those sizes would cost anyway.
 *
 * Quote lines never take part. Coverage, extra-layer, upload and gift-wrap fees are
 * unchanged: the deal only lowers the base item price.
 */

export type QuantityDeal = {
  setSku: string;
  title: string;
  priceCents: number;
  items: Array<{ sku: string; qty: number }>;
};

/** Customer label for a same-item price, e.g. "Timber Coaster, same-design price for 4". */
export function dealTitle(sku: string, qty: number): string {
  return `${blankBySku(sku)?.name ?? sku}, same-design price for ${qty}`;
}

export type QuantityLadder = {
  sku: string;
  status: string;
  /** Total item price in cents for quantity 1, 2, 3, ... (index 0 is the single price). */
  totalsCents: number[];
};

/** Same-item price ladders. An item with a ladder takes no pack deal. */
export function quantityLadders(): QuantityLadder[] {
  return (laddersFile.ladders as Array<{ sku: string; status: string; totalsAud: number[] }>).map((ladder) => ({
    sku: ladder.sku,
    status: ladder.status,
    totalsCents: ladder.totalsAud.map((aud) => Math.round(aud * 100)),
  }));
}

/** Item total for `count` pieces on a ladder; above the last step, the cheapest split into steps. */
export function ladderTotalCents(ladder: QuantityLadder, count: number): number {
  const steps = ladder.totalsCents;
  const cost = new Array<number>(count + 1).fill(0);
  for (let n = 1; n <= count; n += 1) {
    cost[n] = Number.POSITIVE_INFINITY;
    for (let size = 1; size <= Math.min(n, steps.length); size += 1) {
      cost[n] = Math.min(cost[n], cost[n - size] + steps[size - 1]);
    }
  }
  return cost[count];
}

/** Built on first use: offers.ts and pricing-rules.ts import each other indirectly. */
export function quantityDeals(): QuantityDeal[] {
  const laddered = new Set(quantityLadders().map((ladder) => ladder.sku));
  return CATALOG_SETS.filter(
    (set) => set.autoDeal && set.dealItems.length === 1 && !laddered.has(set.dealItems[0].sku),
  ).map((set) => ({
    setSku: set.sku,
    title: dealTitle(set.dealItems[0].sku, set.dealItems[0].qty),
    priceCents: Math.round(set.priceAud * 100),
    items: set.dealItems.map((item) => ({ sku: item.sku, qty: item.qty })),
  }));
}

export type DealLineInput = {
  sku: string | null;
  quantity: number;
  unitCents: number | null;
  quote: boolean;
  /** designFeeKey or any key; lines share a deal only when their design part matches. */
  designKey: string;
};

export type AppliedDeal = {
  setSku: string;
  title: string;
  times: number;
  savingsCents: number;
  lineIndexes: number[];
};

export type DealResult = {
  /** Saving per input line, in cents (0 when the line takes no part). */
  savings: number[];
  /** Short label per line, e.g. "Set of 4 engraved wine glasses", or null. */
  labels: Array<string | null>;
  applied: AppliedDeal[];
  totalCents: number;
};

/** The design part of a designFeeKey ({ sku, design }), so the piece does not matter. */
export function dealDesignKey(designKey: string): string {
  try {
    const parsed = JSON.parse(designKey) as { design?: unknown };
    if (parsed && typeof parsed === "object" && "design" in parsed) return JSON.stringify(parsed.design);
  } catch {
    // Not a fee key: keep the line on its own.
  }
  return designKey;
}

type Use = { deal: QuantityDeal; times: number };

/** Cheapest way to buy `count` of one item from its single price and its packs. */
function cheapestPacks(count: number, unitCents: number, packs: QuantityDeal[]): { cost: number; uses: Use[] } {
  const cost = new Array<number>(count + 1).fill(0);
  const pick = new Array<QuantityDeal | null>(count + 1).fill(null);
  for (let n = 1; n <= count; n += 1) {
    cost[n] = cost[n - 1] + unitCents;
    pick[n] = null;
    for (const pack of packs) {
      const size = pack.items[0].qty;
      if (size <= n && cost[n - size] + pack.priceCents < cost[n]) {
        cost[n] = cost[n - size] + pack.priceCents;
        pick[n] = pack;
      }
    }
  }
  const times = new Map<QuantityDeal, number>();
  for (let n = count; n > 0; ) {
    const pack = pick[n];
    if (!pack) {
      n -= 1;
      continue;
    }
    times.set(pack, (times.get(pack) ?? 0) + 1);
    n -= pack.items[0].qty;
  }
  return { cost: cost[count], uses: [...times].map(([deal, used]) => ({ deal, times: used })) };
}

/** Splits `total` cents across weights, keeping whole cents and the exact sum. */
function splitCents(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (total <= 0 || sum <= 0) return weights.map(() => 0);
  const raw = weights.map((weight) => (total * weight) / sum);
  const out = raw.map(Math.floor);
  let left = total - out.reduce((a, b) => a + b, 0);
  const order = raw.map((value, index) => ({ index, rest: value - Math.floor(value) })).sort((a, b) => b.rest - a.rest);
  for (const { index } of order) {
    if (left <= 0) break;
    out[index] += 1;
    left -= 1;
  }
  return out;
}

export function applyQuantityDeals(
  lines: DealLineInput[],
  deals: QuantityDeal[] = quantityDeals(),
  ladders: QuantityLadder[] = quantityLadders(),
): DealResult {
  const savings = lines.map(() => 0);
  const labels: Array<string[]> = lines.map(() => []);
  const applied: AppliedDeal[] = [];

  const groups = new Map<string, number[]>();
  lines.forEach((line, index) => {
    if (line.quote || line.unitCents == null || !line.sku || line.quantity < 1) return;
    const key = dealDesignKey(line.designKey);
    groups.set(key, [...(groups.get(key) ?? []), index]);
  });

  for (const indexes of groups.values()) {
    const count = new Map<string, number>();
    const unit = new Map<string, number>();
    for (const index of indexes) {
      const line = lines[index];
      const sku = line.sku as string;
      count.set(sku, (count.get(sku) ?? 0) + line.quantity);
      if (!unit.has(sku)) unit.set(sku, line.unitCents as number);
    }
    const uses: Array<Use & { skus: string[]; saving: number }> = [];

    // Same-type packs only: the cheapest mix of packs and singles for each item. An item
    // with a price ladder uses the ladder instead (never both).
    for (const [sku, remaining] of count) {
      const ladder = ladders.find((item) => item.sku === sku);
      if (ladder) {
        const price = unit.get(sku) as number;
        // The ladder is written for the current single price; if that changes, no deal.
        if (remaining < 2 || ladder.totalsCents[0] !== price) continue;
        const cost = ladderTotalCents(ladder, remaining);
        const saving = remaining * price - cost;
        if (saving <= 0) continue;
        const deal: QuantityDeal = {
          setSku: `ladder:${sku}`,
          title: dealTitle(sku, remaining),
          priceCents: cost,
          items: [{ sku, qty: remaining }],
        };
        uses.push({ deal, times: 1, skus: [sku], saving });
        continue;
      }
      const packs = deals.filter((item) => item.items.length === 1 && item.items[0].sku === sku);
      if (!packs.length || remaining < 1) continue;
      const price = unit.get(sku) as number;
      const best = cheapestPacks(remaining, price, packs);
      const saving = remaining * price - best.cost;
      if (saving <= 0) continue;
      const total = best.uses.reduce((sum, use) => sum + use.times, 0);
      let given = 0;
      best.uses.forEach((use, index) => {
        const share =
          index === best.uses.length - 1 ? saving - given : Math.round((saving * use.times) / Math.max(1, total));
        given += share;
        uses.push({ ...use, skus: [sku], saving: share });
      });
    }

    for (const use of uses) {
      const members = indexes.filter((index) => use.skus.includes(lines[index].sku as string));
      const weights = members.map((index) => (lines[index].unitCents as number) * lines[index].quantity);
      splitCents(use.saving, weights).forEach((cents, position) => {
        savings[members[position]] += cents;
      });
      const label = use.times > 1 ? `${use.deal.title} x${use.times}` : use.deal.title;
      for (const index of members) labels[index].push(label);
      applied.push({ setSku: use.deal.setSku, title: use.deal.title, times: use.times, savingsCents: use.saving, lineIndexes: members });
    }
  }

  return {
    savings,
    labels: labels.map((parts) => (parts.length ? parts.join(" + ") : null)),
    applied,
    totalCents: savings.reduce((sum, cents) => sum + cents, 0),
  };
}
