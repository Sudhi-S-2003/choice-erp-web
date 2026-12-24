// The MD's figures on analytics-reporting-service: the management dashboard, the report registry and its reports, and the
// activity log. Shapes are the real answers (the staging traces and the service's DTOs). Paths come from ./endpoints.ts.
//
// Where the service differs from 06-MANAGEMENT-AND-MD-DESK.md (the service is the truth):
// - The dashboard is the screen's own model (kpis, trend, typeSplit, ageing, topRisk, flow, godowns, fleet, staff,
//   exceptions, purchase, returns, stockDocs, cash), not revenue/margins/receivables/inventory/cashBank blocks. There is
//   no growth %, DSO, bank balance or fill rate. One book per call: no combined CTL + FS answer.
// - Cost is left out, not zeroed, for a caller without pricing:cost_view or reports:margin_view: the margin tiles, the
//   margin views, godown values, exception values, the PO-waiting value and stock-document values are simply absent.
//   Live margin counts only the lines whose item has a cost.
// - Reports come from a registry of 17 (GET /reports lists the ones the caller may run); each answers one page of up to
//   100 rows, with totals, summary cards and notes over every row. Its CSV streams every row.
// - The activity log filters on from/to (not dateFrom/dateTo), one of 22 areas, a user, an action, an order and words.
//   Page 1 carries the unfiltered total and the per-area counts; later rows follow `nextCursor`.
// - A CSV comes through ./client `download` (the bytes as sent, BOM included, with the book's header): never a plain link.
import { z } from 'zod';
import { download, request } from './client';
import { ENDPOINTS, pathOf } from './endpoints';
import { PageMetaSchema } from './paging';

/** A page of a list read by cursor (0.2.0 step 2a-2): page 1 counts (`totalItems`, capped at 1,000), a page read by cursor does not (null). */
const CursorPaginationSchema = z.union([PageMetaSchema, z.object({ limit: z.number(), totalItems: z.null(), totalCapped: z.boolean().optional() })]);

const n = z.number();
const nn = z.number().nullable();
/** A cost figure: left out of the answer for a caller who may not see cost. */
const cost = z.number().nullish();
const text = z.string().nullish();


// ---------------------------------------------------------------- dashboard

const MarginSchema = z.object({ revenue: n, cost: n, margin: n, pct: nn });
export const MarginRowSchema = z.object({
  key: z.string(),
  label: z.string(),
  revenue: n,
  cost: n,
  margin: n,
  pct: nn,
  belowCost: n,
  /** "No cost" on a line whose item has no cost (left out of the margin). */
  costNote: text,
});
export type ApiMarginRow = z.infer<typeof MarginRowSchema>;
const StageSchema = z.object({ minutes: nn, orders: n });
const StaffUserSchema = z.object({ id: z.string(), name: z.string() });

/**
 * The dashboard's cards (release 0.1.0): the figures that stand or fall together. One whose service does not answer takes only its
 * own figures away (they come as null, never zero); the screen says so in their place.
 */
export const CARD_KEYS = [
  'sales', 'margin', 'collections', 'receivables', 'flow', 'stock', 'lowStock', 'fleet', 'custody', 'staff', 'tripExceptions', 'creditExceptions', 'stockExceptions',
  'cashVariance', 'payables', 'purchaseQueue', 'countsWaiting', 'creditNotes', 'returnsInspection', 'stockDocs', 'officeCash', 'drawer',
] as const;
export type CardKey = (typeof CARD_KEYS)[number];
const CardSchema = z.object({
  /** UNAVAILABLE: a service did not answer; TOO_LARGE: the period holds too much to add up (choose a shorter one). */
  state: z.enum(['OK', 'UNAVAILABLE', 'TOO_LARGE']),
  /** The moment the figures are as at. */
  asOf: z.string(),
  /** Read from the cache, up to 75 seconds old (asOf says when). */
  cached: z.boolean(),
  message: z.string().nullable(),
});
export type ApiCard = z.infer<typeof CardSchema>;

