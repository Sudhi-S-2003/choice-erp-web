// The dispatch, gate, driver and fleet answers in the shapes those screens read (domain/views.ts TripView and
// OrderView, the fleet board and the dispatch fleet). A stop is one order: it becomes an OrderView whose lines are the stop's
// checklist lines, whose status follows the trip, and whose money is what the driver collects. Every adapter is typed
// against the screen's type (no casts), so a field a screen reads and the answer lacks fails the typecheck.
import type { FleetBoard, LocationRow, VehicleStatusView } from '../domain/yards';
import type { OrderLineView, OrderView, StopDocuments, StopInvoiceDocuments, TripView } from '../domain/views';
import type { OrderStatus, PaymentComponent, Receipt, TripStatus, User, UserRole } from '../types';
import { toOrderView, type OrderLookups } from './billingViews';
import { toOrderInvoices } from './invoiceParts';
import type { ApiBoardStop, ApiBoardTrip, ApiBoardVehicle, ApiDispatchFleet, ApiFleetBoard, ApiLocationRow, ApiOverrideOptions, ApiStagingRow, ApiStop, ApiTripBoard, ApiTripDetail } from './logistics';
import type { ApiOrder } from './orders';
import { invoiceGodown } from '../domain/orderInvoices';
import { isInvoiced } from '../lib/docNo';

const userOf = (id: string | null | undefined, name: string | null | undefined, lookups: OrderLookups): User | null => {
  if (!id) return null;
  const known = lookups.users?.get(id);
  const fullName = name ?? known?.fullName ?? id;
  return known ? { ...known, fullName } : { id, username: id, fullName, roles: [] as UserRole[], phone: '' };
};

/** An order with nothing filled in but what is given: the base every dispatch row becomes an OrderView from. */
function orderOf(o: Partial<ApiOrder> & Pick<ApiOrder, 'id' | 'orderNo' | 'customerId' | 'customerName' | 'status' | 'createdAt'>): ApiOrder {
  return {
    companyId: '',
    invoiceNo: null,
    channel: 'INSTITUTIONAL',
    channelReason: null,
    seriesPrefix: '',
    sisterCompany: null,
    customerGstin: null,
    billingAgentId: '',
    billingOwnerId: '',
    inventoryCheckerId: null,
    priceLevel: 'INSTITUTIONAL',
    priority: 'STANDARD',
    wantedBy: '',
    deliveryRequired: true,
    deliveryTripId: null,
    tripNumber: null,
    vehicleReg: null,
    tripStopPriority: null,
    placeOfSupply: '',
    placeOfSupplyLabel: '',
    isInterState: false,
    subtotal: 0,
    cgstAmount: 0,
    sgstAmount: 0,
    igstAmount: 0,
    extraCharges: 0,
    discountAmount: 0,
    discountReason: null,
    discountNote: null,
    roundOff: 0,
    grandTotal: 0,
    priceHoldReasons: [],
    priceApproval: null,
    paymentMode: null,
    paymentReference: null,
    amountReceived: 0,
    creditAmount: 0,
    creditStatus: null,
    creditReasons: [],
    creditRequestNote: null,
    creditOverrideApproved: false,
    creditOverrideBy: null,
    creditOverrideNote: null,
    creditApprovedAmount: null,
    receiptNo: null,
    invoicedAt: null,
    invoiceDate: null,
    dueDate: null,
    discrepancyNote: null,
    discrepancyFlaggedAt: null,
    discrepancyReasons: [],
    recheckReason: null,
    recheckRequestedBy: null,
    recheckRequestedAt: null,
    deliveredAt: null,
    podReceiverName: null,
    podPhotoUrl: null,
    podNotes: null,
    deliveredByDriverId: null,
    cancelReason: null,
    cancelledAt: null,
    editable: false,
    onLoadingTruck: false,
    collectable: 0,
    updatedAt: o.createdAt,
    items: [],
    ...o,
  };
}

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
const orderStatus = (s: string): OrderStatus => ORDER_STATUSES.find((x) => x === s) ?? 'VERIFIED';
const paymentModeOf = (m: string | null | undefined) => (m === 'CASH' || m === 'UPI' || m === 'CREDIT' ? m : null);

