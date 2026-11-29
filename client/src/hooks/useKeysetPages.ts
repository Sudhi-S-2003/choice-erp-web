// Paging a list the server reads by keyset (release 0.1.0, contract S3 7.5: growing tables page by cursor, at most 100 rows, no
// total). Page 1 has no cursor; each answer's `nextCursor` opens the page after it. The cursors seen are kept, so Prev and the
// page numbers already visited go back exactly, and a new filter (another `resetKey`) starts again at page 1. The bar is the
// shared Pagination with `more` ("of 50+", Next on while a next cursor exists), so the keys [ ] PageUp PageDown work as on
// every list.
import { useCallback, useEffect, useState } from 'react';

interface Place {
  key: string;
  page: number;
  size: number;
  /** The cursor of each page past the first, as the page before it answered. */
  chain: Readonly<Record<number, string>>;
}

/** The chain with the page after `page` opening at `next` (a last page, `next` null, leaves it as it was). */
export function learnCursor(chain: Readonly<Record<number, string>>, page: number, next: string | null | undefined): Readonly<Record<number, string>> {
  if (!next || chain[page + 1] === next) return chain;
  return { ...chain, [page + 1]: next };
}

/** The page bar's figures for a keyset list: the rows seen so far, and whether more lie past them. */
export function keysetBar(page: number, size: number, rowsOnPage: number, nextCursor: string | null | undefined) {
  return { total: (page - 1) * size + rowsOnPage, more: !!nextCursor };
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
  /** The page after `page` opens at `next` (this page's answer). */
  learn: (page: number, next: string | null) => void;
}

/** The page, its size and its cursor; a new `resetKey` (another filter) starts again at page 1 with nothing learnt. */
export function useKeysetPages(resetKey: string, initialSize = 25): KeysetPages {
  const [place, setPlace] = useState<Place>({ key: resetKey, page: 1, size: initialSize, chain: {} });
  const current = place.key === resetKey ? place : { key: resetKey, page: 1, size: place.size, chain: {} };
  const rebase = useCallback((s: Place): Place => (s.key === resetKey ? s : { key: resetKey, page: 1, size: s.size, chain: {} }), [resetKey]);
  const learn = useCallback(
    (page: number, next: string | null) =>
      setPlace((s) => {
        const base = rebase(s);
        const chain = learnCursor(base.chain, page, next);
        return chain === base.chain && base === s ? s : { ...base, chain };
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
  return { page: current.page, pageSize: current.size, cursor: current.page > 1 ? current.chain[current.page] : undefined, setPage, setPageSize, learn };
}

/**
 * Learns the next page's cursor from the answer on screen, once it is this page's own: `own` is false while the query shows a
 * previous page's answer (its `isPlaceholderData`), so a cursor is never learnt for the wrong page.
 */
export function useLearnNext(pages: Pick<KeysetPages, 'page' | 'learn'>, answer: { nextCursor: string | null } | undefined, own: boolean) {
  const { page, learn } = pages;
  const next = answer?.nextCursor ?? null;
  const ready = !!answer && own;
  useEffect(() => {
    if (ready) learn(page, next);
  }, [ready, page, next, learn]);
}
