// Pages the rows a screen already holds whole (today's trips, one customer's open bills), on the same bar as a list read from
// the server (components/Pagination.tsx). Page 1 again when `resetKey` changes (another filter or record).
import { useCallback, useMemo, useState } from 'react';
import { DEFAULT_PAGE_SIZE } from '../components/Pagination';

export interface Pager<T> {
  page: number;
  pageSize: number;
  setPage: (page: number) => void;
  /** This page's rows. */
  rows: T[];
  total: number;
  /** Ready to spread onto <Pagination />. */
  bar: { page: number; pageSize: number; total: number; onPageChange: (p: number) => void; onPageSizeChange: (s: number) => void };
}

export function usePager<T>(all: readonly T[], resetKey = '', initialSize = DEFAULT_PAGE_SIZE): Pager<T> {
  const [place, setPlace] = useState<{ page: number; size: number; key: string }>({ page: 1, size: initialSize, key: resetKey });
  const total = all.length;
  const pages = Math.max(1, Math.ceil(total / place.size));
  // Rows gone (a card picked, an approval decided): stay on the last page there is
  const page = place.key === resetKey ? Math.min(place.page, pages) : 1;
  const setPage = useCallback((p: number) => setPlace((s) => ({ ...s, page: Math.max(1, Math.floor(p)), key: resetKey })), [resetKey]);
  const setPageSize = useCallback((size: number) => setPlace({ page: 1, size, key: resetKey }), [resetKey]);
  const rows = useMemo(() => all.slice((page - 1) * place.size, page * place.size), [all, page, place.size]);
  return {
    page,
    pageSize: place.size,
    setPage,
    rows,
    total,
    bar: { page, pageSize: place.size, total, onPageChange: setPage, onPageSizeChange: setPageSize },
  };
}
