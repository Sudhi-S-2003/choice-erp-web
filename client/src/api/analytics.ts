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

const n = z.number();
const nn = z.number().nullable();
/** A cost figure: left out of the answer for a caller who may not see cost. */
const cost = z.number().nullish();
const text = z.string().nullish();

const PageMetaSchema = z.object({
  totalItems: z.number(),
  totalPages: z.number(),
  currentPage: z.number(),
  limit: z.number(),
  hasNextPage: z.boolean(),
  hasPrevPage: z.boolean(),
});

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

const DashboardSchema = z.object({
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
    stageTimes: z.object({ billedToVerified: StageSchema, verifiedToDispatched: StageSchema, dispatchedToDelivered: StageSchema }),
    onTime: z.object({ delivered: n, onTime: n, late: n, pct: nn }),
  }),
  godowns: z.array(z.object({ godown: z.object({ id: z.string(), name: z.string() }), stockValue: cost, quarantinedValue: cost, nearExpiryValue: cost, nearExpiryBatches: n })),
  lowStock: z.array(z.object({ id: z.string(), sku: z.string(), name: z.string(), uom: z.string(), precision: n, available: n, reorderLevel: n, onOrder: n })),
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
  }),
  exceptions: z.object({
    tripOverrides: z.object({ count: n, added: n, removed: n, moved: n }),
    locationMismatches: z.object({ count: n, latest: z.array(z.string()) }),
    creditOverrides: z.object({ count: n, value: n }),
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
    onAccount: n,
  }),
  stockDocs: z.object({
    adjustments: z.object({ count: n, value: cost, auto: n }),
    writeOffs: z.object({ count: n, value: cost }),
    releases: z.object({ count: n, value: cost }),
    waiting: n,
    manual: z.array(z.object({ id: z.string(), docNo: z.string(), kind: z.string(), lines: z.string(), reason: z.string(), status: z.string(), statusLabel: z.string(), value: cost })),
  }),
  cash: z.object({
    officeBalance: n,
    inDrawer: n,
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

/** GET /analytics/dashboard (reports:executive_dashboard): the open book, the period's figures beside today and the month. */
export function getDashboard(period: ApiDashboardPeriod, signal?: AbortSignal): Promise<ApiDashboard> {
  return request(ENDPOINTS.analytics.dashboard, { query: { period }, signal, schema: DashboardSchema });
}

/** POST /analytics/refresh (reports:executive_dashboard or admin:settings:manage): retires the book's cached sales figures. */
export async function refreshDashboard(): Promise<void> {
  await request(ENDPOINTS.analytics.refresh, { method: 'POST', schema: z.object({ companyId: z.string() }) });
}

// ---------------------------------------------------------------- reports

const CatalogEntrySchema = z.object({ id: z.string(), title: z.string(), description: z.string(), snapshot: z.boolean(), filters: z.array(z.string()) });
export type ApiReportMeta = z.infer<typeof CatalogEntrySchema>;

/** GET /reports (any signed-in person): the reports this person may run, an empty list for someone with none. */
export function listReports(signal?: AbortSignal): Promise<ApiReportMeta[]> {
  return request(ENDPOINTS.analytics.reports, { signal, schema: z.array(CatalogEntrySchema) });
}

const ColumnSchema = z.object({
  key: z.string(),
  label: z.string(),
  kind: z.enum(['text', 'date', 'money', 'qty', 'int', 'pct']).nullish(),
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
  pagination: PageMetaSchema,
  /** Over every row, not the page. */
  totals: z.record(z.string(), z.number().nullable()),
  summary: z.array(z.object({ label: z.string(), value: n, kind: z.string(), hint: text })),
  notes: z.array(z.string()),
  byOwner: z.object({ labels: z.array(z.string().nullable()), rows: z.array(z.object({ owner: z.string(), count: n, amount: n, overdue: nn.optional() })) }).nullish(),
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

export interface ApiReport extends Omit<ApiReportPage, 'items' | 'pagination'> {
  rows: Record<string, unknown>[];
  /** Every row matching, across the pages. */
  totalRows: number;
  more: boolean;
}

/** GET /reports/:reportId (the report's own permission): `pages` pages of 100 rows; totals, cards and notes cover all rows. */
export async function getReport(q: ApiReportQuery, pages = 1, signal?: AbortSignal): Promise<ApiReport> {
  const path = pathOf(ENDPOINTS.analytics.report, { reportId: q.reportId });
  const first = await request(path, { query: { ...reportFilters(q), page: 1, limit: 100 }, signal, schema: ReportPageSchema });
  const rows = [...first.items];
  let last = first.pagination;
  for (let page = 2; page <= pages && last.hasNextPage; page++) {
    const next = await request(path, { query: { ...reportFilters(q), page, limit: 100 }, signal, schema: ReportPageSchema });
    rows.push(...next.items);
    last = next.pagination;
  }
  return {
    id: first.id,
    title: first.title,
    description: first.description,
    snapshot: first.snapshot,
    from: first.from,
    to: first.to,
    asOf: first.asOf,
    columns: first.columns,
    totals: first.totals,
    summary: first.summary,
    notes: first.notes,
    byOwner: first.byOwner,
    reconciliation: first.reconciliation,
    rows,
    totalRows: first.pagination.totalItems,
    more: last.hasNextPage,
  };
}


/** GET /reports/:reportId, one page (Stage 8): `limit` rows (at most 100) of page `page`; totals, cards and notes cover all rows. */
export async function getReportPage(q: ApiReportQuery, page: number, limit: number, signal?: AbortSignal): Promise<ApiReport> {
  const path = pathOf(ENDPOINTS.analytics.report, { reportId: q.reportId });
  const r = await request(path, { query: { ...reportFilters(q), page, limit: Math.min(limit, 100) }, signal, schema: ReportPageSchema });
  const { items, pagination, ...rest } = r;
  return { ...rest, rows: items, totalRows: pagination.totalItems, more: pagination.hasNextPage };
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
  receipt: z.object({ id: z.string(), receiptNo: z.string(), context: text }).nullable(),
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
  pagination: z.object({ totalItems: z.number().nullish(), limit: z.number() }),
  nextCursor: text,
  /** Page 1 only: every entry of the book (and the bookless ones), unfiltered. */
  total: z.number().nullish(),
  /** Page 1 only: entries per area under the other filters. */
  byArea: z.record(z.string(), z.number()).nullish(),
});

export interface ApiActivityQuery {
  q?: string;
  userId?: string;
  area?: string;
  from?: string;
  to?: string;
}

const activityFilters = (f: ApiActivityQuery) => ({ q: f.q?.trim() || undefined, userId: f.userId, area: f.area, from: f.from, to: f.to });

export interface ApiActivity {
  rows: ApiActivityRow[];
  total: number;
  byArea: Record<string, number>;
  /** The entries matching the filter. */
  matched: number;
  more: boolean;
}

/** GET /activity (audit:trail_view): newest first, page 1 (with the counts) then `pages - 1` more by cursor, 100 each. */
export async function getActivity(f: ApiActivityQuery, pages = 1, signal?: AbortSignal): Promise<ApiActivity> {
  const query = activityFilters(f);
  const first = await request(ENDPOINTS.analytics.activity, { query: { ...query, page: 1, limit: 100 }, signal, schema: ActivityPageSchema });
  const rows = [...first.items];
  let cursor = first.nextCursor ?? null;
  for (let i = 1; i < pages && cursor; i++) {
    const next = await request(ENDPOINTS.analytics.activity, { query: { ...query, cursor, limit: 100 }, signal, schema: ActivityPageSchema });
    rows.push(...next.items);
    cursor = next.nextCursor ?? null;
  }
  return { rows, total: first.total ?? rows.length, byArea: first.byArea ?? {}, matched: first.pagination.totalItems ?? rows.length, more: cursor !== null };
}


/**
 * GET /activity, one numbered page (Stage 8): page `page` of `limit` rows, newest first. The book's counts (`total`,
 * `byArea`) come on page 1 only, so a later page asks page 1 for them too (one row).
 */
export async function getActivityPage(f: ApiActivityQuery, page: number, limit: number, signal?: AbortSignal): Promise<ApiActivity> {
  const query = activityFilters(f);
  const size = Math.min(limit, 100);
  const [rows, counts] = await Promise.all([
    request(ENDPOINTS.analytics.activity, { query: { ...query, page, limit: size }, signal, schema: ActivityPageSchema }),
    page > 1 ? request(ENDPOINTS.analytics.activity, { query: { ...query, page: 1, limit: 1 }, signal, schema: ActivityPageSchema }) : null,
  ]);
  const first = counts ?? rows;
  const matched = rows.pagination.totalItems ?? first.pagination.totalItems ?? rows.items.length;
  return { rows: rows.items, total: first.total ?? matched, byArea: first.byArea ?? {}, matched, more: page * size < matched };
}
/** GET /activity/export.csv (audit:trail_view): every matching entry, newest first, the same 19 columns as on screen. */
export function downloadActivityCsv(f: ApiActivityQuery) {
  return download(ENDPOINTS.analytics.activityCsv, { query: activityFilters(f) });
}
