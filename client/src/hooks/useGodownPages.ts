// The phone desks' lists, one page at a time from the server with the service's own filters, and the single reads their
// cards need (review of 19 Nov 2026: P2, P5, P9). Each list hook sends `page` and `limit` (at most 100) and answers the
// page's rows with `total`, the server's count of every row matching the filters, so a list never stops at the newest
// 100 and a count on screen is never the browser's copy. The last page stays on screen while the next loads.
import type { AlertsPageQuery, ApiAlerts, ApiBatchRow, ApiDamagePage, ApiPickedPage, ApiPickTask, ApiStockDocPage, ApiTransfer, PickedQuery, PickingQueueQuery } from '../api/inventory';
import { cursorPageOf, type CursorPageOf, type ServerListQuery } from './useServerList';
import { lowStockItemView, pickTaskToOrderView, toAlertsPage, toDamageLog, toItemBatch, toLineBatch, toNearExpiryPage, toPickedRow, toStockDoc, toTransferView, type AlertsPage, type LineBatch, type NearExpiryPageView, type PickedRow } from '../api/inventoryViews';
import type { ApiNearExpiryPage, ExpiryStage } from '../api/billingStock';
import type { ApiProductRequest } from '../api/scan';
import { toProductRequest, type ProductRequestView } from '../api/scanViews';
import type { DamageLogList, StockDocList } from '../domain/answers';
import type { TransferView } from '../domain/transfers';
import type { ItemView, OrderView } from '../domain/views';
import type { ItemBatch, ProductRequestStatus } from '../types';
import { useSourced } from './useApi';
import type { PageOf } from './usePagedLists';
import { totalOf } from '../api/paging';

const limitOf = (n: number) => Math.min(Math.max(1, n), 100);
const searchOf = (s: string | undefined) => s?.trim().slice(0, 100) || undefined;

// ---------------------------------------------------------------- the godown

/**
 * GET /inventory/alerts, one page of one list: batches near or past expiry (first expiry first, so expired ones lead) or
 * items at or below their reorder level, for one godown or every active one (`godownId` empty).
 */
export const useAlertsPage = (q: { type: 'LOW_STOCK' | 'NEAR_EXPIRY'; page: number; limit: number; godownId?: string }) =>
  useSourced<AlertsPage, ApiAlerts>({
    route: 'GET /inventory/alerts',
    key: ['alerts-page', q.type, q.godownId ?? '', q.page, q.limit],
    live: (b, signal) => b.getAlertsPage({ type: q.type, page: q.page, limit: limitOf(q.limit), godownId: q.godownId || undefined }, signal),
    adapt: toAlertsPage,
    keepPrevious: true,
  });

/**
 * The desktop stock ledger's low-stock drill-down (review P9): one page of GET /inventory/alerts?type=LOW_STOCK with the
 * server's search, brand, category, godown and one item, most critical first, with the server's total.
 * Each row is the desk's loaded item record where it has one (lowStockItemView). `itemFiltered` is false when an older
 * service could not pick out the one item asked for, so the screen says the list is wider.
 */
export const useLowStockItemPage = (q: Omit<AlertsPageQuery, 'type'> & { enabled?: boolean }) =>
  useSourced<PageOf<ItemView> & { itemFiltered: boolean }, ApiAlerts & { itemFiltered: boolean }>({
    route: 'GET /inventory/alerts',
    key: ['alerts-page', 'LOW_STOCK', 'items', searchOf(q.search) ?? '', q.brandId ?? '', q.categoryId ?? '', q.godownId ?? '', q.itemId ?? '', q.page, q.limit],
    live: (b, signal) => b.getAlertsPageCompat({ ...q, type: 'LOW_STOCK', limit: limitOf(q.limit), search: searchOf(q.search) }, signal),
    // The items directory alone (each row's batches); no customers, people or seller block
    lookups: ['items'],
    adapt: (a, lookups) => {
      const page = toAlertsPage(a);
      return { rows: page.lowStock.map((l) => lowStockItemView(l, lookups.items?.get(l.itemId))), total: page.total, itemFiltered: a.itemFiltered };
    },
    enabled: q.enabled ?? true,
    keepPrevious: true,
  });

