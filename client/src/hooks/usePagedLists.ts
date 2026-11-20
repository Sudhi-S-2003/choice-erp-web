// One page of each register, read from the server (Stage 8). Each hook sends `page` and `limit` (at most 100) with the
// filters the service has, and answers { rows, total } from `items` and `pagination.totalItems`; the last page stays on
// screen while the next loads (no jump). The whole-list hooks in ./useApi.ts stay for the badges, pickers and queues
// that need every row.
// Contracts (verified 17 Nov 2026): every register is `page` 1..100000 + `limit` 1..100 (default 25) with
// { totalItems, totalPages, currentPage, limit, hasNextPage, hasPrevPage }; `cursor` and `page` together is a 400;
// office cash entries are cursor only; a customer's statement continues by cursor.
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import type { ApiActivity, ApiReport } from '../api/analytics';
import { toActivityView, toReportView, type ActivityView, type ReportView } from '../api/analyticsViews';
import { summaryToOrderView, toCreditNoteView, toCustomerLedger, toOfficeCashRow, toReceiptView, toReceivableRow, type ReceivableRowView } from '../api/billingViews';
import type { ApiReturnInspection, ApiTransferListItem } from '../api/inventory';
import { toReturnView, toTransferView } from '../api/inventoryViews';
import type { ApiOrderSummary, ListOrdersParams } from '../api/orders';
import type { ApiGrn, ApiPayment, ApiPo, ApiSupplier } from '../api/procurement';
import { toGrnView, toPaymentView, toPoView } from '../api/procurementViews';
import type { ApiBookRow, ApiCreditNote, ApiLedger, ApiReceiptListItem, CreditNoteFlag } from '../api/receivables';
import { useSession } from '../auth/session';
import type { CreditNoteList, GrnList, OrderList, PaymentList, PoList, ReceiptList, ReturnList, TransferList } from '../domain/answers';
import type { AgeBucket, CustomerLedger } from '../domain/collections';
import type { CustomerView } from '../domain/views';
import type { OfficeCashRow } from '../domain/officeCash';
import type { ActivityQuery } from '../domain/schemas';
import type { OrderStatus, PoStatus } from '../types';
import { LIVE, useSourced, type ReportRequest } from './useApi';

export interface PageOf<T> {
  rows: T[];
  /** Every row matching the filters, across the pages. */
  total: number;
}

const limitOf = (n: number) => Math.min(Math.max(1, n), 100);
const searchOf = (s: string | undefined) => s?.trim().slice(0, 100) || undefined;

/** A search sent to the server once typing pauses (each key press is not a request). */
export function useSettled<T>(value: T, ms = 300): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return settled;
}

// ---------------------------------------------------------------- billing

export interface OrderPageQuery {
  page: number;
  limit: number;
  status?: OrderStatus;
  /** Order number, invoice number or customer name. */
  search?: string;
  /** Invoiced on or after / on or before this business day (YYYY-MM-DD): the service's invoiceFrom / invoiceTo. */
  invoiceFrom?: string;
  invoiceTo?: string;
  /** The 19 Nov 2026 update (B2): the godown person who checked the pick, the driver, delivered days (IST) and late delivery. */
  checkedBy?: string;
  driverId?: string;
  deliveredFrom?: string;
  deliveredTo?: string;
  late?: boolean;
  enabled?: boolean;
}

/** What one order-list page sends: the service's own filters, empty ones left out (an older service sees only what it knows). */
export const orderPageParams = (q: OrderPageQuery): ListOrdersParams => ({
  page: q.page,
  limit: limitOf(q.limit),
  status: q.status,
  search: searchOf(q.search),
  invoiceFrom: q.invoiceFrom || undefined,
  invoiceTo: q.invoiceTo || undefined,
  checkedBy: q.checkedBy || undefined,
  driverId: q.driverId || undefined,
  deliveredFrom: q.deliveredFrom || undefined,
  deliveredTo: q.deliveredTo || undefined,
  late: q.late,
  // A delivered-days drill-down reads the latest deliveries first
  sortBy: q.deliveredFrom || q.deliveredTo ? 'deliveredAt' : 'createdAt',
  sortOrder: 'desc',
});

