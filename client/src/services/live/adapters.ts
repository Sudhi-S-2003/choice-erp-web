// Live mode: the API answers with flat records (customerName, itemName, vehicleReg…); the screens were built on
// the in-browser views, which nest the customer, item, godown and people. These adapters rebuild those views
// from the API's fields, filling what the API leaves out from what this tab has already read (customers,
// items, godowns) and, for people, from the seeded staff list (the API uses the same user ids).
import type { AuditEvent, Customer, DeliveryTrip, Godown, ItemBatch, OrderItem, PriceLevel, Receipt, StockItem, User, UserRole, Vehicle } from '../../types';
import { authUserAsUser, useAuth } from '../../store/auth';
import { getDb } from '../db';
import { invoicingCompany, type CustomerView, type ItemView, type OrderLineView, type OrderView, type ReceiptView } from '../views';

// API records are read field by field; their full types live in the API docs.
type Json = Record<string, any>;

// What this tab has read from the API so far, to fill in records that only carry an id and a name.
const seen = {
  customers: new Map<string, CustomerView>(),
  items: new Map<string, ItemView>(),
  godowns: new Map<string, Godown>(),
};

const localDb = () => {
  try {
    return getDb();
  } catch {
    return null; // no book open yet
  }
};

/** A person by id: the seeded staff list (same ids as the API), else the signed-in person, else a stand-in. */
export function userById(id: string | null | undefined, name?: string): User | null {
  if (!id) return null;
  const local = localDb()?.users.find((u) => u.id === id);
  if (local) return local;
  const me = useAuth.getState().user;
  if (me?.id === id) return authUserAsUser(me);
  return { id, username: id, fullName: name ?? id, roles: [], phone: '' };
}

const company = () => {
  const db = localDb();
  return db ? invoicingCompany(db) : (null as never);
};

/**
 * The API names price levels as enum codes; the app (and LEVEL_LABEL) uses the list names. Translated on the
 * way in, so `item.prices[customer.defaultPriceLevel]` and the level labels keep working.
 */
const LEVEL_FROM_API: Record<string, PriceLevel> = { INSTITUTIONAL: 'INSTITUTIONAL', CASH_AND_CARRY: 'Cash & Carry', RETAIL: 'Retail', LULU: 'Lulu', MRP: 'MRP' };
export const priceLevel = (v: unknown) => (typeof v === 'string' ? LEVEL_FROM_API[v] ?? (v as PriceLevel) : (v as PriceLevel));
const LEVEL_TO_API = Object.fromEntries(Object.entries(LEVEL_FROM_API).map(([api, app]) => [app, api])) as Record<string, string>;

/** An outgoing body (order, adjustment, price check) with its price level named as the API expects. */
export function withApiLevel<T>(body: T): T {
  if (!body || typeof body !== 'object' || !('priceLevel' in body)) return body;
  const level = (body as Json).priceLevel;
  return { ...body, priceLevel: typeof level === 'string' ? LEVEL_TO_API[level] ?? level : level };
}

const prices = (p: Json | undefined) => Object.fromEntries(Object.entries(p ?? {}).map(([k, v]) => [priceLevel(k), Number(v)])) as Record<string, number>;

export function toCustomerView(c: Json): CustomerView {
  const view = { ...c, defaultPriceLevel: priceLevel(c.defaultPriceLevel) } as CustomerView;
  seen.customers.set(view.id, view);
  return view;
}

/** GET /customers/:id/prices rows: the level the customer's list falls back to, by its app name. */
export const toCustomerPrice = (p: Json) => ({ ...p, level: priceLevel(p.level) });

/** A customer known only by id and name (order and receipt lists): the full record when this tab has read it. */
function customerFor(id: string, name: string, gstin?: string | null): Customer {
  const known = seen.customers.get(id) ?? localDb()?.customers.find((c) => c.id === id);
  if (known) return known as Customer;
  return {
    id,
    code: '',
    name,
    customerType: 'RETAIL',
    gstin: gstin ?? null,
    address: '',
    area: '',
    pincode: '',
    distanceKm: 0,
    phone: '',
    stateCode: '',
    creditLimit: 0,
    currentOutstanding: 0,
    creditDays: 0,
    defaultPriceLevel: 'Cash & Carry',
    email: null,
  };
}

