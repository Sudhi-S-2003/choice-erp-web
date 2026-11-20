// One receipt by its id (review 19 Nov 2026: U11). The 19 Nov 2026 update reads it by id (GET /receivables/receipts/:id); an older
// service has no such route, so there a receipt is
// found by its customer and its day (the narrowest list the service filters), then by its customer alone, then by its day
// alone, each one page of the newest 100. Pure, so the order of the searches is tested without a server.

export interface ReceiptLookup {
  id: string;
  customerId?: string | null;
  /** When the receipt was made (an ISO time or a YYYY-MM-DD business date): the search covers that day and the days beside it. */
  at?: string | null;
}

export type ReceiptSearch = { customerId?: string; from?: string; to?: string; limit: 100; sortBy: 'createdAt'; sortOrder: 'desc' };

const day = (d: Date) => d.toISOString().slice(0, 10);

/** The day before and after (the business day is India's, the time may be UTC): a window of three days round `at`. */
function around(at: string | null | undefined): { from: string; to: string } | null {
  if (!at) return null;
  const base = /^\d{4}-\d{2}-\d{2}$/.test(at) ? new Date(`${at}T12:00:00Z`) : new Date(at);
  if (Number.isNaN(base.getTime())) return null;
  const ms = 24 * 60 * 60 * 1000;
  return { from: day(new Date(base.getTime() - ms)), to: day(new Date(base.getTime() + ms)) };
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
