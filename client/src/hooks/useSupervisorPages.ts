// The supervisor's queues and lists, one page at a time from the server with the service's own filters (review of
// 19 Nov 2026: A1, A2, A3, E2, E11). Each hook sends `page` and `limit` (at most 100) and answers the page's rows with
// `total`, the server's count of every row matching the filters, so a queue never stops at the newest 100 and a count on
// screen is never the browser's copy. The last page stays on screen while the next loads.
import { toCounts, toPriceLists, toWmLinks, type PriceListsView, type WmLinksView } from '../api/adminViews';
import type { ApiSupervisorCount } from '../api/approvals';
import { toApiLevel } from '../api/billingViews';
import type { ApiStockDoc } from '../api/inventory';
import { toStockDoc } from '../api/inventoryViews';
import type { ApiBill } from '../api/procurement';
import { toBillView } from '../api/procurementViews';
import type { ApiListLevel, ApiPriceListPage, ApiWmLinkPage, WmShow } from '../api/settings';
import type { BillList, StockDocList } from '../domain/answers';
import type { PriceListQuery } from '../domain/pricing';
import type { CountView } from '../domain/stocktake';
import { useSourced } from './useApi';
import type { PageOf } from './usePagedLists';

const limitOf = (n: number) => Math.min(Math.max(1, n), 100);

/**
 * GET /stock-docs (stock_doc:view), one page of one status, newest first. The value at
 * cost comes back only with pricing:cost_view; a role switch empties the cache, so no role is needed in the key.
 */
export const useStockDocPage = (q: { page: number; limit: number; status: 'AWAITING_APPROVAL'; actorId: string }) =>
  useSourced<PageOf<StockDocList[number]>, { items: ApiStockDoc[]; total: number }>({
    route: 'GET /stock-docs',
    key: ['stock-docs-page', q.status, q.page, q.limit, q.actorId],
    live: async (b, signal) => {
      const r = await b.listStockDocs({ page: q.page, limit: limitOf(q.limit), status: q.status, sortBy: 'createdAt', sortOrder: 'desc' }, signal);
      return { items: r.items, total: r.pagination.totalItems ?? r.items.length };
    },
    adapt: (r) => ({ rows: r.items.map(toStockDoc), total: r.total }),
    keepPrevious: true,
  });

/** GET /payables/bills, one page of one status (AWAITING_ACCEPTANCE: a difference waiting for the supervisor). */
export const useSupplierBillPage = (q: { page: number; limit: number; status: 'AWAITING_ACCEPTANCE' }) =>
  useSourced<PageOf<BillList[number]>, { items: ApiBill[]; total: number }>({
    route: 'GET /payables/bills',
    key: ['supplier-bills-page', q.status, q.page, q.limit],
    live: async (b, signal) => {
      const r = await b.listBillPage({ page: q.page, limit: limitOf(q.limit), status: q.status }, signal);
      return { items: r.items, total: r.pagination.totalItems };
    },
    lookups: true,
    adapt: (r, lookups) => ({ rows: r.items.map((x) => toBillView(x, lookups)), total: r.total }),
    keepPrevious: true,
  });

/** The price lists, one page: the tiles' figures are the whole book's; `matching` counts the items the filters hold. */
export type PriceListPageView = PriceListsView & { matching: number };

/** GET /inventory/price-lists (pricing:view), one page by name with the search and filters sent to the service. */
export const usePriceListPage = (q: PriceListQuery, page: number, limit: number) =>
  useSourced<PriceListPageView, ApiPriceListPage>({
    route: 'GET /inventory/price-lists',
    key: ['price-lists', 'page', q, page, limit],
    live: (b, signal) =>
      b.listPriceListPage(
        {
          search: q.search?.trim() || undefined,
          brand: q.brand || undefined,
          category: q.category || undefined,
          blankOn: q.blankOn ? (toApiLevel(q.blankOn) as ApiListLevel) : undefined,
          page,
          limit: limitOf(limit),
        },
        signal,
      ),
    adapt: (p) => ({ ...toPriceLists(p), matching: p.totalItems }),
    keepPrevious: true,
  });

/** The World Market links, one page; `counts` are the whole book's, `matching` the links the filters hold. */
export type WmLinkPageView = WmLinksView & { matching: number };

/** GET /inventory/items/world-market, one page: the service's search, link and check filters, flagged links first. */
export const useWorldMarketPage = (q: { page: number; limit: number; search: string; show: WmShow }) =>
  useSourced<WmLinkPageView, ApiWmLinkPage>({
    route: 'GET /inventory/items/world-market',
    key: ['world-market-links', 'page', q.show, q.search.trim(), q.page, q.limit],
    live: (b, signal) => b.listWorldMarketPage({ page: q.page, limit: limitOf(q.limit), search: q.search, show: q.show }, signal),
    lookups: true,
    adapt: (p, lookups) => ({ ...toWmLinks(p, lookups), matching: p.totalItems }),
    keepPrevious: true,
  });

/**
 * GET /inventory/stocktake/counts, one page of the statuses asked for (COUNTS_WAITING or COUNTS_DONE in api/approvals.ts),
 * newest first; a waiting count comes with its variance lines.
 */
export const useCountPage = (q: { page: number; limit: number; status: string }) =>
  useSourced<PageOf<CountView>, { items: ApiSupervisorCount[]; total: number }>({
    route: 'GET /inventory/stocktake/counts',
    key: ['stock-take-counts', q.status, q.page, q.limit],
    live: (b, signal) => b.listCountPage({ status: q.status, page: q.page, limit: limitOf(q.limit) }, signal),
    lookups: true,
    adapt: (r, lookups) => ({ rows: toCounts(r.items, lookups), total: r.total }),
    keepPrevious: true,
  });

/** How many stock counts have this status, for a menu badge: useCountPage's one-row read (one cached answer), the number alone. */
export const useCountTotal = (status: string) =>
  useSourced<number, { items: ApiSupervisorCount[]; total: number }>({
    route: 'GET /inventory/stocktake/counts',
    key: ['stock-take-counts', status, 1, 1],
    live: (b, signal) => b.listCountPage({ status, page: 1, limit: limitOf(1) }, signal),
    adapt: (r) => r.total,
  });