/**
 * GET /orders (order:read): one page of the register, newest first. Rows carry no lines (`itemCount` says how many).
 * `unsupported` when an older service refuses a the 19 Nov 2026 update filter (who checked or delivered, late): the screen says
 * so instead of showing an empty list.
 */
export const useOrderPage = (q: OrderPageQuery) =>
  useSourced<PageOf<OrderList[number]> & { unsupported: boolean }, { items: ApiOrderSummary[]; total: number; unsupported: boolean }>({
    route: 'GET /orders',
    key: [
      'orders-page',
      q.status ?? 'all',
      searchOf(q.search) ?? '',
      q.invoiceFrom ?? '',
      q.invoiceTo ?? '',
      q.checkedBy ?? '',
      q.driverId ?? '',
      q.deliveredFrom ?? '',
      q.deliveredTo ?? '',
      q.late ?? '',
      q.page,
      q.limit,
    ],
    live: (b, signal) => b.listOrdersFor(orderPageParams(q), signal),
    lookups: true,
    adapt: (r, lookups) => ({ rows: r.items.map((o) => summaryToOrderView(o, lookups)), total: r.total, unsupported: r.unsupported }),
    enabled: q.enabled ?? true,
    keepPrevious: true,
    noRetry: true,
  });

/** How many orders a filter the service does not have (customer type, credit, a godown's issue) is applied over. */
export const ORDER_WINDOW = 500;

/**
 * GET /orders (order:read), the newest ORDER_WINDOW orders matching the service's own filters (status, invoiced from / to),
 * page after page: for a dashboard drill-down on what only the rows carry. `more` says the window was full, so matches
 * beyond it are not shown (the screen says so).
 */
export const useOrderWindow = (q: Omit<OrderPageQuery, 'page' | 'limit' | 'search'>) =>
  useSourced<{ rows: OrderList; more: boolean }, { items: ApiOrderSummary[] }>({
    route: 'GET /orders',
    key: ['orders-window', q.status ?? 'all', q.invoiceFrom ?? '', q.invoiceTo ?? '', q.checkedBy ?? '', q.driverId ?? '', q.deliveredFrom ?? '', q.deliveredTo ?? '', q.late ?? ''],
    live: async (b, signal) => {
      // The service's own filters; the window reads by cursor, so no page (page and cursor together are a 400)
      const params = orderPageParams({ ...q, page: 1, limit: 100 });
      delete params.page;
      delete params.limit;
      return { items: await b.listAllOrders(params, signal, ORDER_WINDOW) };
    },
    lookups: true,
    adapt: (r, lookups) => ({ rows: r.items.map((o) => summaryToOrderView(o, lookups)), more: r.items.length >= ORDER_WINDOW }),
    enabled: q.enabled ?? true,
    keepPrevious: true,
  });

export type ReceiptContext = 'COUNTER' | 'DELIVERY' | 'COLLECTION';

/** GET /receivables/receipts: one page, newest first; `from` on the receipt day, `context` counter / delivery / collection. */
export const useReceiptPage = (q: { page: number; limit: number; context?: ReceiptContext | null; from?: string | null }) =>
  useSourced<PageOf<ReceiptList[number]>, { items: ApiReceiptListItem[]; total: number }>({
    route: 'GET /receivables/receipts',
    key: ['receipts-page', q.context ?? 'all', q.from ?? '', q.page, q.limit],
    live: async (b, signal) => {
      const r = await b.listReceipts({ page: q.page, limit: limitOf(q.limit), context: q.context ?? undefined, from: q.from ?? undefined, sortBy: 'createdAt', sortOrder: 'desc' }, signal);
      return { items: r.items, total: r.pagination.totalItems ?? r.items.length };
    },
    lookups: true,
    adapt: (r, lookups) => ({ rows: r.items.map((x) => toReceiptView(x, lookups)), total: r.total }),
    keepPrevious: true,
  });

export type CreditNoteStatusFilter = 'AWAITING_APPROVAL' | 'ISSUED' | 'REJECTED' | 'REVERSED';

/** A credit-note page's totals over every note the filters match; null from an older service. */
export type CreditNoteSummary = { count: number; total: number } | null;

