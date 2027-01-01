// The billing desk's reads that came with release 0.1.0, step 3, each on useSourced (hooks/useApi.ts): asked only with the
// open book and the route's permission, keyed [LIVE, book, name, ...every input], never a cost.
//  - useOrderBatches: GET /inventory/order-batches, a line's batch picker (A7);
//  - useNearExpiryPage: GET /inventory/near-expiry, the near-expiry list by keyset (A8);
//  - useClaimSuggestion and useOrderClaimSuggestion: GET /orders/:id/lines/:lineId/claim-suggestion and
//    GET /orders/:id/claim-suggestion, a line's and the whole sale's claim prefill (A10).
import type { ApiClaimSuggestion, ApiOrderClaimSuggestion } from '../api/orders';
import type { ApiNearExpiryPage, ApiOrderBatchPage, ExpiryStage } from '../api/billingStock';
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