const DashboardSchema = z.object({
  cards: z.record(z.string(), CardSchema),
  today: z.string(),
  from: z.string(),
  to: z.string(),
  period: z.string(),
  kpis: z.object({
    salesToday: n,
    invoicesToday: n,
    salesMtd: n,
    invoicesMtd: n,
    grossMtd: n,
    returnsMtd: n,
    returnsToday: n,
    marginToday: MarginSchema.nullish(),
    marginMtd: MarginSchema.nullish(),
    collectionsToday: n,
    receiptsToday: n,
    collectionsMtd: n,
    receivables: n,
    overdue: n,
    overdueCustomers: n,
  }),
  trend: z.array(z.object({ date: z.string(), total: n, invoices: n, byType: z.record(z.string(), n) })),
  typeSplit: z.array(z.object({ type: z.string(), total: n, invoices: n, margin: MarginSchema.nullish() })),
  marginViews: z.object({ ITEM: z.array(MarginRowSchema), BRAND: z.array(MarginRowSchema), CUSTOMER: z.array(MarginRowSchema) }).nullish(),
  marginViewsCapped: z.record(z.string(), z.boolean()).nullish(),
  discountsGiven: z.object({ total: n, invoices: n }),
  ageing: z.array(z.object({ key: z.string(), label: z.string(), amount: n, bills: n })),
  topRisk: z.array(
    z.object({
      customer: z.object({ id: z.string(), name: z.string(), creditLimit: n, currentOutstanding: n }),
      overdueAmount: n,
      oldestOverdueDays: n,
    }),
  ),
  byOwner: z.array(z.object({ ownerId: text, name: z.string(), customers: n, outstanding: n, overdue: n, buckets: z.array(n) })),
  flow: z.object({
    byStatus: z.record(z.string(), n),
    /** The statuses with more than the 1,000 counted. */
    byStatusCapped: z.array(z.string()),
    stageTimes: z.object({ billedToVerified: StageSchema, verifiedToDispatched: StageSchema, dispatchedToDelivered: StageSchema }),
    onTime: z.object({ delivered: n, onTime: n, late: n, pct: nn }),
  }),
  godowns: z.array(z.object({ godown: z.object({ id: z.string(), name: z.string() }), stockValue: cost, quarantinedValue: cost, nearExpiryValue: cost, nearExpiryBatches: n, /** Batches brought in with no expiry date: never near (28 Dec 2026). */ noExpiryBatches: n.nullish() })),
  lowStock: z.array(z.object({ id: z.string(), sku: z.string(), name: z.string(), uom: z.string(), precision: n, available: n, reorderLevel: n, onOrder: n })),
  /** More items are low than the ones listed. */
  lowStockCapped: z.boolean(),
  /** Whether any item has a reorder level at all (28 Dec 2026): without one, nothing can be low. */
  reorderLevelsSet: z.boolean().nullish(),
  /**
   * 0.1.0 (A8) "Push these": unexpired batches with free stock within the near-expiry window, soonest first, capped, with how
   * many there are in all. `value` and each row's `costRate`/`value` only for pricing:cost_view (dashboard.service.ts
   * pushTheseCard). Optional so a dashboard from before 0.1.0 still reads.
   */
  pushThese: z
    .object({
      nearExpiryDays: n,
      total: n,
      more: n,
      value: cost,
      batches: z.array(
        z.object({
          batchId: z.string(),
          item: z.object({ id: z.string(), sku: z.string(), name: z.string() }),
          godown: z.object({ id: z.string(), name: z.string() }),
          batchNumber: z.string(),
          /** The lot ("B-123 (lot 2)"), or null. */
          lot: z.number().nullable(),
          expiryDate: z.string(),
          daysLeft: n,
          qtyFree: n,
          uom: z.string(),
          precision: n,
          costRate: cost,
          value: cost,
        }),
      ),
    })
    .nullish(),
  fleet: z.object({
    /** Every vehicle, not only this book's. */
    vehicles: n,
    tripsOnRoad: n,
    tripsStaged: n,
    tripsLoading: n,
    tripsClosedToday: n,
    kmToday: n,
    cashWithDrivers: n,
    cashWithCollectors: n,
    custody: z.array(
      z.object({
        userId: z.string(),
        name: z.string(),
        kind: z.string(),
        amount: n,
        trips: z.array(z.object({ tripId: z.string(), tripNumber: z.string(), status: z.string(), amount: n })),
      }),
    ),
  }),
  staff: z.object({
    billing: z.array(z.object({ user: StaffUserSchema, orders: n, invoices: n, value: n })),
    checkers: z.array(z.object({ user: StaffUserSchema, picks: n, flagged: n, ratePct: nn })),
    drivers: z.array(z.object({ user: StaffUserSchema, deliveries: n, onTimePct: nn, trips: n, km: n })),
    capped: z.boolean(),
  }),
  exceptions: z.object({
    tripOverrides: z.object({ count: n, added: n, removed: n, moved: n }),
    locationMismatches: z.object({ count: n, latest: z.array(z.string()) }),
    creditOverrides: z.object({ count: n, value: n }),
    // Release 0.1.0 (S2): bills passed under the supervisor's allowance in the period, counted apart from the overrides (D-C6)
    passedUnderAllowance: z.object({ count: n, value: n }),
    discrepancies: z.array(z.object({ reason: z.string(), count: n, value: cost })),
    damage: z.array(z.object({ category: z.string(), count: n, value: cost })),
    cashVariance: z.object({ closings: n, withVariance: n, shortage: n, excess: n }),
    creditHolds: n,
  }),
  purchase: z.object({
    payables: n,
    payablesOverdue: n,
    overdueSuppliers: n,
    payablesAgeing: z.array(z.object({ key: z.string(), label: z.string(), amount: n })),
    posAwaitingApproval: n,
    posAwaitingApprovalValue: cost,
    grnsAwaitingInspection: n,
    billsAwaitingAcceptance: n,
    countsAwaitingApproval: n,
  }),
  returns: z.object({
    gross: n,
    returns: n,
    net: n,
    pct: nn,
    byKind: z.array(z.object({ kind: z.string(), label: z.string(), count: n, value: n })),
    awaitingApproval: n,
    awaitingApprovalValue: n,
    withGodown: n,
    notReceivedOpen: n,
    notReceivedOpenCapped: z.boolean(),
    onAccount: n,
  }),
  stockDocs: z.object({
    adjustments: z.object({ count: n, value: cost, auto: n }),
    writeOffs: z.object({ count: n, value: cost }),
    releases: z.object({ count: n, value: cost }),
    waiting: n,
    /** Only the newest 100 are listed; the rest are in the report. */
    manualCapped: z.boolean(),
    manual: z.array(z.object({ id: z.string(), docNo: z.string().nullish(), kind: z.string(), lines: z.string(), reason: z.string(), status: z.string(), statusLabel: z.string(), value: cost })),
  }),
  cash: z.object({
    officeBalance: n,
    inDrawer: n,
    /** Days before today that took cash and no closing counted (28 Dec 2026). */
    unclosedDays: z.array(z.object({ date: z.string(), cash: n })).nullish(),
    withDrivers: n,
    withCollectors: n,
    fromClosings: n,
    toMd: n,
    toMdVouchers: n,
    deposited: n,
    withdrawn: n,
    petty: n,
    refunds: n,
  }),
});
export type ApiDashboard = z.infer<typeof DashboardSchema>;