/** An order ready for a truck, as the dispatch board's staging list reads it. */
export function stagingToOrderView(r: ApiStagingRow, lookups: OrderLookups = {}): OrderView {
  // The row carries no lines: their count, for the board to show
  return { ...stagingOrder(r, lookups), itemCount: r.lineCount, godownCount: r.godownCount };
}

function stagingOrder(r: ApiStagingRow, lookups: OrderLookups): OrderView {
  return toOrderView(
    orderOf({
      id: r.orderId,
      orderNo: r.orderNo,
      invoiceNo: r.invoiceNo ?? null,
      invoices: r.invoices,
      customerId: r.customerId,
      customerName: r.customerName,
      status: orderStatus(r.status),
      priority: r.priority === 'URGENT' ? 'URGENT' : 'STANDARD',
      wantedBy: r.wantedBy ?? '',
      paymentMode: paymentModeOf(r.paymentMode),
      grandTotal: r.grandTotal,
      collectable: r.collectable,
      createdAt: r.createdAt,
    }),
    lookups,
  );
}

/** What an order on a trip is, from the trip and its stop. */
function stopStatus(s: Pick<ApiStop, 'status'>, t: Pick<ApiTripDetail, 'status'>): OrderStatus {
  if (s.status === 'RECHECK') return 'RECHECK';
  if (s.status === 'DELIVERED') return 'DELIVERED';
  if (s.status !== 'PENDING') return 'RETURNED_TO_DEPOT';
  if (t.status === 'LOADING') return 'LOADING';
  if (t.status === 'LOAD_CHECKED') return 'LOAD_CHECKED';
  if (t.status === 'STAGED') return 'ASSIGNED_TO_VEHICLE';
  return 'OUT_FOR_DELIVERY';
}

/** One stop as an order: its checklist lines, the money due and what was collected, the proof of delivery. */
export function stopToOrderView(s: ApiStop, t: ApiTripDetail, lookups: OrderLookups = {}): OrderView {
  const collections = s.pod?.collections ?? [];
  const received = Math.round(collections.reduce((x, c) => x + c.amount, 0) * 100) / 100;
  const view = toOrderView(
    orderOf({
      id: s.orderId,
      companyId: t.companyId,
      orderNo: s.orderNo,
      invoiceNo: s.invoiceNo ?? null,
      invoices: s.invoices,
      invoicedAt: s.invoicedAt ?? null,
      customerId: s.customer.id,
      customerName: s.customer.name,
      customerGstin: s.customer.gstin ?? null,
      status: stopStatus(s, t),
      paymentMode: s.paymentMode,
      // The invoice's value: a stop keeps it without the freight
      grandTotal: Math.round((s.grandTotal + s.extraCharges) * 100) / 100,
      extraCharges: s.extraCharges,
      collectable: s.collectable,
      amountReceived: received,
      deliveryTripId: t.tripId,
      tripNumber: t.tripNumber,
      vehicleReg: t.vehicle.regNumber,
      tripStopPriority: s.priority,
      recheckReason: s.status === 'RECHECK' ? (s.statusNote ?? 'Sent back to the godown') : null,
      deliveredAt: s.pod?.deliveredAt ?? null,
      podReceiverName: s.pod?.receiverName ?? null,
      podPhotoUrl: s.pod?.podPhotoUrl ?? null,
      podNotes: s.pod?.notes ?? null,
      podGeo: s.pod?.geo ?? null,
      deliveredByDriverId: s.pod ? t.driverId : null,
      onLoadingTruck: t.status === 'LOADING' || t.status === 'LOAD_CHECKED',
      createdAt: t.createdAt,
    }),
    lookups,
  );
  // A trip's line names its item by SKU and name, not by id (logistics keeps the snapshot): it shows its own, with no item read
  // (0.2.0 A6; it looked each SKU up in the whole item directory, which is no longer loaded)
  const items: OrderLineView[] = s.lines.map((l) => {
    return {
      id: l.lineId,
      orderId: s.orderId,
      itemId: l.sku,
      batchId: null,
      godownId: l.godownId ?? '',
      requestedQty: l.qty,
      verifiedQty: l.qty,
      unitPrice: 0,
      gstRate: 0,
      taxableAmount: 0,
      cgstAmount: 0,
      sgstAmount: 0,
      igstAmount: 0,
      lineTotal: 0,
      isDiscrepancy: l.flagged,
      discrepancyReason: null,
      discrepancyNotes: l.flagReason ?? null,
      reservedQty: l.qty,
      loaded: l.loaded,
      listPrice: 0,
      priceSource: undefined,
      rateReason: null,
      rateNote: null,
      item: {
        id: l.sku,
        sku: l.sku,
        name: l.itemName,
        primaryUom: l.uom,
        uomPrecision: Number.isInteger(l.qty) ? 0 : 3,
        hsnCode: '',
        gstRate: 0,
        mrp: 0,
        reorderLevel: 0,
        shortCode: null,
        group: '',
      },
      godown: lookups.godowns?.get(l.godownId ?? '') ?? { id: '', companyId: t.companyId, name: '', code: '', address: '', pincode: '' },
      batch: null,
    };
  });
  // What the driver collected, as one delivery receipt (the trip end adds it up by mode)
  const components: PaymentComponent[] = collections.map((c) => ({ mode: c.mode, amount: c.amount, reference: c.reference ?? null }));
  const receipts: Receipt[] = components.length
    ? [{ id: `pod-${s.orderId}`, receiptNo: '', orderId: s.orderId, customerId: s.customer.id, components, total: received, change: 0, context: 'DELIVERY', allocations: [], createdBy: t.driverId, createdAt: s.pod?.deliveredAt ?? t.createdAt }]
    : [];
  return {
    ...view,
    customer: { ...view.customer, name: s.customer.name, phone: s.customer.phone ?? view.customer.phone, address: s.customer.address ?? view.customer.address },
    items,
    receipts,
  };
}

