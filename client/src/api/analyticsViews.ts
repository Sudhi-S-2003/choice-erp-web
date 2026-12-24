// The MD screens' view shapes, built from analytics-reporting-service (api/analytics.ts), so the
// dashboard, the reports and the activity log read one shape. Typed against what the screens read,
// without casts. Cost the caller may not see is null (the screens hide it), never zero; a field the live service does not
// keep (the top-risk customers' credit stage) is null rather than made up.
import type { MarginBy } from '../domain/pricing';
import type { AgeBucket } from '../domain/collections';
import type { CreditStage } from '../domain/credit';
import type { UnclosedDay } from '../domain/counter';
import type { ActivityArea } from '../domain/activity';
import { systemActor } from '../domain/auditWords';
import type { ColumnKind } from '../domain/reports';
import type { CustomerType, DamageCategory, DiscrepancyReason, OrderStatus } from '../types';
import type { ApiActivity, ApiActivityRow, ApiDashboard, ApiMarginRow, ApiReport, ApiReportMeta, ApiCard, CardKey } from './analytics';

/** The order statuses (the same list as api/orders, kept here so this file never imports the API client). */
const ORDER_STATUSES: readonly OrderStatus[] = [
  'DRAFT',
  'CREDIT_HOLD',
  'PRICE_HOLD',
  'PENDING_INVENTORY',
  'DISCREPANCY_FLAGGED',
  'RECHECK',
  'VERIFIED',
  'LOADING',
  'LOAD_CHECKED',
  'COMPLETED_COUNTER',
  'ASSIGNED_TO_VEHICLE',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'RETURNED_TO_DEPOT',
  'CANCELLED',
];

// ---------------------------------------------------------------- dashboard

export interface MarginView {
  revenue: number;
  cost: number;
  margin: number;
  pct: number | null;
}
export interface MarginRowView extends MarginView {
  key: string;
  label: string;
  belowCost: number;
  /** "No cost": the item has no cost, so the line is left out of the margin (live). */
  costNote: string | null;
}
interface Stage {
  minutes: number | null;
  orders: number;
}