export type ApiDashboardPeriod = 'TODAY' | 'MTD' | 'L30' | 'THIS_WEEK' | 'THIS_MONTH' | 'LAST_MONTH';

const ZERO_COUNT = { count: 0, value: 0 };
const ZERO_STAGE = { minutes: null, orders: 0 };
/** What a missing card's figures read as, so the rest of the answer keeps its shape: never shown, its card says why. */
const NO_FIGURES = {
  kpis: { salesToday: 0, invoicesToday: 0, salesMtd: 0, invoicesMtd: 0, grossMtd: 0, returnsMtd: 0, returnsToday: 0, collectionsToday: 0, receiptsToday: 0, collectionsMtd: 0, receivables: 0, overdue: 0, overdueCustomers: 0 },
  trend: [],
  typeSplit: [],
  discountsGiven: { total: 0, invoices: 0 },
  ageing: [],
  topRisk: [],
  byOwner: [],
  flow: { byStatus: {}, byStatusCapped: [], stageTimes: { billedToVerified: ZERO_STAGE, verifiedToDispatched: ZERO_STAGE, dispatchedToDelivered: ZERO_STAGE }, onTime: { delivered: 0, onTime: 0, late: 0, pct: null } },
  godowns: [],
  lowStock: [],
  lowStockCapped: false,
  fleet: { vehicles: 0, tripsOnRoad: 0, tripsStaged: 0, tripsLoading: 0, tripsClosedToday: 0, kmToday: 0, cashWithDrivers: 0, cashWithCollectors: 0, custody: [] },
  staff: { billing: [], checkers: [], drivers: [], capped: false },
  exceptions: {
    tripOverrides: { count: 0, added: 0, removed: 0, moved: 0 },
    locationMismatches: { count: 0, latest: [] },
    creditOverrides: ZERO_COUNT,
    passedUnderAllowance: ZERO_COUNT,
    discrepancies: [],
    damage: [],
    cashVariance: { closings: 0, withVariance: 0, shortage: 0, excess: 0 },
    creditHolds: 0,
  },
  purchase: { payables: 0, payablesOverdue: 0, overdueSuppliers: 0, payablesAgeing: [], posAwaitingApproval: 0, grnsAwaitingInspection: 0, billsAwaitingAcceptance: 0, countsAwaitingApproval: 0 },
  returns: { gross: 0, returns: 0, net: 0, byKind: [], awaitingApproval: 0, awaitingApprovalValue: 0, withGodown: 0, notReceivedOpen: 0, notReceivedOpenCapped: false, onAccount: 0 },
  stockDocs: { adjustments: { count: 0, auto: 0 }, writeOffs: { count: 0 }, releases: { count: 0 }, waiting: 0, manualCapped: false, manual: [] },
  cash: { officeBalance: 0, inDrawer: 0, withDrivers: 0, withCollectors: 0, fromClosings: 0, toMd: 0, toMdVouchers: 0, deposited: 0, withdrawn: 0, petty: 0, refunds: 0 },
};

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
/** `raw` with each null where `blank` has a value replaced by that value (only what a missing card took away). */
export function withoutNulls(raw: unknown, blank: unknown): unknown {
  if (raw === null) return blank;
  if (!isRecord(raw) || !isRecord(blank)) return raw;
  const out: Record<string, unknown> = { ...raw };
  for (const [k, b] of Object.entries(blank)) if (k in out) out[k] = withoutNulls(out[k], b);
  return out;
}

