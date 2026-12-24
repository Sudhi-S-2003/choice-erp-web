// The supervisor desk's live answers in the shapes its screens read. Each adapter is typed against the screen's type,
// so a field a screen reads and the answer lacks fails the typecheck.
import { isZone, type Zone } from '../domain/bins';
import type { CountView } from '../domain/stocktake';
import type { PriceImportPreview, PriceListRow } from '../domain/pricing';
import type { CompanyCode, CountSchedule, ListLevel, PriceApproval, PriceChange, Settings, User, UserRole } from '../types';
import type { PriceCheck } from '../domain/pricing';
import { toPriceCheck, type OrderLookups } from './billingViews';
import type { ApiCreditOverride, ApiPriceReview, ApiSchedule, ApiStockTake, ApiSupervisorCount } from './approvals';
import type { ApiCountSheet } from './inventory';
import type { ApiAdminGodown, ApiComplianceSettings, ApiOwners, ApiPriceHistory, ApiPriceListRow, ApiPriceLists, ApiPricePreview, ApiPriceRules, ApiWmLinkRow, ApiWmLinks } from './settings';
import { RATE_CHANGE_KINDS, type ApiRateChange, type ApiRateChangePage, type RateChangeKind } from './inventoryRates';
import { resumeTargetOf, type ApiJobRun, type ApiJobs, type JobService, type ResumeTarget } from './jobs';
import { totalOf } from './paging';


// ---------------------------------------------------------------- credit and price holds

/** A credit hold in the supervisor's queue (the order itself is read for its lines). */
export interface CreditHoldRow {
  orderId: string;
  orderNo: string;
  customerId: string;
  customerName: string;
  orderAmount: number;
  reasons: string[];
  requestNote: string | null;
  createdAt: string;
}
export const toCreditHoldRow = (r: ApiCreditOverride): CreditHoldRow => ({
  orderId: r.orderId,
  orderNo: r.orderNo,
  customerId: r.customerId,
  customerName: r.customerName,
  orderAmount: r.orderAmount,
  reasons: r.reasons,
  requestNote: r.requestNote ?? null,
  createdAt: r.createdAt,
});

export interface PriceReviewView {
  check: PriceCheck;
  approval: PriceApproval | null;
  holdReasons: string[];
}
export const toPriceReview = (r: ApiPriceReview): PriceReviewView => ({
  check: toPriceCheck(r.check),
  approval: r.approval ? { by: r.approval.by, at: r.approval.at, note: r.approval.note ?? '', lines: r.approval.lines, discount: r.approval.discount } : null,
  holdReasons: r.holdReasons,
});

/** Gross margin on an order's lines: what was charged against cost, before tax (cost 0 = not known: left out). */
export function grossMargin(lines: readonly { rate: number; cost?: number; qty: number }[]): { revenue: number; cost: number; margin: number; pct: number | null } | null {
  const known = lines.filter((l) => l.cost !== undefined && l.cost > 0);
  if (known.length === 0) return null;
  const revenue = known.reduce((s, l) => s + l.rate * l.qty, 0);
  const cost = known.reduce((s, l) => s + (l.cost ?? 0) * l.qty, 0);
  const margin = Math.round((revenue - cost) * 100) / 100;
  return { revenue: Math.round(revenue * 100) / 100, cost: Math.round(cost * 100) / 100, margin, pct: revenue > 0 ? Math.round((margin / revenue) * 10000) / 100 : null };
}

// ---------------------------------------------------------------- stock-take

export type ScheduleView = CountSchedule & { godownName: string; groupId: string | null; scopeText: string; assigneeName: string; batches: number; batchesCapped: boolean; openCountNo: string | null };
export interface StockTakeView {
  /** Approved, still going into stock. */
  approving: CountView[];
  /** Approved, with variances held back. */
  held: CountView[];
  approvingCount: number;
  heldCount: number;
}

const nameOf = (id: string | null | undefined, name: string | null | undefined, lookups: OrderLookups) => name ?? (id ? (lookups.users?.get(id)?.fullName ?? id) : '');

