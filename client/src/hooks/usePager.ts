// Which page a list is on (Stage 8). Two kinds of list, one bar (components/Pagination.tsx):
// - usePageState: a register paged on the server. The screen sends `page` and `pageSize` as the query's `page` and
//   `limit` (at most 100) and passes the answer's `totalItems` to the bar.
// - usePager: a bounded queue the screen already holds whole (today's picking queue, the trips loading now): it pages
//   the rows it has.
// Each goes back to page 1 when `resetKey` changes (a new filter or search), so a filter never opens on an empty page 7.
import { useCallback, useMemo, useState } from 'react';
import { DEFAULT_PAGE_SIZE } from '../components/Pagination';

interface Place {
  page: number;
  size: number;
  key: string;
}

export interface PageState {
  page: number;
  pageSize: number;
  setPage: (page: number) => void;
  setPageSize: (size: number) => void;
}

/** The page and page size of a server-paged list; page 1 again whenever `resetKey` changes. */
export function usePageState(resetKey = '', initialSize = DEFAULT_PAGE_SIZE): PageState {
  const [place, setPlace] = useState<Place>({ page: 1, size: initialSize, key: resetKey });
  // Another filter: page 1, read from the key rather than set during render
  const page = place.key === resetKey ? place.page : 1;
  const setPage = useCallback((p: number) => setPlace((s) => ({ ...s, page: Math.max(1, Math.floor(p)), key: resetKey })), [resetKey]);
  const setPageSize = useCallback((size: number) => setPlace((s) => ({ ...s, size, page: 1, key: resetKey })), [resetKey]);
  return { page, pageSize: place.size, setPage, setPageSize };
}

export interface Pager<T> extends PageState {
  /** This page's rows. */
  rows: T[];
  total: number;
  /** Ready to spread onto <Pagination />. */
  bar: { page: number; pageSize: number; total: number; onPageChange: (p: number) => void; onPageSizeChange: (s: number) => void };
}

/**
 * Pages rows the screen already holds (a bounded queue). `fromEnd` opens on the last page until a page is chosen (a
 * statement, oldest first, opens on its newest lines).
 */
export function usePager<T>(all: readonly T[], resetKey = '', initialSize = DEFAULT_PAGE_SIZE, opts: { fromEnd?: boolean } = {}): Pager<T> {
  const [place, setPlace] = useState<{ page: number | null; size: number; key: string }>({ page: null, size: initialSize, key: resetKey });
  const chosen = place.key === resetKey ? place.page : null;
  const total = all.length;
  const pages = Math.max(1, Math.ceil(total / place.size));
  // Rows gone (a card picked, an approval decided): stay on the last page there is
  const page = chosen === null ? (opts.fromEnd ? pages : 1) : Math.min(chosen, pages);
  const setPage = useCallback((p: number) => setPlace((s) => ({ ...s, page: Math.max(1, Math.floor(p)), key: resetKey })), [resetKey]);
  const setPageSize = useCallback((size: number) => setPlace({ page: null, size, key: resetKey }), [resetKey]);
  const rows = useMemo(() => all.slice((page - 1) * place.size, page * place.size), [all, page, place.size]);
  return {
    page,
    pageSize: place.size,
    setPage,
    setPageSize,
    rows,
    total,
    bar: { page, pageSize: place.size, total, onPageChange: setPage, onPageSizeChange: setPageSize },
  };
}
