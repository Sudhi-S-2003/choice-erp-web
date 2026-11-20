// The phone desks' lists, one page at a time from the server with the service's own filters, and the single reads their
// cards need (review of 19 Nov 2026: P2, P5, P9). Each list hook sends `page` and `limit` (at most 100) and answers the
// page's rows with `total`, the server's count of every row matching the filters, so a list never stops at the newest
// 100 and a count on screen is never the browser's copy. The last page stays on screen while the next loads.
import type { AlertsPageQuery, ApiAlerts, ApiDamageRow, ApiPickedTask, ApiStockDoc, ApiTransfer, PickedQuery } from '../api/inventory';
import { lowStockItemView, toAlertsPage, toDamageLog, toPickedRow, toStockDoc, toTransferView, type AlertsPage, type PickedRow } from '../api/inventoryViews';
import type { ApiProductRequest } from '../api/scan';
import { toProductRequest, type ProductRequestView } from '../api/scanViews';
import type { DamageLogList, StockDocList } from '../domain/answers';
import type { TransferView } from '../domain/transfers';
import type { ItemView } from '../domain/views';
import { useSourced } from './useApi';
import type { PageOf } from './usePagedLists';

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
    key: ['alerts-page', 'LOW_STOCK', 'items', searchOf(q.search) ?? '', q.brand ?? '', q.category ?? '', q.godownId ?? '', q.itemId ?? '', q.page, q.limit],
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
 * GET /inventory/picked (inventory:pick_view): one page of the verified cards still waiting for their invoice, newest
 * pick first, with the server's total. A service from before 19 Nov 2026 has no such route: the query fails with its 404
 * ("Cannot GET"), which the screen tells apart (api/errors.ts isMissingRoute) from a real failure.
 */
export const usePickedPage = (q: Omit<PickedQuery, 'search'> & { search?: string; enabled?: boolean }) =>
  useSourced<PageOf<PickedRow>, { items: ApiPickedTask[]; total: number }>({
    route: 'GET /inventory/picked',
    key: ['picked-page', searchOf(q.search) ?? '', q.godownId ?? '', q.itemId ?? '', q.customerId ?? '', q.deliveryRequired ?? '', q.from ?? '', q.to ?? '', q.page, q.limit],
    live: async (b, signal) => {
      const r = await b.listPicked({ ...q, limit: limitOf(q.limit), search: searchOf(q.search) }, signal);
      return { items: r.items, total: r.pagination.totalItems };
    },
    lookups: true,
    adapt: (r, lookups) => ({ rows: r.items.map((t) => toPickedRow(t, lookups)), total: r.total }),
    enabled: q.enabled ?? true,
    keepPrevious: true,
    noRetry: true,
  });

/** GET /inventory/damage-log, one page, newest first. */
export const useDamagePage = (q: { page: number; limit: number }) =>
  useSourced<PageOf<DamageLogList[number]>, { items: ApiDamageRow[]; total: number }>({
    route: 'GET /inventory/damage-log',
    key: ['damage-page', q.page, q.limit],
    live: async (b, signal) => {
      const r = await b.listDamage({ page: q.page, limit: limitOf(q.limit), sortBy: 'loggedAt', sortOrder: 'desc' }, signal);
      return { items: r.items, total: r.pagination.totalItems ?? r.items.length };
    },
    lookups: true,
    adapt: (r, lookups) => ({ rows: r.items.map((d) => toDamageLog(d, lookups)), total: r.total }),
    keepPrevious: true,
  });

/**
 * GET /stock-docs (stock_doc:view), one page of every status, newest first: the godown's latest documents. The value at
 * cost comes back only with pricing:cost_view; a role switch empties the cache, so no role is needed in the key.
 */
export const useGodownStockDocPage = (q: { page: number; limit: number; actorId: string }) =>
  useSourced<PageOf<StockDocList[number]>, { items: ApiStockDoc[]; total: number }>({
    route: 'GET /stock-docs',
    key: ['stock-docs-latest', q.page, q.limit, q.actorId],
    live: async (b, signal) => {
      const r = await b.listStockDocs({ page: q.page, limit: limitOf(q.limit), sortBy: 'createdAt', sortOrder: 'desc' }, signal);
      return { items: r.items, total: r.pagination.totalItems ?? r.items.length };
    },
    adapt: (r) => ({ rows: r.items.map(toStockDoc), total: r.total }),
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
 * GET /inventory/items, one page by name with the server's search (each word in name, SKU, brand, HSN or code), brand
 * and category, and the total. Each item's batches come from the desk's loaded item master (lookups), which reads every
 * batch with stock; an item not there yet shows none until it loads.
 */
export const useItemStockPage = (q: { page: number; limit: number; search?: string; brand?: string; category?: string; showDormant?: boolean; enabled?: boolean }) =>
  useSourced<PageOf<ItemView>, { items: ItemView[]; total: number }>({
    route: 'GET /inventory/items',
    key: ['item-stock-page', searchOf(q.search) ?? '', q.brand ?? '', q.category ?? '', q.showDormant ?? true, q.page, q.limit],
    live: async (b, signal) => {
      const r = await b.listItemStockPage({ page: q.page, limit: limitOf(q.limit), search: searchOf(q.search), brand: q.brand, category: q.category, showDormant: q.showDormant }, signal);
      return { items: r.rows.map((i) => ({ ...b.liveItemView(i), batches: [], nextExpiry: null })), total: r.total };
    },
    // The items directory alone (each item's batches); no customers, people or seller block
    lookups: ['items'],
    adapt: (r, lookups) => ({
      rows: r.items.map((i) => {
        const known = lookups.items?.get(i.id);
        return known ? { ...i, batches: known.batches, nextExpiry: known.nextExpiry } : i;
      }),
      total: r.total,
    }),
    enabled: q.enabled ?? true,
    keepPrevious: true,
  });

// ---------------------------------------------------------------- scan desks

/** GET /products/requests, one page of one status (or every status), newest first. */
export const useProductRequestPage = (q: { page: number; limit: number; status?: 'PENDING' | 'APPROVED' | 'REJECTED' }) =>
  useSourced<PageOf<ProductRequestView>, { items: ApiProductRequest[]; total: number }>({
    route: 'GET /products/requests',
    key: ['product-requests-page', q.status ?? 'all', q.page, q.limit],
    live: (b, signal) => b.listProductRequestPage({ page: q.page, limit: limitOf(q.limit), status: q.status }, signal),
    adapt: (r) => ({ rows: r.items.map(toProductRequest), total: r.total }),
    keepPrevious: true,
  });