export function toGodown(g: Json): Godown {
  const godown: Godown = { ...(g as Godown), active: g.isActive ?? g.active ?? true };
  seen.godowns.set(godown.id, godown);
  return godown;
}

function godownFor(id: string, name?: string, code?: string): Godown {
  const known = seen.godowns.get(id) ?? localDb()?.godowns.find((g) => g.id === id);
  if (known) return known;
  const stub: Godown = { id, companyId: '', name: name ?? id, code: code ?? id, address: '', pincode: '' };
  if (name) seen.godowns.set(id, stub); // named by an item's stock: good enough until the godown list is read
  return stub;
}

export function toItemView(i: Json): ItemView {
  const stock = Object.values((i.stock?.godowns ?? {}) as Record<string, Json>).map((g) => ({
    godownId: g.godownId as string,
    physical: Number(g.physical ?? 0),
    reserved: Number(g.reserved ?? 0),
    quarantined: Number(g.quarantined ?? 0),
    available: Number(g.available ?? 0),
  }));
  for (const g of Object.values((i.stock?.godowns ?? {}) as Record<string, Json>)) godownFor(g.godownId, g.name, g.code);
  const view: ItemView = {
    ...(i as StockItem),
    lastPurchaseRate: i.lastPurchaseRate ?? 0,
    prices: prices(i.prices),
    stock,
    totalAvailable: Number(i.stock?.totalAvailable ?? stock.reduce((s, g) => s + g.available, 0)),
    // The item list carries no batches; the godown picks the batch when it verifies the order.
    batches: (i.batches ?? []) as ItemBatch[],
    nextExpiry: i.nextExpiry ?? null,
  };
  seen.items.set(view.id, view);
  return view;
}

function lineItem(l: Json): Omit<StockItem, 'lastPurchaseRate'> {
  const known = seen.items.get(l.itemId) ?? localDb()?.items.find((i) => i.id === l.itemId);
  const { lastPurchaseRate: _cost, ...base } = (known ?? {
    id: l.itemId,
    sku: l.sku ?? '',
    name: l.itemName ?? l.itemId,
    primaryUom: l.uom ?? '',
    uomPrecision: 3,
    hsnCode: l.hsnCode ?? '',
    gstRate: l.gstRate ?? 0,
    mrp: 0,
    lastPurchaseRate: 0,
    reorderLevel: 0,
    shortCode: null,
    group: '',
  }) as StockItem;
  return { ...base, id: l.itemId, sku: l.sku ?? base.sku, name: l.itemName ?? base.name, primaryUom: l.uom ?? base.primaryUom, hsnCode: l.hsnCode ?? base.hsnCode, gstRate: l.gstRate ?? base.gstRate };
}

function toLine(orderId: string, l: Json): OrderLineView {
  return {
    ...(l as OrderItem),
    orderId,
    verifiedQty: l.verifiedQty ?? null,
    batchId: l.batchId ?? null,
    item: lineItem(l),
    godown: godownFor(l.godownId),
    batch: l.batchId ? ({ id: l.batchId, itemId: l.itemId, godownId: l.godownId } as ItemBatch) : null,
  };
}

/**
 * GET /orders answers a summary per order: `itemCount`, no lines. A list view gets that many placeholder lines
 * (so counts like "3 lines" stay right); `hydrated` orders come from GET /orders/:id with every line.
 */
function placeholderLines(o: Json): OrderLineView[] {
  return Array.from({ length: Number(o.itemCount ?? 0) }, (_, n) =>
    toLine(o.id, { id: `${o.id}-line-${n}`, itemId: '', itemName: '', godownId: '', requestedQty: 0, unitPrice: 0, gstRate: 0, taxableAmount: 0, cgstAmount: 0, sgstAmount: 0, igstAmount: 0, lineTotal: 0, reservedQty: 0, isDiscrepancy: false, discrepancyReason: null, discrepancyNotes: null, loaded: false }),
  );
}

