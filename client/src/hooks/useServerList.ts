// One way for a growing register to page, sort and filter on the server (0.2.0 step 2a-2, plan
// plans/0.2.0/LISTS-AND-QUERIES.md section 2). Everything that makes the view lives in the address bar, so a refresh, Back from a
// detail page or a link shows the same rows:
//   - the filters (useListFilters, as before),
//   - the sort: `sort` and `order`, only a pair the route serves (the service's DTO allow-list refuses any other: a mistyped link
//     reads as the default),
//   - the page: `cursor`, the opaque position the service gave with the page before (no page number in component state; a page
//     past the first is read by cursor, so it costs the same at any depth), and `size`, the rows per page (at most 100).
// Any change of filter, sort or size drops the cursor: the list starts again at its first page.
// Previous: a cursor only goes forward, so the cursor each page was reached from is remembered in sessionStorage (it survives a
// refresh and Back in the tab, and goes with the tab), with its page number and page 1's total. A cursor met with no memory (a
// link opened in another tab) reads as page 2 and Previous goes to the first page.
//
//   const list = useServerList({ filters: { status: oneOf(STATUSES) }, sorts: ['createdAt', 'grandTotal'], sort: { by: 'createdAt', order: 'desc' } });
//   const q = useOrderPage({ ...list.query, status: list.values.status });
//   <TH sort={list.sortOf('grandTotal')} onSort={() => list.onSort('grandTotal')}>Total</TH>
//   <Pagination {...list.bar(q.data)} noun="orders" />
import { useCallback, useEffect, useMemo } from 'react';
import { useLocation } from 'react-router-dom';
import { DEFAULT_PAGE_SIZE, PAGE_SIZE_OPTIONS } from '../components/Pagination';
import { nextSort, type SortDirection } from '../components/Table';
import { cursorPageOf, type CursorPageOf } from '../api/paging';
import { withParam } from '../domain/listParams';
import { useListFilters, type FilterSpec } from './useListFilters';

export type SortOrder = 'asc' | 'desc';
export interface ListSort<S extends string = string> {
  by: S;
  order: SortOrder;
}

export { cursorPageOf, type CursorPageOf };

/** What a page hook sends: the cursor (none on page 1), the rows per page and the sort. */
export interface ServerListQuery<S extends string = string> {
  cursor?: string;
  limit: number;
  sortBy: S;
  sortOrder: SortOrder;
}

// ------------------------------------------------------------------ the cursors remembered (sessionStorage)

interface Seen {
  /** The cursor this page was reached from ('' for page 1). */
  prev: string;
  page: number;
}
interface ListMemory {
  /** Page 1's count. */
  total?: { total: number; capped: boolean };
  cursors: Record<string, Seen>;
}

const STORE = 'choice.listCursors';
/** Lists remembered at once (the oldest goes first) and cursors per list. */
const MAX_LISTS = 40;
const MAX_CURSORS = 200;

type Memory = Record<string, ListMemory>;

function readMemory(): Memory {
  try {
    const raw = typeof sessionStorage === 'undefined' ? null : sessionStorage.getItem(STORE);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Memory) : {};
  } catch {
    return {};
  }
}

function writeMemory(m: Memory) {
  try {
    sessionStorage.setItem(STORE, JSON.stringify(m));
  } catch {
    // Storage full or off (a private window): Previous then goes to the first page; nothing else depends on it
  }
}

/** Changes one list's memory, keeping it the newest and the store within its bounds. */
export function rememberList(key: string, change: (l: ListMemory) => ListMemory) {
  const all = readMemory();
  const { [key]: mine, ...rest } = all;
  const next = change(mine ?? { cursors: {} });
  const cursorKeys = Object.keys(next.cursors);
  if (cursorKeys.length > MAX_CURSORS) for (const k of cursorKeys.slice(0, cursorKeys.length - MAX_CURSORS)) delete next.cursors[k];
  const kept = Object.entries(rest).slice(-(MAX_LISTS - 1));
  writeMemory({ ...Object.fromEntries(kept), [key]: next });
}

export const recallList = (key: string): ListMemory => readMemory()[key] ?? { cursors: {} };

