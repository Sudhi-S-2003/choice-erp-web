// C2 (post-MVP change list, 22 Oct): several roles per person and the acting role on audit entries,
// trip collectors and cash custody (point 10), the change float kept out of the books (point 14), the
// crew board (point 15), responsibility handovers (point 16) and 3-letter product shorthands (point 17).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildDemoSeed } from '../data/demoHistory';
import { buildSeed } from '../data/seed';
import { countCash } from '../lib/denominations';
import { activityRows } from './activity';
import { cashCustody, closeCounter, counterDay, myCash, openCounter, receiveFromCollector, receiveHandover } from './counter';
import { crewBoard } from './crew';
import { buildDashboard } from './dashboard';
import { getDb, resetDb } from './db';
import * as dispatch from './dispatch';
import * as duties from './duties';
import * as inventory from './inventory';
import { rankItems, searchItems } from './lookups';
import * as orders from './orders';
import { localDate } from './orders';
import { buildReport } from './reports';
import { setActingRole } from './roles';
import * as security from './security';
import { updateNumbering, updateSettings } from './settings';
import { codeCandidates, setShortCode, suggestShortCode } from './shortcodes';
import { setUserRoles } from './staff';
import { FLOAT, SECURITY, loadAndRelease, openToday, tickAll } from './testkit';
import type { AuditEvent, Database } from '../types';

const BILLING = 'usr-anjali';
const DIVYA = 'usr-divya';
const GODOWN = 'usr-manoj';
const BIJU = 'usr-biju';
const SURESH = 'usr-suresh';
const RAJESH = 'usr-rajesh';
const ADMIN = 'usr-arun';
const MD = 'usr-mohan';
const POD = 'data:image/jpeg;base64,AAAA';

const db = () => getDb() as Database;
const order = (id: string) => orders.getOrder(id);
const trip = (id: string) => dispatch.getTrip(id);
const lastEvent = (action?: string): AuditEvent => [...db().audit].reverse().find((e) => !action || e.action === action)!;
const pick = (id: string, by = GODOWN) =>
  inventory.verifyOrder(id, { verificationResults: order(id).items.filter((l) => l.verifiedQty == null).map((l) => ({ orderItemId: l.id, verifiedQty: l.requestedQty, isDiscrepancy: false })) }, by);

/** The Jade Wok: 10 × FORTUNE oil at ₹180 + 5% = ₹1,890, cash on delivery. */
const boxOrder = () =>
  orders.createOrder(
    { customerId: 'cust-003', priceLevel: 'Cash & Carry', deliveryRequired: true, paymentMode: 'CASH', submitToInventory: true, items: [{ itemId: 'item-fort-sun', godownId: 'gdn-chk', quantity: 10, unitPrice: 180 }] },
    BILLING,
  );

/** A COD trip delivered with ₹1,000 cash + ₹890 UPI and closed, with the given collector (null = the counter). */
function closedCashTrip(collectorId: string | null, driverId = RAJESH, vehicleId = 'veh-dost') {
  const box = boxOrder();
  pick(box.id);
  const t = loadAndRelease({ vehicleId, driverId, collectorId, routeName: 'Central', stops: [{ orderId: box.id, priority: 1 }] }, BILLING);
  const { currentOdometer: start, currentYardId: yard } = db().vehicles.find((v) => v.id === vehicleId)!;
  dispatch.startTrip(t.tripId, { startOdometer: start, takenFromYardId: yard! }, driverId);
  dispatch.deliverOrder(box.id, { podPhotoUrl: POD, receiverName: 'Owner', collection: [{ mode: 'CASH', amount: 1000 }, { mode: 'UPI', amount: 890, reference: 'UPI/88213' }] }, driverId);
  return { tripId: t.tripId, tripNumber: t.tripNumber, close: () => dispatch.completeTrip(t.tripId, { endOdometer: start + 22, parkedAtYardId: yard! }, driverId) };
}

beforeEach(() => resetDb(buildSeed()));
afterEach(() => setActingRole(null));