/**
 * GET /receivables/credit-notes (customer:credit_note_view): one page, newest first, optionally one status or (release
 * the 19 Nov 2026 update) one return flag (A1: OPEN is goods credited, not received, not acknowledged), with the server's `summary`
 * (B14). `unsupported` when an older service refuses `flag`: the screen says so instead of showing an empty list.
 */
export const useCreditNotePage = (q: { page: number; limit: number; status?: CreditNoteStatusFilter | null; flag?: CreditNoteFlag; enabled?: boolean }) =>
  useSourced<PageOf<CreditNoteList[number]> & { summary: CreditNoteSummary; unsupported: boolean }, { items: ApiCreditNote[]; total: number; summary: CreditNoteSummary; unsupported: boolean }>({
    route: 'GET /receivables/credit-notes',
    key: ['credit-notes-page', q.status ?? 'all', q.flag ?? '', q.page, q.limit],
    live: (b, signal) => b.listCreditNotePage({ page: q.page, limit: limitOf(q.limit), status: q.status ?? undefined, flag: q.flag }, signal),
    lookups: true,
    adapt: (r, lookups) => ({ rows: r.items.map((n) => toCreditNoteView(n, lookups)), total: r.total, summary: r.summary, unsupported: r.unsupported }),
    enabled: q.enabled ?? true,
    keepPrevious: true,
  });

/**
 * How many credit notes match, for a menu badge: the same one-row read as useCreditNotePage({ page: 1, limit: 1 }) (one
 * cached answer), with the number alone, so the badge loads no directory.
 */
export const useCreditNoteCount = (q: { status?: CreditNoteStatusFilter | null; flag?: CreditNoteFlag }) =>
  useSourced<{ total: number; unsupported: boolean }, { items: ApiCreditNote[]; total: number; summary: CreditNoteSummary; unsupported: boolean }>({
    route: 'GET /receivables/credit-notes',
    key: ['credit-notes-page', q.status ?? 'all', q.flag ?? '', 1, 1],
    live: (b, signal) => b.listCreditNotePage({ page: 1, limit: limitOf(1), status: q.status ?? undefined, flag: q.flag }, signal),
    adapt: (r) => ({ total: r.total, unsupported: r.unsupported }),
  });

/** How many pages of 100 a statement period reads at most (2,000 entries). */
export const LEDGER_PERIOD_PAGES = 20;

/** A statement period: business dates (YYYY-MM-DD), both ends included. */
export interface LedgerPeriod {
  from: string;
  to: string;
}

/**
 * GET /customers/:id/ledger (customer:ledger_view) for one period, newest first (B7): the period's entries with
 * `entriesOrder=desc`, each with the balance after it, and `openingBalance`, the balance before the oldest
 * entry read. The running ledger continues by `nextCursor` in its own order (`from` and `to` bounding it), so a period is
 * read at most LEDGER_PERIOD_PAGES pages: `complete` is false when one period holds more than 2,000 entries, and then the
 * newest 2,000 are the ones shown. A service from before 19 Nov 2026 refuses `entriesOrder` (400): the period is read oldest
 * first, as before, and turned round here (`newestRead` false then: an incomplete period lacks its newest entries). Open
 * bills, ageing and credits come whole.
 */
export const useCustomerLedgerPeriod = (id: string | undefined, period: LedgerPeriod) =>
  useSourced<CustomerLedger & { openingBalance: number; complete: boolean; newestRead: boolean }, { ledger: ApiLedger; customer: CustomerView; complete: boolean; newestRead: boolean }>({
    route: 'GET /customers/:id/ledger',
    key: ['ledger', id, 'period', period.from, period.to, 'newest-first'],
    live: async (b, signal) => {
      const r = await b.readLedgerPeriod(id!, { from: period.from || undefined, to: period.to || undefined }, LEDGER_PERIOD_PAGES, signal);
      return { ledger: r.ledger, customer: b.liveCustomerView(r.ledger.customer), complete: r.complete, newestRead: r.newestRead };
    },
    adapt: ({ ledger, customer, complete, newestRead }) => ({ ...toCustomerLedger(ledger, customer), complete, newestRead }),
    enabled: !!id && !!period.from && !!period.to,
    keepPrevious: true,
  });

