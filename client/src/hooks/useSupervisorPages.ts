// The supervisor's queues and lists, one page at a time from the server with the service's own filters (review of
// 19 Nov 2026: A1, A2, A3, E2, E11). Each hook sends `page` and `limit` (at most 100) and answers the page's rows with
// `total`, the server's count of every row matching the filters, so a queue never stops at the newest 100 and a count on
// screen is never the browser's copy. The last page stays on screen while the next loads.
import { toCountDetail, toCounts, toJobsView, toSchedules, type ScheduleView, toPriceLists, toRateChangePage, toWmLinks, type JobsView, type PriceListsView, type RateChangePageView, type WmLinksView } from '../api/adminViews';
import type { ApiSupervisorCount, listSchedulePage } from '../api/approvals';
import type { ApiCountSheet, CountSheetFilter } from '../api/inventory';
import type { ApiCreditAllowancePage, CreditAllowanceView } from '../api/creditAllowances';
import type { AllowanceFilters } from '../domain/creditAllowance';
import type { ApiStockDocPage } from '../api/inventory';
import { toStockDoc } from '../api/inventoryViews';
import type { ApiBillPage, BillSort } from '../api/procurement';
import { cursorPageOf, type CursorPageOf, type ServerListQuery } from './useServerList';
import { toBillView } from '../api/procurementViews';
import type { ApiPriceListPage, ApiWmLinkPage, PriceListSort, WmShow, WmSort } from '../api/settings';
import type { BillList, StockDocList } from '../domain/answers';
import type { PriceListQuery } from '../domain/pricing';
import type { CountView } from '../domain/stocktake';
import type { ApiRateChangePage, RateChangeQuery } from '../api/inventoryRates';
import type { ApiJobs, JobService } from '../api/jobs';
import type { ApiClaimsPage, ClaimsFilters } from '../api/analyticsClaims';
import { useSourced } from './useApi';
import type { PageOf } from './usePagedLists';
import { totalOf } from '../api/paging';

const limitOf = (n: number) => Math.min(Math.max(1, n), 100);

/**
 * GET /stock-docs (stock_doc:view), one page of one status, newest first. The value at
 * cost comes back only with pricing:cost_view; a role switch empties the cache, so no role is needed in the key.
 */
export const useStockDocPage = (q: ServerListQuery<'createdAt'> & { status: 'AWAITING_APPROVAL'; actorId: string }) =>
  useSourced<CursorPageOf<StockDocList[number]>, ApiStockDocPage>({
    route: 'GET /stock-docs',
    key: ['stock-docs-page', q.status, q.sortOrder, q.cursor ?? '', q.limit, q.actorId],
    live: (b, signal) => b.listStockDocs({ cursor: q.cursor || undefined, limit: limitOf(q.limit), status: q.status, sortBy: 'createdAt', sortOrder: q.sortOrder }, signal),
    adapt: (r) => cursorPageOf(r, toStockDoc),
    keepPrevious: true,
  });

/**
 * GET /payables/bills, one page of one status by cursor (AWAITING_ACCEPTANCE: a difference waiting for the supervisor), in the
 * sort asked for (createdAt, billDate or dueDate: no dates, so each is served).
 */
export const useSupplierBillPage = (q: ServerListQuery<BillSort> & { status: 'AWAITING_ACCEPTANCE' }) =>
  useSourced<CursorPageOf<BillList[number]>, ApiBillPage>({
    route: 'GET /payables/bills',
    key: ['supplier-bills-page', q.status, q.sortBy, q.sortOrder, q.cursor ?? '', q.limit],
    live: (b, signal) => b.listBillPage({ cursor: q.cursor, limit: limitOf(q.limit), sortBy: q.sortBy, sortOrder: q.sortOrder, status: q.status }, signal),
    lookups: true,
    adapt: (r, lookups) => cursorPageOf(r, (x) => toBillView(x, lookups)),
    keepPrevious: true,
  });