describe('several roles per person (C2 A)', () => {
  it('seeds Biju with Godown + Security, (E) Divya with Billing + Purchase, and everyone else with one role', () => {
    const users = buildSeed().users;
    expect(users.find((u) => u.id === BIJU)!.roles).toEqual(['INVENTORY', 'SECURITY']);
    expect(users.find((u) => u.id === DIVYA)!.roles).toEqual(['BILLING', 'PURCHASE']);
    expect(users.filter((u) => u.id !== BIJU && u.id !== DIVYA).every((u) => u.roles.length === 1)).toBe(true);
  });

  it('lets a person through every gate of every role they hold', () => {
    const box = boxOrder();
    pick(box.id, BIJU); // godown
    const t = dispatch.assignTrip({ vehicleId: 'veh-dost', driverId: RAJESH, routeName: 'Central', stops: [{ orderId: box.id, priority: 1 }] }, BILLING);
    expect(() => security.markLoaded(box.id, { lineIds: order(box.id).items.map((l) => l.id), loaded: true }, GODOWN)).toThrow(/Only security/);
    security.markLoaded(box.id, { lineIds: order(box.id).items.map((l) => l.id), loaded: true }, BIJU); // security
    expect(security.signOffLoad(t.tripId, BIJU)).toMatchObject({ status: 'LOAD_CHECKED' });
    expect(trip(t.tripId)).toMatchObject({ loadCheckedBy: BIJU, securityId: BIJU });
  });

  it('honours roles granted on Staff & roles: supervisor masters, driver lists', () => {
    expect(() => updateNumbering({ RET: 3150 }, DIVYA)).toThrow(/Only the supervisor/);
    setUserRoles(DIVYA, { roles: ['BILLING', 'ADMIN'] }, ADMIN);
    expect(updateNumbering({ RET: 3150 }, DIVYA)).toMatchObject({ RET: 3150 });
    expect(dispatch.fleet().drivers.map((d) => d.id)).not.toContain(GODOWN);
    setUserRoles(GODOWN, { roles: ['INVENTORY', 'DRIVER'] }, ADMIN);
    expect(dispatch.fleet().drivers.map((d) => d.id)).toContain(GODOWN);
    const box = boxOrder();
    pick(box.id);
    expect(dispatch.assignTrip({ vehicleId: 'veh-dost', driverId: GODOWN, routeName: 'r', stops: [{ orderId: box.id, priority: 1 }] }, BILLING).status).toBe('LOADING');
  });

  it('needs at least one role, keeps the MD role fixed and audits the change', () => {
    expect(() => setUserRoles(BIJU, { roles: [] }, ADMIN)).toThrow(/at least one role/);
    expect(() => setUserRoles(BIJU, { roles: ['INVENTORY'] }, BILLING)).toThrow(/Only the supervisor/);
    expect(() => setUserRoles(BIJU, { roles: ['INVENTORY', 'MANAGEMENT'] }, ADMIN)).toThrow(/Management role/);
    expect(() => setUserRoles(MD, { roles: ['ADMIN'] }, ADMIN)).toThrow(/Management role/);
    expect(() => setUserRoles(ADMIN, { roles: ['BILLING'] }, ADMIN)).toThrow(/your own supervisor role/);
    const biju = setUserRoles(BIJU, { roles: ['SECURITY', 'INVENTORY', 'DRIVER'] }, ADMIN);
    expect(biju.roles).toEqual(['INVENTORY', 'SECURITY', 'DRIVER']); // primary role stays first
    expect(lastEvent()).toMatchObject({ action: 'ROLES_CHANGED', userId: ADMIN, role: 'ADMIN', detail: 'Biju Thomas: Godown, Security → Godown, Security, Driver' });
    const n = db().audit.length;
    setUserRoles(BIJU, { roles: ['DRIVER', 'SECURITY', 'INVENTORY'] }, ADMIN); // same set: no entry
    expect(db().audit).toHaveLength(n);
  });
});

describe('acting role on audit entries (C2 A)', () => {
  it('records the role the person acted as', () => {
    const box = boxOrder();
    setActingRole('INVENTORY');
    pick(box.id, BIJU);
    expect(lastEvent('VERIFIED')).toMatchObject({ userId: BIJU, role: 'INVENTORY' });
    dispatch.assignTrip({ vehicleId: 'veh-dost', driverId: RAJESH, routeName: 'r', stops: [{ orderId: box.id, priority: 1 }] }, BILLING);
    setActingRole('SECURITY');
    security.flagLoadLine(box.id, { lineId: order(box.id).items[0].id, issue: 'MISSING', reason: 'Not on the truck' }, BIJU);
    expect(lastEvent('LOAD_LINE_FLAGGED')).toMatchObject({ userId: BIJU, role: 'SECURITY' });
    const row = activityRows(db()).find((r) => r.action === 'LOAD_LINE_FLAGGED')!;
    expect(row.user).toMatchObject({ id: BIJU, role: 'SECURITY' });
    expect(activityRows(db()).find((r) => r.action === 'VERIFIED')!.user).toMatchObject({ id: BIJU, role: 'INVENTORY' });
  });

  it('uses the gate’s role when the acting role is another, and the primary role when nothing says otherwise', () => {
    const box = boxOrder();
    expect(lastEvent('SUBMITTED')).toMatchObject({ userId: BILLING, role: 'BILLING' });
    pick(box.id, BIJU); // no acting role set: Biju's primary role
    expect(lastEvent('VERIFIED').role).toBe('INVENTORY');
    const t = dispatch.assignTrip({ vehicleId: 'veh-dost', driverId: RAJESH, routeName: 'r', stops: [{ orderId: box.id, priority: 1 }] }, BILLING);
    setActingRole('INVENTORY'); // acting as godown, but the security gate is what let him sign off
    security.markLoaded(box.id, { lineIds: order(box.id).items.map((l) => l.id), loaded: true }, BIJU);
    security.signOffLoad(t.tripId, BIJU);
    expect(lastEvent('TRIP_LOAD_CHECKED')).toMatchObject({ userId: BIJU, role: 'SECURITY' });
    // An acting role the person does not hold is ignored.
    setActingRole('ADMIN');
    orders.createOrder({ customerId: 'cust-005', priceLevel: 'Cash & Carry', deliveryRequired: true, paymentMode: 'CASH', submitToInventory: true, items: [{ itemId: 'item-fort-sun', godownId: 'gdn-chk', quantity: 1, unitPrice: 180 }] }, BILLING);
    expect(lastEvent('SUBMITTED').role).toBe('BILLING');
  });
});

