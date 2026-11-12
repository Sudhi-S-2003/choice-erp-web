// Management dashboard (blueprint Module K): sales, margin, collections, receivables ageing, order
// flow, godown health, fleet, staff and exceptions — computed live from the same store as every desk.
// Margin uses each item's lastPurchaseRate, a DEMO cost estimate until Tally purchase rates sync.
import { round2, round3 } from '../lib/calc';
import type { AuditEvent, CreditNote, CreditNoteKind, CustomerType, Database, DamageCategory, DiscrepancyReason, SalesOrder } from '../types';
import { ageingBuckets, receivables } from './collections';
import { totalsByOwner } from './owners';
import { cashCustody, drawerExpected } from './counter';
import { CREDIT_NOTE_KIND_LABEL } from './creditNotes';
import { STOCK_DOC_KIND_LABEL, STOCK_DOC_REASON_LABEL, STOCK_DOC_SOURCE_LABEL, STOCK_DOC_STATUS_LABEL } from './stockDocs';
import { officeCashBalance } from './officeCash';
import { ageBills } from './credit';
import { getDb } from './db';
import { localDate } from './orders';
import { payablesSummary } from './payables';
import { onOrderByItem } from './purchase';
import { DEMO_BY_NAME } from '../data/demoAccess';
import { heldByName } from './roles';
import { availableQty } from './stock';
import { tripCash } from './views';
import { costOf, marginRows } from './pricing';

export type DashboardPeriod = 'TODAY' | 'MTD' | 'L30';

const DAY_MS = 24 * 60 * 60 * 1000;
const CUSTOMER_TYPES: CustomerType[] = ['HORECA', 'SUPERMARKET', 'RETAIL', 'WALKIN'];

/** First business date (YYYY-MM-DD) inside the period. */
export function periodStart(period: DashboardPeriod, now = new Date()) {
  if (period === 'TODAY') return localDate(now);
  if (period === 'MTD') return localDate(new Date(now.getFullYear(), now.getMonth(), 1));
  return localDate(new Date(now.getTime() - 29 * DAY_MS));
}

const dayOf = (iso: string) => localDate(new Date(iso));
const since = (iso: string | null | undefined, from: string) => !!iso && dayOf(iso) >= from;

export const isInvoiced = (o: SalesOrder) => !!o.invoiceNo && !!o.invoicedAt && o.status !== 'CANCELLED';

/**
 * Gross margin on taxable value (GST, freight and the A3 after-tax discount excluded) against cost. A3: cost is the
 * last purchase rate in the book (supplier bills, accepted receiving notes), else the item's purchase rate.
 */
export function marginOf(db: Readonly<Database>, orders: SalesOrder[], credits: readonly CreditNote[] = []) {
  let revenue = 0;
  let cost = 0;
  for (const o of orders) {
    for (const l of o.items) {
      revenue += l.taxableAmount;
      cost += l.requestedQty * costOf(db, l.itemId);
    }
  }
  // A4: net of credit notes: returned goods take their value and cost back out, a value-only note value only.
  for (const n of credits) {
    for (const l of n.lines) {
      revenue -= l.taxableAmount;
      cost -= ((l.qty ?? 0) - (l.notReceivedQty ?? 0)) * costOf(db, l.itemId);
    }
  }
  revenue = round2(revenue);
  cost = round2(cost);
  const margin = round2(revenue - cost);
  return { revenue, cost, margin, pct: revenue > 0 ? round2((margin / revenue) * 100) : null };
}

/** On time = delivered on or before the customer's wanted-by date. */
export function onTimeStats(orders: Pick<SalesOrder, 'deliveredAt' | 'wantedBy'>[]) {
  const delivered = orders.filter((o) => o.deliveredAt);
  const onTime = delivered.filter((o) => dayOf(o.deliveredAt!) <= o.wantedBy).length;
  return { delivered: delivered.length, onTime, late: delivered.length - onTime, pct: delivered.length ? round2((onTime / delivered.length) * 100) : null };
}

