// A2: a fuller item master. Brand (Tally stock group) and category (Tally category; "Not Applicable" = none) filter
// billing's product search, the stock view and the stock ledger. Dormant items (real data: in no sampled voucher
// and no estimated stock) are hidden from billing search unless "Show dormant" is ticked and are labelled on the
// stock views; the supervisor marks an item active or dormant by hand (audited).
import { z } from 'zod';
import type { StockItem } from '../types';
import { DEMO_ACCESS } from '../data/demoAccess';
import { requireAdmin } from './company';
import { transact } from './db';
import { notFound } from './errors';
import { audit } from './orders';
import { parse } from './schemas';

export interface ItemFilter {
  brand?: string;
  category?: string;
  /** Billing search: dormant items stay hidden unless this is set. */
  showDormant?: boolean;
}

/** Brands and categories present in a list of items, sorted, with how many items each has. */
export function itemFacets(items: readonly Pick<StockItem, 'brand' | 'category' | 'dormant'>[]) {
  const count = (key: 'brand' | 'category') => {
    const m = new Map<string, number>();
    for (const i of items) if (i[key]) m.set(i[key]!, (m.get(i[key]!) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([value, n]) => ({ value, n }));
  };
  return { brands: count('brand'), categories: count('category'), dormant: items.filter((i) => i.dormant).length };
}

/** Applies the brand / category filters, and hides dormant items unless asked (`showDormant` defaults to true). */
export function filterItems<T extends Pick<StockItem, 'brand' | 'category' | 'dormant'>>(items: readonly T[], f: ItemFilter): T[] {
  return items.filter((i) => (!f.brand || i.brand === f.brand) && (!f.category || i.category === f.category) && (f.showDormant !== false || !i.dormant));
}

const dormantSchema = z.object({ dormant: z.boolean(), reason: z.string().trim().max(200).optional() });

/** PUT /api/items/:id/dormant — the supervisor marks an item dormant (hidden from billing search) or active again. */
export function setItemDormant(itemId: string, input: unknown, actorId: string) {
  const body = parse(dormantSchema, input);
  return transact((db) => {
    requireAdmin(db, actorId, DEMO_ACCESS.itemDormant, 'the item master');
    const item = db.items.find((i) => i.id === itemId);
    if (!item) throw notFound(`Item ${itemId}`);
    if (!!item.dormant === body.dormant) return item;
    item.dormant = body.dormant;
    audit(db, actorId, null, body.dormant ? 'ITEM_MARKED_DORMANT' : 'ITEM_MARKED_ACTIVE', `${item.name} (${item.sku}) marked ${body.dormant ? 'dormant: hidden from billing search' : 'active'}${body.reason ? `: ${body.reason}` : ''}`);
    return item;
  });
}