describe('trip collector and cash custody (C2 B, point 10)', () => {
  it('only lets a staff member other than billing, the driver and the MD collect', () => {
    const box = boxOrder();
    pick(box.id);
    const assign = (collectorId: string) => dispatch.assignTrip({ vehicleId: 'veh-dost', driverId: RAJESH, collectorId, routeName: 'r', stops: [{ orderId: box.id, priority: 1 }] }, BILLING);
    expect(() => assign(RAJESH)).toThrow(/cannot collect their own cash/);
    expect(() => assign(MD)).toThrow(/MD does not collect/);
    expect(() => assign(DIVYA)).toThrow(/Billing counter/);
    expect(dispatch.fleet().collectors.map((u) => u.id)).toEqual(['usr-manoj', 'usr-suresh', 'usr-rajesh', 'usr-arun', 'usr-biju', 'usr-security']);
    const t = assign(SECURITY);
    expect(trip(t.tripId).collector?.id).toBe(SECURITY);
    expect(lastEvent('TRIP_ASSIGNED').detail).toMatch(/cash to Vinod S \(collector\)$/);
  });

  it('moves the cash driver → collector (custody) → billing, with a note for each difference', () => {
    const { tripId, tripNumber, close } = closedCashTrip(SECURITY);
    // On the road: Rajesh holds it.
    expect(cashCustody(db())).toEqual([expect.objectContaining({ userId: RAJESH, kind: 'DRIVER', amount: 1000 })]);
    expect(myCash(SECURITY).onRoad.map((t) => t.id)).toEqual([tripId]);
    close();
    expect(counterDay().pendingHandovers).toHaveLength(0); // not the counter's to take
    expect(counterDay().awaitingCollector.map((t) => t.id)).toEqual([tripId]);
    expect(myCash(SECURITY).toReceive.map((t) => t.id)).toEqual([tripId]);
    expect(() => receiveHandover({ tripId, amount: 1000 }, BILLING)).toThrow(/goes to Vinod S/);
    expect(() => receiveHandover({ tripId, amount: 950 }, SECURITY)).toThrow(/note/);
    const h = receiveHandover({ tripId, amount: 1000 }, SECURITY);
    expect(h).toMatchObject({ collectorId: SECURITY, receivedBy: SECURITY, amount: 1000, billingAmount: null, billingAt: null });
    expect(lastEvent('CASH_HANDOVER')).toMatchObject({ userId: SECURITY, role: 'SECURITY' });
    expect(lastEvent('CASH_HANDOVER').detail).toMatch(/to Vinod S \(collector\), who holds it until billing receives it/);
    // Vinod's custody now; not yet drawer cash.
    expect(cashCustody(db())).toEqual([expect.objectContaining({ userId: SECURITY, kind: 'COLLECTOR', amount: 1000, trips: [expect.objectContaining({ tripNumber })] })]);
    expect(buildDashboard(db(), 'TODAY').fleet).toMatchObject({ cashWithDrivers: 0, cashWithCollectors: 1000 });
    expect(counterDay()).toMatchObject({ driverCash: 0 });
    expect(counterDay().fromCollectors.map((x) => x.tripId)).toEqual([tripId]);
    expect(myCash(SECURITY).holding.map((x) => x.amount)).toEqual([1000]);
    // Billing receives it from Vinod; a difference needs a note.
    expect(() => receiveFromCollector({ tripId, amount: 1000 }, SECURITY)).toThrow(/Only billing/);
    expect(() => receiveFromCollector({ tripId, amount: 980 }, BILLING)).toThrow(/differs from the ₹1,000.00 Vinod S received/);
    receiveFromCollector({ tripId, amount: 980, note: '₹20 short — Vinod to make good' }, DIVYA);
    expect(() => receiveFromCollector({ tripId, amount: 980 }, BILLING)).toThrow(/already received/);
    expect(lastEvent()).toMatchObject({ action: 'COLLECTOR_CASH_RECEIVED', userId: DIVYA, role: 'BILLING' });
    expect(lastEvent().detail).toMatch(/Vinod S handed ₹980.00 to billing .* short ₹20.00: ₹20 short — Vinod to make good/);
    expect(cashCustody(db())).toEqual([]);
    expect(buildDashboard(db(), 'TODAY').fleet).toMatchObject({ cashWithDrivers: 0, cashWithCollectors: 0 });
    expect(counterDay()).toMatchObject({ driverCash: 980 });
    expect(activityRows(db()).find((r) => r.action === 'COLLECTOR_CASH_RECEIVED')).toMatchObject({ area: 'CASH', trip: { id: tripId } });
  });

  it('keeps the counter flow one step when billing collects', () => {
    const { tripId, close } = closedCashTrip(null);
    close();
    expect(counterDay().pendingHandovers.map((t) => t.id)).toEqual([tripId]);
    expect(() => receiveHandover({ tripId, amount: 1000 }, SECURITY)).toThrow(/billing counter/);
    expect(receiveHandover({ tripId, amount: 1000 }, BILLING)).toMatchObject({ collectorId: null, billingAmount: 1000, billingReceivedBy: BILLING });
    expect(counterDay()).toMatchObject({ driverCash: 1000 });
    expect(counterDay().fromCollectors).toEqual([]);
  });

  it('shows cash held per person: each driver, and each collector, summed over their trips', () => {
    const a = closedCashTrip(SECURITY, RAJESH, 'veh-dost');
    const b = closedCashTrip(SECURITY, SURESH, 'veh-bolero');
    a.close();
    expect(cashCustody(db()).map((c) => [c.userId, c.kind, c.amount])).toEqual([
      [RAJESH, 'DRIVER', 1000],
      [SURESH, 'DRIVER', 1000],
    ]);
    receiveHandover({ tripId: a.tripId, amount: 1000 }, SECURITY);
    b.close();
    receiveHandover({ tripId: b.tripId, amount: 1000 }, SECURITY);
    const custody = buildDashboard(db(), 'TODAY').fleet.custody;
    expect(custody).toEqual([expect.objectContaining({ userId: SECURITY, name: 'Vinod S', kind: 'COLLECTOR', amount: 2000 })]);
    expect(custody[0].trips.map((t) => t.tripId)).toEqual([a.tripId, b.tripId]);
  });
});

