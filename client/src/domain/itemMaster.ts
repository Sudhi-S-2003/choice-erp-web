// A2: a fuller item master. Brand (Tally stock group) and category (Tally category; "Not Applicable" = none) filter
// billing's product search, the stock view and the stock ledger. Dormant items are hidden from billing search unless
// "Show dormant" is ticked. The item filter and its facets.
import type { StockItem } from '../types';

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
