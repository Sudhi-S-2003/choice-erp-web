// The MD's management dashboard: the period choices, the first business date of a period, and the dashboard's
// shape (sales and margin, receivables, order flow, godown health, fleet, staff, exceptions, purchase, returns,
// stock documents and the cash position).
import type { CreditNoteKind, CustomerType, DamageCategory, DiscrepancyReason, Godown, OrderStatus, StockDocStatus, TripStatus, User } from '../types';
import type { BucketTotal, ReceivableRow } from './collections';
import { addDays, businessToday, monthStart } from '../lib/time';
import type { OwnerTotals } from './owners';
import type { MarginRow } from './pricing';

export type DashboardPeriod = 'TODAY' | 'MTD' | 'L30';

/** First business date (YYYY-MM-DD) inside the period, worked out in the business zone from `today` (its business date). */
export function periodStart(period: DashboardPeriod, today: string = businessToday()) {
  if (period === 'TODAY') return today;
  if (period === 'MTD') return monthStart(today);
  return addDays(today, -29);
}

/**
 * Gross margin on taxable value (GST, freight and the A3 after-tax discount excluded) against cost. A3: cost is the
 * last purchase rate in the book (supplier bills, accepted receiving notes), else the item's purchase rate.
 */
export interface MarginFigures {
  revenue: number;
  cost: number;
  margin: number;
  pct: number | null;
}

/** On time = delivered on or before the customer's wanted-by date. */
export interface OnTimeStats {
  delivered: number;
  onTime: number;
  late: number;
  pct: number | null;
}

/** Average minutes of one lifecycle segment, over the orders whose closing stamp falls in the period. */
export interface StageTime {
  minutes: number | null;
  orders: number;
}

/** Average minutes between lifecycle stamps: first submit → final verify → dispatch (billing's release) → delivery. */
export interface StageTimes {
  billedToVerified: StageTime;
  verifiedToDispatched: StageTime;
  dispatchedToDelivered: StageTime;
}

/** An item at or below its reorder level (available across both godowns), with what is on order. */
export interface LowStockItem {
  id: string;
  sku: string;
  name: string;
  uom: string;
  precision: number;
  available: number;
  reorderLevel: number;
  onOrder: number;
}

/** C2: cash not yet with billing, per person — a driver, or a collector who has not handed it over. */
export interface CashCustodyRow {
  userId: string;
  name: string;
  kind: 'DRIVER' | 'COLLECTOR';
  amount: number;
  trips: { tripId: string; tripNumber: string; status: string; amount: number }[];
}

export interface Dashboard {
  today: string;
  from: string;
  period: DashboardPeriod;
  kpis: {
    salesToday: number;
    invoicesToday: number;
    salesMtd: number;
    invoicesMtd: number;
    grossMtd: number;
    returnsMtd: number;
    returnsToday: number;
    marginToday: MarginFigures;
    marginMtd: MarginFigures;
    collectionsToday: number;
    receiptsToday: number;
    collectionsMtd: number;
    receivables: number;
    overdue: number;
    overdueCustomers: number;
  };
  /** 14-day trend, split by customer type. */
  trend: { date: string; total: number; invoices: number; byType: Record<CustomerType, number> }[];
  typeSplit: { type: CustomerType; total: number; invoices: number; margin: MarginFigures }[];
  /** A3: margin by item, brand and customer for the period (the MD and the supervisor; lowest margin first). */
  marginViews: Record<'ITEM' | 'BRAND' | 'CUSTOMER', MarginRow[]>;
  discountsGiven: { total: number; invoices: number };
  ageing: BucketTotal[];
  topRisk: ReceivableRow[];
  /** A2: receivables and overdue per collection owner (owners with nothing due are left out). */
  byOwner: OwnerTotals[];
  flow: {
    byStatus: Partial<Record<OrderStatus, number>>;
    stageTimes: StageTimes;
    onTime: OnTimeStats;
  };
  godowns: { godown: Godown; stockValue: number; quarantinedValue: number; nearExpiryValue: number; nearExpiryBatches: number }[];
  lowStock: LowStockItem[];
  fleet: {
    vehicles: number;
    tripsOnRoad: number;
    tripsStaged: number;
    /** C1: assigned trips still loading or waiting for release. */
    tripsLoading: number;
    tripsClosedToday: number;
    kmToday: number;
    cashWithDrivers: number;
    cashWithCollectors: number;
    holding: { tripId: string; tripNumber: string; status: TripStatus; driverId: string; driver: string; amount: number }[];
    custody: CashCustodyRow[];
  };
  staff: {
    billing: { user: User; orders: number; invoices: number; value: number }[];
    checkers: { user: User; picks: number; flagged: number; ratePct: number | null }[];
    drivers: { user: User; deliveries: number; onTimePct: number | null; trips: number; km: number }[];
  };
  exceptions: {
    tripOverrides: { count: number; added: number; removed: number; moved: number };
    locationMismatches: { count: number; latest: string[] };
    creditOverrides: { count: number; value: number };
    creditHolds: number;
    discrepancies: { reason: DiscrepancyReason; count: number; value: number }[];
    damage: { category: DamageCategory; count: number; value: number }[];
    cashVariance: { closings: number; withVariance: number; shortage: number; excess: number };
  };
  purchase: {
    payables: number;
    payablesOverdue: number;
    overdueSuppliers: number;
    payablesAgeing: BucketTotal[];
    posAwaitingApproval: number;
    posAwaitingApprovalValue: number;
    grnsAwaitingInspection: number;
    billsAwaitingAcceptance: number;
    countsAwaitingApproval: number;
  };
  returns: {
    gross: number;
    returns: number;
    net: number;
    pct: number | null;
    notes: number;
    byKind: { kind: CreditNoteKind; label: string; count: number; value: number }[];
    awaitingApproval: number;
    awaitingApprovalValue: number;
    withGodown: number;
    notReceived: number;
    notReceivedOpen: number;
    onAccount: number;
  };
  stockDocs: {
    adjustments: { count: number; auto: number; value: number };
    writeOffs: { count: number; value: number };
    releases: { count: number; value: number };
    waiting: number;
    /** Every manual document in the period, whatever became of it (the MD sees each one). */
    manual: {
      id: string;
      docNo: string | null;
      kind: string;
      source: string;
      status: StockDocStatus;
      statusLabel: string;
      reason: string;
      createdAt: string;
      godown: string;
      lines: string;
      value: number | null;
    }[];
  };
  cash: {
    officeBalance: number;
    /** Collected and not yet counted into office cash (the open drawer; the float stays outside). */
    inDrawer: number;
    withDrivers: number;
    withCollectors: number;
    fromClosings: number;
    toMd: number;
    toMdVouchers: number;
    deposited: number;
    withdrawn: number;
    petty: number;
    pettyWaiting: number;
    refunds: number;
  };
}