/** The answer's shape, its missing cards' figures filled (the input is the service's own, so it is checked as unknown). */
const DashboardAnswer = z.preprocess((raw) => withoutNulls(raw, NO_FIGURES), DashboardSchema) as unknown as z.ZodType<ApiDashboard>;

/** GET /analytics/dashboard (reports:executive_dashboard): the open book, the period's figures beside today and the month. */
export function getDashboard(period: ApiDashboardPeriod, signal?: AbortSignal): Promise<ApiDashboard> {
  return request(ENDPOINTS.analytics.dashboard, { query: { period }, signal, schema: DashboardAnswer });
}

/** POST /analytics/refresh (reports:executive_dashboard or admin:settings:manage): retires the book's cached sales figures. */
export async function refreshDashboard(): Promise<void> {
  await request(ENDPOINTS.analytics.refresh, { method: 'POST', schema: z.object({ companyId: z.string() }) });
}

// ---------------------------------------------------------------- reports

/** `sortBy`: the column keys the report sorts by (its own order when none is asked); `paging` cursor since 0.2.0 step 2a-1. */
const CatalogEntrySchema = z.object({ id: z.string(), title: z.string(), description: z.string(), snapshot: z.boolean(), filters: z.array(z.string()), sortBy: z.array(z.string()).optional() });
export type ApiReportMeta = z.infer<typeof CatalogEntrySchema>;

/** GET /reports (any signed-in person): the reports this person may run, an empty list for someone with none. */
export function listReports(signal?: AbortSignal): Promise<ApiReportMeta[]> {
  return request(ENDPOINTS.analytics.reports, { signal, schema: z.array(CatalogEntrySchema) });
}

