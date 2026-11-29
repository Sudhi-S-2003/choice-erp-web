// Web 0.1.0 (26 Nov 2026): the address-bar filters of the lists added that day (staff audit, day-end figures, the pick
// discrepancy log, a vehicle's history). A filter lives in the address so a view survives refresh and back and can be linked;
// these helpers keep that the same everywhere. Pure: no data access.
import type { DateRange } from '../components/DateRangeField';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The params with `key` set to `value`, or removed when the value is empty. Never changes `p`. */
export function withParam(p: URLSearchParams, key: string, value: string | null | undefined): URLSearchParams {
  const q = new URLSearchParams(p);
  if (value) q.set(key, value);
  else q.delete(key);
  return q;
}

/** The params with a date range under `fromKey` and `toKey` (each left out when empty). */
export const withRange = (p: URLSearchParams, range: DateRange, fromKey = 'from', toKey = 'to') => withParam(withParam(p, fromKey, range.from), toKey, range.to);

/** A range from the address: a day only when it is a real `YYYY-MM-DD`, so a mistyped link never reaches the service. */
export function rangeParam(p: URLSearchParams, fromKey = 'from', toKey = 'to'): DateRange {
  const from = p.get(fromKey) ?? '';
  const to = p.get(toKey) ?? '';
  return { from: DAY.test(from) ? from : '', to: DAY.test(to) ? to : '' };
}

/** A value from the address only when it is one of `allowed`; else ''. */
export function oneOf<T extends string>(p: URLSearchParams, key: string, allowed: readonly T[]): T | '' {
  const v = p.get(key) ?? '';
  return (allowed as readonly string[]).includes(v) ? (v as T) : '';
}

/** An id from the address only when it looks like one (the services' safe ids); else ''. */
export function idParam(p: URLSearchParams, key: string): string {
  const v = p.get(key) ?? '';
  return /^[A-Za-z0-9_-]{1,64}$/.test(v) ? v : '';
}