/**
 * GET /receivables/receipts/:id (customer:ledger_view or receivables:collect, the 19 Nov 2026 update): one receipt of a customer's
 * ledger, read by id, for the receipt dialog (B8); null when the book has none (404 RECEIPT_NOT_FOUND). From an older
 * service (no such route) it is found among that customer's receipts of its day, as before (api/receivables.ts findReceipt).
 */
export const useCustomerReceipt = (q: { customerId: string | undefined; receiptId: string | null; day: string | null }) =>
  useSourced<ReceiptList[number] | null, ApiReceiptListItem | null>({
    route: 'GET /receivables/receipts/:id',
    key: ['receipt', q.receiptId, q.customerId, q.day],
    live: (b, signal) => b.findReceipt(q.receiptId!, [{ customerId: q.customerId, from: q.day ?? undefined, to: q.day ?? undefined, limit: 100 }], signal),
    lookups: true,
    adapt: (r, lookups) => (r ? toReceiptView(r, lookups) : null),
    enabled: !!q.receiptId,
  });

/** GET /receivables's summary: the book's whole receivables, aged (receivables.service.ts getOverview). */
export interface ReceivablesSummaryView {
  totalOutstanding: number;
  customersWithOutstanding: number;
  overdueTotal: number;
  /** Not yet due, then days past due, each with its pending amount and bills. */
  buckets: { key: AgeBucket; label: string; amount: number; bills: number }[];
}

/** GET /receivables's `filtered`: the summary's figures for the customers the filters select. */
export interface ReceivablesFilteredView {
  /** Every customer the filters select: the page's total. */
  customers: number;
  totalOutstanding: number;
  customersWithOutstanding: number;
  overdueCustomers: number;
  overdueTotal: number;
  buckets: { key: AgeBucket; label: string; amount: number; bills: number; customers: number }[];
}

type ReceivablesPageView = PageOf<ReceivableRowView> & { summary: ReceivablesSummaryView; filtered: ReceivablesFilteredView | null };

/**
 * GET /receivables (customer:read): one page of customers and dues, largest outstanding first, searched (name or code) and
 * filtered by collection owner and (the 19 Nov 2026 update, B6) age buckets and overdue on the server, with the book's summary and
 * the filtered one. Rows are in the directory's shape. `unsupported` when an older service refuses the bucket or overdue
 * filter: the screen says so instead of filtering one page in the browser.
 */
export const useReceivablesPage = (q: { page: number; limit: number; search?: string; ownerId?: string; bucket?: AgeBucket[]; overdue?: boolean }) =>
  useSourced<ReceivablesPageView & { unsupported: boolean }, (ReceivablesPageView & { unsupported: false }) | { unsupported: true }>({
    route: 'GET /receivables',
    key: ['receivables', 'page', searchOf(q.search) ?? '', q.ownerId ?? '', q.bucket?.join(',') ?? '', q.overdue ?? '', q.page, q.limit],
    live: async (b, signal) => {
      const r = await b.listReceivablesPageFor({ page: q.page, limit: limitOf(q.limit), search: searchOf(q.search), ownerId: q.ownerId, bucket: q.bucket, overdue: q.overdue }, signal);
      if (r.unsupported) return r;
      return {
        rows: r.items.map((x) => toReceivableRow(x, b.liveCustomerView(x.customer))),
        total: r.pagination.totalItems,
        summary: { ...r.summary, buckets: r.summary.buckets.map((x) => ({ ...x, key: x.key as AgeBucket })) },
        filtered: r.filtered ? { ...r.filtered, buckets: r.filtered.buckets.map((x) => ({ ...x, key: x.key as AgeBucket })) } : null,
        unsupported: false,
      };
    },
    adapt: (r) => (r.unsupported ? { rows: [], total: 0, summary: NO_SUMMARY, filtered: null, unsupported: true } : r),
    keepPrevious: true,
    noRetry: true,
  });

/** No figures: an older service refused the filter, so no page came. */
const NO_SUMMARY: ReceivablesSummaryView = { totalOutstanding: 0, customersWithOutstanding: 0, overdueTotal: 0, buckets: [] };

