// Lists that grow, read as one scroll (web 0.1.0, support-service contract section 10): React Query's infinite query over a
// service's keyset cursor. Page 1 has no cursor; each answer's `nextCursor` opens the next part, and the parts stay in the
// query cache under the list's key (its filters), so Back to the list shows every part loaded before at once, while
// lib/scrollRestore.ts puts the scroll back. Signed in, the key is [LIVE, book, name, ...filters] like every live read, so
// liveCache's targeted invalidation refreshes it after a write (every loaded part is read again, in order).
// The screen shows the rows with components/VirtualList.tsx and ends the list with components/LoadMore.tsx (the next part
// loads as the end comes near, and a visible "Load more" does the same by keyboard or after a failed load).
import { keepPreviousData, useInfiniteQuery, type InfiniteData, type QueryKey } from '@tanstack/react-query';
import { useMemo } from 'react';
import { allows } from '../auth/can';
import { ROUTES, type RouteKey } from '../auth/routes.generated';
import { useSession } from '../auth/session';
import type { RowMeasure } from '../components/VirtualList';
import { retryRead } from './readPolicy';
import { LIVE } from './useApi';

/** A keyset page as the services answer it. */
export interface CursorPage<T> {
  items: T[];
  nextCursor?: string | null;
  pagination?: { totalItems?: number | null; totalCapped?: boolean | null } | null;
  /** A guide's sections pages: the published revision they come from (support-service section 16.8). */
  revisionId?: string | null;
  /** The readers' search (0.2.0 part 5-20b, D2-59 B12): its id on the first page of a signed-in reader's search, told back when a post is opened from it. */
  searchId?: string | null;
}

/** The cursor of the part after `last`, or undefined at the end. */
export const nextCursorOf = <T,>(last: CursorPage<T> | undefined): string | undefined => (last?.nextCursor ? last.nextCursor : undefined);

/** Every row of the parts loaded, in order; a row a later part repeats (a list that moved under the cursor) shows once. */
export function rowsOf<T>(data: InfiniteData<CursorPage<T>> | undefined, keyOf: (row: T) => string): T[] {
  if (!data) return [];
  const seen = new Set<string>();
  const out: T[] = [];
  for (const page of data.pages)
    for (const row of page.items) {
      const k = keyOf(row);
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(row);
    }
  return out;
}

/** The list's total as page 1 said it (a count, "1,000+" when capped), or null for a list that does not count. */
export function totalOfPages<T>(data: InfiniteData<CursorPage<T>> | undefined): { total: number; capped: boolean } | null {
  const p = data?.pages[0]?.pagination;
  return typeof p?.totalItems === 'number' ? { total: p.totalItems, capped: p.totalCapped === true } : null;
}

interface InfiniteRead<T> {
  route: RouteKey;
  key: QueryKey;
  fetch: (cursor: string | undefined, signal: AbortSignal) => Promise<CursorPage<T>>;
  enabled?: boolean;
  /** Keep the last answer on screen while a new filter's first part loads (a search as it is typed: no flicker). */
  keepPrevious?: boolean;
}

/** A signed-in list, read part by part: asked only with a book and the route's permission. */
export function useLiveInfinite<T>(o: InfiniteRead<T>) {
  const company = useSession((s) => s.activeCompany);
  const held = useSession((s) => s.permissions);
  return useInfiniteQuery({
    queryKey: [LIVE, company, ...o.key],
    queryFn: ({ pageParam, signal }) => o.fetch(pageParam, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last: CursorPage<T>) => nextCursorOf(last),
    enabled: (o.enabled ?? true) && !!company && allows(held, ROUTES[o.route].anyOf),
    ...(o.keepPrevious && { placeholderData: keepPreviousData }),
    staleTime: 30_000,
    retry: retryRead,
    networkMode: 'online',
  });
}

/** A list read without a session (the public guides): its own key, outside LIVE. */
export function useOpenInfinite<T>(o: Omit<InfiniteRead<T>, 'route'>) {
  return useInfiniteQuery({
    queryKey: o.key,
    queryFn: ({ pageParam, signal }) => o.fetch(pageParam, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last: CursorPage<T>) => nextCursorOf(last),
    enabled: o.enabled ?? true,
    ...(o.keepPrevious && { placeholderData: keepPreviousData }),
    staleTime: 60_000,
    retry: retryRead,
  });
}

/** The rows of an infinite read, memoized on its data. */
export const useRows = <T,>(data: InfiniteData<CursorPage<T>> | undefined, keyOf: (row: T) => string) =>
  // keyOf is a module-level function at every caller
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useMemo(() => rowsOf(data, keyOf), [data]);

/** Whether two rows' measure props are the same (React.memo on a virtualised row: the object is new each render). */
export const sameMeasure = (a: RowMeasure | undefined, b: RowMeasure | undefined) =>
  a?.ref === b?.ref && a?.['data-index'] === b?.['data-index'] && a?.['data-virtual-row'] === b?.['data-virtual-row'];
