// Read models: joins the normalized tables into the shapes screens consume
// (the equivalent of Prisma `include` on the future API responses).
import { round2 } from '../lib/calc';
import { placeOfSupplyLabel } from '../lib/gstStates';
import type {
  CashHandover,
  Channel,
  CollectionOwner,
  Company,
  Customer,
  Database,
  DeliveryTrip,
  DiscrepancyReason,
  Godown,
  ItemBatch,
  OrderItem,
  Receipt,
  SalesOrder,
  StockItem,
  User,
  Vehicle,
} from '../types';
import { CHANNEL_SERIES, channelOf } from './channels';
import { assessCredit, type CreditAssessment } from './credit';
import { pricesInForce } from './pricing';
import { godownStock, rowsByItem, type GodownStock } from './stock';

export interface OrderLineView extends OrderItem {
  /** A3: the item without its cost — order views reach billing, who never sees the purchase rate. */
  item: Omit<StockItem, 'lastPurchaseRate'>;
  godown: Godown;
  batch: ItemBatch | null;
}

export interface ReceiptView extends Receipt {
  customer: Customer;
  company: Company;
  /** Null for collections against old bills — see `allocations`. */
  order: Pick<SalesOrder, 'id' | 'orderNo' | 'invoiceNo' | 'grandTotal'> | null;
  user: User | null;
}

export interface OrderView extends Omit<SalesOrder, 'items'> {
  customer: Customer;
  company: Company;
  billingAgent: User | null;
  inventoryChecker: User | null;
  creditOverrideUser: User | null;
  deliveredBy: User | null;
  trip: DeliveryTrip | null;
  vehicle: Vehicle | null;
  items: OrderLineView[];
  receipts: Receipt[];
  placeOfSupplyLabel: string;
  /** Amount the driver still has to collect: zero for credit sales and once paid. */
  collectable: number;
  ewayBillRequired: boolean;
  /** Reasons the godown flagged on this order, even after billing adjusted the lines. */
  discrepancyReasons: DiscrepancyReason[];
  /** C1: billing can still edit / revoke / ask for a recheck (nothing is invoiced yet). */
  editable: boolean;
  /** On a truck that is still loading (assigned, not released). */
  onLoadingTruck: boolean;
  recheckRequestedByUser: User | null;
  /** C2: the billing clerk responsible now (after any handover; else the clerk who raised it). */
  billingOwner: User | null;
  /** C2: the godown person who claimed the pick or recheck. */
  picker: User | null;
}

/** A cheque the driver collected on delivery (C1), for the counter to verify at handover. */
export interface TripCheque {
  receiptId: string;
  receiptNo: string;
  orderId: string;
  invoiceNo: string | null;
  customer: string;
  number: string;
  bankName: string;
  chequeDate: string;
  amount: number;
  photoUrl: string;
}

export interface TripView extends DeliveryTrip {
  vehicle: Vehicle;
  driver: User;
  orders: OrderView[];
  /** Cash taken on this trip's delivery receipts (UPI goes straight to the bank). */
  cashCollected: number;
  /** Set once the driver hands the cash over at the billing counter. */
  handover: CashHandover | null;
  /** Cheques collected on this trip's deliveries; never part of the cash to hand over. */
  cheques: TripCheque[];
  chequeTotal: number;
  loadCheckedByUser: User | null;
  releasedByUser: User | null;
  /** C2: security person who claimed the load check. */
  securityUser: User | null;
  /** C2: who receives the driver's cash; null = the billing counter. */
  collector: User | null;
  /** D: yard names for the journey, and whether the taken-from yard differed from the vehicle's record. */
  takenFromYard: string | null;
  parkedAtYard: string | null;
  recordedYard: string | null;
  yardMismatch: boolean;
  /** D: stops the supervisor took off this trip on the road (returned to the depot or moved). */
  removedStops: RemovedStop[];
}

/** D: an undelivered stop taken off a trip by a supervisor override. */
export interface RemovedStop {
  orderId: string;
  orderNo: string;
  invoiceNo: string | null;
  customer: string;
  /** The trip it was moved to; null = returned to the depot. */
  movedTo: string | null;
  detail: string;
  at: string;
}

export interface CustomerView extends Omit<Customer, 'channel'> {
  /** A2: the customer's channel (stored, else inferred from the customer type). */
  channel: Channel;
  /** A2: the invoice prefix that channel bills on in this company (CW / CR / CLU…). */
  seriesPrefix: string;
  /** A2: the collection owner (null = Unassigned). */
  owner: CollectionOwner | null;
  availableCredit: number;
  isOverdue: boolean;
  /** Credit standing before any new order (cash-only accounts are always GOOD). */
  standing: CreditAssessment;
}

