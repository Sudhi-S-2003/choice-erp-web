// A2: a fuller item master. Brand and category, by id (M6), filter the stock view, the stock ledger and the price lists. Dormant
// items are hidden from billing search unless "Show dormant" is ticked.
import type { StockItem } from '../types';

export interface ItemFilter {
  brandId?: string;
  categoryId?: string;
  /** Billing search: dormant items stay hidden unless this is set. */
  showDormant?: boolean;
}

/** Applies the brand and category filters, and hides dormant items unless asked (`showDormant` defaults to true). */
export function filterItems<T extends Pick<StockItem, 'brandId' | 'categoryId' | 'dormant'>>(items: readonly T[], f: ItemFilter): T[] {
  return items.filter((i) => (!f.brandId || i.brandId === f.brandId) && (!f.categoryId || i.categoryId === f.categoryId) && (f.showDormant !== false || !i.dormant));
}