/** Forgets every list's cursors (sign-out, another book). */
export function forgetListCursors() {
  try {
    sessionStorage.removeItem(STORE);
  } catch {
    // nothing remembered
  }
}

const RECORD_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The address's query after another godown or company is opened, or null when nothing in it has to go: no list keeps its place, and in
 * another company no filter keeps a record of the last one (a brand, a customer), which would show an empty list.
 */
export function freshSearch(search: string, otherBook: boolean): string | null {
  const p = new URLSearchParams(search);
  const old = [...p].filter(([k, v]) => k === 'cursor' || k.endsWith('.cursor') || (otherBook && RECORD_ID.test(v))).map(([k]) => k);
  if (old.length === 0) return null;
  for (const k of old) p.delete(k);
  return p.size > 0 ? `?${p}` : '';
}

/**
 * A list whose rows leave it (picked, approved, received): when the page on screen has emptied, back to the one before. `empty`:
 * this page's own answer came, with no rows.
 */
export function useLeaveEmptyPage(empty: boolean, page: number, back: () => void) {
  const leave = empty && page > 1;
  useEffect(() => {
    if (leave) back();
    // `back` is new on each render; the page and its rows say when
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leave, page]);
}

// ------------------------------------------------------------------ the bar's figures (pure, tested)

/**
 * The page bar for a cursor page: Previous and Next, the rows seen so far, and page 1's total while it still
 * holds (it is exact and more than what has been seen), else "N+" while a next page exists.
 */
export function cursorBar(page: number, size: number, rows: number, nextCursor: string | null | undefined, first: { total: number; capped: boolean } | undefined) {
  const seen = (page - 1) * size + rows;
  if (!nextCursor) return { page, total: seen, more: false };
  if (first && !first.capped && first.total > seen) return { page, total: first.total, more: false };
  return { page, total: Math.max(first?.total ?? 0, seen + 1), more: true };
}

/** The sort the address asks for when the route serves it, else the default. */
export function readSort<S extends string>(p: URLSearchParams, keys: { sort: string; order: string }, sorts: readonly S[], fallback: ListSort<S>): ListSort<S> {
  const by = p.get(keys.sort) ?? '';
  const order = p.get(keys.order) ?? '';
  if (!(sorts as readonly string[]).includes(by)) return fallback;
  return { by: by as S, order: order === 'asc' || order === 'desc' ? order : fallback.order };
}

/** A page size from the address, one of the bar's choices, else the default. */
export function readSize(p: URLSearchParams, key: string, choices: readonly number[], fallback: number): number {
  const n = Number(p.get(key));
  return choices.includes(n) ? n : fallback;
}

/** A cursor from the address: the services' base64url, at most 512 characters; anything else reads as none (page 1). */
export function readCursor(p: URLSearchParams, key: string): string | undefined {
  const c = p.get(key) ?? '';
  return /^[A-Za-z0-9_-]{1,512}$/.test(c) ? c : undefined;
}

// ------------------------------------------------------------------ the hook

export interface ServerListOptions<D extends Record<string, FilterSpec>, S extends string> {
  filters: D;
  /** The sorts the route serves (its DTO allow-list). One entry: the list has a fixed order and no header sorts. */
  sorts: readonly S[];
  sort: ListSort<S>;
  /** Two lists on one screen: each its own keys (`incoming.cursor`). */
  prefix?: string;
  pageSizes?: readonly number[];
  defaultSize?: number;
}