export interface ItemView extends StockItem {
  prices: Record<string, number>;
  stock: GodownStock[];
  totalAvailable: number;
  batches: ItemBatch[];
  /** Earliest expiry among batches that still have sellable stock. */
  nextExpiry: string | null;
}

const userById = (db: Database, id: string | null) => (id ? db.users.find((u) => u.id === id) ?? null : null);

/** The invoicing company, set in settings (Choice Trade Links for every invoice for now). */
export function invoicingCompany(db: Database): Company {
  const code = db.settings.invoicingCompanyCode ?? 'CTL'; // older saved demo data predates the setting
  return db.companies.find((c) => c.code === code) ?? db.companies[0];
}

export function toOrderView(db: Database, o: SalesOrder): OrderView {
  const customer = db.customers.find((c) => c.id === o.customerId)!;
  const trip = o.deliveryTripId ? db.trips.find((t) => t.id === o.deliveryTripId) ?? null : null;
  return {
    ...o,
    customer,
    company: invoicingCompany(db),
    billingAgent: userById(db, o.billingAgentId),
    inventoryChecker: userById(db, o.inventoryCheckerId),
    creditOverrideUser: userById(db, o.creditOverrideBy),
    deliveredBy: userById(db, o.deliveredByDriverId),
    trip,
    vehicle: trip ? db.vehicles.find((v) => v.id === trip.vehicleId) ?? null : null,
    items: o.items.map((line) => ({
      ...line,
      item: withoutCost(db.items.find((i) => i.id === line.itemId)!),
      godown: db.godowns.find((g) => g.id === line.godownId)!,
      batch: line.batchId ? db.batches.find((b) => b.id === line.batchId) ?? null : null,
    })),
    receipts: db.receipts.filter((r) => o.receiptIds.includes(r.id)),
    placeOfSupplyLabel: placeOfSupplyLabel(o.placeOfSupply),
    collectable: o.deliveryRequired && o.paymentMode !== 'CREDIT' ? Math.max(0, round2(o.grandTotal - o.amountReceived)) : 0,
    ewayBillRequired: o.deliveryRequired && o.grandTotal > db.settings.ewayThreshold,
    discrepancyReasons: [...new Set(db.discrepancies.filter((d) => d.orderId === o.id).map((d) => d.reason))],
    editable: EDITABLE.includes(o.status) && !o.invoiceNo,
    onLoadingTruck: !!trip && (trip.status === 'LOADING' || trip.status === 'LOAD_CHECKED'),
    recheckRequestedByUser: userById(db, o.recheckRequestedBy),
    billingOwner: userById(db, o.billingOwnerId ?? o.billingAgentId),
    picker: userById(db, o.pickerId),
  };
}

/** Same list as orders.EDITABLE_STATUSES (kept here so the read models do not import the order services). */
const EDITABLE: SalesOrder['status'][] = ['DRAFT', 'CREDIT_HOLD', 'PRICE_HOLD', 'PENDING_INVENTORY', 'DISCREPANCY_FLAGGED', 'VERIFIED', 'RECHECK', 'LOADING', 'LOAD_CHECKED'];

/** A3: an item as billing may see it (no purchase rate). */
export function withoutCost(item: StockItem): Omit<StockItem, 'lastPurchaseRate'> {
  const { lastPurchaseRate: _cost, ...rest } = item;
  return rest;
}

/** Cheques on the delivery receipts of one trip. */
export function tripCheques(db: Database, tripId: string): TripCheque[] {
  const byId = new Map(db.orders.filter((o) => o.deliveryTripId === tripId).map((o) => [o.id, o]));
  return db.receipts
    .filter((r) => r.context === 'DELIVERY' && r.orderId && byId.has(r.orderId))
    .flatMap((r) =>
      r.components
        .filter((c) => c.mode === 'CHEQUE')
        .map((c) => {
          const o = byId.get(r.orderId!)!;
          return {
            receiptId: r.id,
            receiptNo: r.receiptNo,
            orderId: o.id,
            invoiceNo: o.invoiceNo,
            customer: db.customers.find((x) => x.id === o.customerId)?.name ?? '',
            number: c.reference ?? '',
            bankName: c.cheque?.bankName ?? '',
            chequeDate: c.cheque?.chequeDate ?? '',
            amount: c.amount,
            photoUrl: c.cheque?.photoUrl ?? '',
          };
        }),
    );
}

