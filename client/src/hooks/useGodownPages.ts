// The phone desks' lists, one page at a time from the server with the service's own filters, and the single reads their
// cards need (review of 19 Nov 2026: P2, P5, P9). Each list hook sends `page` and `limit` (at most 100) and answers the
// page's rows with `total`, the server's count of every row matching the filters, so a list never stops at the newest
// 100 and a count on screen is never the browser's copy. The last page stays on screen while the next loads.
import type { AlertsPageQuery, ApiAlerts, ApiBatchRow, ApiDamagePage, ApiCountDue, ApiCountOpen, ApiCountsDue, ApiPickedPage, ApiPickQueue, ApiStockDocPage, ApiTransfer, PickedQuery, PickingQueueQuery } from '../api/inventory';
import { cursorPageOf, type CursorPageOf, type ServerListQuery } from './useServerList';
import { lowStockItemView, pickTaskToOrderView, toDamageLog, toItemBatch, toLineBatch, toLowStock, toNearExpiryPage, toPickedRow, toStockDoc, toTransferView, type LineBatch, type NearExpiryPageView, type PickedRow } from '../api/inventoryViews';
import type { ApiNearExpiryPage, ExpiryStage } from '../api/billingStock';
import type { listProductRequestPage } from '../api/scan';
import { toProductRequest, type ProductRequestView } from '../api/scanViews';
import type { LowStockAlert } from '../domain/alerts';
import type { DamageLogList, StockDocList } from '../domain/answers';
import type { TransferView } from '../domain/transfers';
import type { ItemView, OrderView } from '../domain/views';
import type { ItemBatch, ProductRequestStatus } from '../types';
import { useSourced } from './useApi';
import type { CursorQuery } from '../api/paging';

const limitOf = (n: number) => Math.min(Math.max(1, n), 100);
const searchOf = (s: string | undefined) => s?.trim().slice(0, 100) || undefined;

// ---------------------------------------------------------------- the godown

/** The low-stock list of an alerts answer, as a list of its own. */
const lowStockOf = (a: ApiAlerts) => a.lowStock ?? { items: [], nextCursor: null };

/** GET /inventory/alerts?type=LOW_STOCK, one page by cursor: the open godown's items at or below their reorder level, the most critical first. */
export const useLowStockPage = (q: CursorQuery) =>
  useSourced<CursorPageOf<LowStockAlert> & { nearExpiryDays: number }, ApiAlerts>({
    route: 'GET /inventory/alerts',
    key: ['alerts-page', 'LOW_STOCK', q.cursor ?? '', q.limit],
    live: (b, signal) => b.getAlertsPage({ ...q, type: 'LOW_STOCK' }, signal),
    adapt: (a) => ({ ...cursorPageOf(lowStockOf(a), toLowStock), nearExpiryDays: a.nearExpiryWindowDays }),
    keepPrevious: true,
  });

/**
 * GET /inventory/stocktake/counts-due, one page by cursor of this person's schedules due (DUE) or counts in progress (OPEN), the
 * first due first.
 */
export const useCountsDuePage = (q: CursorQuery) =>
  useSourced<CursorPageOf<ApiCountDue>, ApiCountsDue>({
    route: 'GET /inventory/stocktake/counts-due',
    key: ['godown-counts', 'DUE', q.cursor ?? '', q.limit],
    live: (b, signal) => b.getCountsDue({ ...q, list: 'DUE' }, signal),
    adapt: (r) => cursorPageOf(r.due ?? { items: [] }, (d) => d),
    keepPrevious: true,
  });
export const useCountsOpenPage = (q: CursorQuery) =>
  useSourced<CursorPageOf<ApiCountOpen>, ApiCountsDue>({
    route: 'GET /inventory/stocktake/counts-due',
    key: ['godown-counts', 'OPEN', q.cursor ?? '', q.limit],
    live: (b, signal) => b.getCountsDue({ ...q, list: 'OPEN' }, signal),
    adapt: (r) => cursorPageOf(r.open ?? { items: [] }, (c) => c),
    keepPrevious: true,
  });

/**
 * The desktop stock ledger's low-stock drill-down (review P9): one page of GET /inventory/alerts?type=LOW_STOCK with the
 * server's search, brand, category, godown and one item, most critical first, with the server's total.
 * Each row is the desk's loaded item record where it has one (lowStockItemView).
 */
