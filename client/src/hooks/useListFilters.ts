// A list's filters in the address bar (the owner's standing rule, AGENTS.md section 2; plan P7b, built 27 Nov 2026). The
// filters live in the URL, so a view survives a refresh, Back from a detail page, and can be sent as a link. One hook for every
// list instead of each screen keeping its filters in memory (13 lists lost them on Back; the audit of 27 Nov 2026).
//
//   const f = useListFilters({ q: text(), status: oneOf(STATUSES), placed: range('placedFrom', 'placedTo'), customer: id() });
//   f.values.status        // '' or one of STATUSES: a mistyped link never reaches the service
//   f.set('status', 'OPEN')  // written with replace: Back leaves the list, it does not undo each filter
//   f.clear()              // every filter of this list off (other params, such as a report id, are kept)
//   f.active               // how many filters are on (the search included): for "Clear filters" and the count line
//
// The bar's search box writes its text once typing pauses, so a screen asks the service with it as it is; an empty value removes its key.
import { useCallback, useMemo, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { DateRange } from '../components/DateRangeField';
import { idParam, oneOf as oneOfParam, rangeParam, withParam, withRange } from '../domain/listParams';

type TextSpec = { kind: 'text'; key?: string; max: number };
type OneSpec<T extends string> = { kind: 'one'; key?: string; values: readonly T[] };
type RangeSpec = { kind: 'range'; from: string; to: string };
type IdSpec = { kind: 'id'; key?: string };
type FlagSpec = { kind: 'flag'; key?: string };
export type FilterSpec = TextSpec | OneSpec<string> | RangeSpec | IdSpec | FlagSpec;

/** Free text (a search box). Longer than `max` is cut, so a pasted page never becomes a request. */
export const text = (key?: string, max = 120): TextSpec => ({ kind: 'text', key, max });
/** One value from a fixed list (a status, a mode); anything else in the address reads as ''. */
export const oneOf = <T extends string>(values: readonly T[], key?: string): OneSpec<T> => ({ kind: 'one', key, values });
/** A date range, under two keys (default `from` and `to`). */
export const range = (from = 'from', to = 'to'): RangeSpec => ({ kind: 'range', from, to });
/** An id (a customer, a supplier): only the services' safe id characters. */
export const id = (key?: string): IdSpec => ({ kind: 'id', key });
/** An on/off switch ("Show deactivated"): `1` in the address when on. */
export const flag = (key?: string): FlagSpec => ({ kind: 'flag', key });

type ValueOf<S> = S extends OneSpec<infer T> ? T | '' : S extends RangeSpec ? DateRange : S extends FlagSpec ? boolean : string;
export type FilterValues<D extends Record<string, FilterSpec>> = { [K in keyof D]: ValueOf<D[K]> };

/** What the address says for each filter (pure: the hook and the tests use it). */
export function readFilters<D extends Record<string, FilterSpec>>(defs: D, p: URLSearchParams): FilterValues<D> {
  const out: Record<string, unknown> = {};
  for (const [name, d] of Object.entries(defs)) {
    if (d.kind === 'text') out[name] = (p.get(d.key ?? name) ?? '').slice(0, d.max);
    else if (d.kind === 'one') out[name] = oneOfParam(p, d.key ?? name, d.values);
    else if (d.kind === 'range') out[name] = rangeParam(p, d.from, d.to);
    else if (d.kind === 'id') out[name] = idParam(p, d.key ?? name);
    else out[name] = p.get(d.key ?? name) === '1';
  }
  return out as FilterValues<D>;
}

/** The params with one filter written (or removed when empty). Never changes `p`. */
export function writeFilter(p: URLSearchParams, d: FilterSpec, name: string, value: unknown): URLSearchParams {
  if (d.kind === 'range') return withRange(p, (value as DateRange) ?? { from: '', to: '' }, d.from, d.to);
  if (d.kind === 'flag') return withParam(p, d.key ?? name, value ? '1' : '');
  return withParam(p, d.key ?? name, typeof value === 'string' ? value : '');
}

/** How many filters are on (a range counts once, a switch when on). */
export function activeCount<D extends Record<string, FilterSpec>>(defs: D, values: FilterValues<D>): number {
  let n = 0;
  for (const [name, d] of Object.entries(defs)) {
    const v = (values as Record<string, unknown>)[name];
    if (d.kind === 'range') n += (v as DateRange).from || (v as DateRange).to ? 1 : 0;
    else if (d.kind === 'flag') n += v ? 1 : 0;
    else n += v ? 1 : 0;
  }
  return n;
}

/** Options: `alsoClear` names keys every filter write removes as well (a server list's cursor: hooks/useServerList.ts). */
export interface ListFilterOptions {
  alsoClear?: readonly string[];
}

/** The params without the keys a filter change makes stale (the cursor of a server list). Never changes `p`. */
export function withoutKeys(p: URLSearchParams, keys: readonly string[] | undefined): URLSearchParams {
  if (!keys?.length) return p;
  const q = new URLSearchParams(p);
  for (const k of keys) q.delete(k);
  return q;
}

export function useListFilters<D extends Record<string, FilterSpec>>(defs: D, opts: ListFilterOptions = {}) {
  const [params, setParams] = useSearchParams();
  // `defs` is a literal at the call site: its keys and kinds never change for a screen
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const values = useMemo(() => readFilters(defs, params), [params]);
  // Several writes in one go must add up (27 Nov 2026: the bar's "Clear filters" calls each control's change in turn, and
  // react-router's setSearchParams(fn) hands every call the params of this render, so only the last write survived). Each write
  // builds on the address the previous one asked for until the next render brings it.
  const latest = useRef(params);
  const pending = useRef<URLSearchParams | null>(null);
  if (latest.current !== params) {
    latest.current = params;
    pending.current = null;
  }
  const write = useCallback(
    (change: (p: URLSearchParams) => URLSearchParams) => {
      const next = change(new URLSearchParams(pending.current ?? latest.current));
      pending.current = next;
      setParams(next, { replace: true });
    },
    [setParams],
  );
  const set = useCallback(
    <K extends keyof D>(name: K, value: FilterValues<D>[K]) => write((p) => withoutKeys(writeFilter(p, defs[name], String(name), value), opts.alsoClear)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [write],
  );
  const clear = useCallback(
    () =>
      write((p) => {
        let q = p;
        for (const [name, d] of Object.entries(defs)) q = writeFilter(q, d, name, d.kind === 'range' ? { from: '', to: '' } : d.kind === 'flag' ? false : '');
        return withoutKeys(q, opts.alsoClear);
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [write],
  );
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const active = useMemo(() => activeCount(defs, values), [values]);
  return { values, set, clear, active, write, params };
}