/**
 * GET /inventory/queue (inventory:pick_view): one page of the cards to pick, counter pickups first, then urgent, then the
 * soonest wanted-by day, with the server's total; each card as an order whose lines are its pick lines. Keyed under
 * 'picking-queue', so a bin's change (liveCache.ts) and every desk write refresh it.
 */
export const usePickingQueuePage = (q: Omit<PickingQueueQuery, 'search'> & { search?: string }) =>
  useSourced<PageOf<OrderView>, { items: ApiPickTask[]; total: number; capped?: boolean }>({
    route: 'GET /inventory/queue',
    key: ['picking-queue', 'page', searchOf(q.search) ?? '', q.godownId ?? '', q.customerId ?? '', q.priority?.join(',') ?? '', q.status?.join(',') ?? '', q.deliveryRequired ?? '', q.from ?? '', q.to ?? '', q.page, q.limit],
    live: async (b, signal) => {
      const r = await b.listPickingQueue({ ...q, limit: limitOf(q.limit), search: searchOf(q.search) }, signal);
      return { items: r.items, ...totalOf(r.pagination) };
    },
    lookups: true,
    adapt: (r, lookups) => ({ rows: r.items.map((t) => pickTaskToOrderView(t, lookups)), total: r.total, capped: r.capped }),
    keepPrevious: true,
  });

/**
 * GET /inventory/picked (inventory:pick_view): one page of the verified cards still waiting for their invoice, newest
 * pick first, with the server's total. A service from before 19 Nov 2026 has no such route: the query fails with its 404
 * ("Cannot GET"), which the screen tells apart (api/errors.ts isMissingRoute) from a real failure.
 */
export const usePickedPage = (q: Omit<PickedQuery, 'search' | 'cursor' | 'limit'> & Pick<ServerListQuery, 'cursor' | 'limit'> & { search?: string; enabled?: boolean }) =>
  useSourced<CursorPageOf<PickedRow>, ApiPickedPage>({
    route: 'GET /inventory/picked',
    key: ['picked-page', searchOf(q.search) ?? '', q.godownId ?? '', q.itemId ?? '', q.customerId ?? '', q.deliveryRequired ?? '', q.from ?? '', q.to ?? '', q.cursor ?? '', q.limit],
    // The route has one order (newest pick first) and takes no sortBy or sortOrder: the cursor and the filters only
    live: (b, signal) => b.listPicked({ cursor: q.cursor, limit: limitOf(q.limit), godownId: q.godownId, itemId: q.itemId, customerId: q.customerId, deliveryRequired: q.deliveryRequired, search: searchOf(q.search), from: q.from, to: q.to }, signal),
    lookups: true,
    adapt: (r, lookups) => cursorPageOf(r, (t) => toPickedRow(t, lookups)),
    enabled: q.enabled ?? true,
    keepPrevious: true,
    noRetry: true,
  });

/**
 * GET /inventory/damage-log, one page by cursor (loggedAt, the one sort; the order asked for). `from`/`to` (logged days) and
 * the other filters the route takes are sent to the server, never applied to fetched rows.
 */
export const useDamagePage = (q: ServerListQuery<'loggedAt'> & { from?: string; to?: string }) =>
  useSourced<CursorPageOf<DamageLogList[number]>, ApiDamagePage>({
    route: 'GET /inventory/damage-log',
    key: ['damage-page', q.from ?? '', q.to ?? '', q.sortOrder, q.cursor ?? '', q.limit],
    live: (b, signal) => b.listDamage({ cursor: q.cursor || undefined, limit: limitOf(q.limit), sortBy: 'loggedAt', sortOrder: q.sortOrder, from: q.from || undefined, to: q.to || undefined }, signal),
    lookups: true,
    adapt: (r, lookups) => cursorPageOf(r, (d) => toDamageLog(d, lookups)),
    keepPrevious: true,
  });

/**
 * GET /stock-docs (stock_doc:view), one page of every status by cursor (createdAt, the one sort): the godown's latest documents.
 * The value at cost comes back only with pricing:cost_view; a role switch empties the cache, so no role is needed in the key.
 */