describe('change float kept out of the books (C2 C, point 14)', () => {
  it('counts the float at opening and requires it to total the float', () => {
    expect(db().settings.changeFloat).toBe(4000);
    expect(countCash(FLOAT)).toBe(4000);
    expect(() => openCounter({ denominations: { 500: 7 } }, BILLING)).toThrow(/₹3,500.00; the change float is ₹4,000.00/);
    expect(() => openCounter({ denominations: FLOAT }, SECURITY)).toThrow(/Only billing/);
    expect(openToday()).toMatchObject({ changeFloat: 4000, denominations: FLOAT, openedBy: BILLING });
    expect(() => openToday()).toThrow(/already open/);
    expect(lastEvent()).toMatchObject({ action: 'COUNTER_OPENED', refs: { openingId: counterDay().opening!.id } });
    expect(activityRows(db())[0]).toMatchObject({ area: 'CASH', closing: { date: localDate(), opening: true } });
  });

  it('expects collected cash only, sets the float aside by denomination and moves every counted rupee to office cash', () => {
    orders.createCounterSale(
      { customerId: 'cust-006', priceLevel: 'Cash & Carry', deliveryRequired: false, paymentMode: 'CASH', submitToInventory: false, items: [{ itemId: 'item-fort-sun', godownId: 'gdn-chk', quantity: 2, unitPrice: 180 }] },
      { components: [{ mode: 'CASH', amount: 378 }] },
      BILLING,
    );
    const close = (extra: object) => closeCounter({ floatDenominations: FLOAT, denominations: { 200: 1, 100: 1, 50: 1, 20: 1, 5: 1, 2: 1, 1: 1 }, ...extra }, BILLING);
    expect(() => close({})).toThrow(/Count the ₹4,000.00 change float to open the counter/);
    openToday();
    expect(() => close({ floatDenominations: { ...FLOAT, 10: 49 } })).toThrow(/Set aside exactly the ₹4,000.00 change float; ₹3,990.00/);
    // Expected = ₹378 counter cash; no ₹4,000 in it.
    const c = close({});
    expect(c).toMatchObject({ changeFloat: 4000, floatDenominations: FLOAT, expectedCash: 378, countedCash: 378, variance: 0, cashToOffice: 378 });
    expect(lastEvent('COUNTER_CLOSED').detail).toBe(`${localDate()}: expected ₹378.00, counted ₹378.00; ₹378.00 moved to office cash (now ₹10,378.00); change float ₹4,000.00 set aside (not in the books)`);
    // The float never reaches the reports or the dashboard's cash.
    const today = localDate();
    expect(buildReport(db(), { report: 'COLLECTIONS', from: today, to: today }).totals).toMatchObject({ cash: 378 });
    expect(buildDashboard(db(), 'TODAY').exceptions.cashVariance).toMatchObject({ closings: 1, withVariance: 0, shortage: 0, excess: 0 });
  });

  it('shows a note shortage as a collected-cash shortage', () => {
    orders.createCounterSale(
      { customerId: 'cust-006', priceLevel: 'Cash & Carry', deliveryRequired: false, paymentMode: 'CASH', submitToInventory: false, items: [{ itemId: 'item-fort-sun', godownId: 'gdn-chk', quantity: 2, unitPrice: 180 }] },
      { components: [{ mode: 'CASH', amount: 378 }] },
      BILLING,
    );
    openToday();
    // A ₹100 note is missing from the drawer: the float is still set aside whole, so collected cash is ₹100 short.
    expect(() => closeCounter({ floatDenominations: FLOAT, denominations: { 200: 1, 50: 1, 20: 1, 5: 1, 2: 1, 1: 1 } }, BILLING)).toThrow(/Collected cash is short by ₹100.00/);
    const c = closeCounter({ floatDenominations: FLOAT, denominations: { 200: 1, 50: 1, 20: 1, 5: 1, 2: 1, 1: 1 }, notes: 'One ₹100 note missing' }, BILLING);
    expect(c).toMatchObject({ expectedCash: 378, countedCash: 278, variance: -100, cashToOffice: 278 });
    expect(lastEvent('CASH_VARIANCE').detail).toMatch(/Shortage of ₹100.00 in collected cash/);
    expect(buildDashboard(db(), 'TODAY').exceptions.cashVariance).toMatchObject({ withVariance: 1, shortage: -100 });
  });

  it('takes a new float amount from the next opening', () => {
    updateSettings({ creditWarnPct: 80, overdueGraceDays: 30, ewayThreshold: 0, nearExpiryDays: 30, changeFloat: 5000 }, ADMIN);
    expect(lastEvent()).toMatchObject({ action: 'SETTINGS_CHANGED', detail: 'changeFloat: 4000 → 5000' });
    expect(() => openToday()).toThrow(/change float is ₹5,000.00/);
    openCounter({ denominations: { ...FLOAT, 500: 2 } }, BILLING);
    expect(counterDay()).toMatchObject({ changeFloat: 5000 });
  });

  it('keeps the demo history on the same model', () => {
    const demo = buildDemoSeed();
    expect(demo.counterClosings.length).toBeGreaterThan(20);
    for (const c of demo.counterClosings) {
      expect(countCash(c.floatDenominations), c.date).toBe(4000);
      expect(c.cashToOffice).toBe(c.countedCash);
      expect(c.expectedCash).toBe(Math.round((c.cashSales + c.cashCollections + c.driverCash - c.expenses.reduce((s, e) => s + e.amount, 0)) * 100) / 100);
      expect(c.expectedCash).toBeGreaterThanOrEqual(0);
      expect(c.countedCash).toBeGreaterThanOrEqual(0);
      const opening = demo.counterOpenings.find((o) => o.date === c.date)!;
      expect(countCash(opening.denominations)).toBe(4000);
    }
    expect(demo.cashHandovers.every((h) => h.collectorId === null && h.billingAmount === h.amount && h.billingAt === h.at)).toBe(true);
  });
});