const ColumnSchema = z.object({
  key: z.string(),
  label: z.string(),
  kind: z.enum(['text', 'date', 'money', 'rate', 'qty', 'int', 'pct']).nullish(),
  total: z.boolean().nullish(),
  csvOnly: z.boolean().nullish(),
});
const ReportPageSchema = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string(),
  snapshot: z.boolean(),
  from: z.string(),
  to: z.string(),
  asOf: z.string(),
  columns: z.array(ColumnSchema),
  /** One page of rows; numeric cells are numbers or null; helper ids ride along (orderId, customerId …). */
  items: z.array(z.record(z.string(), z.unknown())),
  pagination: CursorPaginationSchema,
  nextCursor: z.string().nullish(),
  /** Over every row, not the page. The service sends these five on page 1 alone (null on a page read by cursor); the screen keeps page 1's. */
  totals: z.record(z.string(), z.number().nullable()).nullable(),
  summary: z.array(z.object({ label: z.string(), value: n, kind: z.string(), hint: text })).nullable(),
  notes: z.array(z.string()).nullable(),
  byOwner: z.object({ capped: z.boolean().optional(), labels: z.array(z.string().nullable()), rows: z.array(z.object({ owner: z.string(), count: n, amount: n, overdue: nn.optional() })) }).nullish(),
  reconciliation: z.object({ label: z.string(), difference: n, ok: z.boolean() }).nullish(),
});
export type ApiReportPage = z.infer<typeof ReportPageSchema>;

export interface ApiReportQuery {
  reportId: string;
  from?: string;
  to?: string;
  /** COLLECTIONS and AGEING only: an owner id or UNASSIGNED. */
  collectionOwnerId?: string;
  /** MARGIN only. */
  marginBy?: 'ITEM' | 'BRAND' | 'CUSTOMER';
}

const reportFilters = (q: ApiReportQuery) => ({ from: q.from, to: q.to, collectionOwnerId: q.collectionOwnerId, marginBy: q.marginBy });

export interface ApiReport extends Omit<ApiReportPage, 'items' | 'pagination' | 'nextCursor'> {
  rows: Record<string, unknown>[];
  /** Every row matching, as page 1 counted it (capped at 1,000); null on a page read by cursor. */
  totalRows: number | null;
  capped: boolean;
  /** The next page's cursor; null at the end. */
  nextCursor: string | null;
}

/** How one page of a report (or of the activity log) is asked for: no cursor on page 1, the previous page's cursor after it. */
export interface CursorAsk {
  cursor?: string;
  limit: number;
  /** A report's column key (its catalogue `sortBy`); none is the report's own order. */
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
}

/** The paging part of a cursor read: the cursor only when there is one, never a page number; the sort only when one is asked. */
const cursorQuery = (p: CursorAsk) => ({ ...(p.cursor && { cursor: p.cursor }), limit: Math.min(Math.max(1, p.limit), 100), ...(p.sortBy && { sortBy: p.sortBy }), ...((p.sortBy || p.sortOrder) && { sortOrder: p.sortOrder }) });

/**
 * GET /reports/:reportId, one page by cursor (0.2.0 step 2a-2): `limit` rows (at most 100) in the order asked for; page 1 carries
 * the count and the totals, cards, notes, totals by owner and reconciliation over every row, a page read by cursor none of them
 * (the screen keeps page 1's).
 */
export async function getReportPage(q: ApiReportQuery, p: CursorAsk, signal?: AbortSignal): Promise<ApiReport> {
  const path = pathOf(ENDPOINTS.analytics.report, { reportId: q.reportId });
  const r = await request(path, { query: { ...reportFilters(q), ...cursorQuery(p) }, signal, schema: ReportPageSchema });
  const { items, pagination, nextCursor, ...rest } = r;
  return { ...rest, rows: items, totalRows: pagination.totalItems, capped: pagination.totalCapped === true, nextCursor: nextCursor ?? null };
}
/** GET /reports/:reportId/export.csv: every row, a totals row, and the owner block for collections and ageing. */
export function downloadReportCsv(q: ApiReportQuery) {
  return download(pathOf(ENDPOINTS.analytics.reportCsv, { reportId: q.reportId }), { query: reportFilters(q) });
}

// ---------------------------------------------------------------- activity log