export const useGodownStockDocPage = (q: ServerListQuery<'createdAt'> & { actorId: string; tally?: string; from?: string; to?: string }) =>
  useSourced<CursorPageOf<StockDocList[number]>, ApiStockDocPage>({
    route: 'GET /stock-docs',
    key: ['stock-docs-latest', q.sortOrder, q.cursor ?? '', q.limit, q.actorId, q.tally ?? '', q.from ?? '', q.to ?? ''],
    live: (b, signal) => b.listStockDocs({ cursor: q.cursor || undefined, limit: limitOf(q.limit), sortBy: 'createdAt', sortOrder: q.sortOrder, tally: q.tally || undefined, from: q.from || undefined, to: q.to || undefined }, signal),
    adapt: (r) => cursorPageOf(r, toStockDoc),
    keepPrevious: true,
  });

/** One transfer read whole, and whether its answer carried the value (the challan's value is shown only then). */
export interface TransferDetail {
  transfer: TransferView;
  valued: boolean;
}

/**
 * GET /inventory/transfers/:id: one transfer with its lines and its e-Way Bill, which a list row does not carry (only
 * `linesCount`). The challan and the e-Way Bill are built from this, never from a list row.
 */
export const useTransfer = (id: string | undefined) =>
  useSourced<TransferDetail, ApiTransfer>({
    route: 'GET /inventory/transfers/:id',
    key: ['transfer', id],
    live: (b, signal) => b.getTransfer(id!, signal),
    lookups: true,
    adapt: (t, lookups) => ({ transfer: toTransferView(t, lookups), valued: t.totalValue !== undefined }),
    enabled: !!id,
  });

/**
 * GET /inventory/items, one page by name with the server's search (each word in name, SKU, brand, HSN or code), brand,
 * category and (0.2.0 B5) `heldIn`: only items with a lot holding something at that godown, and the total. The rows carry no
 * batches: each card reads its own item's (useItemBatchesEverywhere / useItemBatchesAt), never a master of every batch.
 */
export const useItemStockPage = (q: { page: number; limit: number; search?: string; brandId?: string; categoryId?: string; showDormant?: boolean; heldIn?: string; enabled?: boolean }) =>
  useSourced<PageOf<ItemView>, { items: ItemView[]; total: number; capped?: boolean }>({
    route: 'GET /inventory/items',
    key: ['item-stock-page', searchOf(q.search) ?? '', q.brandId ?? '', q.categoryId ?? '', q.showDormant ?? true, q.heldIn ?? '', q.page, q.limit],
    live: async (b, signal) => {
      const r = await b.listItemStockPage({ page: q.page, limit: limitOf(q.limit), search: searchOf(q.search), brandId: q.brandId, categoryId: q.categoryId, showDormant: q.showDormant, heldIn: q.heldIn }, signal);
      return { items: r.rows.map((i) => ({ ...b.liveItemView(i), batches: [], nextExpiry: null })), total: r.total, capped: r.capped };
    },
    adapt: (r) => ({ rows: r.items, total: r.total, capped: r.capped }),
    enabled: q.enabled ?? true,
    keepPrevious: true,
  });

/** Whether the book holds any lot the opening import posted as estimated (GET /inventory/batches?estimated=true, one row). */
export const useEstimatedStockExists = () =>
  useSourced<boolean, { items: unknown[] }>({
    route: 'GET /inventory/batches',
    key: ['item-stock-page', 'estimated'],
    live: async (_b, signal) => (await loadInventory()).listEstimatedBatches(signal),
    adapt: (r) => r.items.length > 0,
  }).data === true;

// ---------------------------------------------------------------- scan desks

