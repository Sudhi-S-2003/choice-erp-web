// C2 point 15: the crew board — a read-only view for drivers, the godown and security (billing may
// look too) of today's orders and trips by stage. It carries who, where and what, never money: the
// rows are built field by field, so no price, total, credit or balance can leak in from the order.
// Item lines (what and how many, from which godown) are on it so anyone free can help pick or load.
import type { Database, OrderItem, OrderStatus, SalesOrder, TripStatus } from '../types';
import { getDb } from './db';
import { localDate } from './orders';

export type CrewStage = 'WAITING_PICK' | 'RECHECK' | 'STAGING' | 'LOADING' | 'LOAD_CHECKED' | 'RELEASED' | 'ON_ROAD' | 'DELIVERED';

export const CREW_STAGES: { key: CrewStage; label: string }[] = [
  { key: 'WAITING_PICK', label: 'Waiting for pick' },
  { key: 'RECHECK', label: 'Recheck' },
  { key: 'STAGING', label: 'Verified · staging' },
  { key: 'LOADING', label: 'Loading' },
  { key: 'LOAD_CHECKED', label: 'Load checked' },
  { key: 'RELEASED', label: 'Released' },
  { key: 'ON_ROAD', label: 'On the road' },
  { key: 'DELIVERED', label: 'Delivered' },
];

const ORDER_STAGE: Partial<Record<OrderStatus, CrewStage>> = {
  PENDING_INVENTORY: 'WAITING_PICK',
  RECHECK: 'RECHECK',
  VERIFIED: 'STAGING',
  // D: back at the depot (already invoiced), waiting on the bay for another truck.
  RETURNED_TO_DEPOT: 'STAGING',
  LOADING: 'LOADING',
  LOAD_CHECKED: 'LOAD_CHECKED',
  ASSIGNED_TO_VEHICLE: 'RELEASED',
  OUT_FOR_DELIVERY: 'ON_ROAD',
  DELIVERED: 'DELIVERED',
};

const TRIP_STAGE: Partial<Record<TripStatus, CrewStage>> = {
  LOADING: 'LOADING',
  LOAD_CHECKED: 'LOAD_CHECKED',
  STAGED: 'RELEASED',
  OUT_FOR_DELIVERY: 'ON_ROAD',
  TRIP_CLOSED: 'DELIVERED',
};

/** One product line: what, how many and from where — never its price. */
export interface CrewLine {
  id: string;
  code: string | null;
  name: string;
  /** Verified quantity once picked, else the quantity ordered. */
  qty: number;
  /** The quantity ordered, only when it differs from `qty` (a short or changed pick). */
  orderedQty: number | null;
  uom: string;
  precision: number;
  godown: string;
}

/** One product on a truck, summed over the trip's orders. */
export interface CrewLoadLine {
  itemId: string;
  code: string | null;
  name: string;
  qty: number;
  uom: string;
  precision: number;
  /** How many of the trip's orders carry it. */
  orders: number;
}

export interface CrewOrder {
  id: string;
  orderNo: string;
  invoiceNo: string | null;
  stage: CrewStage;
  customer: string;
  area: string;
  phone: string;
  /** Number of lines on the order. */
  itemCount: number;
  lines: CrewLine[];
  urgent: boolean;
  wantedBy: string;
  counterPickup: boolean;
  /** D: taken off a trip on the road and back at the depot (already invoiced). */
  returned: boolean;
  /** Who is on it at this stage: the godown person who claimed the pick, or null. */
  picker: string | null;
  trip: { tripNumber: string; stop: number | null; vehicle: string; driver: string } | null;
}

export interface CrewTrip {
  id: string;
  tripNumber: string;
  stage: CrewStage;
  route: string;
  vehicle: string;
  driver: string;
  driverPhone: string;
  stops: number;
  delivered: number;
  load: CrewLoadLine[];
}

const short = (db: Database, id: string | null) => (id ? db.users.find((u) => u.id === id)?.fullName.split(' (')[0] ?? '' : null);
const isToday = (iso: string | null, today: string) => !!iso && localDate(new Date(iso)) === today;
const lineQty = (l: OrderItem) => l.verifiedQty ?? l.requestedQty;