/** A trip with its orders (live stops only: returned and moved ones are in `removedStops`), people and yards. */
export function toTripView(t: ApiTripDetail, lookups: OrderLookups = {}): TripView {
  const live = t.stops.filter((s) => s.status === 'PENDING' || s.status === 'RECHECK' || s.status === 'DELIVERED');
  return {
    id: t.tripId,
    companyId: t.companyId,
    tripNumber: t.tripNumber,
    vehicleId: t.vehicle.id,
    driverId: t.driverId,
    routeName: t.routeName,
    startOdometer: t.startOdometer,
    endOdometer: t.endOdometer,
    totalDistance: t.totalDistance,
    status: t.status,
    loadCheckedBy: t.loadCheckedBy ?? null,
    loadCheckedAt: t.loadCheckedAt ?? null,
    releasedBy: t.releasedBy ?? null,
    releasedAt: t.releasedAt ?? null,
    securityId: t.securityId ?? null,
    collectorId: t.collectorId ?? null,
    startedAt: t.startedAt ?? null,
    closedAt: t.closedAt ?? null,
    createdAt: t.createdAt,
    updatedAt: t.closedAt ?? t.startedAt ?? t.releasedAt ?? t.loadCheckedAt ?? t.createdAt,
    takenFromYardId: t.takenFromYard?.id ?? null,
    recordedYardId: t.recordedYard?.id ?? t.recordedYardId ?? null,
    parkedAtYardId: t.parkedAtYard?.id ?? null,
    // The run sheet's lowest acceptable start reading is the vehicle's recorded odometer
    vehicle: { id: t.vehicle.id, regNumber: t.vehicle.regNumber, model: t.vehicle.model, payloadCapacity: t.vehicle.payloadCapacity, currentOdometer: t.minStartOdometer ?? t.vehicle.currentOdometer, currentYardId: t.vehicle.currentYardId ?? null },
    driver: userOf(t.driverId, t.driverName, lookups) ?? { id: t.driverId, username: t.driverId, fullName: t.driverId, roles: [], phone: '' },
    orders: live.sort((a, b) => a.priority - b.priority).map((s) => stopToOrderView(s, t, lookups)),
    cashCollected: t.cashCollected,
    // The counter records the cash handover (customer-receivables), not the trip
    handover: null,
    cheques: t.cheques.map((c) => ({ receiptId: '', receiptNo: '', orderId: c.orderId, invoiceNo: c.invoiceNo ?? null, customer: c.customer, number: c.number, bankName: c.bankName, chequeDate: c.chequeDate, amount: c.amount, photoUrl: c.photoUrl ?? '' })),
    chequeTotal: t.chequeTotal,
    loadCheckedByUser: userOf(t.loadCheckedBy, t.loadCheckedByName, lookups),
    releasedByUser: userOf(t.releasedBy, t.releasedByName, lookups),
    securityUser: userOf(t.securityId, t.securityName, lookups),
    collector: userOf(t.collectorId, t.collectorName, lookups),
    takenFromYard: t.takenFromYard?.name ?? null,
    parkedAtYard: t.parkedAtYard?.name ?? null,
    recordedYard: t.recordedYard?.name ?? null,
    yardMismatch: t.yardMismatch,
    removedStops: t.removedStops.map((r) => ({ orderId: r.orderId, orderNo: r.orderNo, invoiceNo: r.invoiceNo ?? null, ...toOrderInvoices(r.invoices, lookups), customer: r.customer, movedTo: r.movedTo ?? null, detail: r.detail, at: r.at })),
    // Each stop's invoice, e-Invoice and e-Way Bill as the trip detail gives them (B10)
    stopDocuments: Object.fromEntries(t.stops.map((s) => [s.orderId, toStopDocuments(s, lookups)])),
  };
}