/** GET /products/requests, one page of one status (or every status), newest first. */
export const useProductRequestPage = (q: { page: number; limit: number; status?: ProductRequestStatus; from?: string; to?: string }) =>
  useSourced<PageOf<ProductRequestView>, { items: ApiProductRequest[]; total: number; capped?: boolean }>({
    route: 'GET /products/requests',
    key: ['product-requests-page', q.status ?? 'all', q.from ?? '', q.to ?? '', q.page, q.limit],
    live: (b, signal) => b.listProductRequestPage({ page: q.page, limit: limitOf(q.limit), status: q.status, from: q.from, to: q.to }, signal),
    adapt: (r) => ({ rows: r.items.map(toProductRequest), total: r.total, capped: r.capped }),
    keepPrevious: true,
  });

// ---------------------------------------------------------------- release 0.1.0, step 3 (A7, A8)

const loadInventory = () => import('../api/inventoryLive');
const loadStock = () => import('../api/billingStock');

/**
 * GET /inventory/batches for one item at one godown (S3 A7): the batches the godown may name as picked instead of the line's
 * (WRONG_BATCH), expired and reserved ones included, first expiry first, one page of up to 100. Asked only while the
 * reason is chosen; inventory:stock_read, inventory:damage_log or inventory:transfer.
 */
export const useLineBatches = (itemId: string | undefined, godownId: string | undefined, enabled = true) =>
  useSourced<LineBatch[], { items: ApiBatchRow[] }>({
    route: 'GET /inventory/batches',
    key: ['line-batches', itemId ?? '', godownId ?? ''],
    live: async (_b, signal) => (await loadInventory()).listItemBatches({ itemId: itemId!, godownId: godownId! }, signal),
    adapt: (r) => r.items.map(toLineBatch),
    enabled: enabled && !!itemId && !!godownId,
  });

/**
 * The same read (one cached answer per item and godown) as the stock screens hold batches, with what is reserved and
 * quarantined (29 Nov 2026: damage, stock documents, transfers and scan review read every batch of the book before).
 */
export const useItemBatchesAt = (itemId: string | null | undefined, godownId: string | null | undefined, enabled = true) =>
  useSourced<ItemBatch[], { items: ApiBatchRow[] }>({
    route: 'GET /inventory/batches',
    key: ['line-batches', itemId ?? '', godownId ?? ''],
    live: async (_b, signal) => (await loadInventory()).listItemBatches({ itemId: itemId!, godownId: godownId! }, signal),
    adapt: (r) => r.items.map(toItemBatch),
    enabled: enabled && !!itemId && !!godownId,
  });

/** The item's batches with stock in every godown of the book (one page of up to 100), as useItemBatchesAt holds them. */
export const useItemBatchesEverywhere = (itemId: string | null | undefined, enabled = true) =>
  useSourced<ItemBatch[], { items: ApiBatchRow[] }>({
    route: 'GET /inventory/batches',
    key: ['line-batches', itemId ?? '', '*'],
    live: async (_b, signal) => (await loadInventory()).listItemBatches({ itemId: itemId! }, signal),
    adapt: (r) => r.items.map(toItemBatch),
    enabled: enabled && !!itemId,
  });

/** The godown alerts' near-expiry part, as the address bar holds it (`?stage=&godown=&item=`). */
export interface GodownNearExpiryQuery {
  stages: readonly ExpiryStage[];
  godownId?: string;
  itemId?: string;
}

/**
 * GET /inventory/near-expiry (A8; inventory:stock_read, order:create or inventory:pick_verify): one keyset page of batches with
 * free stock near expiry, on their last day or expired, soonest first, no total and no cost, through billing's own call
 * (api/billingStock.ts listNearExpiry), so both desks send the same query. `cursor` is the page's (hooks/useKeysetPages.ts).
 */
export const useGodownNearExpiry = (q: GodownNearExpiryQuery, cursor: string | undefined, limit: number) =>
  useSourced<NearExpiryPageView, ApiNearExpiryPage>({
    route: 'GET /inventory/near-expiry',
    key: ['near-expiry', [...q.stages].sort().join(','), q.godownId ?? '', q.itemId ?? '', cursor ?? '', limitOf(limit)],
    live: async (_b, signal) => (await loadStock()).listNearExpiry({ stages: q.stages, godownId: q.godownId, itemId: q.itemId, cursor, limit: limitOf(limit) }, signal),
    adapt: toNearExpiryPage,
    keepPrevious: true,
  });