export const isLate = (o: Pick<SalesOrder, 'deliveredAt' | 'wantedBy'>) => !!o.deliveredAt && dayOf(o.deliveredAt) > o.wantedBy;

/**
 * Average minutes between lifecycle stamps in the audit log: first submit → final verify →
 * dispatch (C1: billing's release, where the invoice is minted) → delivery. A segment counts when
 * its closing stamp falls in the period.
 */
export function stageTimes(audit: AuditEvent[], from: string) {
  const byOrder = new Map<string, AuditEvent[]>();
  for (const e of audit) if (e.orderId) byOrder.set(e.orderId, [...(byOrder.get(e.orderId) ?? []), e]);
  const segs = { billedToVerified: [] as number[], verifiedToDispatched: [] as number[], dispatchedToDelivered: [] as number[] };
  const first = (es: AuditEvent[], a: string) => es.filter((e) => e.action === a).sort((x, y) => x.at.localeCompare(y.at))[0]?.at;
  const last = (es: AuditEvent[], a: string) => es.filter((e) => e.action === a).sort((x, y) => y.at.localeCompare(x.at))[0]?.at;
  const add = (list: number[], start?: string, end?: string) => {
    if (start && end && end >= start && dayOf(end) >= from) list.push((new Date(end).getTime() - new Date(start).getTime()) / 60000);
  };
  for (const es of byOrder.values()) {
    const submitted = first(es, 'SUBMITTED');
    const verified = last(es, 'VERIFIED');
    const dispatched = first(es, 'ASSIGNED_TO_VEHICLE');
    const delivered = first(es, 'DELIVERED');
    add(segs.billedToVerified, submitted, verified);
    add(segs.verifiedToDispatched, verified, dispatched);
    add(segs.dispatchedToDelivered, dispatched, delivered);
  }
  const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((s, x) => s + x, 0) / xs.length) : null);
  return {
    billedToVerified: { minutes: avg(segs.billedToVerified), orders: segs.billedToVerified.length },
    verifiedToDispatched: { minutes: avg(segs.verifiedToDispatched), orders: segs.verifiedToDispatched.length },
    dispatchedToDelivered: { minutes: avg(segs.dispatchedToDelivered), orders: segs.dispatchedToDelivered.length },
  };
}

const sumBy = <T>(xs: T[], f: (x: T) => number) => round2(xs.reduce((s, x) => s + f(x), 0));

/** Days from `now` to a batch's expiry date: fractional, negative once it has expired. */
export const daysToExpiry = (expiry: string, now = new Date()) => (new Date(expiry).getTime() - now.getTime()) / DAY_MS;

/** The near-expiry rule shared by the dashboard, godown alerts and the stock report (expired batches count too). */
export const isNearExpiry = (expiry: string, nearExpiryDays: number, now = new Date()) => daysToExpiry(expiry, now) <= nearExpiryDays;

export type ExpiryState = 'Expired' | 'Near expiry' | 'OK';

/** Expired, near expiry (within settings.nearExpiryDays) or OK — the label the reports and godown alerts use. */
export function expiryState(expiry: string, nearExpiryDays: number, now = new Date()): ExpiryState {
  if (daysToExpiry(expiry, now) < 0) return 'Expired';
  return isNearExpiry(expiry, nearExpiryDays, now) ? 'Near expiry' : 'OK';
}

/**
 * Items whose available stock across both godowns is at or below their reorder level, most critical
 * first. E: `onOrder` is what sent / partly received POs still have pending for the item.
 */
export function lowStockItems(db: Readonly<Database>) {
  return itemStockLevels(db)
    .filter((i) => i.reorderLevel > 0 && i.available <= i.reorderLevel) // A1: 0 = no reorder level set (real data)
    .sort((a, b) => a.available / (a.reorderLevel || 1) - b.available / (b.reorderLevel || 1));
}