export interface DashboardView {
  /** Each card's state: one that is not OK has no figures (what it carries here is blank, never to be shown). */
  cards: Partial<Record<CardKey, ApiCard>>;
  today: string;
  from: string;
  /** The caller may see cost: the margin and value figures are in it. */
  costShown: boolean;
  /** Always false here: real costs, and only the lines with a cost count. */
  costEstimated: boolean;
  kpis: {
    salesToday: number;
    invoicesToday: number;
    salesMtd: number;
    invoicesMtd: number;
    grossMtd: number;
    returnsMtd: number;
    returnsToday: number;
    marginToday: MarginView | null;
    marginMtd: MarginView | null;
    collectionsToday: number;
    receiptsToday: number;
    collectionsMtd: number;
    receivables: number;
    overdue: number;
    overdueCustomers: number;
  };
  trend: { date: string; total: number; invoices: number; byType: Record<CustomerType, number> }[];
  typeSplit: { type: CustomerType; total: number; invoices: number; margin: MarginView | null }[];
  marginViews: Record<MarginBy, MarginRowView[]> | null;
  discountsGiven: { total: number; invoices: number };
  ageing: { key: AgeBucket; label: string; amount: number; bills: number }[];
  topRisk: { customer: { id: string; name: string; currentOutstanding: number; creditLimit: number }; stage: CreditStage | null; oldestOverdueDays: number; overdueAmount: number }[];
  byOwner: { ownerId: string | null; name: string; customers: number; outstanding: number; overdue: number; buckets: number[] }[];
  flow: {
    byStatus: Partial<Record<OrderStatus, number>>;
    /** The statuses with more than the 1,000 counted. */
    byStatusCapped: ReadonlySet<string>;
    stageTimes: { billedToVerified: Stage; verifiedToDispatched: Stage; dispatchedToDelivered: Stage };
    onTime: { delivered: number; onTime: number; late: number; pct: number | null };
  };
  godowns: { godown: { id: string; name: string }; stockValue: number | null; quarantinedValue: number | null; nearExpiryValue: number | null; nearExpiryBatches: number; noExpiryBatches: number }[];
  lowStock: { id: string; sku: string; name: string; uom: string; precision: number; available: number; reorderLevel: number; onOrder: number }[];
  /** More items are low than the ones listed. */
  lowStockCapped: boolean;
  /** Null: the service does not say. */
  reorderLevelsSet: boolean | null;
  /** 0.1.0 (A8) "Push these": null from a dashboard before 0.1.0. Values null for a caller without pricing:cost_view. */
  pushThese: PushTheseView | null;
  fleet: {
    vehicles: number;
    tripsOnRoad: number;
    tripsStaged: number;
    tripsLoading: number;
    tripsClosedToday: number;
    kmToday: number;
    cashWithDrivers: number;
    cashWithCollectors: number;
    custody: { userId: string; name: string; kind: 'DRIVER' | 'COLLECTOR'; amount: number; trips: { tripId: string; tripNumber: string; status: string; amount: number }[] }[];
  };
  staff: {
    billing: { user: { id: string; fullName: string }; orders: number; invoices: number; value: number }[];
    checkers: { user: { id: string; fullName: string }; picks: number; flagged: number; ratePct: number | null }[];
    drivers: { user: { id: string; fullName: string }; deliveries: number; onTimePct: number | null; trips: number; km: number }[];
    /** More people do these jobs than are listed. */
    capped: boolean;
  };
  exceptions: {
    tripOverrides: { count: number; added: number; removed: number; moved: number };
    locationMismatches: { count: number; latest: string[] };
    creditOverrides: { count: number; value: number };
    /** Release 0.1.0 (S2): bills passed under the supervisor's allowance, apart from the overrides; value is the credit it covered. */
    passedUnderAllowance: { count: number; value: number };
    creditHolds: number;
    discrepancies: { reason: DiscrepancyReason; count: number; value: number | null }[];
    damage: { category: DamageCategory; count: number; value: number | null }[];
    cashVariance: { closings: number; withVariance: number; shortage: number; excess: number };
  };
  purchase: {
    payables: number;
    payablesOverdue: number;
    overdueSuppliers: number;
    payablesAgeing: { key: AgeBucket; label: string; amount: number }[];
    posAwaitingApproval: number;
    posAwaitingApprovalValue: number | null;
    grnsAwaitingInspection: number;
    billsAwaitingAcceptance: number;
    countsAwaitingApproval: number;
  };
  returns: {
    gross: number;
    returns: number;
    net: number;
    pct: number | null;
    byKind: { kind: string; label: string; count: number; value: number }[];
    awaitingApproval: number;
    awaitingApprovalValue: number;
    withGodown: number;
    notReceivedOpen: number;
    notReceivedOpenCapped: boolean;
    onAccount: number;
  };
  stockDocs: {
    adjustments: { count: number; value: number | null; auto: number };
    writeOffs: { count: number; value: number | null };
    releases: { count: number; value: number | null };
    waiting: number;
    /** Only the newest 100 are listed. */
    manualCapped: boolean;
    manual: { id: string; docNo: string | null; kind: string; lines: string; reason: string; status: string; statusLabel: string; value: number | null }[];
  };
  cash: {
    officeBalance: number;
    inDrawer: number;
    unclosedDays: UnclosedDay[];
    withDrivers: number;
    withCollectors: number;
    fromClosings: number;
    toMd: number;
    toMdVouchers: number;
    deposited: number;
    withdrawn: number;
    petty: number;
    refunds: number;
  };
}

const CUSTOMER_TYPES: readonly CustomerType[] = ['HORECA', 'SUPERMARKET', 'RETAIL', 'WALKIN'];
const AGE_BUCKETS: readonly AgeBucket[] = ['CURRENT', 'D0_7', 'D8_15', 'D16_30', 'D30_PLUS'];
const DISCREPANCY_REASONS: readonly DiscrepancyReason[] = ['SHORTAGE', 'DAMAGED', 'EXPIRED', 'WRONG_BRAND', 'WRONG_BATCH'];
const DAMAGE_CATEGORIES: readonly DamageCategory[] = ['PEST_DAMAGE', 'CARTON_CRUSHED', 'LEAKING', 'SEAL_BROKEN', 'EXPIRED'];

/** The value when this app knows it (a new key from the service is left out, never mislabelled). */
const pick = <T extends string>(list: readonly T[], v: string): T | null => list.find((x) => x === v) ?? null;
const orderStatus = (s: string | null | undefined): OrderStatus | null => (s ? (ORDER_STATUSES.find((x) => x === s) ?? null) : null);
const marginRow = (r: ApiMarginRow): MarginRowView => ({
  key: r.key,
  label: r.label,
  revenue: r.revenue,
  cost: r.cost,
  margin: r.margin,
  pct: r.pct,
  belowCost: r.belowCost,
  costNote: r.costNote ?? null,
});