export function toOrderView(o: Json): OrderView {
  const receipts = ((o.receipts ?? []) as Json[]).map(
    (r): Receipt => ({ id: r.id, receiptNo: r.receiptNo, orderId: o.id, customerId: o.customerId, components: r.components ?? [], total: r.total ?? 0, change: r.change ?? 0, context: r.context ?? 'COUNTER', allocations: r.allocations ?? [], createdBy: r.createdBy ?? '', createdAt: r.createdAt }),
  );
  const trip = o.deliveryTripId ? ({ id: o.deliveryTripId, tripNumber: o.tripNumber ?? '', vehicleId: '', driverId: '', routeName: '', status: o.onLoadingTruck ? 'LOADING' : 'STAGED' } as DeliveryTrip) : null;
  const vehicle: Vehicle | null = o.vehicleReg ? { id: '', regNumber: o.vehicleReg, model: '', payloadCapacity: 0, currentOdometer: 0, currentYardId: null } : null;
  return {
    ...(o as OrderView),
    priceLevel: priceLevel(o.priceLevel),
    customer: customerFor(o.customerId, o.customerName, o.customerGstin),
    company: company(),
    billingAgent: userById(o.billingAgentId),
    inventoryChecker: userById(o.inventoryCheckerId),
    creditOverrideUser: userById(o.creditOverrideBy),
    deliveredBy: userById(o.deliveredByDriverId),
    trip,
    vehicle,
    items: Array.isArray(o.items) ? (o.items as Json[]).map((l) => toLine(o.id, l)) : placeholderLines(o),
    receipts,
    receiptIds: receipts.map((r) => r.id),
    placeOfSupply: o.placeOfSupply ?? '',
    placeOfSupplyLabel: o.placeOfSupplyLabel ?? '',
    discrepancyReasons: o.discrepancyReasons ?? [],
    creditReasons: o.creditReasons ?? [],
    recheckRequestedByUser: userById(o.recheckRequestedBy),
    billingOwner: userById(o.billingOwnerId ?? o.billingAgentId),
    picker: userById(o.pickerId),
    pickerId: o.pickerId ?? null,
    podGeo: o.podGeo ?? null,
    einvoice: o.einvoice ?? null,
    ewayBill: o.ewayBill ?? null,
  };
}

/** GET /orders/receipts rows: amount, mode and issuedBy, rebuilt into the counter receipt view. */
export function toReceiptView(r: Json): ReceiptView {
  const components = (r.paymentComponents?.length ? r.paymentComponents : [{ mode: r.mode, amount: r.amount, reference: null }]) as Receipt['components'];
  return {
    id: r.id,
    receiptNo: r.receiptNo,
    orderId: r.orderId ?? null,
    customerId: r.customerId,
    components,
    total: r.amount ?? r.total ?? 0,
    change: r.changeReturned ?? 0,
    context: r.context ?? 'COUNTER',
    allocations: r.allocations ?? [],
    createdBy: r.issuedBy ?? '',
    createdAt: r.createdAt,
    customer: customerFor(r.customerId, r.customerName),
    company: company(),
    order: r.orderId ? { id: r.orderId, orderNo: r.orderNo, invoiceNo: r.invoiceNo ?? null, grandTotal: r.amount ?? 0 } : null,
    user: userById(r.issuedBy),
  };
}

/** GET /orders/:id/audit rows (timestamp, actorId, toStatus, note) as the app's audit events. */
export function toAuditView(orderId: string, e: Json): AuditEvent & { user: User | null } {
  return {
    id: e.id,
    at: e.timestamp ?? e.at,
    userId: e.actorId ?? e.userId ?? '',
    role: (e.actorRole ?? e.role) as UserRole | undefined,
    orderId,
    action: e.action ?? e.toStatus ?? '',
    detail: e.detail ?? e.note ?? '',
    status: e.toStatus ?? undefined,
    user: userById(e.actorId ?? e.userId, e.user?.fullName),
  };
}

/** GET /orders/overview's recent activity carries `user: { id, fullName }`; the screens expect a full User. */
export function withUsers<T extends { recent?: Json[] }>(overview: T): T {
  return { ...overview, recent: (overview.recent ?? []).map((e) => ({ ...e, user: userById(e.userId, e.user?.fullName) })) };
}