/**
 * The price lists, one page by cursor (0.2.0 step 2a-2): `total` is page 1's count of the items the filters hold (null by
 * cursor: useServerList's `count` remembers it); `tiles` are page 1's figures of the whole book, null on a later page (the
 * screen reads them from page 1's answer, usePriceListPage with no cursor).
 */
export interface PriceListPageView extends CursorPageOf<PriceListsView['rows'][number]> {
  date: string;
  levels: PriceListsView['levels'];
  /** Every item, and per list the items with no price in force (the tiles and the "No price on" choices). */
  tiles: { items: number; blank: NonNullable<PriceListsView['blank']> } | null;
}

/**
 * GET /inventory/price-lists (pricing:view), one page by cursor in a served order (name or SKU), with the search and filters
 * sent to the service. With no cursor it is page 1, the same cached answer whichever screen part asks (`enabled` false: not asked).
 */
export const usePriceListPage = (q: PriceListQuery & ServerListQuery<PriceListSort>, enabled = true) =>
  useSourced<PriceListPageView, ApiPriceListPage>({
    route: 'GET /inventory/price-lists',
    key: ['price-lists', 'page', q.search?.trim() ?? '', q.brandId ?? '', q.categoryId ?? '', q.blankOn ?? '', q.sortBy, q.sortOrder, q.cursor ?? '', limitOf(q.limit)],
    live: (b, signal) =>
      b.listPriceListPage(
        {
          search: q.search?.trim() || undefined,
          brandId: q.brandId || undefined,
          categoryId: q.categoryId || undefined,
          blankOn: q.blankOn,
          cursor: q.cursor || undefined,
          limit: limitOf(q.limit),
          sortBy: q.sortBy,
          sortOrder: q.sortOrder,
        },
        signal,
      ),
    adapt: (p) => {
      const v = toPriceLists(p);
      return {
        ...cursorPageOf({ items: v.rows, pagination: p.pagination, nextCursor: p.nextCursor }, (r) => r),
        date: v.date,
        levels: v.levels,
        tiles: v.total !== null && v.blank !== null ? { items: v.total, blank: v.blank } : null,
      };
    },
    enabled,
    keepPrevious: true,
  });

/**
 * The World Market links, one page by cursor (0.2.0 step 2a-2): `total` is page 1's count of the links the filters hold;
 * `counts`, the whole book's per link, are page 1's (null on a later page: the screen reads page 1's answer).
 */
export interface WmLinkPageView extends CursorPageOf<WmLinksView['rows'][number]> {
  applies: boolean;
  counts: WmLinksView['counts'];
}

/**
 * GET /inventory/items/world-market, one page by cursor: the service's search, link and check filters, in the desk's order
 * (flagged links first) or by name or SKU. With no cursor it is page 1 (`enabled` false: not asked).
 */
export const useWorldMarketPage = (q: ServerListQuery<WmSort> & { search: string; show: WmShow }, enabled = true) =>
  useSourced<WmLinkPageView, ApiWmLinkPage>({
    route: 'GET /inventory/items/world-market',
    key: ['world-market-links', 'page', q.show, q.search.trim(), q.sortBy, q.sortOrder, q.cursor ?? '', limitOf(q.limit)],
    live: (b, signal) => b.listWorldMarketPage({ cursor: q.cursor || undefined, limit: limitOf(q.limit), search: q.search, show: q.show, sortBy: q.sortBy, sortOrder: q.sortOrder }, signal),
    lookups: true,
    adapt: (p, lookups) => {
      const v = toWmLinks(p, lookups);
      return { ...cursorPageOf({ items: v.rows, pagination: p.pagination, nextCursor: p.nextCursor }, (r) => r), applies: v.applies, counts: v.counts };
    },
    enabled,
    keepPrevious: true,
  });

/**
 * GET /inventory/stocktake/counts, one page of the statuses asked for (COUNTS_WAITING or COUNTS_DONE in api/approvals.ts),
 * newest first; a waiting count comes with its variance lines.
 */