describe('crew board (C2 D, point 15)', () => {
  const MONEY = /price|total|amount|credit|balance|outstanding|cash|tax|rate|mrp|subtotal|charge|paid|receiv|limit|value/i;

  function keys(x: unknown, out: string[] = []): string[] {
    if (Array.isArray(x)) x.forEach((v) => keys(v, out));
    else if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) out.push(k), keys(v, out);
    return out;
  }

  it('shows today’s orders and trips by stage, with phone numbers and no money fields', () => {
    const waiting = boxOrder();
    const staged = orders.createOrder(
      { customerId: 'cust-001', priceLevel: 'Cash & Carry', deliveryRequired: true, paymentMode: 'CREDIT', priority: 'URGENT', submitToInventory: true, items: [{ itemId: 'item-mcc-9mm', godownId: 'gdn-chk', quantity: 5, unitPrice: 141 }] },
      BILLING,
    );
    pick(staged.id);
    const { tripId, close } = closedCashTrip(null); // a delivered trip of today
    close();
    const board = crewBoard();
    const stage = (key: string) => board.stages.find((s) => s.key === key)!;
    expect(board.stages.map((s) => s.label)).toEqual(['Waiting for pick', 'Recheck', 'Verified · staging', 'Loading', 'Load checked', 'Released', 'On the road', 'Delivered']);
    expect(stage('WAITING_PICK').orders).toEqual([expect.objectContaining({ id: waiting.id, customer: 'THE JADE WOK', area: 'Trivandrum Central', phone: '9744556677', itemCount: 1 })]);
    expect(stage('STAGING').orders).toEqual([expect.objectContaining({ id: staged.id, urgent: true, phone: '9447102938' })]);
    expect(stage('DELIVERED').trips).toEqual([expect.objectContaining({ id: tripId, vehicle: 'KL-01-BW-8821', driver: 'Rajesh Nair', stops: 1, delivered: 1 })]);
    expect(stage('DELIVERED').orders[0].trip).toMatchObject({ tripNumber: 'TRIP-2026-0045', stop: 1, vehicle: 'KL-01-BW-8821', driver: 'Rajesh Nair' });
    const found = keys(board).filter((k) => MONEY.test(k));
    expect(found).toEqual([]);
    // No rupee figure from the orders leaks in under another name either.
    const text = JSON.stringify(board);
    for (const o of db().orders) expect(text).not.toContain(String(o.grandTotal));
  });

  it('lists each order’s items (code, name, quantity, godown) and a summed load list per trip', () => {
    const box = boxOrder();
    expect(crewBoard().stages[0].orders[0].lines).toEqual([
      { id: box.items[0].id, code: 'FFS', name: 'FORTUNE FRYOLA SUN 1 LTR', qty: 10, orderedQty: null, uom: 'Nos', precision: 0, godown: 'Main (Chackai)' },
    ]);
    const two = orders.createOrder(
      { customerId: 'cust-001', priceLevel: 'Cash & Carry', deliveryRequired: true, paymentMode: 'CREDIT', submitToInventory: true, items: [{ itemId: 'item-fort-sun', godownId: 'gdn-chk', quantity: 4, unitPrice: 180 }, { itemId: 'item-mcc-9mm', godownId: 'gdn-chk', quantity: 2.5, unitPrice: 141 }] },
      BILLING,
    );
    pick(box.id);
    pick(two.id);
    loadAndRelease({ vehicleId: 'veh-dost', driverId: RAJESH, routeName: 'Central', stops: [{ orderId: box.id, priority: 1 }, { orderId: two.id, priority: 2 }] }, BILLING);
    // A short pick shows what goes on the truck, with the ordered quantity beside it (read model only).
    db().orders.find((o) => o.id === two.id)!.items[0].verifiedQty = 3;
    const board = crewBoard();
    const released = board.stages.find((s) => s.key === 'RELEASED')!;
    expect(released.orders.find((o) => o.id === two.id)!.lines[0]).toMatchObject({ qty: 3, orderedQty: 4 });
    expect(released.trips[0].load).toEqual([
      { itemId: 'item-fort-sun', code: 'FFS', name: 'FORTUNE FRYOLA SUN 1 LTR', qty: 13, uom: 'Nos', precision: 0, orders: 2 },
      { itemId: 'item-mcc-9mm', code: 'MFF', name: 'MCCAIN FRENCH FRIES 9 MM-KG', qty: 2.5, uom: 'Kg', precision: 3, orders: 1 },
    ]);
  });
});