type BookRow = OfficeCashRow;

/**
 * The office cash book, page by page. GET /office-cash brings the newest lines (at most 200) with `hasMore` and a cursor
 * for GET /office-cash/entries, which reads further back by cursor only. 200 divides by every page size (10, 25, 50,
 * 100), so the first pages come from the summary and the ones after from the entries, each with the cursor the page
 * before gave. `total` counts the lines seen; `more` says older ones exist.
 */
export function useOfficeCashBook(summary: { rows: readonly BookRow[]; hasMore?: boolean; nextCursor?: string | null } | undefined, pageSize: number) {
  const [state, setState] = useState<{ page: number; size: number; anchor: string | null; chain: Record<number, string> }>({ page: 1, size: pageSize, anchor: null, chain: {} });
  const anchor = summary?.nextCursor ?? null;
  // A new summary (a voucher saved) or another page size: start again from the newest
  const s = state.size === pageSize && state.anchor === anchor ? state : { page: 1, size: pageSize, anchor, chain: {} };
  const rows = summary?.rows ?? [];
  const local = Math.max(1, Math.ceil(rows.length / pageSize));
  const extra = s.page - local; // > 0: a page read from the entries
  const cursor = extra === 1 ? (anchor ?? undefined) : extra > 1 ? s.chain[extra] : undefined;
  const entries = useSourced<{ rows: BookRow[]; nextCursor: string | null }, { items: ApiBookRow[]; nextCursor: string | null }>({
    route: 'GET /office-cash/entries',
    key: ['office-cash-entries', cursor ?? '', pageSize],
    live: (b, signal) => b.listOfficeCashEntries({ limit: limitOf(pageSize), cursor: cursor! }, signal),
    adapt: (r) => ({ rows: r.items.map(toOfficeCashRow), nextCursor: r.nextCursor }),
    enabled: extra > 0 && !!cursor,
    keepPrevious: true,
  });
  const onEntries = extra > 0;
  const pageRows = onEntries ? (entries.data?.rows ?? []) : rows.slice((s.page - 1) * pageSize, s.page * pageSize);
  // Older lines exist past the ones seen: an entries page's cursor, or the summary's own `hasMore`
  const more = onEntries ? !!entries.data?.nextCursor : !!summary?.hasMore && !!anchor;
  const seen = onEntries ? rows.length + (extra - 1) * pageSize + pageRows.length : rows.length;
  const setPage = (to: number) =>
    setState(() => {
      if (to < 1) return s;
      if (to <= local || to <= s.page) return { ...s, page: to };
      if (to !== s.page + 1 || !more) return s;
      // The page after an entries page reads with the cursor that page's answer gave
      const chain = onEntries && entries.data?.nextCursor ? { ...s.chain, [extra + 1]: entries.data.nextCursor } : s.chain;
      return { ...s, page: to, chain };
    });
  return { rows: pageRows, page: s.page, total: seen, more, loading: onEntries && entries.isFetching, error: entries.error, setPage };
}

// ---------------------------------------------------------------- purchase

/** GET /purchase/orders (purchase:po_read): one page, newest first; `statuses` (null: all), `search` on PO number and supplier. */
export const usePurchaseOrderPage = (q: { page: number; limit: number; statuses: readonly PoStatus[] | null; search?: string }) =>
  useSourced<PageOf<PoList[number]>, { items: ApiPo[]; total: number }>({
    route: 'GET /purchase/orders',
    key: ['purchase-orders-page', q.statuses?.join(',') ?? 'all', searchOf(q.search) ?? '', q.page, q.limit],
    live: async (b, signal) => {
      const r = await b.listPoPage({ page: q.page, limit: limitOf(q.limit), status: q.statuses?.join(','), search: searchOf(q.search) }, signal);
      return { items: r.items, total: r.pagination.totalItems };
    },
    lookups: true,
    adapt: (r, lookups) => ({ rows: r.items.map((p) => toPoView(p, lookups)), total: r.total }),
    keepPrevious: true,
  });