// ---------------------------------------------------------------- the boards (0.2.0 A6)

/** A stop's lines on a board: how many, how many ticked as loaded, how many flagged. */
export interface BoardStopLoad {
  loaded: number;
  total: number;
  flagged: number;
}

/**
 * A trip as a board gives it (GET /dispatch/board, GET /security/loading-board): the trip and its live stops, each an order with no
 * lines (`items` empty, `itemCount` its line count) and its load counts in `stopLoads`. No cash, cheques or stops taken off: those,
 * and the lines, are the full trip's (useTrip), read when one trip is opened.
 */
export interface TripBoardView extends TripView {
  /** Every live stop on the trip; the board holds the first 40 (a trip takes no more: 409 TRIP_FULL). */
  stopCount: number;
  stopsTruncated: boolean;
  /** Each stop's lines and how many are ticked, by order id. */
  stopLoads: Record<string, BoardStopLoad>;
}

/** A board: its trips, and whether more than the 200 it holds are open. */
export interface TripBoardList {
  trips: TripBoardView[];
  truncated: boolean;
}

/** One board stop as an order: its money, status and documents, no lines. */
export function boardStopToOrderView(s: ApiBoardStop, t: ApiBoardTrip, lookups: OrderLookups = {}): OrderView {
  const view = toOrderView(
    orderOf({
      id: s.orderId,
      companyId: t.companyId,
      orderNo: s.orderNo,
      invoiceNo: s.invoiceNo ?? null,
      invoices: s.invoices,
      invoicedAt: s.invoicedAt ?? null,
      customerId: s.customer.id,
      customerName: s.customer.name,
      status: stopStatus(s, t),
      paymentMode: s.paymentMode,
      // The invoice's value: a stop keeps it without the freight
      grandTotal: Math.round((s.grandTotal + s.extraCharges) * 100) / 100,
      extraCharges: s.extraCharges,
      collectable: s.collectable,
      deliveryTripId: t.tripId,
      tripNumber: t.tripNumber,
      vehicleReg: t.vehicle.regNumber,
      tripStopPriority: s.priority,
      // The board gives no note: the full trip has it
      recheckReason: s.status === 'RECHECK' ? 'Sent back to the godown' : null,
      deliveredByDriverId: s.status === 'DELIVERED' ? t.driverId : null,
      onLoadingTruck: t.status === 'LOADING' || t.status === 'LOAD_CHECKED',
      createdAt: t.createdAt,
    }),
    lookups,
  );
  return { ...view, customer: { ...view.customer, name: s.customer.name }, itemCount: s.loadProgress.total, godownCount: s.godownCount };
}