/** The "Push these" card (S3 A8): its first batches, how many there are in all, and their value at batch cost (cost holders). */
export interface PushTheseView {
  nearExpiryDays: number;
  total: number;
  /** Batches past the first rows shown. */
  more: number;
  /** The batches' value at batch cost: null for a caller without pricing:cost_view (the service leaves it out). */
  value: number | null;
  rows: {
    batchId: string;
    itemId: string;
    sku: string;
    itemName: string;
    godownId: string;
    godownName: string;
    batchNumber: string;
    lot: number | null;
    expiryDate: string;
    daysLeft: number;
    qtyFree: number;
    uom: string;
    precision: number;
    costRate: number | null;
    value: number | null;
  }[];
}

export const toPushThese = (p: NonNullable<ApiDashboard['pushThese']>): PushTheseView => ({
  nearExpiryDays: p.nearExpiryDays,
  total: p.total,
  more: p.more,
  value: p.value ?? null,
  rows: p.batches.map((b) => ({
    batchId: b.batchId,
    itemId: b.item.id,
    sku: b.item.sku,
    itemName: b.item.name,
    godownId: b.godown.id,
    godownName: b.godown.name,
    batchNumber: b.batchNumber,
    lot: b.lot ?? null,
    expiryDate: b.expiryDate,
    daysLeft: b.daysLeft,
    qtyFree: b.qtyFree,
    uom: b.uom,
    precision: b.precision,
    costRate: b.costRate ?? null,
    value: b.value ?? null,
  })),
});

/** The live dashboard in the screen's model, with cost left out when the caller may not see it. */
export function toDashboardView(d: ApiDashboard): DashboardView {
  const byType = (t: Record<string, number>): Record<CustomerType, number> => ({ HORECA: t.HORECA ?? 0, SUPERMARKET: t.SUPERMARKET ?? 0, RETAIL: t.RETAIL ?? 0, WALKIN: t.WALKIN ?? 0 });
  const byStatus: Partial<Record<OrderStatus, number>> = {};
  for (const [s, count] of Object.entries(d.flow.byStatus)) {
    const k = orderStatus(s);
    if (k) byStatus[k] = count;
  }
  const staffUser = (u: { id: string; name: string }) => ({ id: u.id, fullName: u.name });
  return {
    today: d.today,
    from: d.from,
    cards: d.cards as DashboardView['cards'],
    // The margin card may be missing: the key is there for whoever may see cost
    costShown: d.kpis.marginMtd !== undefined,
    costEstimated: false,
    kpis: { ...d.kpis, marginToday: d.kpis.marginToday ?? null, marginMtd: d.kpis.marginMtd ?? null },
    trend: d.trend.map((t) => ({ date: t.date, total: t.total, invoices: t.invoices, byType: byType(t.byType) })),
    typeSplit: d.typeSplit.flatMap((t) => {
      const type = pick(CUSTOMER_TYPES, t.type);
      return type ? [{ type, total: t.total, invoices: t.invoices, margin: t.margin ?? null }] : [];
    }),
    marginViews: d.marginViews ? { ITEM: d.marginViews.ITEM.map(marginRow), BRAND: d.marginViews.BRAND.map(marginRow), CUSTOMER: d.marginViews.CUSTOMER.map(marginRow) } : null,
    discountsGiven: d.discountsGiven,
    ageing: d.ageing.flatMap((a) => {
      const key = pick(AGE_BUCKETS, a.key);
      return key ? [{ key, label: a.label, amount: a.amount, bills: a.bills }] : [];
    }),
    // The service gives no credit stage for these customers: the badge is left off rather than guessed
    topRisk: d.topRisk.map((r) => ({ customer: r.customer, stage: null, oldestOverdueDays: r.oldestOverdueDays, overdueAmount: r.overdueAmount })),
    byOwner: d.byOwner.map((o) => ({ ownerId: o.ownerId ?? null, name: o.name, customers: o.customers, outstanding: o.outstanding, overdue: o.overdue, buckets: o.buckets })),
    flow: { byStatus, byStatusCapped: new Set(d.flow.byStatusCapped), stageTimes: d.flow.stageTimes, onTime: d.flow.onTime },
    godowns: d.godowns.map((g) => ({ godown: g.godown, stockValue: g.stockValue ?? null, quarantinedValue: g.quarantinedValue ?? null, nearExpiryValue: g.nearExpiryValue ?? null, nearExpiryBatches: g.nearExpiryBatches, noExpiryBatches: g.noExpiryBatches ?? 0 })),
    lowStock: d.lowStock,
    lowStockCapped: d.lowStockCapped,
    reorderLevelsSet: d.reorderLevelsSet ?? null,
    pushThese: d.pushThese ? toPushThese(d.pushThese) : null,
    fleet: { ...d.fleet, custody: d.fleet.custody.map((c) => ({ ...c, kind: c.kind === 'COLLECTOR' ? 'COLLECTOR' : 'DRIVER' })) },
    staff: {
      billing: d.staff.billing.map((s) => ({ ...s, user: staffUser(s.user) })),
      checkers: d.staff.checkers.map((s) => ({ ...s, user: staffUser(s.user) })),
      drivers: d.staff.drivers.map((s) => ({ ...s, user: staffUser(s.user) })),
      capped: d.staff.capped,
    },
    exceptions: {
      ...d.exceptions,
      discrepancies: d.exceptions.discrepancies.flatMap((x) => {
        const reason = pick(DISCREPANCY_REASONS, x.reason);
        return reason ? [{ reason, count: x.count, value: x.value ?? null }] : [];
      }),
      damage: d.exceptions.damage.flatMap((x) => {
        const category = pick(DAMAGE_CATEGORIES, x.category);
        return category ? [{ category, count: x.count, value: x.value ?? null }] : [];
      }),
    },
    purchase: {
      ...d.purchase,
      payablesAgeing: d.purchase.payablesAgeing.flatMap((b) => {
        const key = pick(AGE_BUCKETS, b.key);
        return key ? [{ key, label: b.label, amount: b.amount }] : [];
      }),
      posAwaitingApprovalValue: d.purchase.posAwaitingApprovalValue ?? null,
    },
    returns: d.returns,
    stockDocs: {
      adjustments: { count: d.stockDocs.adjustments.count, auto: d.stockDocs.adjustments.auto, value: d.stockDocs.adjustments.value ?? null },
      writeOffs: { count: d.stockDocs.writeOffs.count, value: d.stockDocs.writeOffs.value ?? null },
      releases: { count: d.stockDocs.releases.count, value: d.stockDocs.releases.value ?? null },
      waiting: d.stockDocs.waiting,
      manualCapped: d.stockDocs.manualCapped,
      manual: d.stockDocs.manual.map((m) => ({ ...m, docNo: m.docNo ?? null, value: m.value ?? null })),
    },
    cash: { ...d.cash, unclosedDays: d.cash.unclosedDays ?? [] },
  };
}