const toSchedule = (s: ApiSchedule, lookups: OrderLookups): ScheduleView => ({
  id: s.id,
  name: s.name,
  godownId: s.godownId,
  godownName: s.godownName ?? '',
  scope: s.scope,
  itemIds: s.itemIds,
  groupId: s.groupId ?? null,
  group: s.group ?? null,
  frequency: s.frequency,
  startDate: s.startDate,
  nextDue: s.nextDue,
  assignedTo: s.assignedTo,
  active: s.active,
  createdBy: s.createdBy,
  createdAt: s.createdAt,
  scopeText: s.scopeText ?? s.name,
  assigneeName: nameOf(s.assignedTo, s.assigneeName, lookups),
  batches: s.batches ?? 0,
  batchesCapped: s.batchesCapped === true,
  openCountNo: s.openCount?.countNo ?? null,
});

const toCount = (c: ApiSupervisorCount, lookups: OrderLookups): CountView => ({
  id: c.id,
  countNo: c.countNo,
  scheduleId: c.scheduleId ?? '',
  godownId: c.godown.id,
  dueDate: c.dueDate,
  assignedTo: c.assignedTo,
  status: c.status,
  startedAt: c.startedAt,
  submittedBy: c.submittedBy ?? null,
  submittedAt: c.submittedAt ?? null,
  decidedBy: c.decidedBy ?? null,
  decidedAt: c.decidedAt ?? null,
  decisionNote: c.decisionNote ?? null,
  name: c.name,
  scope: c.scopeText,
  godown: c.godown.name,
  assigneeName: nameOf(c.assignedTo, c.assigneeName, lookups),
  decidedByName: c.decidedBy ? nameOf(c.decidedBy, c.decidedByName, lookups) : null,
  // The value of the variance only comes back for those who see cost
  varianceValue: c.varianceValue ?? null,
  lineCount: c.lineCount,
  countedLines: c.countedLines,
  varianceLines: c.varianceLines ?? 0,
  postedLines: c.postedLines ?? 0,
  heldLines: c.heldLines ?? 0,
  progress: c.progress ?? null,
  adjustments: (c.adjustments ?? []).map((a) => ({ ...a, docNo: a.docNo ?? null })),
  lines: (c.lines ?? []).map((l) => ({
    id: l.id,
    batchId: l.batchId,
    itemId: l.itemId,
    countedQty: l.countedQty,
    systemQty: l.systemQty ?? null,
    variance: l.variance ?? null,
    batchNumber: l.batchNumber,
    lot: l.lot ?? null,
    expiryDate: l.expiryDate,
    itemName: l.itemName,
    uom: l.uom,
    precision: l.uomPrecision,
    value: l.varianceValue ?? 0,
    heldReason: l.heldReason ?? null,
    postedAt: l.postedAt ?? null,
  })),
});

/** One page of counts as the screen reads them (hooks/useSupervisorPages.ts). */
export const toCounts = (rows: readonly ApiSupervisorCount[], lookups: OrderLookups = {}): CountView[] => rows.map((c) => toCount(c, lookups));

export const toCountDetail = (c: ApiCountSheet, lookups: OrderLookups = {}): CountView & { total: number; capped: boolean } => ({ ...toCount(c, lookups), ...totalOf(c.pagination) });

export const toSchedules = (rows: readonly ApiSchedule[], lookups: OrderLookups = {}): ScheduleView[] => rows.map((s) => toSchedule(s, lookups));

export const toStockTake = (t: ApiStockTake, lookups: OrderLookups = {}): StockTakeView => ({
  approving: t.approving.map((c) => toCount(c, lookups)),
  held: t.held.map((c) => toCount(c, lookups)),
  approvingCount: t.health.approving,
  heldCount: t.health.heldCounts,
});

// ---------------------------------------------------------------- godowns

export interface ManageGodownsView {
  company: { code: CompanyCode; name: string };
  godowns: { id: string; companyId: string; code: string; name: string; address: string; pincode: string; city: string; active: boolean; tallyPosting: 'MAIN_LOCATION' | 'WM_ITEMS'; movedTo?: CompanyCode | null; blockers: string[]; zones: Zone[]; binCount: number }[];
}
export const toManageGodowns = (rows: ApiAdminGodown[], company: { code: CompanyCode; name: string }): ManageGodownsView => ({
  company,
  godowns: rows.map((g) => ({
    id: g.id,
    companyId: g.companyId,
    code: g.code,
    name: g.name,
    address: g.address,
    pincode: g.pincode,
    city: g.city ?? '',
    active: g.isActive,
    tallyPosting: g.tallyPosting,
    movedTo: g.movedTo ?? null,
    blockers: g.blockers ?? [],
    zones: (g.zones ?? []).filter(isZone),
    binCount: g.binCount ?? 0,
  })),
});