/** A board's trip in the screens' shape (the service sends the live stops, by drop order). */
export function toBoardTripView(t: ApiBoardTrip, lookups: OrderLookups = {}): TripBoardView {
  return {
    id: t.tripId,
    companyId: t.companyId,
    tripNumber: t.tripNumber,
    vehicleId: t.vehicle.id,
    driverId: t.driverId,
    routeName: t.routeName,
    startOdometer: t.startOdometer,
    endOdometer: t.endOdometer,
    totalDistance: t.totalDistance,
    status: t.status,
    loadCheckedBy: t.loadCheckedBy ?? null,
    loadCheckedAt: t.loadCheckedAt ?? null,
    releasedBy: t.releasedBy ?? null,
    releasedAt: t.releasedAt ?? null,
    securityId: t.securityId ?? null,
    collectorId: t.collectorId ?? null,
    startedAt: t.startedAt ?? null,
    closedAt: t.closedAt ?? null,
    createdAt: t.createdAt,
    updatedAt: t.closedAt ?? t.startedAt ?? t.releasedAt ?? t.loadCheckedAt ?? t.createdAt,
    takenFromYardId: t.takenFromYard?.id ?? null,
    recordedYardId: t.recordedYard?.id ?? null,
    parkedAtYardId: t.parkedAtYard?.id ?? null,
    vehicle: { id: t.vehicle.id, regNumber: t.vehicle.regNumber, model: t.vehicle.model, payloadCapacity: t.vehicle.payloadCapacity, currentOdometer: t.vehicle.currentOdometer, currentYardId: t.vehicle.currentYardId ?? null },
    driver: userOf(t.driverId, t.driverName, lookups) ?? { id: t.driverId, username: t.driverId, fullName: t.driverId, roles: [], phone: '' },
    orders: t.stops.map((s) => boardStopToOrderView(s, t, lookups)),
    // Cash, cheques and stops taken off are on the full trip only
    cashCollected: 0,
    handover: null,
    cheques: [],
    chequeTotal: 0,
    loadCheckedByUser: userOf(t.loadCheckedBy, t.loadCheckedByName, lookups),
    releasedByUser: userOf(t.releasedBy, t.releasedByName, lookups),
    securityUser: userOf(t.securityId, t.securityName, lookups),
    collector: userOf(t.collectorId, t.collectorName, lookups),
    takenFromYard: t.takenFromYard?.name ?? null,
    parkedAtYard: t.parkedAtYard?.name ?? null,
    recordedYard: t.recordedYard?.name ?? null,
    yardMismatch: t.yardMismatch,
    removedStops: [],
    stopDocuments: Object.fromEntries(t.stops.map((s) => [s.orderId, toStopDocuments(s, lookups)])),
    stopCount: t.stopCount,
    stopsTruncated: t.stopsTruncated,
    stopLoads: Object.fromEntries(t.stops.map((s) => [s.orderId, { loaded: s.loadProgress.loaded, total: s.loadProgress.total, flagged: s.flaggedLines }])),
  };
}

/** A board answer in the screens' shape. */
export const toTripBoard = (b: ApiTripBoard, lookups: OrderLookups = {}): TripBoardList => ({ trips: b.items.map((t) => toBoardTripView(t, lookups)), truncated: b.truncated });

/**
 * A board trip's load check: the lines of the stops still on the truck (not with the godown) and how many are ticked, and how many
 * stops are away with the godown. Over the trip's own stops (at most 40), as the full trip's checklist counts them.
 */
export function boardLoad(trip: Pick<TripBoardView, 'orders' | 'stopLoads'>) {
  let ticked = 0;
  let lines = 0;
  let away = 0;
  for (const o of trip.orders) {
    if (o.status === 'LOADING' || o.status === 'LOAD_CHECKED') {
      ticked += trip.stopLoads[o.id]?.loaded ?? 0;
      lines += trip.stopLoads[o.id]?.total ?? 0;
    } else away += 1;
  }
  return { ticked, lines, away };
}