/** Every item's available stock across both godowns, its reorder level and what is on order. */
export function itemStockLevels(db: Readonly<Database>) {
  const onOrder = onOrderByItem(db);
  return db.items.map((i) => {
    const available = round3(db.batches.filter((b) => b.itemId === i.id).reduce((s, b) => s + availableQty(b), 0));
    return { id: i.id, sku: i.sku, name: i.name, uom: i.primaryUom, precision: i.uomPrecision, available, reorderLevel: i.reorderLevel, onOrder: onOrder.get(i.id) ?? 0 };
  });
}

export function buildDashboard(db: Database, period: DashboardPeriod = 'MTD', now = new Date()) {
  const today = localDate(now);
  const from = periodStart(period, now);
  const monthStart = periodStart('MTD', now);
  const typeOf = new Map(db.customers.map((c) => [c.id, c.customerType]));
  const rateOf = (itemId: string) => db.items.find((i) => i.id === itemId)?.lastPurchaseRate ?? 0;
  const userName = (id: string) => db.users.find((u) => u.id === id)?.fullName ?? id;

  // --- Sales, margin & collections -------------------------------------------------------
  const invoices = db.orders.filter(isInvoiced);
  const invToday = invoices.filter((o) => since(o.invoicedAt, today));
  const invMtd = invoices.filter((o) => since(o.invoicedAt, monthStart));
  const rcptToday = db.receipts.filter((r) => since(r.createdAt, today));
  const rcptMtd = db.receipts.filter((r) => since(r.createdAt, monthStart));
  const aged = ageBills(db.bills, now);
  const overdue = aged.filter((b) => b.overdueDays > 0);
  // A4: credit notes net the sales, the trend, the type split and the margin views (gross and returns are shown beside them).
  const issued = db.creditNotes.filter((n) => n.status === 'ISSUED');
  const cnToday = issued.filter((n) => since(n.issuedAt, today));
  const cnMtd = issued.filter((n) => since(n.issuedAt, monthStart));
  const cnPeriod = issued.filter((n) => since(n.issuedAt, from));

  const kpis = {
    salesToday: round2(sumBy(invToday, (o) => o.grandTotal) - sumBy(cnToday, (n) => n.total)),
    invoicesToday: invToday.length,
    salesMtd: round2(sumBy(invMtd, (o) => o.grandTotal) - sumBy(cnMtd, (n) => n.total)),
    invoicesMtd: invMtd.length,
    grossMtd: sumBy(invMtd, (o) => o.grandTotal),
    returnsMtd: sumBy(cnMtd, (n) => n.total),
    returnsToday: sumBy(cnToday, (n) => n.total),
    marginToday: marginOf(db, invToday, cnToday),
    marginMtd: marginOf(db, invMtd, cnMtd),
    collectionsToday: sumBy(rcptToday, (r) => r.total),
    receiptsToday: rcptToday.length,
    collectionsMtd: sumBy(rcptMtd, (r) => r.total),
    receivables: sumBy(db.customers, (c) => c.currentOutstanding),
    overdue: sumBy(overdue, (b) => b.pending),
    overdueCustomers: new Set(overdue.map((b) => b.customerId)).size,
  };

  // --- 14-day trend, split by customer type ------------------------------------------------
  const trend = Array.from({ length: 14 }, (_, i) => {
    const date = localDate(new Date(now.getTime() - (13 - i) * DAY_MS));
    const day = invoices.filter((o) => dayOf(o.invoicedAt!) === date);
    const dayCn = issued.filter((n) => dayOf(n.issuedAt!) === date);
    const byType = Object.fromEntries(
      CUSTOMER_TYPES.map((t) => [t, round2(sumBy(day.filter((o) => typeOf.get(o.customerId) === t), (o) => o.grandTotal) - sumBy(dayCn.filter((n) => typeOf.get(n.customerId) === t), (n) => n.total))]),
    ) as Record<CustomerType, number>;
    return { date, total: round2(sumBy(day, (o) => o.grandTotal) - sumBy(dayCn, (n) => n.total)), invoices: day.length, byType };
  });
  const periodInvoices = invoices.filter((o) => since(o.invoicedAt, from));
  const typeSplit = CUSTOMER_TYPES.map((t) => {
    const os = periodInvoices.filter((o) => typeOf.get(o.customerId) === t);
    const ns = cnPeriod.filter((n) => typeOf.get(n.customerId) === t);
    return { type: t, total: round2(sumBy(os, (o) => o.grandTotal) - sumBy(ns, (n) => n.total)), invoices: os.length, margin: marginOf(db, os, ns) };
  });
  // A3: margin by item, brand and customer for the period (the MD and the supervisor; lowest margin first).
  const marginViews = { ITEM: marginRows(db, periodInvoices, 'ITEM', cnPeriod), BRAND: marginRows(db, periodInvoices, 'BRAND', cnPeriod), CUSTOMER: marginRows(db, periodInvoices, 'CUSTOMER', cnPeriod) };
  const discountsGiven = { total: sumBy(periodInvoices, (o) => o.discountAmount ?? 0), invoices: periodInvoices.filter((o) => (o.discountAmount ?? 0) > 0).length };

  // --- Receivables ------------------------------------------------------------------------
  const ageing = ageingBuckets(aged);
  const receivableRows = receivables(db, now);
  const topRisk = receivableRows
    .filter((r) => r.overdueAmount > 0)
    .sort((a, b) => b.riskScore - a.riskScore)
    .slice(0, 5);
  // A2: receivables and overdue per collection owner (owners with nothing due are left out).
  const byOwner = totalsByOwner(db, receivableRows).filter((t) => t.outstanding !== 0 || t.overdue !== 0);

  // --- Order flow ---------------------------------------------------------------------------
  const byStatus: Partial<Record<SalesOrder['status'], number>> = {};
  for (const o of db.orders) byStatus[o.status] = (byStatus[o.status] ?? 0) + 1;
  const deliveredInPeriod = db.orders.filter((o) => since(o.deliveredAt, from));
  const flow = { byStatus, stageTimes: stageTimes(db.audit, from), onTime: onTimeStats(deliveredInPeriod) };

  // --- Godown health ------------------------------------------------------------------------
  const nearExpiry = (expiry: string) => isNearExpiry(expiry, db.settings.nearExpiryDays, now);
  const godowns = db.godowns.map((g) => {
    const batches = db.batches.filter((b) => b.godownId === g.id);
    return {
      godown: g,
      stockValue: sumBy(batches, (b) => b.qtyPhysical * rateOf(b.itemId)),
      quarantinedValue: sumBy(batches, (b) => b.qtyQuarantinedDamaged * rateOf(b.itemId)),
      nearExpiryValue: sumBy(batches.filter((b) => nearExpiry(b.expiryDate)), (b) => (b.qtyPhysical - b.qtyQuarantinedDamaged) * rateOf(b.itemId)),
      nearExpiryBatches: batches.filter((b) => nearExpiry(b.expiryDate) && b.qtyPhysical - b.qtyQuarantinedDamaged > 0).length,
    };
  });
  const lowStock = lowStockItems(db);

  // --- Fleet --------------------------------------------------------------------------------
  const holding = db.trips
    .filter((t) => (t.status === 'OUT_FOR_DELIVERY' || t.status === 'TRIP_CLOSED') && !db.cashHandovers.some((h) => h.tripId === t.id))
    .map((t) => ({ tripId: t.id, tripNumber: t.tripNumber, status: t.status, driverId: t.driverId, driver: userName(t.driverId), amount: tripCash(db, t.id) }))
    .filter((h) => h.amount > 0);
  // C2: cash not yet with billing, per person — drivers, and collectors who have not handed it over.
  const custody = cashCustody(db);
  const closedToday = db.trips.filter((t) => since(t.closedAt, today));
  const fleet = {
    vehicles: db.vehicles.length,
    tripsOnRoad: db.trips.filter((t) => t.status === 'OUT_FOR_DELIVERY').length,
    tripsStaged: db.trips.filter((t) => t.status === 'STAGED').length,
    /** C1: assigned trips still loading or waiting for release. */
    tripsLoading: db.trips.filter((t) => t.status === 'LOADING' || t.status === 'LOAD_CHECKED').length,
    tripsClosedToday: closedToday.length,
    kmToday: sumBy(closedToday, (t) => t.totalDistance ?? 0),
    cashWithDrivers: sumBy(holding, (h) => h.amount),
    cashWithCollectors: sumBy(custody.filter((c) => c.kind === 'COLLECTOR'), (c) => c.amount),
    holding,
    custody,
  };

  // --- Staff (period) -----------------------------------------------------------------------
  const events = db.audit.filter((e) => since(e.at, from));
  // Who does each job: whoever's role names the job's permission (by name, so not the supervisor's wildcard), as the
  // backend's dashboard picks its crew (analytics CREW_PERMISSION)
  const staff = {
    billing: db.users
      .filter((u) => heldByName(u, DEMO_BY_NAME.billingWork))
      .map((u) => {
        const raised = db.orders.filter((o) => o.billingAgentId === u.id && since(o.createdAt, from) && o.status !== 'DRAFT' && o.status !== 'CANCELLED');
        const billed = periodInvoices.filter((o) => o.billingAgentId === u.id);
        return { user: u, orders: raised.length, invoices: billed.length, value: sumBy(billed, (o) => o.grandTotal) };
      }),
    checkers: db.users
      .filter((u) => heldByName(u, DEMO_BY_NAME.pickWork))
      .map((u) => {
        const mine = events.filter((e) => e.userId === u.id);
        const picks = mine.filter((e) => e.action === 'VERIFIED' || e.action === 'DISCREPANCY_FLAGGED').length;
        const flagged = mine.filter((e) => e.action === 'DISCREPANCY_FLAGGED').length;
        return { user: u, picks, flagged, ratePct: picks ? round2((flagged / picks) * 100) : null };
      }),
    drivers: db.users
      .filter((u) => heldByName(u, DEMO_BY_NAME.driverWork))
      .map((u) => {
        const drops = deliveredInPeriod.filter((o) => o.deliveredByDriverId === u.id);
        const trips = db.trips.filter((t) => t.driverId === u.id && since(t.closedAt, from));
        return { user: u, deliveries: drops.length, onTimePct: onTimeStats(drops).pct, trips: trips.length, km: sumBy(trips, (t) => t.totalDistance ?? 0) };
      }),
  };

  // --- Exceptions (period) -----------------------------------------------------------------
  const overrideIds = new Set(events.filter((e) => e.action === 'CREDIT_OVERRIDE_APPROVED').map((e) => e.orderId));
  const overrides = db.orders.filter((o) => overrideIds.has(o.id));
  const discrepancies = db.discrepancies.filter((d) => since(d.at, from));
  const damage = db.damageLogs.filter((l) => since(l.loggedAt, from));
  const closings = db.counterClosings.filter((c) => c.date >= from);
  const batchItem = (batchId: string) => db.batches.find((b) => b.id === batchId)?.itemId ?? '';
  // D: supervisor trip overrides and vehicles taken from a yard other than the one on record.
  const tripOverrides = events.filter((e) => e.action === 'STOP_ADDED' || e.action === 'STOP_REMOVED' || e.action === 'STOP_MOVED');
  const mismatches = events.filter((e) => e.action === 'YARD_MISMATCH');
  const exceptions = {
    tripOverrides: {
      count: tripOverrides.length,
      added: tripOverrides.filter((e) => e.action === 'STOP_ADDED').length,
      removed: tripOverrides.filter((e) => e.action === 'STOP_REMOVED').length,
      moved: tripOverrides.filter((e) => e.action === 'STOP_MOVED').length,
    },
    locationMismatches: { count: mismatches.length, latest: mismatches.map((e) => e.detail).slice(-3).reverse() },
    creditOverrides: { count: overrides.length, value: sumBy(overrides, (o) => o.creditApprovedAmount ?? o.grandTotal) },
    creditHolds: byStatus.CREDIT_HOLD ?? 0,
    discrepancies: (['SHORTAGE', 'DAMAGED', 'EXPIRED', 'WRONG_BRAND_BATCH'] as DiscrepancyReason[]).map((reason) => {
      const ds = discrepancies.filter((d) => d.reason === reason);
      return { reason, count: ds.length, value: sumBy(ds, (d) => (d.requestedQty - d.verifiedQty) * rateOf(d.itemId)) };
    }),
    damage: (['PEST_DAMAGE', 'CARTON_CRUSHED', 'LEAKING', 'SEAL_BROKEN', 'EXPIRED'] as DamageCategory[]).map((category) => {
      const ls = damage.filter((l) => l.category === category);
      return { category, count: ls.length, value: sumBy(ls, (l) => l.quantity * rateOf(batchItem(l.batchId))) };
    }),
    cashVariance: {
      closings: closings.length,
      withVariance: closings.filter((c) => c.variance !== 0).length,
      shortage: sumBy(closings.filter((c) => c.variance < 0), (c) => c.variance),
      excess: sumBy(closings.filter((c) => c.variance > 0), (c) => c.variance),
    },
  };

  // --- E: purchase & stock-take (live; existing tiles above are unchanged) -------------------
  const payable = payablesSummary(db, now);
  const purchase = {
    payables: payable.total,
    payablesOverdue: payable.overdue,
    overdueSuppliers: payable.overdueSuppliers,
    payablesAgeing: payable.buckets,
    posAwaitingApproval: db.purchaseOrders.filter((p) => p.status === 'AWAITING_APPROVAL').length,
    posAwaitingApprovalValue: sumBy(db.purchaseOrders.filter((p) => p.status === 'AWAITING_APPROVAL'), (p) => p.grandTotal),
    grnsAwaitingInspection: db.goodsReceipts.filter((g) => g.status === 'AWAITING_INSPECTION').length,
    billsAwaitingAcceptance: db.purchaseBills.filter((b) => b.status === 'AWAITING_ACCEPTANCE').length,
    countsAwaitingApproval: db.stockCounts.filter((c) => c.status === 'AWAITING_APPROVAL').length,
  };

  // --- A4: returns, stock documents and the cash position -------------------------------------
  const gross = sumBy(periodInvoices, (o) => o.grandTotal);
  const returnsValue = sumBy(cnPeriod, (n) => n.total);
  const openReturns = db.returnInspections.filter((r) => r.status === 'AWAITING_INSPECTION');
  const notReceived = db.returnInspections.filter((r) => r.notReceivedQty > 0);
  const returns = {
    gross,
    returns: returnsValue,
    net: round2(gross - returnsValue),
    pct: gross > 0 ? round2((returnsValue / gross) * 100) : null,
    notes: cnPeriod.length,
    byKind: (['GOODS_RETURN', 'PRICE_CORRECTION', 'ON_ACCOUNT'] as CreditNoteKind[]).map((kind) => {
      const ns = cnPeriod.filter((n) => n.kind === kind);
      return { kind, label: CREDIT_NOTE_KIND_LABEL[kind], count: ns.length, value: sumBy(ns, (n) => n.total) };
    }),
    awaitingApproval: db.creditNotes.filter((n) => n.status === 'AWAITING_APPROVAL').length,
    awaitingApprovalValue: sumBy(db.creditNotes.filter((n) => n.status === 'AWAITING_APPROVAL'), (n) => n.total),
    withGodown: openReturns.length,
    notReceived: notReceived.length,
    notReceivedOpen: notReceived.filter((r) => !r.flagAckAt).length,
    onAccount: sumBy(issued, (n) => n.onAccount),
  };
  const periodDocs = db.stockDocs.filter((d) => since(d.createdAt, from));
  const posted = periodDocs.filter((d) => d.status === 'POSTED');
  const docValue = (ds: typeof posted) => sumBy(ds.flatMap((d) => d.lines), (l) => l.value ?? 0);
  const stockDocs = {
    adjustments: { count: posted.filter((d) => d.kind === 'ADJUSTMENT').length, auto: posted.filter((d) => d.kind === 'ADJUSTMENT' && d.source !== 'MANUAL').length, value: docValue(posted.filter((d) => d.kind === 'ADJUSTMENT')) },
    writeOffs: { count: posted.filter((d) => d.kind === 'WRITE_OFF').length, value: docValue(posted.filter((d) => d.kind === 'WRITE_OFF')) },
    releases: { count: posted.filter((d) => d.kind === 'RELEASE').length, value: docValue(posted.filter((d) => d.kind === 'RELEASE')) },
    waiting: db.stockDocs.filter((d) => d.status === 'AWAITING_APPROVAL').length,
    /** Every manual document in the period, whatever became of it (the MD sees each one). */
    manual: periodDocs
      .filter((d) => d.source === 'MANUAL')
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((d) => ({
        id: d.id, docNo: d.docNo, kind: STOCK_DOC_KIND_LABEL[d.kind], source: STOCK_DOC_SOURCE_LABEL[d.source], status: d.status, statusLabel: STOCK_DOC_STATUS_LABEL[d.status], reason: STOCK_DOC_REASON_LABEL[d.reason], createdAt: d.createdAt,
        godown: db.godowns.find((g) => g.id === d.godownId)?.name ?? '',
        lines: d.lines.map((l) => `${db.items.find((i) => i.id === l.itemId)?.name ?? ''} ${d.kind === 'ADJUSTMENT' && l.qty > 0 ? '+' : ''}${l.qty}`).join(', '),
        value: d.status === 'POSTED' ? sumBy(d.lines, (l) => l.value ?? 0) : null,
      })),
  };
  const movesIn = db.officeCash.filter((e) => e.date >= from);
  const outOf = (kind: (typeof db.officeCash)[number]['kind']) => sumBy(movesIn.filter((e) => e.kind === kind), (e) => e.cashOut);
  const cash = {
    officeBalance: officeCashBalance(db),
    /** Collected and not yet counted into office cash (the open drawer; the float stays outside). */
    inDrawer: drawerExpected(db, today),
    withDrivers: fleet.cashWithDrivers,
    withCollectors: fleet.cashWithCollectors,
    fromClosings: sumBy(movesIn.filter((e) => e.kind === 'COUNTER_CLOSING'), (e) => e.cashIn),
    toMd: outOf('CASH_TO_MD'),
    toMdVouchers: movesIn.filter((e) => e.kind === 'CASH_TO_MD').length,
    deposited: outOf('BANK_DEPOSIT'),
    withdrawn: sumBy(movesIn.filter((e) => e.kind === 'BANK_WITHDRAWAL'), (e) => e.cashIn),
    petty: outOf('PETTY_CASH'),
    pettyWaiting: db.pettyVouchers.filter((v) => v.status === 'AWAITING_APPROVAL').length,
    refunds: outOf('CREDIT_NOTE_REFUND'),
  };

  return { today, from, period, kpis, trend, typeSplit, marginViews, discountsGiven, ageing, topRisk, byOwner, flow, godowns, lowStock, fleet, staff, exceptions, purchase, returns, stockDocs, cash };
}

export type Dashboard = ReturnType<typeof buildDashboard>;

export const managementDashboard = (period: DashboardPeriod) => buildDashboard(getDb(), period);