// ---------------------------------------------------------------- reports

export interface ReportMetaView {
  id: string;
  title: string;
  description: string;
  snapshot: boolean;
  /** The column keys the report sorts by (GET /reports `sortBy`); none sent is the report's own order. */
  sortBy?: string[];
}

export interface ReportColumnView {
  key: string;
  label: string;
  kind?: ColumnKind;
  total?: boolean;
  csvOnly?: boolean;
}

export interface ReportView extends ReportMetaView {
  from: string;
  to: string;
  asOf: string;
  columns: ReportColumnView[];
  rows: Record<string, unknown>[];
  /** Over every row (not only the ones loaded). */
  totals: Record<string, number | null | undefined>;
  summary: { label: string; value: number; kind: string; hint?: string }[];
  notes: string[];
  byOwner: { capped: boolean; labels: (string | null)[]; rows: { owner: string; count: number; amount: number; overdue: number | null }[] } | null;
  /** Live: the report's own arithmetic check (sales, HSN, intercompany). */
  reconciliation: { label: string; difference: number; ok: boolean } | null;
  /** Every row, as page 1 counted it; null on a page read by cursor (0.2.0 step 2a-2). */
  totalRows: number | null;
  /** That many or more. */
  capped: boolean;
  /** The next page's cursor; null at the end. */
  nextCursor: string | null;
  /** Page 1: the totals, cards, notes, totals by owner and reconciliation are its own (a page read by cursor has none). */
  headIncluded: boolean;
}

export const toReportMeta = (r: ApiReportMeta): ReportMetaView => ({ id: r.id, title: r.title, description: r.description, snapshot: r.snapshot, sortBy: r.sortBy ?? [] });

export const toReportView = (r: ApiReport): ReportView => ({
  id: r.id,
  title: r.title,
  description: r.description,
  snapshot: r.snapshot,
  from: r.from,
  to: r.to,
  asOf: r.asOf,
  columns: r.columns.map((c) => ({ key: c.key, label: c.label, kind: c.kind ?? undefined, total: c.total ?? undefined, csvOnly: c.csvOnly ?? undefined })),
  rows: r.rows,
  totals: r.totals ?? {},
  summary: (r.summary ?? []).map((s) => ({ label: s.label, value: s.value, kind: s.kind, ...(s.hint ? { hint: s.hint } : {}) })),
  notes: r.notes ?? [],
  byOwner: r.byOwner ? { capped: r.byOwner.capped === true, labels: r.byOwner.labels, rows: r.byOwner.rows.map((o) => ({ owner: o.owner, count: o.count, amount: o.amount, overdue: o.overdue ?? null })) } : null,
  reconciliation: r.reconciliation ?? null,
  totalRows: r.totalRows,
  capped: r.capped,
  nextCursor: r.nextCursor,
  headIncluded: r.totals !== null,
});