/** How many purchase orders a filter holds (one row asked for, its `totalItems` read): the counts on the filter chips. */
export const usePurchaseOrderCount = (statuses: readonly PoStatus[] | null, search?: string) =>
  useSourced<number, number>({
    route: 'GET /purchase/orders',
    key: ['purchase-orders-count', statuses?.join(',') ?? 'all', searchOf(search) ?? ''],
    live: async (b, signal) => (await b.listPoPage({ page: 1, limit: 1, status: statuses?.join(','), search: searchOf(search) }, signal)).pagination.totalItems,
    adapt: (n) => n,
    keepPrevious: true,
  });

export type GrnStatusFilter = 'AWAITING_INSPECTION' | 'INSPECTED';

/** GET /purchase/receiving: one page of receiving notes, newest first; `status` narrows. */
export const useReceivingPage = (q: { page: number; limit: number; status?: GrnStatusFilter | null }) =>
  useSourced<PageOf<GrnList[number]>, { items: ApiGrn[]; total: number }>({
    route: 'GET /purchase/receiving',
    key: ['receiving-page', q.status ?? 'all', q.page, q.limit],
    live: async (b, signal) => {
      const r = await b.listGrnPage({ page: q.page, limit: limitOf(q.limit), status: q.status ?? undefined }, signal);
      return { items: r.items, total: r.pagination.totalItems };
    },
    lookups: true,
    adapt: (r, lookups) => ({ rows: r.items.map((g) => toGrnView(g, lookups)), total: r.total }),
    keepPrevious: true,
  });

/** How many receiving notes have one status (the "Awaiting inspection · N" chip). */
export const useReceivingCount = (status: GrnStatusFilter) =>
  useSourced<number, number>({
    route: 'GET /purchase/receiving',
    key: ['receiving-count', status],
    live: async (b, signal) => (await b.listGrnPage({ page: 1, limit: 1, status }, signal)).pagination.totalItems,
    adapt: (n) => n,
  });

/** GET /payables/payments: one page of payment vouchers, newest first, with each supplier's address for the voucher. */
export function usePaymentPage(q: { page: number; limit: number; search?: string }) {
  const qc = useQueryClient();
  const company = useSession((s) => s.activeCompany);
  return useSourced<PageOf<PaymentList[number]>, { items: ApiPayment[]; total: number; suppliers: ApiSupplier[] }>({
    route: 'GET /payables/payments',
    key: ['supplier-payments-page', searchOf(q.search) ?? '', q.page, q.limit],
    live: async (b, signal) => {
      // The supplier list the desk already holds (the same cache as useSuppliers), read again only when stale
      const [r, suppliers] = await Promise.all([
        b.listPaymentPage({ page: q.page, limit: limitOf(q.limit), search: searchOf(q.search) }, signal),
        qc.fetchQuery({ queryKey: [LIVE, company, 'suppliers'], queryFn: ({ signal: s }) => b.listSuppliers(s), staleTime: 60_000 }).catch(() => [] as ApiSupplier[]),
      ]);
      return { items: r.items, total: r.pagination.totalItems, suppliers };
    },
    lookups: true,
    adapt: ({ items, total, suppliers }, lookups) => {
      const withSuppliers = { ...lookups, suppliers: new Map(suppliers.map((s) => [s.id, s] as const)) };
      return { rows: items.map((p) => toPaymentView(p, withSuppliers)), total };
    },
    keepPrevious: true,
  });
}

// ---------------------------------------------------------------- the godown

/** GET /inventory/transfers: one page of transfers with one status (the history under the ones on the road). */
export const useTransferPage = (q: { page: number; limit: number; status: 'IN_TRANSIT' | 'RECEIVED' }) =>
  useSourced<PageOf<TransferList[number]>, { items: ApiTransferListItem[]; total: number }>({
    route: 'GET /inventory/transfers',
    key: ['transfers-page', q.status, q.page, q.limit],
    live: async (b, signal) => {
      const r = await b.listTransfers({ page: q.page, limit: limitOf(q.limit), status: q.status }, signal);
      return { items: r.items, total: r.pagination.totalItems ?? r.items.length };
    },
    lookups: true,
    adapt: (r, lookups) => ({ rows: r.items.map((t) => toTransferView(t, lookups)), total: r.total }),
    keepPrevious: true,
  });