describe('responsibility handover (C2 E, point 16)', () => {
  it('lets a godown claim a pick, hand it to a colleague who holds the role, and blocks everyone else', () => {
    const box = boxOrder();
    expect(() => duties.claimDuty('PICK', box.id, SECURITY)).toThrow(/Only the godown/);
    duties.claimDuty('PICK', box.id, GODOWN);
    expect(order(box.id).picker?.id).toBe(GODOWN);
    expect(() => duties.claimDuty('PICK', box.id, BIJU)).toThrow(/Manoj K has claimed ORD-2026-0001/);
    expect(() => pick(box.id, BIJU)).toThrow(/Manoj K is responsible for the pick of ORD-2026-0001/);
    const req = (toUserId: string, by = GODOWN) => duties.requestHandover({ kind: 'PICK', orderId: box.id, toUserId, reason: 'Going off shift' }, by);
    expect(() => req(SECURITY)).toThrow(/does not hold the Godown role/);
    expect(() => req(MD)).toThrow(/MD neither hands over nor takes over/);
    expect(() => req(GODOWN, BIJU)).toThrow(/Only Manoj K/);
    const r = req(BIJU);
    expect(r).toMatchObject({ status: 'PENDING', fromUserId: GODOWN, toUserId: BIJU });
    expect(() => req(BIJU)).toThrow(/already waiting/);
    expect(duties.myHandovers(BIJU).incoming.map((x) => x.id)).toEqual([r.id]);
    // Until accepted, Manoj stays responsible.
    expect(order(box.id).picker?.id).toBe(GODOWN);
    expect(() => duties.acceptHandover(r.id, GODOWN)).toThrow(/Only Biju Thomas can accept/);
    duties.acceptHandover(r.id, BIJU);
    expect(order(box.id).picker?.id).toBe(BIJU);
    expect(lastEvent()).toMatchObject({ action: 'HANDOVER_ACCEPTED', userId: BIJU, orderId: box.id });
    expect(() => pick(box.id, GODOWN)).toThrow(/Biju Thomas is responsible/);
    pick(box.id, BIJU);
    expect(order(box.id)).toMatchObject({ status: 'VERIFIED', inventoryCheckerId: BIJU, pickerId: null });
    expect(activityRows(db()).filter((x) => x.area === 'STAFF').map((x) => x.action)).toEqual(['HANDOVER_ACCEPTED', 'HANDOVER_REQUESTED']);
  });

  it('keeps the sender responsible on decline, and lets the supervisor force a pending request', () => {
    const box = boxOrder();
    const send = () => duties.requestHandover({ kind: 'ORDER_BILLING', orderId: box.id, toUserId: DIVYA, reason: 'Lunch' }, BILLING);
    // The order is with the godown, not billing.
    expect(() => send()).toThrow(/not with billing/);
    pick(box.id);
    expect(() => duties.requestHandover({ kind: 'ORDER_BILLING', orderId: box.id, toUserId: DIVYA, reason: 'Lunch' }, MD)).toThrow(/MD neither/);
    const r1 = send();
    expect(() => duties.declineHandover(r1.id, { note: 'Busy' }, BILLING)).toThrow(/Only Divya R/);
    duties.declineHandover(r1.id, { note: 'Busy at the counter' }, DIVYA);
    expect(order(box.id).billingOwner?.id).toBe(BILLING);
    expect(lastEvent()).toMatchObject({ action: 'HANDOVER_DECLINED', detail: expect.stringMatching(/declined: Busy at the counter; Anjali M stays responsible/) });
    const r2 = send();
    expect(() => duties.forceHandover(r2.id, {}, BILLING)).toThrow(/Only the supervisor/);
    duties.forceHandover(r2.id, { note: 'Anjali left early' }, ADMIN);
    expect(order(box.id)).toMatchObject({ billingOwnerId: DIVYA, billingAgentId: BILLING });
    expect(order(box.id).billingOwner?.id).toBe(DIVYA);
    expect(lastEvent()).toMatchObject({ action: 'HANDOVER_FORCED', userId: ADMIN, role: 'ADMIN' });
    expect(lastEvent().detail).toMatch(/forced by Arun Varma: Anjali left early; Divya R is now responsible/);
    expect(() => duties.acceptHandover(r2.id, DIVYA)).toThrow(/already forced/);
    expect(duties.listHandovers().map((x) => x.status)).toEqual(['FORCED', 'DECLINED']);
  });

  it('moves a load check to anyone who holds Security', () => {
    const box = boxOrder();
    pick(box.id);
    const t = dispatch.assignTrip({ vehicleId: 'veh-dost', driverId: RAJESH, routeName: 'r', stops: [{ orderId: box.id, priority: 1 }] }, BILLING);
    security.markLoaded(box.id, { lineIds: order(box.id).items.map((l) => l.id), loaded: false }, SECURITY); // first tick claims it
    expect(trip(t.tripId).securityId).toBe(SECURITY);
    expect(() => security.markLoaded(box.id, { lineIds: order(box.id).items.map((l) => l.id), loaded: true }, BIJU)).toThrow(/Vinod S is responsible for the load check/);
    expect(() => duties.requestHandover({ kind: 'LOAD_CHECK', tripId: t.tripId, toUserId: GODOWN, reason: 'Gate shift' }, SECURITY)).toThrow(/Security role/);
    const r = duties.requestHandover({ kind: 'LOAD_CHECK', tripId: t.tripId, toUserId: BIJU, reason: 'Gate shift' }, SECURITY);
    duties.acceptHandover(r.id, BIJU);
    security.markLoaded(box.id, { lineIds: order(box.id).items.map((l) => l.id), loaded: true }, BIJU);
    expect(security.signOffLoad(t.tripId, BIJU).status).toBe('LOAD_CHECKED');
  });

  it('changes a trip’s driver only before the trip starts and only to a free driver', () => {
    const box = boxOrder();
    pick(box.id);
    const t = dispatch.assignTrip({ vehicleId: 'veh-dost', driverId: SURESH, routeName: 'r', stops: [{ orderId: box.id, priority: 1 }] }, BILLING);
    const other = orders.createOrder({ customerId: 'cust-005', priceLevel: 'Cash & Carry', deliveryRequired: true, paymentMode: 'CASH', submitToInventory: true, items: [{ itemId: 'item-fort-sun', godownId: 'gdn-chk', quantity: 1, unitPrice: 180 }] }, BILLING);
    pick(other.id);
    const t2 = dispatch.assignTrip({ vehicleId: 'veh-bolero', driverId: RAJESH, routeName: 'r2', stops: [{ orderId: other.id, priority: 1 }] }, BILLING);
    const ask = () => duties.requestHandover({ kind: 'TRIP', tripId: t.tripId, toUserId: RAJESH, reason: 'Unwell' }, SURESH);
    expect(() => ask()).toThrow(/Rajesh Nair is busy on TRIP-2026-0046/);
    expect(() => duties.requestHandover({ kind: 'TRIP', tripId: t.tripId, toUserId: BIJU, reason: 'Unwell' }, SURESH)).toThrow(/Driver role/);
    expect(() => duties.requestHandover({ kind: 'TRIP', tripId: t.tripId, toUserId: RAJESH, reason: 'Unwell' }, RAJESH)).toThrow(/Only Suresh Kumar/);
    // Rajesh's trip is revoked, so he is free; while the request waits he is given another trip.
    orders.revokeFromTrip(other.id, { reason: 'Tomorrow' }, BILLING);
    const r = ask();
    const t3 = dispatch.assignTrip({ vehicleId: 'veh-bolero', driverId: RAJESH, routeName: 'r3', stops: [{ orderId: other.id, priority: 1 }] }, BILLING);
    expect(() => duties.acceptHandover(r.id, RAJESH)).toThrow(/busy on/);
    duties.declineHandover(r.id, {}, RAJESH);
    orders.revokeFromTrip(other.id, { reason: 'Tomorrow' }, BILLING);
    expect(trip(t3.tripId).status).toBe('CANCELLED');
    expect(trip(t2.tripId).status).toBe('CANCELLED');
    duties.acceptHandover(ask().id, RAJESH);
    expect(trip(t.tripId).driver.id).toBe(RAJESH);
    expect(dispatch.driverTrips(SURESH)).toEqual([]);
    tickAll(t.tripId);
    security.signOffLoad(t.tripId, SECURITY);
    dispatch.releaseTrip(t.tripId, BILLING);
    expect(() => dispatch.startTrip(t.tripId, { startOdometer: 62890, takenFromYardId: 'yard-3' }, SURESH)).toThrow(/another driver/);
    dispatch.startTrip(t.tripId, { startOdometer: 62890, takenFromYardId: 'yard-3' }, RAJESH);
    expect(() => duties.requestHandover({ kind: 'TRIP', tripId: t.tripId, toUserId: SURESH, reason: 'Swap' }, RAJESH)).toThrow(/already started; its driver can no longer change/);
  });

  it('refuses a stale request once the stage has moved on', () => {
    const box = boxOrder();
    duties.claimDuty('PICK', box.id, GODOWN);
    const r = duties.requestHandover({ kind: 'PICK', orderId: box.id, toUserId: BIJU, reason: 'Break' }, GODOWN);
    pick(box.id, GODOWN);
    expect(() => duties.acceptHandover(r.id, BIJU)).toThrow(/not with the godown/);
    duties.declineHandover(r.id, { note: 'Already picked' }, BIJU);
    expect(order(box.id).status).toBe('VERIFIED');
  });
});

