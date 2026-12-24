// The MD dashboard's words for figures the service caps (review 19 Nov 2026: U10). Pure, for the tests.
import { countOf, formatINR } from '../../lib/format';

/** analytics-reporting-service sends at most this many low-stock items (LOW_STOCK_LIMIT), lowest first, and no total. */
export const LOW_STOCK_LIMIT = 100;

/** The low-stock heading: the count when the list is whole, "the 100 lowest" when it may be cut at the cap. */
export const lowStockTitle = (shown: number, capped = shown >= LOW_STOCK_LIMIT) =>
  capped ? `Low stock · the ${shown} lowest at or below reorder level` : `Low stock · ${countOf(shown, 'item')} at or below reorder level`;

/** Nothing low: good news only where items have a level to fall to (null: the service does not say). */
export const nothingLow = (levelsSet: boolean | null) =>
  levelsSet === false
    ? 'No item has a reorder level yet, so nothing can show as low. Set the levels in the item master.'
    : levelsSet
      ? 'Every item with a reorder level is above it.'
      : 'No item is at or below a reorder level.';

/** Stock brought in without an expiry date is never near expiry; empty when every batch has one. */
export const noExpiryNote = (batches: number) =>
  batches > 0 ? `${countOf(batches, 'batch', 'batches')} in stock ${batches === 1 ? 'has' : 'have'} no expiry date, so ${batches === 1 ? 'it is' : 'they are'} never counted as near expiry.` : '';

/** The overdue tile's line. Overdue adds up whole bills; receivables also takes off credit not yet set against a bill. */
export const overdueSub = (k: { overdue: number; receivables: number; overdueCustomers: number }) =>
  `${countOf(k.overdueCustomers, 'customer')} past due date${k.overdue > k.receivables ? ` · ${formatINR(k.overdue - k.receivables)} above receivables: credit not yet set against bills is taken off there only` : ''}`;