export const useCountPage = (q: { page: number; limit: number; status: string; from?: string; to?: string }) =>
  useSourced<PageOf<CountView>, { items: ApiSupervisorCount[]; total: number; capped?: boolean }>({
    route: 'GET /inventory/stocktake/counts',
    key: ['stock-take-counts', q.status, q.from ?? '', q.to ?? '', q.page, q.limit],
    live: (b, signal) => b.listCountPage({ status: q.status, page: q.page, limit: limitOf(q.limit), from: q.from, to: q.to }, signal),
    lookups: true,
    adapt: (r, lookups) => ({ rows: toCounts(r.items, lookups), total: r.total, capped: r.capped }),
    keepPrevious: true,
  });

/**
 * GET /inventory/stocktake/counts/:id, one page of a submitted count's lines as the supervisor sees them (every line, the
 * variances, or those held back), with how far its posting is; asked again while it goes into stock.
 */
export const useCountDetail = (id: string | null, q: { page: number; limit: number; only?: CountSheetFilter }) =>
  useSourced<CountView & { total: number; capped: boolean }, ApiCountSheet>({
    route: 'GET /inventory/stocktake/counts/:id',
    key: ['count-sheet', id, 'detail', q.only ?? '', q.page, q.limit],
    live: (b, signal) => b.getCount(id!, { ...q, limit: limitOf(q.limit) }, signal),
    lookups: ['users'],
    adapt: (c, lookups) => toCountDetail(c, lookups),
    enabled: !!id,
    keepPrevious: true,
    poll: { ms: 3000, while: (c) => c.status === 'APPROVING' && !c.progress?.stopped },
  });

/** GET /inventory/stocktake/schedules, one page: active first, the next due first. */
export const useSchedulePage = (q: { page: number; limit: number; from?: string; to?: string }) =>
  useSourced<PageOf<ScheduleView>, Awaited<ReturnType<typeof listSchedulePage>>>({
    route: 'GET /inventory/stocktake/schedules',
    key: ['count-schedules', q.from ?? '', q.to ?? '', q.page, q.limit],
    live: (b, signal) => b.listSchedulePage({ page: q.page, limit: limitOf(q.limit), from: q.from, to: q.to }, signal),
    lookups: ['users'],
    adapt: (r, lookups) => ({ rows: toSchedules(r.items, lookups), ...totalOf(r.pagination) }),
    keepPrevious: true,
  });

/** How many stock counts have this status, for a menu badge: useCountPage's one-row read (one cached answer), the number alone. */
export const useCountTotal = (status: string) =>
  useSourced<number, { items: ApiSupervisorCount[]; total: number; capped?: boolean }>({
    route: 'GET /inventory/stocktake/counts',
    key: ['stock-take-counts', status, 1, 1],
    live: (b, signal) => b.listCountPage({ status, page: 1, limit: limitOf(1) }, signal),
    adapt: (r) => r.total,
  });

/**
 * GET /orders/credit-allowances (order:credit_override or order:credit_allowance_view; release 0.1.0, S2): one page of the
 * supervisor's credit allowances, newest first, filtered on the server by customer, status, kind and the days it was given
 * on, with the count of every allowance the filters match. The rows name who gave, changed or revoked each one (the service
 * reads the names), so the page loads no staff directory.
 */
export const useCreditAllowancePage = (filters: AllowanceFilters, page: number, limit: number) =>
  useSourced<PageOf<CreditAllowanceView>, ApiCreditAllowancePage>({
    route: 'GET /orders/credit-allowances',
    key: ['credit-allowances', filters.customerId ?? '', filters.status ?? '', filters.kind?.join(',') ?? '', filters.from ?? '', filters.to ?? '', page, limitOf(limit)],
    live: (b, signal) => b.listCreditAllowances(filters, page, limit, signal),
    adapt: (p) => ({ rows: p.items, ...totalOf(p.pagination) }),
    keepPrevious: true,
  });

// ---------------------------------------------------------------- release 0.1.0, step 3 (A9, A10, the jobs page)

const loadRates = () => import('../api/inventoryRates');
const loadJobs = () => import('../api/jobs');
const loadClaims = () => import('../api/analyticsClaims');