// ---------------------------------------------------------------- price lists

export interface PriceListsView {
  rows: PriceListRow[];
  /** Every item, and per list the items with no price in force: page 1's (null on a page read by cursor). */
  total: number | null;
  /** The columns, in their order: the book's active price lists. */
  levels: { id: string; code: ListLevel; name: string }[];
  blank: Record<ListLevel, number> | null;
  date: string;
}

const toPriceListRow = (r: ApiPriceListRow): PriceListRow => ({
  item: {
    id: r.item.id,
    sku: r.item.sku,
    name: r.item.name,
    tallyName: r.item.tallyName ?? null,
    brand: r.item.brand ?? null,
    category: r.item.category ?? null,
    primaryUom: r.item.primaryUom,
    gstRate: r.item.gstRate,
    mrp: r.item.mrp,
    dormant: r.item.dormant,
    shortCode: r.item.shortCode ?? null,
  },
  levels: Object.fromEntries(
    Object.entries(r.levels).map(([l, c]) => {
      const source = c.source === 'SEED' || c.source === 'SAMPLES' || c.source === 'MANUAL' || c.source === 'CSV' ? c.source : null;
      return [l, { price: c.price, effectiveFrom: c.effectiveFrom ?? null, source, sampledAt: c.sampledAt ?? null, scheduled: c.scheduled ?? null }];
    }),
  ) as PriceListRow['levels'],
  customerPrices: r.customerPrices ?? 0,
});

export const toPriceLists = (p: ApiPriceLists): PriceListsView => ({
  rows: p.rows.map(toPriceListRow),
  total: p.total,
  levels: p.levels,
  blank: p.blank,
  date: p.date,
});

export interface PriceHistoryView {
  item: { id: string; name: string; sku: string };
  origins: { level: ListLevel; price: number | null; source: string | null; sampledAt: string | null }[];
  changes: (PriceChange & { customerName: string | null; byName: string })[];
}
export const toPriceHistory = (h: ApiPriceHistory, lookups: OrderLookups = {}): PriceHistoryView => ({
  item: h.item,
  origins: h.origins.map((o) => ({ level: o.level, price: o.price, source: o.source ?? null, sampledAt: o.sampledAt ?? null })),
  changes: h.items.map((c) => ({
    id: c.id,
    itemId: c.itemId,
    priceLevel: c.priceLevel ?? null,
    customerId: c.customerId ?? null,
    oldPrice: c.oldPrice,
    newPrice: c.newPrice,
    effectiveFrom: c.effectiveFrom ?? null,
    reason: c.reason ?? null,
    source: c.source === 'CSV' ? 'CSV' : 'MANUAL',
    by: c.by,
    at: c.at,
    customerName: c.customerName ?? null,
    byName: lookups.users?.get(c.by)?.fullName ?? c.by,
  })),
});

export const toPricePreview = (p: ApiPricePreview): PriceImportPreview => ({
  valid: p.valid,
  invalid: p.invalid,
  changes: p.changes,
  unchanged: p.unchanged,
  rows: p.items.map((r) => ({ line: r.line, ok: r.ok, error: r.error ?? null, itemId: r.itemId ?? null, item: r.item, changes: r.changes.map((c) => ({ level: c.level, old: c.old, price: c.price, effectiveFrom: c.effectiveFrom })) })),
});

// ---------------------------------------------------------------- collection owners

/** An owner's receivables as GET /owners sums them: `customers` with dues and the five `buckets` (not yet due, then days past due). */
export interface OwnerTotalsView {
  outstanding: number;
  overdue: number;
  customers?: number | null;
  buckets?: number[] | null;
}
export interface OwnersView {
  owners: { id: string; name: string; title: string | null; tallyGroup: string; staffUserId: string | null; staff: User | null; active: boolean; deactivatedAt: string | null; deactivateReason: string | null; customerCount: number; totals: OwnerTotalsView }[];
  unassigned: { customerCount: number; totals: OwnerTotalsView | null };
}
export const toOwners = (o: ApiOwners, lookups: OrderLookups = {}): OwnersView => ({
  owners: o.items.map((r) => ({
    id: r.id,
    name: r.name,
    title: r.title ?? null,
    tallyGroup: r.tallyGroup,
    staffUserId: r.staffUserId ?? null,
    staff: r.staff ? (lookups.users?.get(r.staff.id) ?? { id: r.staff.id, username: r.staff.id, fullName: r.staff.fullName, roles: [] as UserRole[], phone: '' }) : null,
    active: r.active,
    deactivatedAt: r.deactivatedAt ?? null,
    deactivateReason: r.deactivateReason ?? null,
    customerCount: r.customerCount,
    totals: r.totals,
  })),
  unassigned: o.unassigned,
});