/** An invoice's documents on a trip: what is present, and whether an e-Way Bill is needed when the service says. */
const documentsOf = (
  s: Pick<ApiStop, 'invoiceNo' | 'invoicedAt' | 'irn' | 'ewbNo' | 'ewayBillNeeded' | 'ewayStatus'> &
    Partial<Pick<ApiStop, 'ewayBillId' | 'ewayValidUpto' | 'ewayExtendableUntil' | 'ewayExpired' | 'invoicedByEarlierAttempt'>>,
): StopDocuments => ({
  invoiceNo: s.invoiceNo ?? null,
  invoicedAt: s.invoicedAt ?? null,
  irn: s.irn ?? null,
  ewbNo: s.ewbNo ?? null,
  ewayBillNeeded: s.ewayBillNeeded ?? null,
  ewayStatus: s.ewayStatus ?? null,
  ewayBillId: s.ewayBillId ?? null,
  ewayValidUpto: s.ewayValidUpto ?? null,
  ewayExtendableUntil: s.ewayExtendableUntil ?? null,
  ewayExpired: s.ewayExpired ?? null,
  invoicedByEarlierAttempt: s.invoicedByEarlierAttempt ?? false,
});

/** A stop's documents from the trip detail or a board, and each of its invoices' when its order has one per godown. */
export function toStopDocuments(s: Parameters<typeof documentsOf>[0] & Partial<Pick<ApiStop, 'invoices'>>, lookups: OrderLookups = {}): StopDocuments {
  const several = toOrderInvoices(s.invoices, lookups).invoices;
  if (!several) return documentsOf(s);
  const part = new Map(s.invoices!.map((p) => [p.docId, p]));
  return {
    ...documentsOf(s),
    invoices: several.map((i) => ({ ...documentsOf({ ...part.get(i.docId)!, invoicedAt: s.invoicedAt, invoicedByEarlierAttempt: s.invoicedByEarlierAttempt }), docId: i.docId, godown: invoiceGodown(i) })),
  };
}

/** A stop's documents, an entry for each invoice of its order: the stop's own when there is one. */
export function stopPapers(o: Pick<OrderView, 'id' | 'invoiceNo' | 'invoicedAt'>, d: StopDocuments | undefined): StopInvoiceDocuments[] {
  if (d?.invoices) return d.invoices;
  const own = d ?? { invoiceNo: null, invoicedAt: o.invoicedAt ?? null, irn: null, ewbNo: null, ewayBillNeeded: null, ewayStatus: null };
  return [{ ...own, docId: o.id, godown: null, invoiceNo: own.invoiceNo ?? o.invoiceNo ?? null }];
}

/** How many of a trip's invoices hold each document: one a stop, or one for each godown of an order invoiced so. */
export interface TripDocumentCounts {
  stops: number;
  invoiced: number;
  einvoices: number;
  ewayBills: number;
  /** Invoices that need an e-Way Bill, null when the service did not say for any stop (it cannot tell yet). */
  ewayNeeded: number | null;
  /** Of those, how many have no e-Way Bill number yet. */
  ewayMissing: number;
}

/**
 * The counts the dispatch board shows for a trip: only what the stops carry. Whether an e-Way Bill is needed is counted
 * only from the service's own `ewayBillNeeded`; the board never guesses it from the amount.
 */
export function tripDocumentCounts(trip: Pick<TripView, 'orders' | 'stopDocuments'>): TripDocumentCounts {
  const docs = trip.orders.flatMap((o) => stopPapers(o, trip.stopDocuments[o.id]));
  const known = docs.filter((d) => d.ewayBillNeeded !== null);
  const needed = docs.filter((d) => d.ewayBillNeeded === true);
  return {
    stops: trip.orders.length,
    invoiced: docs.filter((d) => isInvoiced(d)).length,
    einvoices: docs.filter((d) => d.irn).length,
    ewayBills: docs.filter((d) => d.ewbNo).length,
    ewayNeeded: known.length ? needed.length : null,
    ewayMissing: needed.filter((d) => !d.ewbNo).length,
  };
}