export function useServerList<D extends Record<string, FilterSpec>, S extends string>(o: ServerListOptions<D, S>) {
  const pre = o.prefix ? `${o.prefix}.` : '';
  const keys = useMemo(() => ({ cursor: `${pre}cursor`, size: `${pre}size`, sort: `${pre}sort`, order: `${pre}order` }), [pre]);
  const choices = o.pageSizes ?? PAGE_SIZE_OPTIONS;
  const filters = useListFilters(o.filters, { alsoClear: [keys.cursor] });
  const { params, write } = filters;
  const { pathname } = useLocation();
  const sort = readSort(params, keys, o.sorts, o.sort);
  const pageSize = readSize(params, keys.size, choices, o.defaultSize ?? DEFAULT_PAGE_SIZE);
  const cursor = readCursor(params, keys.cursor);

  // The list's identity: the screen, its filters, its sort and its size (never the cursor, nor params that are not the list's)
  const filterKey = JSON.stringify(filters.values);
  const listKey = `${pathname}|${pre}|${filterKey}|${sort.by}.${sort.order}|${pageSize}`;
  // Read again when the page or the list changes (each Next writes before it moves, so the new page finds its entry)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const memory = useMemo(() => recallList(listKey), [listKey, cursor]);
  const seen = cursor ? memory.cursors[cursor] : undefined;
  const page = cursor ? (seen?.page ?? 2) : 1;

  const goTo = useCallback((next: string | undefined) => write((p) => withParam(p, keys.cursor, next)), [write, keys.cursor]);
  const onSort = useCallback(
    (by: S) => {
      if (!(o.sorts as readonly string[]).includes(by)) return;
      const order: SortOrder = sort.by === by ? nextSort(sort.order) : o.sort.by === by ? o.sort.order : 'asc';
      write((p) => withParam(withParam(withParam(p, keys.sort, by === o.sort.by && order === o.sort.order ? '' : by), keys.order, by === o.sort.by && order === o.sort.order ? '' : order), keys.cursor, ''));
    },
    // o.sorts and o.sort are literals at the call site
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [write, keys, sort.by, sort.order],
  );
  const sortOf = useCallback((by: S): SortDirection => (sort.by === by ? sort.order : 'none'), [sort.by, sort.order]);
  const setPageSize = useCallback(
    (size: number) => write((p) => withParam(withParam(p, keys.size, size === (o.defaultSize ?? DEFAULT_PAGE_SIZE) ? '' : String(size)), keys.cursor, '')),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [write, keys],
  );

  /** Page 1's count, said by page 1 or remembered from it. */
  const count = (data: Pick<CursorPageOf<unknown>, 'total' | 'capped'> | undefined): { total: number | null; capped: boolean } => {
    if (data && data.total !== null) return { total: data.total, capped: data.capped };
    return memory.total ? { total: memory.total.total, capped: memory.total.capped } : { total: null, capped: false };
  };

  /** To the page this one was reached from, or the first when that is not remembered. */
  const back = () => goTo(page > 2 && seen ? seen.prev || undefined : undefined);

  /** Ready to spread onto <Pagination />: Previous and Next by cursor, the rows seen, page 1's total while it holds. */
  const bar = (data: Pick<CursorPageOf<unknown>, 'rows' | 'total' | 'capped' | 'nextCursor'> | undefined, loading = false) => {
    const said = count(data);
    const figures = cursorBar(page, pageSize, data?.rows.length ?? 0, data?.nextCursor, said.total === null ? undefined : { total: said.total, capped: said.capped });
    const onPageChange = (to: number) => {
      if (to > page) {
        const next = data?.nextCursor;
        if (!next) return;
        // Remembered as the page is left (never during a render): where the next page came from, and page 1's count
        rememberList(listKey, (l) => ({
          ...l,
          ...(!cursor && data?.total !== null && data?.total !== undefined && { total: { total: data.total, capped: data.capped } }),
          cursors: { ...l.cursors, [next]: { prev: cursor ?? '', page: page + 1 } },
        }));
        goTo(next);
      } else if (to < page) back();
    };
    return { ...figures, pageSize, loading, onPageChange, onPageSizeChange: setPageSize, pageSizeOptions: choices };
  };

  const query: ServerListQuery<S> = { cursor, limit: Math.min(100, pageSize), sortBy: sort.by, sortOrder: sort.order };
  return {
    values: filters.values,
    set: filters.set,
    clear: filters.clear,
    active: filters.active,
    sort,
    sortOf,
    onSort,
    /** Header sorts only where the route serves more than one. */
    sortable: o.sorts.length > 1,
    cursor,
    page,
    pageSize,
    setPageSize,
    first: () => goTo(undefined),
    back,
    query,
    /** Changes when the list starts again (filters, sort, size): a screen's selection resets on it. */
    resetKey: `${filterKey}|${sort.by}.${sort.order}|${pageSize}`,
    count,
    bar,
  };
}
