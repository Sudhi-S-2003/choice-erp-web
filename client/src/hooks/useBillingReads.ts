// The billing desk's reads that came with release 0.1.0, step 3, each on useSourced (hooks/useApi.ts): asked only with the
// open book and the route's permission, keyed [LIVE, book, name, ...every input], never a cost.
//  - useOrderBatches: GET /inventory/order-batches, a line's batch picker (A7);
//  - useNearExpiryPage and useKeysetPager: GET /inventory/near-expiry, the near-expiry list by keyset (A8);
//  - useClaimSuggestion and useOrderClaimSuggestion: GET /orders/:id/lines/:lineId/claim-suggestion and
//    GET /orders/:id/claim-suggestion, a line's and the whole sale's claim prefill (A10).
import { useCallback, useState } from 'react';
import type { ApiClaimSuggestion, ApiOrderClaimSuggestion } from '../api/orders';
import type { ApiNearExpiryPage, ApiOrderBatchPage, ExpiryStage } from '../api/billingStock';
import { DEFAULT_PAGE_SIZE } from '../components/Pagination';
import { useSourced } from './useApi';

/** The first 100 batches of an item at a godown, earliest expiry first; marked short against the customer's minimum. */
export const useOrderBatches = (itemId: string | null | undefined, godownId: string | null | undefined, minShelfLifeDays: number | null | undefined, enabled = true) =>
  useSourced<ApiOrderBatchPage, ApiOrderBatchPage>({
    route: 'GET /inventory/order-batches',
    key: ['order-batches', itemId, godownId, minShelfLifeDays ?? 0],
    live: (b, signal) => b.listOrderBatches({ itemId: itemId!, godownId: godownId!, minShelfLifeDays: minShelfLifeDays ?? undefined }, signal),
    adapt: (r) => r,
    enabled: enabled && !!itemId && !!godownId,
    keepPrevious: false,
  });

export interface NearExpiryRequest {
  stages?: readonly ExpiryStage[];
  godownId?: string;
  itemId?: string;
}

/** One keyset page of the near-expiry list (the cursor exactly as the previous page gave it; none for the first). */
export const useNearExpiryPage = (filters: NearExpiryRequest, cursor: string | undefined, limit: number) =>
  useSourced<ApiNearExpiryPage, ApiNearExpiryPage>({
    route: 'GET /inventory/near-expiry',
    key: ['near-expiry', filters.stages?.join(',') ?? '', filters.godownId ?? '', filters.itemId ?? '', cursor ?? '', limit],
    live: (b, signal) => b.listNearExpiry({ stages: filters.stages, godownId: filters.godownId, itemId: filters.itemId, cursor, limit }, signal),
    adapt: (r) => r,
    keepPrevious: true,
  });

/**
 * Numbered pages over a keyset list (no total): page p is read with the cursor page p - 1 gave. The cursors seen are kept, so
 * Back to any page already seen reads it again exactly; another filter (resetKey) or page size starts at page 1. `seen` is
 * how many rows the pages so far hold, for the page bar ("of 75+" while `more`).
 */
export function useKeysetPager(resetKey: string, initialSize = DEFAULT_PAGE_SIZE) {
  const [s, setS] = useState<{ key: string; size: number; page: number; chain: Record<number, string> }>({ key: resetKey, size: initialSize, page: 1, chain: {} });
  const place = s.key === resetKey ? s : { key: resetKey, size: s.size, page: 1, chain: {} };
  const cursor = place.page > 1 ? place.chain[place.page] : undefined;
  /** The page's answer came: remember where the next page starts. */
  const remember = useCallback(
    (page: number, nextCursor: string | null) =>
      setS((x) => {
        const cur = x.key === resetKey ? x : { key: resetKey, size: x.size, page: 1, chain: {} };
        if (!nextCursor || cur.chain[page + 1] === nextCursor) return cur === x ? x : cur;
        return { ...cur, chain: { ...cur.chain, [page + 1]: nextCursor } };
      }),
    [resetKey],
  );
  /** Only to a page whose cursor is known (page 1, or one after a page already read). */
  const setPage = useCallback(
    (p: number) =>
      setS((x) => {
        const cur = x.key === resetKey ? x : { key: resetKey, size: x.size, page: 1, chain: {} };
        const page = Math.max(1, Math.floor(p));
        return page === 1 || cur.chain[page] ? { ...cur, page } : cur;
      }),
    [resetKey],
  );
  const setPageSize = useCallback((size: number) => setS({ key: resetKey, size, page: 1, chain: {} }), [resetKey]);
  return { page: place.page, pageSize: place.size, cursor, setPage, setPageSize, remember, canReach: (p: number) => p === 1 || !!place.chain[p] };
}

/** A line's claim prefill: the brand, and the suppliers its lots came from (latest receipt first). */
export const useClaimSuggestion = (orderId: string | null | undefined, lineId: string | null | undefined, enabled = true) =>
  useSourced<ApiClaimSuggestion, ApiClaimSuggestion>({
    route: 'GET /orders/:id/lines/:lineId/claim-suggestion',
    key: ['claim-suggestion', orderId, lineId],
    live: (b, signal) => b.getClaimSuggestion(orderId!, lineId!, signal),
    adapt: (r) => r,
    enabled: enabled && !!orderId && !!lineId,
    noRetry: true,
  });

/** The whole sale's claim prefill, in one call: the brand when every line shares it, and the suppliers across its lines. */
export const useOrderClaimSuggestion = (orderId: string | null | undefined, enabled = true) =>
  useSourced<ApiOrderClaimSuggestion, ApiOrderClaimSuggestion>({
    route: 'GET /orders/:id/claim-suggestion',
    key: ['order-claim-suggestion', orderId],
    live: (b, signal) => b.getOrderClaimSuggestion(orderId!, signal),
    adapt: (r) => r,
    enabled: enabled && !!orderId,
    noRetry: true,
  });