// ---------------------------------------------------------------- the company's rules

/** The order service's defaults, for a reader who cannot see the price rules (they apply only to billing). */
const PRICE_RULE_DEFAULTS: ApiPriceRules = { rateCutHoldPct: 5, minMarginPct: 3, discountLimitAmount: 500, discountLimitPct: 2, discountLedger: '', freightLedger: '' };

export const toSettings = (s: ApiComplianceSettings & Partial<ApiPriceRules> & { priceRulesLoaded?: boolean }): Settings => ({
  priceRulesLoaded: s.priceRulesLoaded === true,
  creditWarnPct: s.creditWarnPct,
  overdueGraceDays: s.overdueGraceDays,
  ewayThreshold: s.ewayThreshold,
  companyStateCode: s.companyStateCode ?? '',
  invoicingCompanyCode: s.invoicingCompanyCode,
  nearExpiryDays: s.nearExpiryDays,
  rateAlertPct: s.rateAlertPct ?? 10,
  changeFloat: s.changeFloat,
  poApprovalLimit: s.poApprovalLimit,
  rateCutHoldPct: s.rateCutHoldPct ?? PRICE_RULE_DEFAULTS.rateCutHoldPct,
  minMarginPct: s.minMarginPct ?? PRICE_RULE_DEFAULTS.minMarginPct,
  discountLimitAmount: s.discountLimitAmount ?? PRICE_RULE_DEFAULTS.discountLimitAmount,
  discountLimitPct: s.discountLimitPct ?? PRICE_RULE_DEFAULTS.discountLimitPct,
  discountLedger: s.discountLedger ?? PRICE_RULE_DEFAULTS.discountLedger,
  freightLedger: s.freightLedger ?? PRICE_RULE_DEFAULTS.freightLedger,
  creditNoteLimit: s.creditNoteLimit,
  pettyCashLimit: s.pettyCashLimit,
  officeCashLedger: s.officeCashLedger,
  mdCashLedger: s.mdCashLedger,
  gstCallLimit: s.gstCallLimit ?? 1500,
});

// ---------------------------------------------------------------- World Market links

/**
 * One product's WM- link on the review screen. Its GST rate and unit precision come with the row since the 19 Nov 2026 update; from
 * an older service, from the loaded items instead (null and 3 places until they load).
 */
export interface WmLinkView extends Omit<ApiWmLinkRow, 'mainTallyName' | 'note' | 'gstRate' | 'uomPrecision'> {
  mainTallyName: string | null;
  note: string | null;
  gstRate: number | null;
  precision: number;
}
export interface WmLinksView {
  applies: boolean;
  counts: ApiWmLinks['counts'];
  rows: WmLinkView[];
}
export const toWmLinks = (w: ApiWmLinks, lookups: OrderLookups): WmLinksView => ({
  applies: w.applies,
  counts: w.counts,
  rows: w.rows.map((r) => {
    const item = lookups.items?.get(r.itemId);
    const { gstRate, uomPrecision, ...rest } = r;
    return { ...rest, mainTallyName: r.mainTallyName ?? null, note: r.note ?? null, gstRate: gstRate ?? item?.gstRate ?? null, precision: uomPrecision ?? item?.uomPrecision ?? 3 };
  }),
});

// ---------------------------------------------------------------- release 0.1.0, step 3: the rate-change log (A9)

/** One rate change as Supervisor > Rate changes reads it. Rates null with `ratesHidden` for a purchase cost read without cost. */
export interface RateChangeRowView {
  id: string;
  /** The kind when this app knows it; else null and the service's own word in `kindRaw`. */
  kind: RateChangeKind | null;
  kindRaw: string;
  itemId: string;
  itemName: string;
  /** The price list's name ("Cash & Carry"), when the change was to a list. */
  priceLevel: string | null;
  customerId: string | null;
  customerName: string | null;
  oldRate: number | null;
  newRate: number | null;
  ratesHidden: boolean;
  pct: number | null;
  reason: string | null;
  effectiveFrom: string;
  documentRef: string | null;
  big: boolean;
  at: string;
  /** Who made the change, as the service names it (a service or an unknown id as given). */
  byName: string;
  seenAt: string | null;
  /** Who marked it seen; null while unseen. */
  seenByName: string | null;
  /** PURCHASE_COST with pricing:cost_view: each list's price now and its margin at the new cost; null otherwise. */
  margins: { level: string; price: number | null; marginPct: number | null }[] | null;
}

