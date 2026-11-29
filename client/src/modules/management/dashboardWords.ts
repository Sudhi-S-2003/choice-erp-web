// The MD dashboard's words for figures the service caps (review 19 Nov 2026: U10). Pure, for the tests.
import { countOf } from '../../lib/format';

/** analytics-reporting-service sends at most this many low-stock items (LOW_STOCK_LIMIT), lowest first, and no total. */
export const LOW_STOCK_LIMIT = 100;

/** The low-stock heading: the count when the list is whole, "the 100 lowest" when it may be cut at the cap. */
export const lowStockTitle = (shown: number, capped = shown >= LOW_STOCK_LIMIT) =>
  capped ? `Low stock · the ${shown} lowest at or below reorder level` : `Low stock · ${countOf(shown, 'item')} at or below reorder level`;
