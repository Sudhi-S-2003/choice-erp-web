// Paging a list the server reads by cursor, kept in the screen's own state: a dialog, a panel, a second list. (A register keeps its
// page in the address: useServerList.) Page 1 has no cursor; each answer's `nextCursor` opens the page after it. The cursors seen
// are kept, so Previous goes back exactly, and a new filter (another `resetKey`) starts again at page 1. The bar is the shared
// Pagination with Previous and Next (the keys [ ] PageUp PageDown too); the total is page 1's, where the route counts.
//
//   const pages = useKeysetPages(filterKey);
//   const q = useThings(filters, pages.cursor, pages.pageSize);
//   useLearnNext(pages, q.data, !q.isPlaceholderData);
//   const { total, capped } = pages.count(q.data);
//   <Pagination {...pages.bar(q.data, q.isFetching)} noun="things" />
import { useCallback, useEffect, useState } from 'react';
import { cursorBar } from './useServerList';

/** What a page's answer says about the list: the next page's cursor, and page 1's count where the route gives one. */
export interface KeysetAnswer {
  nextCursor: string | null;
  total?: number | null;
  capped?: boolean;
}

interface FirstCount {
  total: number;
  capped: boolean;
}

interface Place {
  key: string;
  page: number;
  size: number;
  /** The cursor of each page past the first, as the page before it answered. */
  chain: Readonly<Record<number, string>>;
  /** Page 1's count. */
  first?: FirstCount;
}

/** The chain with the page after `page` opening at `next` (a last page, `next` null, leaves it as it was). */
export function learnCursor(chain: Readonly<Record<number, string>>, page: number, next: string | null | undefined): Readonly<Record<number, string>> {
  if (!next || chain[page + 1] === next) return chain;
  return { ...chain, [page + 1]: next };
}

/** May this page be opened: page 1 always, another only once the page before it gave its cursor. */
export const reachable = (chain: Readonly<Record<number, string>>, page: number) => page === 1 || !!chain[page];

export interface KeysetPages {
  page: number;
  pageSize: number;
  /** The cursor to read this page with (undefined on page 1). */
  cursor: string | undefined;
  setPage: (page: number) => void;
  setPageSize: (size: number) => void;
  /** This page's answer: where the page after it opens, and page 1's count. */
  learn: (page: number, next: string | null, first?: FirstCount) => void;
  /** Page 1's count, on every page; null where the route gives none. */
  total: number | null;
  /** Every row the filters match, for the words beside the list: this answer's own count, else page 1's. */
  count: (answer: { total?: number | null; capped?: boolean } | undefined) => { total: number | null; capped: boolean };
  /** Ready to spread onto <Pagination />. */
  bar: (answer: (Pick<KeysetAnswer, 'nextCursor'> & { rows: { length: number } }) | undefined, loading?: boolean) => KeysetBar;
}

export interface KeysetBar {
  page: number;
  pageSize: number;
  total: number;
  more: boolean;
  loading: boolean;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
}

/** The page, its size and its cursor; a new `resetKey` (another filter) starts again at page 1 with nothing learnt. */
export function useKeysetPages(resetKey: string, initialSize = 25): KeysetPages {
  const [place, setPlace] = useState<Place>({ key: resetKey, page: 1, size: initialSize, chain: {} });
  const current = place.key === resetKey ? place : { key: resetKey, page: 1, size: place.size, chain: {} };
  const rebase = useCallback((s: Place): Place => (s.key === resetKey ? s : { key: resetKey, page: 1, size: s.size, chain: {} }), [resetKey]);
  const learn = useCallback(
    (page: number, next: string | null, counted?: FirstCount) =>
      setPlace((s) => {
        const base = rebase(s);
        const chain = learnCursor(base.chain, page, next);
        const first = counted && (counted.total !== base.first?.total || counted.capped !== base.first?.capped) ? counted : base.first;
        return chain === base.chain && first === base.first && base === s ? s : { ...base, chain, first };
      }),
    [rebase],
  );
  const setPage = useCallback(
    (p: number) =>
      setPlace((s) => {
        const base = rebase(s);
        const to = Math.max(1, Math.floor(p));
        return reachable(base.chain, to) ? { ...base, page: to } : base;
      }),
    [rebase],
  );
  const setPageSize = useCallback((size: number) => setPlace({ key: resetKey, page: 1, size, chain: {} }), [resetKey]);
  const { page, size, first } = current;
  const bar: KeysetPages['bar'] = (answer, loading = false) => ({
    ...cursorBar(page, size, answer?.rows.length ?? 0, answer?.nextCursor, first),
    pageSize: size,
    loading,
    onPageChange: setPage,
    onPageSizeChange: setPageSize,
  });
  const count: KeysetPages['count'] = (answer) => (typeof answer?.total === 'number' ? { total: answer.total, capped: answer.capped === true } : { total: first?.total ?? null, capped: first?.capped ?? false });
  return { page, pageSize: size, cursor: page > 1 ? current.chain[page] : undefined, setPage, setPageSize, learn, total: first?.total ?? null, count, bar };
}

/**
 * Learns the next page's cursor (and page 1's count) from the answer on screen, once it is this page's own: `own` is false while
 * the query shows a previous page's answer (its `isPlaceholderData`), so a cursor is never learnt for the wrong page.
 */
export function useLearnNext(pages: Pick<KeysetPages, 'page' | 'learn'>, answer: KeysetAnswer | undefined, own: boolean) {
  const { page, learn } = pages;
  const next = answer?.nextCursor ?? null;
  const total = page === 1 ? (answer?.total ?? null) : null;
  const capped = answer?.capped ?? false;
  const ready = !!answer && own;
  useEffect(() => {
    if (ready) learn(page, next, total === null ? undefined : { total, capped });
  }, [ready, page, next, total, capped, learn]);
}