describe('3-letter product shorthands (C2 F, point 17)', () => {
  it('seeds a unique 3-letter code for every product', () => {
    const codes = buildSeed().items.map((i) => i.shortCode);
    // A2 adds GPF: the World Market-only demo product (GREEN PEAS FROZEN/PAGRO/1KG). A3 adds CSG: the near-cost sausages.
    expect(codes).toEqual(['CBB', 'CNG', 'MFF', 'MMC', 'FFS', 'FSC', 'CVM', 'WCC', 'PGP', 'GPF', 'CSG']);
    expect(new Set(codes).size).toBe(codes.length);
  });

  it('accepts exactly three letters, unique, from billing or the supervisor, and audits the change', () => {
    const set = (code: string | null, by = BILLING, item = 'item-fort-sun') => setShortCode(item, { shortCode: code }, by);
    expect(() => set('FF')).toThrow(/exactly 3 letters/);
    expect(() => set('FF1')).toThrow(/exactly 3 letters/);
    expect(() => set('FFSS')).toThrow(/exactly 3 letters/);
    expect(() => set('MFF')).toThrow(/MFF is already the shorthand for MCCAIN FRENCH FRIES 9 MM-KG/);
    expect(() => set('OIL', GODOWN)).toThrow(/Only billing staff or the supervisor/);
    expect(set('oil').shortCode).toBe('OIL'); // typed in lower case, stored upper case
    expect(lastEvent()).toMatchObject({ action: 'SHORTCODE_SET', detail: 'FORTUNE FRYOLA SUN 1 LTR (FORT-SUN): FFS → OIL' });
    expect(set(null, ADMIN).shortCode).toBeNull();
    expect(lastEvent().detail).toBe('FORTUNE FRYOLA SUN 1 LTR (FORT-SUN): OIL → — (cleared)');
    expect(set('FFS', DIVYA).shortCode).toBe('FFS');
  });

  it('suggests an unused code derived from the name', () => {
    expect(codeCandidates('MCCAIN FRENCH FRIES 9 MM-KG')[0]).toBe('MFF');
    expect(codeCandidates('2M WHITE COMPOUND CHIPS 1KG')[0]).toBe('WCC');
    const item = db().items.find((i) => i.id === 'item-ctl1001')!;
    expect(suggestShortCode(db(), item)).toBe('CBB'); // its own code is free for it
    const fresh = { id: 'item-new', name: 'Chicken Breast Bites' };
    const s = suggestShortCode(db(), fresh)!;
    expect(s).toMatch(/^C[A-Z]{2}$/);
    expect(db().items.some((i) => i.shortCode === s)).toBe(false);
  });

  it('finds a product by its code, with an exact code match first', () => {
    expect(searchItems('mff').map((i) => i.sku)).toEqual(['MCC-9MM']);
    expect(searchItems('MFF')[0].shortCode).toBe('MFF');
    // "chi" matches the chicken items by name (A3 adds the sausages); once the chips carry CHI, they come first.
    expect(searchItems('chi').map((i) => i.sku)).toEqual(['CTL1001', 'CTL1002', '2M-WHITE', 'SAUS-500']);
    setShortCode('item-2m-white', { shortCode: 'CHI' }, BILLING);
    expect(searchItems('chi').map((i) => i.sku)).toEqual(['2M-WHITE', 'CTL1001', 'CTL1002', 'SAUS-500']);
    expect(searchItems('fort sun').map((i) => i.sku)).toEqual(['FORT-SUN']); // names and SKUs still work
    expect(rankItems(db().items, '').length).toBe(db().items.length);
  });
});