export const useLowStockItemPage = (q: Omit<AlertsPageQuery, 'type'> & { enabled?: boolean }) =>
  useSourced<CursorPageOf<ItemView>, ApiAlerts>({
    route: 'GET /inventory/alerts',
    key: ['alerts-page', 'LOW_STOCK', 'items', searchOf(q.search) ?? '', q.brandId ?? '', q.categoryId ?? '', q.godownId ?? '', q.itemId ?? '', q.cursor ?? '', q.limit],
    live: (b, signal) => b.getAlertsPage({ ...q, type: 'LOW_STOCK', search: searchOf(q.search) }, signal),
    // The items directory alone (each row's batches); no customers, people or seller block
    lookups: ['items'],
    adapt: (a, lookups) => cursorPageOf(lowStockOf(a), (l) => lowStockItemView(toLowStock(l), lookups.items?.get(l.itemId))),
    enabled: q.enabled ?? true,
    keepPrevious: true,
  });

/**
 * GET /inventory/queue (inventory:pick_view): one page by cursor of the cards to pick, counter pickups first, then urgent, then the
 * soonest wanted-by day, with the server's total; each card as an order whose lines are its pick lines. Keyed under
 * 'picking-queue', so a bin's change (liveCache.ts) and every desk write refresh it.
 */
export const usePickingQueuePage = (q: PickingQueueQuery) =>
  useSourced<CursorPageOf<OrderView>, ApiPickQueue>({
    route: 'GET /inventory/queue',
    key: ['picking-queue', 'page', searchOf(q.search) ?? '', q.godownId ?? '', q.customerId ?? '', q.priority?.join(',') ?? '', q.status?.join(',') ?? '', q.part ?? '', q.deliveryRequired ?? '', q.from ?? '', q.to ?? '', q.cursor ?? '', q.limit],
    live: (b, signal) => b.listPickingQueue({ ...q, search: searchOf(q.search) }, signal),
    lookups: true,
    adapt: (r, lookups) => cursorPageOf(r, (t) => pickTaskToOrderView(t, lookups)),
    keepPrevious: true,
  });

/**
 * GET /inventory/picked (inventory:pick_view): one page of the verified cards still waiting for their invoice, newest
 * pick first, with the server's total.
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
 * GET /inventory/items, one page by cursor, by name, with the server's search (each word in name, SKU, brand, HSN or code), brand,
 * category and (0.2.0 B5) `heldIn`: only items with a lot holding something at that godown, and the total. The rows carry no
 * batches: each card reads its own item's (useItemBatchesEverywhere / useItemBatchesAt), never a master of every batch.
 */
export const useItemStockPage = (q: CursorQuery & { search?: string; brandId?: string; categoryId?: string; showDormant?: boolean; heldIn?: string; enabled?: boolean }) =>
  useSourced<CursorPageOf<ItemView>, CursorPageOf<ItemView>>({
    route: 'GET /inventory/items',
    key: ['item-stock-page', searchOf(q.search) ?? '', q.brandId ?? '', q.categoryId ?? '', q.showDormant ?? true, q.heldIn ?? '', q.cursor ?? '', q.limit],
    live: async (b, signal) => {
      const r = await b.listItemStockPage({ cursor: q.cursor, limit: q.limit, search: searchOf(q.search), brandId: q.brandId, categoryId: q.categoryId, showDormant: q.showDormant, heldIn: q.heldIn }, signal);
      return cursorPageOf(r, (i): ItemView => ({ ...b.liveItemView(i), batches: [], nextExpiry: null }));
    },
    adapt: (r) => r,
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
export const useProductRequestPage = (q: CursorQuery & { status?: ProductRequestStatus; from?: string; to?: string }) =>
  useSourced<CursorPageOf<ProductRequestView>, Awaited<ReturnType<typeof listProductRequestPage>>>({
    route: 'GET /products/requests',
    key: ['product-requests-page', q.status ?? 'all', q.from ?? '', q.to ?? '', q.cursor ?? '', q.limit],
    live: (b, signal) => b.listProductRequestPage(q, signal),
    adapt: (r) => cursorPageOf(r, toProductRequest),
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