/** Cash components of the delivery receipts on one trip. */
export function tripCash(db: Database, tripId: string) {
  const orderIds = new Set(db.orders.filter((o) => o.deliveryTripId === tripId).map((o) => o.id));
  return round2(
    db.receipts
      .filter((r) => r.context === 'DELIVERY' && r.orderId && orderIds.has(r.orderId))
      .reduce((s, r) => s + r.components.filter((c) => c.mode === 'CASH').reduce((a, c) => a + c.amount, 0), 0),
  );
}

const yardLabel = (db: Database, id: string | null) => (id ? db.yards?.find((y) => y.id === id)?.name ?? 'Unknown yard' : null);

/** D: stops taken off this trip by a supervisor override, from the audit trail. */
function removedStops(db: Database, tripId: string): RemovedStop[] {
  return db.audit
    .filter((e) => e.orderId && ((e.action === 'STOP_REMOVED' && e.refs?.tripId === tripId) || (e.action === 'STOP_MOVED' && e.refs?.fromTripId === tripId)))
    .map((e) => {
      const o = db.orders.find((x) => x.id === e.orderId)!;
      const to = e.action === 'STOP_MOVED' ? db.trips.find((x) => x.id === e.refs?.tripId) : undefined;
      return { orderId: o.id, orderNo: o.orderNo, invoiceNo: o.invoiceNo, customer: db.customers.find((c) => c.id === o.customerId)?.name ?? '', movedTo: to?.tripNumber ?? null, detail: e.detail, at: e.at };
    });
}

export function toTripView(db: Database, t: DeliveryTrip): TripView {
  const cheques = tripCheques(db, t.id);
  return {
    ...t,
    vehicle: db.vehicles.find((v) => v.id === t.vehicleId)!,
    driver: db.users.find((u) => u.id === t.driverId)!,
    orders: db.orders
      .filter((o) => o.deliveryTripId === t.id)
      .sort((a, b) => (a.tripStopPriority ?? 0) - (b.tripStopPriority ?? 0))
      .map((o) => toOrderView(db, o)),
    cashCollected: tripCash(db, t.id),
    handover: db.cashHandovers.find((h) => h.tripId === t.id) ?? null,
    cheques,
    chequeTotal: round2(cheques.reduce((s, c) => s + c.amount, 0)),
    loadCheckedByUser: userById(db, t.loadCheckedBy),
    releasedByUser: userById(db, t.releasedBy),
    securityUser: userById(db, t.securityId),
    collector: userById(db, t.collectorId),
    takenFromYard: yardLabel(db, t.takenFromYardId),
    parkedAtYard: yardLabel(db, t.parkedAtYardId),
    recordedYard: yardLabel(db, t.recordedYardId),
    yardMismatch: !!t.takenFromYardId && t.recordedYardId !== t.takenFromYardId,
    removedStops: removedStops(db, t.id),
  };
}

export function toCustomerView(db: Database, c: Customer): CustomerView {
  const standing = assessCredit(c, db.bills, db.settings, 0, c.creditLimit > 0 ? 'CREDIT' : null);
  const availableCredit = round2(c.creditLimit - c.currentOutstanding);
  const channel = channelOf(c);
  const owner = c.ownerId ? (db.owners ?? []).find((o) => o.id === c.ownerId) ?? null : null;
  return { ...c, channel, seriesPrefix: db.series.prefix[CHANNEL_SERIES[channel]], owner, availableCredit, isOverdue: standing.overdueAmount > 0 || (c.creditLimit > 0 && availableCredit < 0), standing };
}

export function toItemView(db: Database, item: StockItem): ItemView {
  // A3: the price in force today on each list (a scheduled change waits for its date).
  const prices = pricesInForce(db, item);
  const stock = godownStock(db, item.id);
  const batches = [...(rowsByItem(db.batches).get(item.id) ?? [])];
  const live = batches
    .filter((b) => b.qtyPhysical - b.qtyReservedInProgress - b.qtyQuarantinedDamaged > 0)
    .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));
  return {
    ...item,
    prices,
    stock,
    totalAvailable: stock.reduce((s, g) => s + g.available, 0),
    batches,
    nextExpiry: live[0]?.expiryDate ?? null,
  };
}

export function toReceiptView(db: Database, r: Receipt): ReceiptView {
  const o = r.orderId ? db.orders.find((x) => x.id === r.orderId) ?? null : null;
  return {
    ...r,
    customer: db.customers.find((c) => c.id === r.customerId)!,
    company: invoicingCompany(db),
    order: o && { id: o.id, orderNo: o.orderNo, invoiceNo: o.invoiceNo, grandTotal: o.grandTotal },
    user: userById(db, r.createdBy),
  };
}