/**
 * GET /inventory/rate-changes (pricing:rate_changes_view): one keyset page of the rate-change log, newest first, with the
 * address bar's filters sent to the service; no total. `cursor` is the page's (hooks/useKeysetPages.ts).
 */
export const useRateChangePage = (q: Omit<RateChangeQuery, 'cursor' | 'limit'>, cursor: string | undefined, limit: number) =>
  useSourced<RateChangePageView, ApiRateChangePage>({
    route: 'GET /inventory/rate-changes',
    key: ['rate-changes', q.kinds?.join(',') ?? '', q.itemId ?? '', q.customerId ?? '', q.big ?? '', q.seen ?? '', q.from ?? '', q.to ?? '', cursor ?? '', limitOf(limit)],
    live: async (_b, signal) => (await loadRates()).listRateChanges({ ...q, cursor, limit: limitOf(limit) }, signal),
    adapt: toRateChangePage,
    keepPrevious: true,
  });

/** GET /inventory/rate-changes/unseen-count: the menu badge (the partial unseen index; no list read for a number). */
export const useRateChangesUnseen = () =>
  useSourced<number, number>({
    route: 'GET /inventory/rate-changes/unseen-count',
    key: ['rate-changes-unseen'],
    live: async (_b, signal) => (await loadRates()).getRateChangesUnseen(signal),
    adapt: (n) => n,
  });

const JOB_ROUTE: Record<JobService, 'GET /inventory/jobs' | 'GET /analytics/jobs' | 'GET /notifications/jobs' | 'GET /customer-price-jobs'> = {
  'inventory-godown-service': 'GET /inventory/jobs',
  'analytics-reporting-service': 'GET /analytics/jobs',
  'notification-email-service': 'GET /notifications/jobs',
  'customer-receivables-service': 'GET /customer-price-jobs',
};

/**
 * One service's background jobs (admin:settings:manage or admin:settings:view), read while the page is open and again every
 * 30 seconds while any run is still moving. `noRetry`: a service that cannot be reached shows so at once.
 */
export const useServiceJobs = (service: JobService, enabled = true) =>
  useSourced<JobsView, ApiJobs>({
    route: JOB_ROUTE[service],
    key: ['jobs', service],
    live: async (_b, signal) => (await loadJobs()).getJobs(service, signal),
    adapt: (r) => toJobsView(service, r),
    enabled,
    noRetry: true,
    poll: { ms: 30_000, while: (r) => r.jobs.some((j) => j.runs.some((x) => x.status === 'RUNNING' || x.status === 'PENDING')) },
  });

/**
 * GET /reports/CLAIMS (reports:claims_view): one keyset page of Possible claims with the address bar's filters; the first
 * page carries the totals, the cards and the count (hooks keep them while later pages load).
 */
export const useClaimsPage = (f: ClaimsFilters, cursor: string | undefined, limit: number) =>
  useSourced<ApiClaimsPage, ApiClaimsPage>({
    route: 'GET /reports/CLAIMS',
    key: ['claims', f.kind ?? '', f.brandId ?? '', f.supplierId ?? '', f.from ?? '', f.to ?? '', f.taggedFrom ?? '', f.taggedTo ?? '', cursor ?? '', limitOf(limit)],
    live: async (_b, signal) => (await loadClaims()).getClaimsPage(f, cursor, limitOf(limit), signal),
    adapt: (p) => p,
    keepPrevious: true,
  });

/** The claims' first page alone (one row), for the totals while a later page is on screen: the same cached answer as page 1. */
export const useClaimsTotals = (f: ClaimsFilters, limit: number, enabled: boolean) =>
  useSourced<ApiClaimsPage, ApiClaimsPage>({
    route: 'GET /reports/CLAIMS',
    key: ['claims', f.kind ?? '', f.brandId ?? '', f.supplierId ?? '', f.from ?? '', f.to ?? '', f.taggedFrom ?? '', f.taggedTo ?? '', '', limitOf(limit)],
    live: async (_b, signal) => (await loadClaims()).getClaimsPage(f, undefined, limitOf(limit), signal),
    adapt: (p) => p,
    enabled,
  });