// ---------------------------------------------------------------- the dispatch fleet

/** Vehicles, drivers and collectors as the dispatch board, the trip overrides and the handover read them (the transfer form has its own route). */
export interface DispatchFleetView {
  vehicles: {
    id: string;
    regNumber: string;
    model: string;
    payloadCapacity: number;
    currentOdometer: number;
    currentYardId: string | null;
    yardName: string | null;
    activeTrip: { id: string; tripNumber: string } | null;
    activeTransfer: { id: string; challanNo: string } | null;
    /** Papers in force that have run out: dispatch asks before assigning the vehicle. */
    expiredPapers: { kind: string; validUntil: string }[];
  }[];
  drivers: (User & { activeTrip: { id: string; tripNumber: string } | null })[];
  collectors: User[];
}

const staffNamed = (id: string, name: string, lookups: OrderLookups): User => lookups.users?.get(id) ?? { id, username: id, fullName: name, roles: [] as UserRole[], phone: '' };

export function toDispatchFleet(f: ApiDispatchFleet, company: string, lookups: OrderLookups = {}): DispatchFleetView {
  const trip = (a: { tripId: string; tripNumber: string } | null | undefined) => (a ? { id: a.tripId, tripNumber: a.tripNumber } : null);
  return {
    vehicles: f.vehicles.map((v) => ({
      id: v.id,
      regNumber: v.regNumber,
      model: v.model,
      payloadCapacity: v.payloadCapacity,
      currentOdometer: v.currentOdometer,
      currentYardId: v.currentYardId ?? null,
      yardName: v.status === 'MAINTENANCE' ? `${v.yardName ?? 'no yard recorded'} · under maintenance` : (v.yardName ?? null),
      // A vehicle under maintenance cannot be assigned (409 VEHICLE_UNAVAILABLE): shown busy
      activeTrip: trip(v.activeTrip) ?? (v.status === 'MAINTENANCE' ? { id: '', tripNumber: 'maintenance' } : null),
      activeTransfer: v.activeTransfer ? { id: v.activeTransfer.transferId, challanNo: v.activeTransfer.challanNo } : null,
      expiredPapers: v.expiredPapers ?? [],
    })),
    drivers: f.drivers.map((d) => ({ ...staffNamed(d.id, d.name, lookups), activeTrip: trip(d.activeTrip) })),
    // Both books' collectors come back: only this book's may take this trip's cash
    collectors: f.collectors.filter((c) => c.companies.includes(company)).map((c) => staffNamed(c.id, c.name, lookups)),
  };
}

// ---------------------------------------------------------------- the fleet board

/** A vehicle on the board; `maintenance` while it is in the workshop (the Vehicles page sends it and brings it back). */
export type BoardVehicleView = VehicleStatusView & { maintenance?: boolean };
export interface FleetBoardView extends Omit<FleetBoard, 'yards' | 'onRoad' | 'unplaced' | 'vehicles'> {
  yards: (FleetBoard['yards'][number] & { vehicles: BoardVehicleView[] })[];
  onRoad: BoardVehicleView[];
  unplaced: BoardVehicleView[];
  vehicles: BoardVehicleView[];
}

export const toBoardVehicle = (v: ApiBoardVehicle): BoardVehicleView => ({
  id: v.id,
  regNumber: v.regNumber,
  model: v.model,
  currentOdometer: v.currentOdometer,
  yardId: v.yardId ?? null,
  yard: v.yardName,
  state: v.state,
  // The service's state is about journeys, so it calls a vehicle in the workshop free; it cannot take one
  stateLabel: v.status === 'MAINTENANCE' && v.state === 'FREE' ? 'In the workshop' : v.stateLabel,
  trip: v.activeTrip ? { id: v.activeTrip.tripId, tripNumber: v.activeTrip.tripNumber, route: v.activeTrip.routeName, driver: v.activeTrip.driver, takenFrom: v.activeTrip.takenFrom ?? null, mismatch: v.activeTrip.mismatch } : null,
  transfer: v.activeTransfer
    ? { id: v.activeTransfer.transferId, challanNo: v.activeTransfer.challanNo, route: v.activeTransfer.route ?? '', by: v.activeTransfer.by, takenFrom: v.activeTransfer.takenFrom ?? null, mismatch: v.activeTransfer.mismatch }
    : null,
  maintenance: v.status === 'MAINTENANCE',
});

