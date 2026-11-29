// One receipt by its id (review 19 Nov 2026: U11). The 19 Nov 2026 update reads it by id (GET /receivables/receipts/:id); an older
// service has no such route, so there a receipt is
// found by its customer and its day (the narrowest list the service filters), then by its customer alone, then by its day
// alone, each one page of the newest 100. Pure, so the order of the searches is tested without a server.
import { addDays, businessDateOf } from '../lib/time';

export interface ReceiptLookup {
  id: string;
  customerId?: string | null;
  /** When the receipt was made (an ISO time or a YYYY-MM-DD business date): the search covers that day and the days beside it. */
  at?: string | null;
}

export type ReceiptSearch = { customerId?: string; from?: string; to?: string; limit: 100; sortBy: 'createdAt'; sortOrder: 'desc' };

/** The day before and after the receipt's business day (an instant is read as its day in the business zone): three days round `at`. */
function around(at: string | null | undefined): { from: string; to: string } | null {
  const base = businessDateOf(at);
  return base ? { from: addDays(base, -1), to: addDays(base, 1) } : null;
}

/** The searches to try, narrowest first; the caller stops at the first answer that holds the receipt. */
export function receiptSearches(q: ReceiptLookup): ReceiptSearch[] {
  const base = { limit: 100, sortBy: 'createdAt', sortOrder: 'desc' } as const;
  const window = around(q.at);
  const customer = q.customerId || undefined;
  const out: ReceiptSearch[] = [];
  if (customer && window) out.push({ ...base, customerId: customer, ...window });
  if (customer) out.push({ ...base, customerId: customer });
  if (window) out.push({ ...base, ...window });
  if (!customer && !window) out.push({ ...base });
  return out;
}
