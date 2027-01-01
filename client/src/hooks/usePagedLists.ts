// One page of each register, read from the server (Stage 8). Each hook sends a cursor (none on page 1) and `limit` (at
// most 100) with the filters the service has, and answers { rows, total, nextCursor }; the last page stays on screen while
// the next loads (no jump). The whole-list hooks in ./useApi.ts stay for the badges, pickers and queues
// that need every row.
// Page 1 counts (at most 1,000 rows, `capped`); a page by cursor does not.
import { useEffect, useState } from 'react';
import type { ApiActivity, ApiReport } from '../api/analytics';
import { toActivityView, toReportView, type ActivityView, type ReportView } from '../api/analyticsViews';
import { summaryToOrderView, toCreditNoteView, toCustomerLedger, toOfficeCashRow, toReceiptView, toReceivableRow, type ReceivableRowView } from '../api/billingViews';
import type { ApiReturnPage, ApiTransferListItem, ApiTransferPage } from '../api/inventory';
import { toReturnView, toTransferView } from '../api/inventoryViews';
import type { listOrders, ListOrdersParams } from '../api/orders';
import type { ApiGrnPage, ApiPaymentPage, ApiPoPage, GrnSort, PaymentSort, PoSort } from '../api/procurement';
import { toGrnView, toPaymentView, toPoRowView } from '../api/procurementViews';
import type { PoRowView } from '../domain/purchase';
import { cursorPageOf, type CursorPageOf, type ServerListQuery } from './useServerList';
import type { ApiBookRow, ApiLedger, ApiReceiptListItem, CreditNoteFlag, CreditNotePageQuery, listCreditNotePage } from '../api/receivables';
import type { CreditNoteList, GrnList, OrderList, PaymentList, ReceiptList, ReturnList, TransferList } from '../domain/answers';
import type { AgeBucket, CustomerLedger } from '../domain/collections';
import type { CustomerView } from '../domain/views';
import type { OfficeCashRow } from '../domain/officeCash';
import type { ActivityQuery } from '../domain/schemas';
import type { OrderStatus, PoStatus } from '../types';
import { useSourced, type ReportRequest } from './useApi';
import type { TallyStanding } from '../components/tallyFilter';
import { totalOf, type CursorQuery } from '../api/paging';