export interface RateChangePageView {
  rows: RateChangeRowView[];
  nextCursor: string | null;
}

export const toRateChange = (r: ApiRateChange): RateChangeRowView => ({
  id: r.id,
  kind: RATE_CHANGE_KINDS.find((k) => k === r.kind) ?? null,
  kindRaw: r.kind,
  itemId: r.itemId,
  itemName: r.itemName,
  priceLevel: r.priceLevel ?? null,
  customerId: r.customerId ?? null,
  customerName: r.customerName ?? null,
  oldRate: r.oldRate,
  newRate: r.newRate,
  ratesHidden: r.ratesHidden,
  pct: r.pct,
  reason: r.reason ?? null,
  effectiveFrom: r.effectiveFrom,
  documentRef: r.documentRef ?? null,
  big: r.big,
  at: r.at,
  byName: r.byName,
  seenAt: r.seenAt ?? null,
  seenByName: r.seenByName,
  margins: r.margins ? r.margins.map((m) => ({ level: m.level, price: m.price, marginPct: m.marginPct })) : null,
});

export const toRateChangePage = (p: ApiRateChangePage): RateChangePageView => ({ rows: p.items.map(toRateChange), nextCursor: p.nextCursor });

// ---------------------------------------------------------------- release 0.1.0: each service's background jobs

/** A parked cursor, chunk, broadcast or notice, with the route that resumes it (null when none can from here). */
export interface ParkedView {
  kind: string;
  key: string;
  attempts: number;
  errorCode: string | null;
  parkedAt: string | null;
  /** When the park alert went out; null while it is still being sent. */
  alertedAt: string | null;
  /** The book of a notification park (a broadcast or notice belongs to one). */
  companyId: string | null;
  resume: ResumeTarget | null;
}

export interface JobRunView {
  id: string;
  runKey: string;
  status: string;
  startedAt: string | null;
  finishedAt: string | null;
  /** Null where the job keeps no running total (notification's fan-out): shown as nothing, never 0. */
  rows: number | null;
  /** Cursors (partitions), and how many are done. */
  cursors: number;
  cursorsDone: number;
  /** Chunks by status (PENDING, IN_PROGRESS, DONE, PARKED…), as the runner counts them. */
  chunks: { status: string; count: number }[];
  /** The largest lag of its open cursors, or the queue's own (notification); null when none is known. */
  lagSeconds: number | null;
  parked: ParkedView[];
  parkedMore: boolean;
}

export interface JobsView {
  service: JobService;
  jobs: { job: string; runs: JobRunView[] }[];
  /** Parked work in every job's runs shown. */
  parkedCount: number;
}

const lagOf = (r: ApiJobRun): number | null => {
  const lags = [r.lagSeconds, ...r.cursors.map((c) => c.lagSeconds)].filter((n): n is number => typeof n === 'number');
  return lags.length ? Math.max(...lags) : null;
};

export function toJobsView(service: JobService, a: ApiJobs): JobsView {
  const jobs = a.jobs.map((j) => ({
    job: j.job,
    runs: j.runs.map(
      (r): JobRunView => ({
        id: r.id,
        runKey: r.runKey,
        status: r.status,
        startedAt: r.startedAt ?? null,
        finishedAt: r.finishedAt ?? null,
        rows: r.rows,
        cursors: r.cursors.length,
        cursorsDone: r.cursors.filter((c) => c.done).length,
        chunks: Object.entries(r.chunks).map(([status, count]) => ({ status, count })),
        lagSeconds: lagOf(r),
        parked: r.parked.map((p) => ({
          kind: p.kind,
          key: String(p.key),
          attempts: p.attempts,
          errorCode: p.lastErrorCode ?? null,
          parkedAt: p.parkedAt ?? null,
          alertedAt: p.alertedAt ?? null,
          companyId: p.companyId ?? null,
          resume: resumeTargetOf(service, r.id, p),
        })),
        parkedMore: r.parkedMore === true,
      }),
    ),
  }));
  return { service, jobs, parkedCount: jobs.reduce((n, j) => n + j.runs.reduce((m, r) => m + r.parked.length, 0), 0) };
}