/** How many transfers have this status, for the godown's tab badge: useTransferPage's one-row read, the number alone. */
export const useTransferCount = (status: 'IN_TRANSIT' | 'RECEIVED') =>
  useSourced<number, { items: ApiTransferListItem[]; total: number }>({
    route: 'GET /inventory/transfers',
    key: ['transfers-page', status, 1, 1],
    live: async (b, signal) => {
      const r = await b.listTransfers({ page: 1, limit: limitOf(1), status }, signal);
      return { items: r.items, total: r.pagination.totalItems ?? r.items.length };
    },
    adapt: (r) => r.total,
  });

/** GET /inventory/returns: one page of returns with one status (the inspected history under the waiting ones). */
export const useReturnPage = (q: { page: number; limit: number; status: 'AWAITING_INSPECTION' | 'INSPECTED' }) =>
  useSourced<PageOf<ReturnList[number]>, { items: ApiReturnInspection[]; total: number }>({
    route: 'GET /inventory/returns',
    key: ['returns-page', q.status, q.page, q.limit],
    live: async (b, signal) => {
      const r = await b.listReturns({ page: q.page, limit: limitOf(q.limit), status: q.status }, signal);
      return { items: r.items, total: r.pagination.totalItems };
    },
    adapt: (r) => ({ rows: r.items.map(toReturnView), total: r.total }),
    keepPrevious: true,
  });

// ---------------------------------------------------------------- the MD's reports and the activity log

/** GET /reports/:reportId, one numbered page; totals, cards and notes cover every row. Keeps the last page while one loads. */
export const useReportPage = (query: ReportRequest, page: number, limit: number) =>
  useSourced<ReportView, ApiReport>({
    route: 'GET /reports/:reportId',
    key: ['report-page', query, page, limit],
    live: (b, signal) =>
      b.getReportPage(
        { reportId: query.report, from: query.from, to: query.to, collectionOwnerId: query.owner || undefined, marginBy: query.report === 'MARGIN' ? query.marginBy : undefined },
        page,
        limit,
        signal,
      ),
    adapt: toReportView,
    enabled: !!query.report,
    keepPrevious: true,
    noRetry: true,
  });

/** GET /activity (audit:trail_view), one numbered page, newest first; the book's counts ride with every page. */
export const useActivityPage = (query: ActivityQuery, page: number, limit: number) =>
  useSourced<ActivityView, ApiActivity>({
    route: 'GET /activity',
    key: ['activity-page', query, page, limit],
    live: (b, signal) => b.getActivityPage({ q: query.q, userId: query.userId, area: query.area, from: query.from, to: query.to }, page, limit, signal),
    adapt: toActivityView,
    keepPrevious: true,
    noRetry: true,
  });

// ---------------------------------------------------------------- counts for the menu badges
// One row asked for and its `totalItems` read: an exact count however long the list, where a whole-list read would stop
// at its page cap (and download every row for a number).

/** Orders with one status (flagged, credit holds, price holds). */
export const useOrderCount = (status: OrderStatus) =>
  useSourced<number, number>({
    route: 'GET /orders',
    key: ['orders-count', status],
    live: async (b, signal) => (await b.listOrders({ page: 1, limit: 1, status }, signal)).pagination.totalItems ?? 0,
    adapt: (n) => n,
  });

/** Supplier bills with one status (AWAITING_ACCEPTANCE: a difference waiting for the supervisor). */
export const useSupplierBillCount = (status: 'AWAITING_ACCEPTANCE') =>
  useSourced<number, number>({
    route: 'GET /payables/bills',
    key: ['supplier-bills-count', status],
    live: async (b, signal) => (await b.listBillPage({ page: 1, limit: 1, status }, signal)).pagination.totalItems,
    adapt: (n) => n,
  });

/** Stock documents with one status (AWAITING_APPROVAL: the supervisor's queue). */
export const useStockDocCount = (status: 'AWAITING_APPROVAL') =>
  useSourced<number, number>({
    route: 'GET /stock-docs',
    key: ['stock-docs-count', status],
    live: async (b, signal) => (await b.listStockDocs({ page: 1, limit: 1, status }, signal)).pagination.totalItems ?? 0,
    adapt: (n) => n,
  });