const ActivityRowSchema = z.object({
  id: z.string(),
  at: z.string(),
  action: z.string(),
  label: z.string(),
  area: z.string(),
  /** Amounts in purchase and stock wording read "[amount hidden]" for someone without pricing:cost_view. */
  detail: z.string(),
  user: z.object({ id: z.string(), name: z.string(), role: text }).nullable(),
  order: z.object({ id: z.string(), orderNo: text, invoiceNo: text }).nullable(),
  customer: z.object({ id: z.string(), name: z.string() }).nullable(),
  trip: z.object({ id: z.string(), tripNumber: z.string() }).nullable(),
  receipt: z.object({ id: z.string(), receiptNo: z.string().nullish(), context: text }).nullable(),
  batch: z.object({ id: z.string(), batchNumber: z.string(), itemName: z.string(), godownId: text, godown: z.string() }).nullable(),
  closing: z.object({ id: z.string(), date: text, opening: z.boolean().optional() }).nullable(),
  supplier: z.object({ id: z.string(), name: z.string() }).nullable(),
  doc: z.object({ kind: text, id: z.string(), no: z.string() }).nullable(),
  vehicle: z.object({ id: z.string(), regNumber: z.string() }).nullable(),
  fromTrip: z.object({ id: z.string(), tripNumber: z.string() }).nullable(),
  statusFrom: text,
  statusTo: text,
});
export type ApiActivityRow = z.infer<typeof ActivityRowSchema>;

const ActivityPageSchema = z.object({
  items: z.array(ActivityRowSchema),
  pagination: CursorPaginationSchema,
  nextCursor: text,
  /** Page 1 only (kept on the later ones): the book's entries (and the bookless ones), unfiltered, counted up to 1,000. */
  total: z.number().nullish(),
  totalCapped: z.boolean().nullish(),
  /** Page 1 only: entries per area under the other filters, each counted up to 1,000; null when a search matches too many to count. */
  byArea: z.record(z.string(), z.number()).nullish(),
  byAreaCapped: z.array(z.string()).nullish(),
});

export interface ApiActivityQuery {
  q?: string;
  userId?: string;
  area?: string;
  /** Web 0.1.0: one action of the catalogue (GET /activity/areas); it belongs to one area. */
  action?: string;
  from?: string;
  to?: string;
}

const activityFilters = (f: ApiActivityQuery) => ({ q: f.q?.trim() || undefined, userId: f.userId, area: f.area, action: f.action, from: f.from, to: f.to });

export interface ApiActivity {
  rows: ApiActivityRow[];
  /** Every entry of the book; `totalCapped`: that many or more. Page 1 only: null on a page read by cursor. */
  total: number | null;
  totalCapped: boolean;
  /** Entries per area; null when there are too many to count, and on a page read by cursor. */
  byArea: Record<string, number> | null;
  /** The entries matching the filter; `matchedCapped`: that many or more. Page 1 only: null on a page read by cursor. */
  matched: number | null;
  matchedCapped: boolean;
  /** The next page's cursor; null at the end. */
  nextCursor: string | null;
}

/**
 * GET /activity, one page by cursor (0.2.0 step 2a-2) of `limit` rows by the time (newest first unless asked): no cursor on page 1,
 * which counts the matches and carries the book's counts; the previous page's cursor after it (no counts: the screen keeps page 1's).
 */
export async function getActivityPage(f: ApiActivityQuery, p: CursorAsk, signal?: AbortSignal): Promise<ApiActivity> {
  const r = await request(ENDPOINTS.analytics.activity, { query: { ...activityFilters(f), ...cursorQuery({ ...p, sortBy: undefined }) }, signal, schema: ActivityPageSchema });
  const matched = r.pagination.totalItems;
  return {
    rows: r.items,
    total: r.total ?? null,
    totalCapped: r.totalCapped === true,
    byArea: r.byArea ?? null,
    matched,
    matchedCapped: r.pagination.totalCapped === true,
    nextCursor: r.nextCursor ?? null,
  };
}
/** GET /activity/export.csv (audit:trail_view): every matching entry, newest first, the same 19 columns as on screen. */
export function downloadActivityCsv(f: ApiActivityQuery) {
  return download(ENDPOINTS.analytics.activityCsv, { query: activityFilters(f) });
}