// ---------------------------------------------------------------- activity log

export interface ActivityRowView {
  id: string;
  at: string;
  action: string;
  label: string;
  area: ActivityArea;
  detail: string;
  user: { id: string; name: string; role: string | null } | null;
  order: { id: string; orderNo: string | null; invoiceNo: string | null } | null;
  customer: { id: string; name: string } | null;
  trip: { id: string; tripNumber: string } | null;
  receipt: { id: string; receiptNo: string | null; context: string | null } | null;
  batch: { id: string; batchNumber: string; itemName: string; godownId: string | null; godown: string } | null;
  closing: { id: string; date: string | null; opening?: boolean } | null;
  supplier: { id: string; name: string } | null;
  doc: { kind: string | null; id: string; no: string } | null;
  vehicle: { id: string; regNumber: string } | null;
  fromTrip: { id: string; tripNumber: string } | null;
  statusFrom: OrderStatus | null;
  statusTo: OrderStatus | null;
}

export interface ActivityView {
  rows: ActivityRowView[];
  /** Every entry of the book, unfiltered (that many or more when capped); null on a page read by cursor. */
  total: number | null;
  totalCapped: boolean;
  /** Entries per area (each up to 1,000); null when a search matches too many to count. */
  byArea: Partial<Record<ActivityArea, number>> | null;
  /** The entries matching the filters (that many or more when capped); null on a page read by cursor. */
  matched: number | null;
  matchedCapped: boolean;
  /** The next page's cursor; null at the end. */
  nextCursor: string | null;
}

const ACTIVITY_AREAS: readonly ActivityArea[] = [
  'ORDERS',
  'CREDIT',
  'PICKING',
  'DAMAGE',
  'SALES',
  'LOADING',
  'DISPATCH',
  'DELIVERY',
  'COLLECTIONS',
  'CASH',
  'PURCHASE',
  'STOCKTAKE',
  'SCAN',
  'EMAIL',
  'STAFF',
  'SETTINGS',
  'PRICING',
  'CREDIT_NOTES',
  'STOCK_DOCS',
  'OFFICE_CASH',
  'TALLY',
  'OTHER',
];

/** Who did it: a service's own work carries its technical id as the name. */
const personOf = (u: { id: string; name: string; role?: string | null }) => ({ id: u.id, name: systemActor(u.name) ?? u.name, role: u.role ?? null });

export const toActivityRow = (r: ApiActivityRow): ActivityRowView => ({
  id: r.id,
  at: r.at,
  action: r.action,
  label: r.label,
  area: pick(ACTIVITY_AREAS, r.area) ?? 'OTHER',
  detail: r.detail,
  user: r.user ? personOf(r.user) : null,
  order: r.order ? { id: r.order.id, orderNo: r.order.orderNo ?? null, invoiceNo: r.order.invoiceNo ?? null } : null,
  customer: r.customer,
  trip: r.trip,
  receipt: r.receipt ? { id: r.receipt.id, receiptNo: r.receipt.receiptNo ?? null, context: r.receipt.context ?? null } : null,
  batch: r.batch ? { ...r.batch, godownId: r.batch.godownId ?? null } : null,
  closing: r.closing ? { id: r.closing.id, date: r.closing.date ?? null, ...(r.closing.opening ? { opening: true } : {}) } : null,
  supplier: r.supplier,
  doc: r.doc ? { kind: r.doc.kind ?? null, id: r.doc.id, no: r.doc.no } : null,
  vehicle: r.vehicle,
  fromTrip: r.fromTrip,
  statusFrom: orderStatus(r.statusFrom),
  statusTo: orderStatus(r.statusTo),
});

export function toActivityView(a: ApiActivity): ActivityView {
  const byArea: Partial<Record<ActivityArea, number>> = {};
  for (const [k, v] of Object.entries(a.byArea ?? {})) {
    const area = pick(ACTIVITY_AREAS, k);
    if (area) byArea[area] = v;
  }
  return { rows: a.rows.map(toActivityRow), total: a.total, totalCapped: a.totalCapped, byArea: a.byArea ? byArea : null, matched: a.matched, matchedCapped: a.matchedCapped, nextCursor: a.nextCursor };
}