function crewLine(db: Database, l: OrderItem): CrewLine {
  const item = db.items.find((x) => x.id === l.itemId)!;
  const qty = lineQty(l);
  return {
    id: l.id,
    code: item.shortCode,
    name: item.name,
    qty,
    orderedQty: qty !== l.requestedQty ? l.requestedQty : null,
    uom: item.primaryUom,
    precision: item.uomPrecision,
    godown: db.godowns.find((g) => g.id === l.godownId)?.name ?? '',
  };
}

function loadList(db: Database, orders: SalesOrder[]): CrewLoadLine[] {
  const byItem = new Map<string, CrewLoadLine & { orderIds: Set<string> }>();
  for (const o of orders)
    for (const l of o.items) {
      let row = byItem.get(l.itemId);
      if (!row) {
        const item = db.items.find((x) => x.id === l.itemId)!;
        row = { itemId: l.itemId, code: item.shortCode, name: item.name, qty: 0, uom: item.primaryUom, precision: item.uomPrecision, orders: 0, orderIds: new Set() };
        byItem.set(l.itemId, row);
      }
      row.qty += lineQty(l);
      row.orderIds.add(o.id);
    }
  return [...byItem.values()]
    .map(({ orderIds, ...row }) => ({ ...row, orders: orderIds.size }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

function crewOrder(db: Database, o: SalesOrder, stage: CrewStage): CrewOrder {
  const c = db.customers.find((x) => x.id === o.customerId)!;
  const t = o.deliveryTripId ? db.trips.find((x) => x.id === o.deliveryTripId) : undefined;
  return {
    id: o.id,
    orderNo: o.orderNo,
    invoiceNo: o.invoiceNo,
    stage,
    customer: c.name,
    area: c.area,
    phone: c.phone,
    itemCount: o.items.length,
    lines: o.items.map((l) => crewLine(db, l)),
    urgent: o.priority === 'URGENT',
    wantedBy: o.wantedBy,
    counterPickup: !o.deliveryRequired,
    returned: o.status === 'RETURNED_TO_DEPOT',
    picker: short(db, o.pickerId),
    trip: t
      ? { tripNumber: t.tripNumber, stop: o.tripStopPriority, vehicle: db.vehicles.find((v) => v.id === t.vehicleId)?.regNumber ?? '', driver: short(db, t.driverId) ?? '' }
      : null,
  };
}

/** GET /api/crew — orders in flight plus today's deliveries, and today's trips, grouped by stage. */
export function crewBoard(now = new Date()) {
  const db = getDb() as Database;
  const today = localDate(now);
  const orders = db.orders
    .filter((o) => ORDER_STAGE[o.status] && (o.status !== 'DELIVERED' || isToday(o.deliveredAt, today)))
    .map((o) => crewOrder(db, o, ORDER_STAGE[o.status]!))
    .sort((a, b) => Number(b.urgent) - Number(a.urgent) || (a.trip?.tripNumber ?? '').localeCompare(b.trip?.tripNumber ?? '') || (a.trip?.stop ?? 0) - (b.trip?.stop ?? 0) || a.orderNo.localeCompare(b.orderNo));
  const trips: CrewTrip[] = db.trips
    .filter((t) => TRIP_STAGE[t.status] && (t.status !== 'TRIP_CLOSED' || isToday(t.closedAt, today)))
    .map((t) => {
      const stops = db.orders.filter((o) => o.deliveryTripId === t.id);
      const driver = db.users.find((u) => u.id === t.driverId);
      return {
        id: t.id,
        tripNumber: t.tripNumber,
        stage: TRIP_STAGE[t.status]!,
        route: t.routeName,
        vehicle: db.vehicles.find((v) => v.id === t.vehicleId)?.regNumber ?? '',
        driver: driver?.fullName.split(' (')[0] ?? '',
        driverPhone: driver?.phone ?? '',
        stops: stops.length,
        delivered: stops.filter((o) => o.status === 'DELIVERED').length,
        load: loadList(db, stops),
      };
    })
    .sort((a, b) => a.tripNumber.localeCompare(b.tripNumber));
  return {
    date: today,
    stages: CREW_STAGES.map((s) => ({ ...s, orders: orders.filter((o) => o.stage === s.key), trips: trips.filter((t) => t.stage === s.key) })),
  };
}

export type CrewBoard = ReturnType<typeof crewBoard>;