export function toFleetBoard(b: ApiFleetBoard): FleetBoardView {
  // `items` is one page; every vehicle is in a yard, on the road or unplaced
  const vehicles = [...b.yards.flatMap((y) => y.vehicles), ...b.onRoad, ...b.unplaced].map(toBoardVehicle);
  return {
    yards: b.yards.map((y) => ({ id: y.id, name: y.name, active: true, createdAt: '', vehicles: y.vehicles.map(toBoardVehicle) })),
    onRoad: b.onRoad.map(toBoardVehicle),
    unplaced: b.unplaced.map(toBoardVehicle),
    vehicles,
    mismatches: b.mismatches,
    mismatchesCapped: b.mismatchesCapped === true,
  };
}

// ---------------------------------------------------------------- the supervisor's trip overrides

/**
 * An open trip a stop can move to: no stops, their count (since the 19 Nov 2026 update the live stops only; an older service
 * counts taken-off ones too), and the driver's and collector's names (the 19 Nov 2026 update; null from an older service).
 */
export interface OverrideTargetView {
  id: string;
  tripNumber: string;
  status: TripStatus;
  vehicleReg: string;
  driverId: string;
  routeName: string;
  stopCount: number;
  /** Still at the bay: a stop moved there is checked with its load, and Part B follows at its release. */
  goesThroughGate: boolean;
  driverName: string | null;
  collectorName: string | null;
}

/**
 * What the override dialogs offer: one page of orders at the bay that can be added, and one page of open trips a stop can
 * move to, each with its total across the pages. `addablePaged` is false from a service from before 19 Nov 2026, which gives
 * the orders in one list (no paging bar then).
 */
export interface OverrideOptionsView {
  addable: OrderView[];
  addableTotal: number;
  addableCapped: boolean;
  addablePaged: boolean;
  targets: OverrideTargetView[];
  targetsTotal: number;
  targetsCapped: boolean;
}

export const toOverrideOptions = (o: ApiOverrideOptions, lookups: OrderLookups = {}): OverrideOptionsView => ({
  // Rows already put on a loading truck here are not offered again (as the staging list)
  addable: o.addable.filter((r) => !r.assignedTrip).map((r) => stagingToOrderView(r, lookups)),
  addableTotal: o.addablePagination?.totalItems ?? o.addableTotal ?? o.addable.length,
  addableCapped: !!o.addablePagination && 'totalCapped' in o.addablePagination && o.addablePagination.totalCapped === true,
  addablePaged: !!o.addablePagination,
  targets: o.items.map((t) => ({
    id: t.tripId,
    tripNumber: t.tripNumber,
    status: t.status,
    vehicleReg: t.vehicleReg,
    driverId: t.driverId,
    routeName: t.routeName,
    stopCount: t.stopCount,
    goesThroughGate: t.goesThroughGate,
    driverName: t.driverName ?? null,
    collectorName: t.collectorName ?? null,
  })),
  targetsTotal: o.pagination?.totalItems ?? o.items.length,
  targetsCapped: o.pagination?.totalCapped === true,
});

export const toLocationRow = (r: ApiLocationRow): LocationRow => ({
  id: r.id,
  at: r.at,
  endedAt: r.endedAt ?? null,
  kind: r.kind,
  journey: r.journey ?? null,
  tripId: r.tripId ?? null,
  transferId: r.transferId ?? null,
  person: r.person,
  parkedBy: r.parkedBy ?? null,
  takenFrom: r.takenFrom ?? null,
  parkedAt: r.parkedAt ?? null,
  recordedAt: r.recordedAt ?? null,
  mismatch: r.mismatch,
  note: r.note ?? null,
});