export interface PageOf<T> {
  rows: T[];
  /** Every row matching the filters, across the pages. */
  total: number;
  /** The total stands for that many or more: show "1,000+". */
  capped?: boolean;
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

/** The order list's own filters (GET /orders), as the register or a queue sends them; empty ones are left out. */
export interface OrderFilters {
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
  /** Placed (created) on or after / on or before: the service's `from` / `to`. */
  placedFrom?: string;
  placedTo?: string;
  deliveredTo?: string;
  late?: boolean;
  /** 0.2.0 step 2a-1 (B4), the dashboard's drill-downs: the customer's type as the order keeps it, the credit status, one issue the godown flagged, who raised the order. */
  customerType?: ListOrdersParams['customerType'];
  creditStatus?: ListOrdersParams['creditStatus'];
  issue?: ListOrdersParams['issue'];
  billingAgentId?: string;
  tally?: TallyStanding;
  enabled?: boolean;
}

/** The register's header sorts (order-sales ORDER_SORT_COLUMNS): the order number goes with the search alone (order-list-plan.ts). */
export type OrderSort = 'createdAt' | 'orderNo';

/** The service's own filters of a page of orders, empty ones left out. */
const orderFilterParams = (q: OrderFilters): ListOrdersParams => ({
  status: q.status,
  search: searchOf(q.search),
  invoiceFrom: q.invoiceFrom || undefined,
  invoiceTo: q.invoiceTo || undefined,
  from: q.placedFrom || undefined,
  to: q.placedTo || undefined,
  checkedBy: q.checkedBy || undefined,
  driverId: q.driverId || undefined,
  deliveredFrom: q.deliveredFrom || undefined,
  deliveredTo: q.deliveredTo || undefined,
  late: q.late,
  customerType: q.customerType || undefined,
  creditStatus: q.creditStatus || undefined,
  issue: q.issue || undefined,
  billingAgentId: q.billingAgentId || undefined,
  tally: q.tally || undefined,
});

/**
 * Late or on time without placed or delivery days is read in delivery order (order-sales order-list-plan.ts, 0.2.0 step 5-15: it no
 * longer needs the delivery days), which goes with the status, the driver and the search alone: with any of these filters too it is
 * 400 SORT_NOT_SUPPORTED. True when the screen must ask for days (or one filter fewer) instead of sending it.
 */
export const lateNeedsDates = (q: OrderFilters): boolean =>
  q.late !== undefined && !(q.placedFrom || q.placedTo || q.deliveredFrom || q.deliveredTo) && !!(q.checkedBy || q.customerType || q.creditStatus || q.issue || q.billingAgentId || q.tally || q.invoiceFrom || q.invoiceTo);

/** A delivered-days drill-down reads the latest deliveries first (the index of those days); else the order of creation. */
const orderTimeSort = (q: OrderFilters): 'createdAt' | 'deliveredAt' => (q.deliveredFrom || q.deliveredTo ? 'deliveredAt' : 'createdAt');

/**
 * What one page of the order register sends (0.2.0 step 2a-2): page 1 neither a page nor a cursor (the service counts it), a later
 * page its cursor only; the sort asked for (the order number, which the screen offers with the search alone, or the time).
 */
export const orderListParams = (q: ServerListQuery<OrderSort> & OrderFilters): ListOrdersParams => ({
  ...(q.cursor && { cursor: q.cursor }),
  limit: limitOf(q.limit),
  ...orderFilterParams(q),
  sortBy: q.sortBy === 'orderNo' ? 'orderNo' : orderTimeSort(q),
  sortOrder: q.sortOrder,
});

type OrderAnswer = Awaited<ReturnType<typeof listOrders>>;

const orderFiltersKey = (q: OrderFilters) => [
  q.status ?? 'all',
  searchOf(q.search) ?? '',
  q.invoiceFrom ?? '',
  q.invoiceTo ?? '',
  q.checkedBy ?? '',
  q.driverId ?? '',
  q.deliveredFrom ?? '',
  q.deliveredTo ?? '',
  q.late ?? '',
  q.placedFrom ?? '',
  q.placedTo ?? '',
  q.customerType ?? '',
  q.creditStatus ?? '',
  q.issue ?? '',
  q.billingAgentId ?? '',
  q.tally ?? '',
];

/**
 * GET /orders (order:read): one page of the register by cursor, in the sort asked for, with every drill-down filtered by the
 * service (0.2.0 step 2a-2: customer type, credit, issue and billing agent too; no window of rows filtered here). Rows carry no
 * lines (`itemCount` says how many); the customer's area comes by id (lookups).
 */
export const useOrderPage = (q: ServerListQuery<OrderSort> & OrderFilters) =>
  useSourced<CursorPageOf<OrderList[number]>, OrderAnswer>({
    route: 'GET /orders',
    key: ['orders-page', ...orderFiltersKey(q), q.sortBy, q.sortOrder, q.cursor ?? '', q.limit],
    live: (b, signal) => b.listOrders(orderListParams(q), signal),
    lookups: true,
    adapt: (r, lookups) => cursorPageOf(r, (o) => summaryToOrderView(o, lookups)),
    enabled: q.enabled ?? true,
    keepPrevious: true,
    noRetry: true,
  });

export type ReceiptContext = 'COUNTER' | 'DELIVERY' | 'COLLECTION';

/** The receipts register's filters: `from`/`to` on the receipt day, `context` counter / delivery / collection. */
export interface ReceiptFilters {
  context?: ReceiptContext | null;
  tally?: TallyStanding;
  from?: string | null;
  to?: string | null;
}

/**
 * What one page of receipts sends (0.2.0 step 2a-2): page 1 neither a page nor a cursor, a later page its cursor only; by the time
 * received, newest or oldest first (receiptNo, which the service sorts the whole list by, follows the time anyway).
 */
export const receiptPageParams = (q: ServerListQuery<'createdAt'> & ReceiptFilters) => ({
  ...(q.cursor && { cursor: q.cursor }),
  limit: limitOf(q.limit),
  context: q.context ?? undefined,
  tally: q.tally || undefined,
  from: q.from || undefined,
  to: q.to || undefined,
  sortBy: q.sortBy,
  sortOrder: q.sortOrder,
});

/** GET /receivables/receipts: one page by cursor, in the order asked for, with the filters. */
export const useReceiptPage = (q: ServerListQuery<'createdAt'> & ReceiptFilters) =>
  useSourced<CursorPageOf<ReceiptList[number]>, { items: ApiReceiptListItem[]; pagination: { totalItems: number | null; totalCapped?: boolean }; nextCursor: string | null }>({
    route: 'GET /receivables/receipts',
    key: ['receipts-page', q.context ?? 'all', q.tally ?? '', q.from ?? '', q.to ?? '', q.sortOrder, q.cursor ?? '', q.limit],
    live: (b, signal) => b.listReceipts(receiptPageParams(q), signal),
    lookups: true,
    adapt: (r, lookups) => cursorPageOf(r, (x) => toReceiptView(x, lookups)),
    keepPrevious: true,
  });

export type CreditNoteStatusFilter = 'AWAITING_APPROVAL' | 'ISSUED' | 'REJECTED' | 'REVERSED';

/** A credit-note page's totals over every note the filters match; null on a page read by cursor. */
export type CreditNoteSummary = { count: number; total: number } | null;

/** The credit notes register's header sorts (receivables CREDIT_NOTE_SORT_COLUMNS). */
export type CreditNoteSort = 'createdAt' | 'issuedAt' | 'total';

/** One status, or (the 19 Nov 2026 update) one return flag (A1: OPEN is goods credited, not received, not acknowledged), and issue days. */
export interface CreditNoteFilters {
  status?: CreditNoteStatusFilter | null;
  flag?: CreditNoteFlag;
  tally?: TallyStanding;
  issuedFrom?: string;
  issuedTo?: string;
  enabled?: boolean;
}

/**
 * What one page of credit notes sends (0.2.0 step 2a-2): page 1 neither a page nor a cursor, a later page its cursor only. Inside
 * issue days the service lists by issue date (createdAt is refused there); issuedAt and total go with no status, flag or tally, so a filter
 * set falls back to the time made (the screen offers those sorts only on the whole list).
 */
export const creditNoteListParams = (q: ServerListQuery<CreditNoteSort> & CreditNoteFilters): CreditNotePageQuery => {
  const issued = !!(q.issuedFrom || q.issuedTo);
  const sortBy: CreditNoteSort = issued ? 'issuedAt' : q.status || q.flag || q.tally ? 'createdAt' : q.sortBy;
  return { cursor: q.cursor, limit: limitOf(q.limit), status: q.status ?? undefined, flag: q.flag, tally: q.tally || undefined, issuedFrom: q.issuedFrom || undefined, issuedTo: q.issuedTo || undefined, sortBy, sortOrder: q.sortOrder };
};

/** listCreditNotePage's answer. */
type CreditNoteAnswer = Awaited<ReturnType<typeof listCreditNotePage>>;

/**
 * GET /receivables/credit-notes (customer:credit_note_view): one page of the register by cursor, in the sort asked for, with the
 * server's `summary` on page 1 (B14). Rows carry lineCount and allocationCount, not the lines (A8): one note is read by id.
 */
export const useCreditNotePage = (q: ServerListQuery<CreditNoteSort> & CreditNoteFilters) =>
  useSourced<CursorPageOf<CreditNoteList[number]> & { summary: CreditNoteSummary }, CreditNoteAnswer>({
    route: 'GET /receivables/credit-notes',
    key: ['credit-notes-page', q.status ?? 'all', q.flag ?? '', q.tally ?? '', q.issuedFrom ?? '', q.issuedTo ?? '', q.sortBy, q.sortOrder, q.cursor ?? '', q.limit],
    live: (b, signal) => b.listCreditNotePage(creditNoteListParams(q), signal),
    lookups: true,
    adapt: (r, lookups) => ({ ...cursorPageOf(r, (n) => toCreditNoteView(n, lookups)), summary: r.summary ?? null }),
    enabled: q.enabled ?? true,
    keepPrevious: true,
  });

/**
 * How many credit notes match, for a menu badge: the same one-row read as useCreditNotePage({ limit: 1 }) (one
 * cached answer), with the number alone, so the badge loads no directory.
 */
export const useCreditNoteCount = (q: { status?: CreditNoteStatusFilter | null; flag?: CreditNoteFlag }) =>
  useSourced<{ total: number; capped: boolean }, CreditNoteAnswer>({
    route: 'GET /receivables/credit-notes',
    key: ['credit-notes-page', q.status ?? 'all', q.flag ?? '', 1, 1],
    live: (b, signal) => b.listCreditNotePage({ limit: limitOf(1), status: q.status ?? undefined, flag: q.flag }, signal),
    adapt: (r) => totalOf(r.pagination),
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
 * newest 2,000 are the ones shown. Open bills,
 * ageing and credits come whole.
 */
export const useCustomerLedgerPeriod = (id: string | undefined, period: LedgerPeriod) =>
  useSourced<CustomerLedger & { openingBalance: number; complete: boolean }, { ledger: ApiLedger; customer: CustomerView; complete: boolean }>({
    route: 'GET /customers/:id/ledger',
    key: ['ledger', id, 'period', period.from, period.to, 'newest-first'],
    live: async (b, signal) => {
      const r = await b.readLedgerPeriod(id!, { from: period.from || undefined, to: period.to || undefined }, LEDGER_PERIOD_PAGES, signal);
      return { ledger: r.ledger, customer: b.liveCustomerView(r.ledger.customer), complete: r.complete };
    },
    adapt: ({ ledger, customer, complete }) => ({ ...toCustomerLedger(ledger, customer), complete }),
    enabled: !!id && !!period.from && !!period.to,
    keepPrevious: true,
  });

/**
 * GET /receivables/receipts/:id (customer:ledger_view or receivables:collect, the 19 Nov 2026 update): one receipt of a customer's
 * ledger, read by id, for the receipt dialog (B8); null when the book has none (404 RECEIPT_NOT_FOUND).
 */
export const useCustomerReceipt = (q: { customerId: string | undefined; receiptId: string | null; day: string | null }) =>
  useSourced<ReceiptList[number] | null, ApiReceiptListItem | null>({
    route: 'GET /receivables/receipts/:id',
    key: ['receipt', q.receiptId, q.customerId, q.day],
    live: (b, signal) => b.findReceipt(q.receiptId!, signal),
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

// summary and filtered come with page 1 only (Q3, 0.2.0 step 2a-2): a later page keeps page 1's (api/paging.ts), else null
type ReceivablesPageView = CursorPageOf<ReceivableRowView> & { summary: ReceivablesSummaryView | null; filtered: ReceivablesFilteredView | null };

/**
 * GET /receivables (customer:read): one page of customers and dues, largest outstanding first, searched (name or code) and
 * filtered by collection owner and (the 19 Nov 2026 update, B6) age buckets and overdue on the server, with the book's summary and
 * the filtered one. Rows are in the directory's shape. Release 0.1.0 (M3): `includeInactive` lists the
 * deactivated customers that owe nothing too (one that owes money is always listed, its row `active: false`).
 */
export const useReceivablesPage = (q: CursorQuery & { search?: string; ownerId?: string; bucket?: AgeBucket[]; overdue?: boolean; includeInactive?: boolean }) =>
  useSourced<ReceivablesPageView, ReceivablesPageView>({
    route: 'GET /receivables',
    key: ['receivables', 'page', searchOf(q.search) ?? '', q.ownerId ?? '', q.bucket?.join(',') ?? '', q.overdue ?? '', q.includeInactive ? 'with-inactive' : '', q.cursor ?? '', q.limit],
    live: async (b, signal) => {
      const r = await b.listReceivablesPage(
        { cursor: q.cursor, limit: q.limit, search: searchOf(q.search), ownerId: q.ownerId, bucket: q.bucket, overdue: q.overdue, includeInactive: q.includeInactive },
        signal,
      );
      return {
        ...cursorPageOf(r, (x) => toReceivableRow(x, b.liveCustomerView(x.customer))),
        summary: r.summary ? { ...r.summary, buckets: r.summary.buckets.map((x) => ({ ...x, key: x.key as AgeBucket })) } : null,
        filtered: r.filtered ? { ...r.filtered, buckets: r.filtered.buckets.map((x) => ({ ...x, key: x.key as AgeBucket })) } : null,
      };
    },
    adapt: (r) => r,
    keepPrevious: true,
    noRetry: true,
  });

/** GET /office-cash/entries: one page of the office cash book, newest first, all of it or the lines posted between two business days. */
export const useOfficeCashBook = (q: CursorQuery & { from: string; to: string }, enabled = true) =>
  useSourced<CursorPageOf<OfficeCashRow>, { items: ApiBookRow[]; nextCursor: string | null }>({
    route: 'GET /office-cash/entries',
    key: ['office-cash-entries', q.from, q.to, q.cursor ?? '', q.limit],
    live: (b, signal) => b.listOfficeCashEntries({ limit: limitOf(q.limit), cursor: q.cursor, from: q.from, to: q.to }, signal),
    adapt: (r) => cursorPageOf(r, toOfficeCashRow),
    enabled,
    keepPrevious: true,
  });

// ---------------------------------------------------------------- purchase

/** A purchase order list's date ranges: raised (`from`, `to`) and expected delivery (`expectedFrom`, `expectedTo`). */
export interface PoDates {
  from?: string;
  to?: string;
  expectedFrom?: string;
  expectedTo?: string;
}
const poDatesKey = (d: PoDates) => `${d.from ?? ''}~${d.to ?? ''}|${d.expectedFrom ?? ''}~${d.expectedTo ?? ''}`;

/**
 * GET /purchase/orders (purchase:po_read): one page by cursor (0.2.0 step 2a-2: page 1 sends no cursor and is counted, a later
 * page its cursor only), in the sort asked for; `statuses` (null: all), `search` on PO number and supplier. Rows carry
 * `lineCount` and `grnCount` (A7), never their lines: GET /purchase/orders/:id has them.
 */
export const usePurchaseOrderPage = (q: ServerListQuery<PoSort> & { statuses: readonly PoStatus[] | null; search?: string } & PoDates) =>
  useSourced<CursorPageOf<PoRowView>, ApiPoPage>({
    route: 'GET /purchase/orders',
    key: ['purchase-orders-page', q.statuses?.join(',') ?? 'all', searchOf(q.search) ?? '', poDatesKey(q), q.sortBy, q.sortOrder, q.cursor ?? '', q.limit],
    live: (b, signal) =>
      b.listPoPage({ cursor: q.cursor, limit: limitOf(q.limit), sortBy: q.sortBy, sortOrder: q.sortOrder, status: q.statuses?.join(','), search: searchOf(q.search), from: q.from, to: q.to, expectedFrom: q.expectedFrom, expectedTo: q.expectedTo }, signal),
    lookups: true,
    adapt: (r, lookups) => cursorPageOf(r, (p) => toPoRowView(p, lookups)),
    keepPrevious: true,
  });

/**
 * An open-PO picker (receiving's "Goods arrived against…"): the first 50 sent or partly received purchase orders matching `text`
 * (PO number, supplier name or code), soonest expected first, and how many match. Lines come with the one picked (usePurchaseOrder).
 */
export const useOpenPoSearch = (text: string, enabled = true) =>
  useSourced<CursorPageOf<PoRowView>, ApiPoPage>({
    route: 'GET /purchase/orders',
    key: ['purchase-orders-page', 'open-picker', searchOf(text) ?? ''],
    live: (b, signal) => b.listPoPage({ limit: 50, sortBy: 'expectedDate', sortOrder: 'asc', status: OPEN_FOR_RECEIVING.join(','), search: searchOf(text) }, signal),
    lookups: true,
    adapt: (r, lookups) => cursorPageOf(r, (p) => toPoRowView(p, lookups)),
    enabled,
    keepPrevious: true,
  });

/** What goods can still arrive against. */
export const OPEN_FOR_RECEIVING = ['SENT', 'PARTLY_RECEIVED'] as const satisfies readonly PoStatus[];

/**
 * One godown's expected deliveries: sent or partly received POs expected on or before `today`, soonest first, a page by cursor (the
 * server filters and orders). A card's pending lines are read when it is opened.
 */
export const useExpectedDeliveries = (q: CursorQuery & { today: string; godownId: string | null }) =>
  useSourced<CursorPageOf<PoRowView>, ApiPoPage>({
    route: 'GET /purchase/orders',
    key: ['purchase-orders-page', 'expected', q.today, q.godownId ?? '', q.cursor ?? '', q.limit],
    live: (b, signal) => b.listPoPage({ cursor: q.cursor, limit: q.limit, sortBy: 'expectedDate', sortOrder: 'asc', status: OPEN_FOR_RECEIVING.join(','), expectedTo: q.today, godownId: q.godownId! }, signal),
    lookups: true,
    adapt: (r, lookups) => cursorPageOf(r, (p) => toPoRowView(p, lookups)),
    enabled: !!q.godownId,
    keepPrevious: true,
  });

/** How many purchase orders a filter holds (one row asked for, its `totalItems` read): the counts on the filter chips. */
export const usePurchaseOrderCount = (statuses: readonly PoStatus[] | null, search?: string, dates: PoDates = {}) =>
  useSourced<number, number>({
    route: 'GET /purchase/orders',
    key: ['purchase-orders-count', statuses?.join(',') ?? 'all', searchOf(search) ?? '', poDatesKey(dates)],
    live: async (b, signal) => (await b.listPoPage({ ...dates, limit: 1, status: statuses?.join(','), search: searchOf(search) }, signal)).pagination.totalItems ?? 0,
    adapt: (n) => n,
    keepPrevious: true,
  });

export type GrnStatusFilter = 'AWAITING_INSPECTION' | 'INSPECTED';

/** GET /purchase/receiving: one page of receiving notes by cursor, in the sort asked for; `status` narrows (to createdAt). */
export const useReceivingPage = (q: ServerListQuery<GrnSort> & { status?: GrnStatusFilter | null; from?: string; to?: string }) =>
  useSourced<CursorPageOf<GrnList[number]>, ApiGrnPage>({
    route: 'GET /purchase/receiving',
    key: ['receiving-page', q.status ?? 'all', q.from ?? '', q.to ?? '', q.sortBy, q.sortOrder, q.cursor ?? '', q.limit],
    live: (b, signal) => b.listGrnPage({ cursor: q.cursor, limit: limitOf(q.limit), sortBy: q.sortBy, sortOrder: q.sortOrder, status: q.status ?? undefined, from: q.from, to: q.to }, signal),
    lookups: true,
    adapt: (r, lookups) => cursorPageOf(r, (g) => toGrnView(g, lookups)),
    keepPrevious: true,
  });

/** How many receiving notes have one status (the "Awaiting inspection · N" chip). */
export const useReceivingCount = (status: GrnStatusFilter, from = '', to = '') =>
  useSourced<number, number>({
    route: 'GET /purchase/receiving',
    key: ['receiving-count', status, from, to],
    live: async (b, signal) => (await b.listGrnPage({ limit: 1, status, from, to }, signal)).pagination.totalItems ?? 0,
    adapt: (n) => n,
  });

/**
 * GET /purchase/receiving/inspection-queue: one page of the notes waiting for inspection by cursor, oldest arrival first
 * (createdAt, the one sort the route serves with `assignedTo`; the order is always sent, as a sent sort defaults to newest).
 * `assignedTo` narrows to one person's notes on the server (the godown's "yours").
 */
export const useInspectionQueuePage = (q: ServerListQuery<'createdAt'> & { assignedTo?: string; enabled?: boolean }) =>
  useSourced<CursorPageOf<GrnList[number]>, ApiGrnPage>({
    route: 'GET /purchase/receiving/inspection-queue',
    key: ['inspection-queue', q.assignedTo ?? 'all', q.sortOrder, q.cursor ?? '', q.limit],
    live: (b, signal) => b.listInspectionQueuePage({ cursor: q.cursor, limit: limitOf(q.limit), sortBy: 'createdAt', sortOrder: q.sortOrder, assignedTo: q.assignedTo }, signal),
    lookups: true,
    adapt: (r, lookups) => cursorPageOf(r, (g) => toGrnView(g, lookups)),
    enabled: q.enabled ?? true,
    keepPrevious: true,
  });

/** GET /payables/payments: one page of payment vouchers by cursor, in the sort asked for. A voucher's supplier address is read when it is downloaded. */
export const usePaymentPage = (q: ServerListQuery<PaymentSort> & { search?: string; tally?: TallyStanding; from?: string; to?: string }) =>
  useSourced<CursorPageOf<PaymentList[number]>, ApiPaymentPage>({
    route: 'GET /payables/payments',
    key: ['supplier-payments-page', searchOf(q.search) ?? '', q.tally ?? '', q.from ?? '', q.to ?? '', q.sortBy, q.sortOrder, q.cursor ?? '', q.limit],
    live: (b, signal) => b.listPaymentPage({ cursor: q.cursor, limit: limitOf(q.limit), sortBy: q.sortBy, sortOrder: q.sortOrder, search: searchOf(q.search), tally: q.tally, from: q.from, to: q.to }, signal),
    lookups: true,
    adapt: (r, lookups) => cursorPageOf(r, (p) => toPaymentView(p, lookups)),
    keepPrevious: true,
  });

// ---------------------------------------------------------------- the godown

/** GET /inventory/transfers: one page of transfers with one status by cursor (createdAt, the one sort; the order asked for). */
export const useTransferPage = (q: ServerListQuery<'createdAt'> & { status: 'IN_TRANSIT' | 'RECEIVED'; way?: 'IN' | 'OUT'; tally?: TallyStanding; from?: string; to?: string }) =>
  useSourced<CursorPageOf<TransferList[number]>, ApiTransferPage>({
    route: 'GET /inventory/transfers',
    key: ['transfers-page', q.status, q.way ?? '', q.tally ?? '', q.from ?? '', q.to ?? '', q.sortOrder, q.cursor ?? '', q.limit],
    live: (b, signal) => b.listTransfers({ cursor: q.cursor || undefined, limit: limitOf(q.limit), sortBy: 'createdAt', sortOrder: q.sortOrder, status: q.status, way: q.way, tally: q.tally || undefined, from: q.from || undefined, to: q.to || undefined }, signal),
    lookups: true,
    adapt: (r, lookups) => cursorPageOf(r, (t) => toTransferView(t, lookups)),
    keepPrevious: true,
  });

/** How many transfers are on the road to the open godown, or out of it (the page's choice, the tab badge): a one-row read, the number alone. */
export const useTransferCount = (way: 'IN' | 'OUT') =>
  useSourced<number, { items: ApiTransferListItem[]; total: number; capped?: boolean }>({
    route: 'GET /inventory/transfers',
    key: ['transfers-page', 'count', way],
    live: async (b, signal) => {
      const r = await b.listTransfers({ limit: 1, status: 'IN_TRANSIT', way }, signal);
      return { items: r.items, ...totalOf(r.pagination) };
    },
    adapt: (r) => r.total,
  });

/**
 * GET /inventory/returns: one page of returns with one status by cursor (the inspected history under the waiting ones). The route
 * takes no sortBy (its order is createdAt within the status), only `sortOrder`.
 */
export const useReturnPage = (q: ServerListQuery<'createdAt'> & { status: 'AWAITING_INSPECTION' | 'INSPECTED'; from?: string; to?: string }) =>
  useSourced<CursorPageOf<ReturnList[number]>, ApiReturnPage>({
    route: 'GET /inventory/returns',
    key: ['returns-page', q.status, q.from ?? '', q.to ?? '', q.sortOrder, q.cursor ?? '', q.limit],
    live: (b, signal) => b.listReturns({ cursor: q.cursor || undefined, limit: limitOf(q.limit), sortOrder: q.sortOrder, status: q.status, from: q.from || undefined, to: q.to || undefined }, signal),
    adapt: (r) => cursorPageOf(r, toReturnView),
    keepPrevious: true,
  });

/** How many returns have this status, for the godown's tab badge: one row asked for, its total read. */
export const useReturnCount = (status: 'AWAITING_INSPECTION' | 'INSPECTED') =>
  useSourced<number, ApiReturnPage>({
    route: 'GET /inventory/returns',
    key: ['returns-page', status, 'count'],
    live: (b, signal) => b.listReturns({ limit: 1, status }, signal),
    adapt: (r) => totalOf(r.pagination).total,
  });

// ---------------------------------------------------------------- the MD's reports and the activity log

/**
 * A list's page-1 figures (a report's totals and cards, the activity log's counts), kept for the pages read by cursor: the service
 * sends them on page 1 alone. `first` is page 1's own answer (undefined on a cursor page and while another list's answer stands in);
 * `listKey` changes when the list starts again, and what was kept for another list is never shown.
 */
export function useFirstPageOf<T>(first: T | undefined, listKey: string): T | undefined {
  const [kept, setKept] = useState<{ key: string; value: T } | null>(null);
  if (first !== undefined && (kept?.key !== listKey || kept.value !== first)) setKept({ key: listKey, value: first });
  return first ?? (kept?.key === listKey ? kept.value : undefined);
}

/** A report's sort: a column key of its catalogue `sortBy`, or '' for the report's own order (no sortBy sent). */
export type ReportSort = string;

/**
 * GET /reports/:reportId, one page by cursor (0.2.0 step 2a-2): page 1 neither a page nor a cursor, a later page its cursor only, in
 * the column order asked for ('' = the report's own). Page 1's totals, cards and notes cover every row (useFirstPageOf keeps them).
 */
export const useReportPage = (query: ReportRequest, q: ServerListQuery<ReportSort>) =>
  useSourced<ReportView, ApiReport>({
    route: 'GET /reports/:reportId',
    key: ['report-page', query, q.sortBy, q.sortBy ? q.sortOrder : '', q.cursor ?? '', q.limit],
    live: (b, signal) =>
      b.getReportPage(
        { reportId: query.report, from: query.from, to: query.to, collectionOwnerId: query.owner || undefined, marginBy: query.report === 'MARGIN' ? query.marginBy : undefined },
        { cursor: q.cursor, limit: q.limit, sortBy: q.sortBy || undefined, sortOrder: q.sortBy ? q.sortOrder : undefined },
        signal,
      ),
    adapt: toReportView,
    enabled: !!query.report,
    keepPrevious: true,
    noRetry: true,
  });

/**
 * GET /activity (audit:trail_view), one page by cursor (0.2.0 step 2a-2), by the time, newest first unless asked: page 1 neither a
 * page nor a cursor (it counts and carries the book's counts), a later page its cursor only.
 */
export const useActivityPage = (query: ActivityQuery, q: ServerListQuery<'at'>) =>
  useSourced<ActivityView, ApiActivity>({
    route: 'GET /activity',
    key: ['activity-page', query, q.sortOrder, q.cursor ?? '', q.limit],
    live: (b, signal) =>
      b.getActivityPage({ q: query.q, userId: query.userId, area: query.area, action: query.action, from: query.from, to: query.to }, { cursor: q.cursor, limit: q.limit, sortOrder: q.sortOrder }, signal),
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
    live: async (b, signal) => (await b.listOrders({ limit: 1, status }, signal)).pagination.totalItems ?? 0,
    adapt: (n) => n,
  });

/** Supplier bills with one status (AWAITING_ACCEPTANCE: a difference waiting for the supervisor). */
export const useSupplierBillCount = (status: 'AWAITING_ACCEPTANCE') =>
  useSourced<number, number>({
    route: 'GET /payables/bills',
    key: ['supplier-bills-count', status],
    live: async (b, signal) => (await b.listBillPage({ limit: 1, status }, signal)).pagination.totalItems ?? 0,
    adapt: (n) => n,
  });

/** Stock documents with one status (AWAITING_APPROVAL: the supervisor's queue). */
export const useStockDocCount = (status: 'AWAITING_APPROVAL') =>
  useSourced<number, number>({
    route: 'GET /stock-docs',
    key: ['stock-docs-count', status],
    live: async (b, signal) => (await b.listStockDocs({ limit: 1, status }, signal)).pagination.totalItems ?? 0,
    adapt: (n) => n,
  });
