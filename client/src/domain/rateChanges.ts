// Supervisor > Rate changes (release 0.1.0, A9; choice-doc plans/0.1.0/S3-BUILD-CONTRACT.md sections 7.2 and 7.7): the kinds in
// words and the filters kept in the address bar,
// `/admin/rate-changes?kind=LIST,CSV&item=<id>&customer=<id>&big=yes|no&seen=yes|no&from=YYYY-MM-DD&to=YYYY-MM-DD`, so a view
// survives a refresh and Back. A value the list does not know is dropped, never sent. Pure: no data access.
import { RATE_CHANGE_KINDS, type RateChangeKind, type RateChangeQuery } from '../api/inventoryRates';
import { isRealDate } from '../lib/time';

export { RATE_CHANGE_KINDS, type RateChangeKind };

/** Each kind as the log names it (inventory RateChangeKind). */
export const RATE_CHANGE_KIND_LABEL: Record<RateChangeKind, string> = {
  LIST: 'Price list',
  SCHEDULED: 'Scheduled price',
  SCHEDULE_CANCELLED: 'Schedule cancelled',
  CSV: 'Price list import',
  CUSTOMER: 'Customer price',
  PURCHASE_COST: 'Purchase cost',
  INVOICE_RATE: 'Rate on an invoice',
};

/** What each kind records, for the filter's help. */
export const RATE_CHANGE_KIND_MEANING: Record<RateChangeKind, string> = {
  LIST: 'a price list rate changed by hand',
  SCHEDULED: 'a price list rate set to start on a later day',
  SCHEDULE_CANCELLED: 'a scheduled rate cancelled before it started',
  CSV: 'a price list rate changed by a file import',
  CUSTOMER: "a customer's own price set or removed",
  PURCHASE_COST: "an item's purchase cost moved by a receipt",
  INVOICE_RATE: 'a line billed at a rate other than its list or customer price',
};

export interface RateChangeFilters {
  kinds?: RateChangeKind[];
  itemId?: string;
  customerId?: string;
  big?: boolean;
  seen?: boolean;
  from?: string;
  to?: string;
}

export type RateChangeFilterKey = 'kind' | 'item' | 'customer' | 'big' | 'seen' | 'from' | 'to';

const yesNo = (v: string | null): boolean | undefined => (v === 'yes' ? true : v === 'no' ? false : undefined);

/** The filters in the address. Unknown kinds are dropped (every kind is no filter); `to` before `from` is dropped. */
export function rateChangeFiltersOf(params: URLSearchParams): RateChangeFilters {
  const asked = (params.get('kind') ?? '').split(',').map((k) => k.trim().toUpperCase());
  const kinds = RATE_CHANGE_KINDS.filter((k) => asked.includes(k));
  const itemId = params.get('item')?.trim() || undefined;
  const customerId = params.get('customer')?.trim() || undefined;
  const big = yesNo(params.get('big'));
  const seen = yesNo(params.get('seen'));
  const day = (key: 'from' | 'to') => {
    const v = params.get(key)?.trim();
    return isRealDate(v) ? v : undefined;
  };
  const from = day('from');
  const to = day('to');
  return {
    ...(kinds.length > 0 && kinds.length < RATE_CHANGE_KINDS.length ? { kinds } : {}),
    ...(itemId ? { itemId } : {}),
    ...(customerId ? { customerId } : {}),
    ...(big !== undefined ? { big } : {}),
    ...(seen !== undefined ? { seen } : {}),
    ...(from ? { from } : {}),
    ...(to && !(from && to < from) ? { to } : {}),
  };
}

/** Any filter in force (Clear filters, the empty list's words). */
export const rateChangesFiltered = (f: RateChangeFilters) => !!(f.kinds || f.itemId || f.customerId || f.big !== undefined || f.seen !== undefined || f.from || f.to);

/** The address for a change of one filter: the others kept, an emptied one removed. */
export function withRateChangeFilter(params: URLSearchParams, key: RateChangeFilterKey, value: string | null): URLSearchParams {
  const next = new URLSearchParams(params);
  if (value) next.set(key, value);
  else next.delete(key);
  return next;
}

/** The filters as the route takes them (api/inventoryRates.ts rateChangeQuery adds the page). */
export const rateChangeRouteFilters = (f: RateChangeFilters): Omit<RateChangeQuery, 'cursor' | 'limit'> => ({ ...f });

/** "+12.5%" or "−8%" (a minus sign, not a hyphen); "" without a figure. */
export function pctWords(pct: number | null): string {
  if (pct == null) return '';
  const abs = Math.abs(pct).toLocaleString('en-IN', { maximumFractionDigits: 2 });
  return pct > 0 ? `+${abs}%` : pct < 0 ? `−${abs}%` : '0%';
}