describe('Scenario 15 (testing-and-demo-script.md): C2 on a fresh seed', () => {
  it('replays the scenario with the numbers the script quotes', () => {
    // Shorthand search, then the order.
    expect(searchItems('ffs')[0].name).toBe('FORTUNE FRYOLA SUN 1 LTR');
    const box = boxOrder();
    expect(box).toMatchObject({ orderNo: 'ORD-2026-0001', grandTotal: 1890 });
    // Manoj claims the pick and hands it to Biju, who accepts acting as Godown and confirms it.
    duties.claimDuty('PICK', box.id, GODOWN);
    const r1 = duties.requestHandover({ kind: 'PICK', orderId: box.id, toUserId: BIJU, reason: 'Going off shift at 2 pm' }, GODOWN);
    setActingRole('INVENTORY');
    duties.acceptHandover(r1.id, BIJU);
    pick(box.id, BIJU);
    // Vinod collects the trip's cash.
    setActingRole('BILLING');
    const t = dispatch.assignTrip({ vehicleId: 'veh-dost', driverId: RAJESH, collectorId: SECURITY, routeName: 'Route: Trivandrum Central', stops: [{ orderId: box.id, priority: 1 }] }, BILLING);
    expect(t.tripNumber).toBe('TRIP-2026-0045');
    tickAll(t.tripId);
    security.signOffLoad(t.tripId, SECURITY);
    expect(dispatch.releaseTrip(t.tripId, BILLING).generatedInvoices[0].invoiceNo).toBe('CR-03009/26-27');
    dispatch.startTrip(t.tripId, { startOdometer: 62890, takenFromYardId: 'yard-3' }, RAJESH);
    expect(dispatch.deliverOrder(box.id, { podPhotoUrl: POD, receiverName: 'Owner', collection: [{ mode: 'CASH', amount: 1000 }, { mode: 'UPI', amount: 890, reference: 'UPI/88213' }] }, RAJESH).receiptNo).toBe('RCT-00001/26-27');
    dispatch.completeTrip(t.tripId, { endOdometer: 62912, parkedAtYardId: 'yard-3' }, RAJESH);
    expect(buildDashboard(db(), 'TODAY').fleet).toMatchObject({ cashWithDrivers: 1000, cashWithCollectors: 0 });
    receiveHandover({ tripId: t.tripId, amount: 1000 }, SECURITY);
    expect(buildDashboard(db(), 'TODAY').fleet).toMatchObject({ cashWithDrivers: 0, cashWithCollectors: 1000 });
    // A draft handed to Divya and forced by Arun.
    const draft = orders.createOrder({ customerId: 'cust-002', priceLevel: 'Cash & Carry', deliveryRequired: true, paymentMode: 'CASH', submitToInventory: false, items: [{ itemId: 'item-fruit-88', godownId: 'gdn-chk', quantity: 12, unitPrice: 28.8 }] }, BILLING);
    expect(draft.orderNo).toBe('ORD-2026-0002');
    const r2 = duties.requestHandover({ kind: 'ORDER_BILLING', orderId: draft.id, toUserId: DIVYA, reason: 'Leaving early today' }, BILLING);
    setActingRole('ADMIN');
    duties.forceHandover(r2.id, {}, ADMIN);
    expect(order(draft.id).billingOwner?.id).toBe(DIVYA);
    // Counter: open with the float, receive from Vinod, close balanced.
    setActingRole('BILLING');
    openToday();
    receiveFromCollector({ tripId: t.tripId, amount: 1000 }, BILLING);
    expect(counterDay()).toMatchObject({ changeFloat: 4000, cashSales: 0, cashCollections: 0, driverCash: 1000 });
    const c = closeCounter({ floatDenominations: FLOAT, denominations: { 500: 2 } }, BILLING);
    expect(c).toMatchObject({ expectedCash: 1000, countedCash: 1000, variance: 0, cashToOffice: 1000 });
    // Crew board and the activity log.
    const delivered = crewBoard().stages.find((s) => s.key === 'DELIVERED')!;
    expect(delivered.orders[0]).toMatchObject({ invoiceNo: 'CR-03009/26-27', customer: 'THE JADE WOK', phone: '9744556677' });
    const staff = activityRows(db()).filter((r) => r.area === 'STAFF').reverse().map((r) => [r.action, r.user?.name, r.user?.role]);
    expect(staff).toEqual([
      ['HANDOVER_REQUESTED', 'Manoj K', 'INVENTORY'],
      ['HANDOVER_ACCEPTED', 'Biju Thomas', 'INVENTORY'],
      ['HANDOVER_REQUESTED', 'Anjali M', 'BILLING'],
      ['HANDOVER_FORCED', 'Arun Varma', 'ADMIN'],
    ]);
  });
});
