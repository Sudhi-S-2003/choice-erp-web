// C1 (post-MVP change list, 22 Oct): assign → security load check → release, recheck, edits until
// release, revoke from truck, and driver cheques (testing-and-demo-script.md Scenario 14).
import { beforeEach, describe, expect, it } from 'vitest';
import { buildSeed } from '../data/seed';
import { activityRows } from './activity';
import { closeCounter, counterDay, receiveHandover } from './counter';
import { getDb, resetDb } from './db';
import * as dispatch from './dispatch';
import * as inventory from './inventory';
import * as orders from './orders';
import { collectionsRegister } from './reports';
import * as security from './security';
import { availableQty } from './stock';
import { FLOAT, SECURITY, loadAndRelease, openToday, tickAll } from './testkit';
import { tripCash } from './views';
import { localDate } from './orders';
import type { Database } from '../types';

const BILLING = 'usr-anjali';
const GODOWN = 'usr-manoj';
const DRIVER = 'usr-suresh';
const ADMIN = 'usr-arun';
const POD = 'data:image/jpeg;base64,AAAA';
const CHEQUE_PHOTO = 'data:image/jpeg;base64,CHEQUE';

const db = () => getDb() as Database;
const order = (id: string) => orders.getOrder(id);
const trip = (id: string) => dispatch.getTrip(id);
const batch = (id: string) => db().batches.find((b) => b.id === id)!;
const line = (itemId: string, quantity: number, unitPrice: number, godownId = 'gdn-chk', lineId?: string) => ({ itemId, godownId, quantity, unitPrice, ...(lineId && { lineId }) });
// A3: an edit carries each line's rate reason along (a rate other than the list price needs one).
const asLines = (id: string) => order(id).items.map((l) => ({ ...line(l.itemId, l.requestedQty, l.unitPrice, l.godownId, l.id), rateReason: l.rateReason, rateNote: l.rateNote }));

/** Picks whatever the godown still has to verify (all of it on a first pick). */
const pick = (id: string) =>
  inventory.verifyOrder(id, { verificationResults: order(id).items.filter((l) => l.verifiedQty == null).map((l) => ({ orderItemId: l.id, verifiedQty: l.requestedQty, isDiscrepancy: false })) }, GODOWN);

function verifiedOrder(customerId: string, items: ReturnType<typeof line>[], paymentMode: 'CASH' | 'CREDIT' = 'CASH') {
  const o = orders.createOrder({ customerId, priceLevel: 'Cash & Carry', deliveryRequired: true, paymentMode, submitToInventory: true, items }, BILLING);
  pick(o.id);
  return o.id;
}

const assign = (orderIds: string[], vehicleId = 'veh-bolero', driverId = DRIVER) =>
  dispatch.assignTrip({ vehicleId, driverId, routeName: 'Route B: Kovalam / Coast', stops: orderIds.map((orderId, i) => ({ orderId, priority: i + 1 })) }, BILLING);

beforeEach(() => resetDb(buildSeed()));

describe('assign → security load check → release', () => {
  it('creates no invoice, IRN or e-Way Bill before release, and keeps the stock reserved', () => {
    const id = verifiedOrder('cust-005', [line('item-fort-sun', 6, 180)]);
    const t = assign([id]);
    expect(t).toMatchObject({ status: 'LOADING', tripNumber: expect.stringMatching(/-0045$/) });
    expect(order(id)).toMatchObject({ status: 'LOADING', invoiceNo: null, invoicedAt: null, einvoice: null, ewayBill: null, deliveryTripId: t.tripId, tripStopPriority: 1 });
    expect(db().series).toMatchObject({ INST: 5696, RET: 3009, ACK: 1, EWB: 1, prefix: { INST: 'CW', RET: 'CR', LULU: 'CLU', CN: 'CTL/CN' } });
    expect(batch('batch-ft-901')).toMatchObject({ qtyPhysical: 120, qtyReservedInProgress: 6 });
    expect(db().bills.some((b) => b.orderId === id)).toBe(false);
    expect(db().audit.map((e) => e.action)).not.toContain('EINVOICE_GENERATED');
    // The vehicle and driver are busy from assignment.
    expect(() => assign([verifiedOrder('cust-003', [line('item-fruit-88', 1, 28.8)])], 'veh-bolero', 'usr-rajesh')).toThrow(/open trip/);
    expect(dispatch.dispatchStaging().map((o) => o.id)).not.toContain(id);

    tickAll(t.tripId);
    security.signOffLoad(t.tripId, SECURITY);
    expect(order(id).invoiceNo).toBeNull();
    const r = dispatch.releaseTrip(t.tripId, BILLING);
    expect(r.generatedInvoices).toEqual([{ orderId: id, invoiceNo: 'CW-05696/26-27', irn: expect.stringMatching(/^[0-9a-f]{64}$/), ewbNo: '321000000001' }]);
    expect(order(id)).toMatchObject({ status: 'ASSIGNED_TO_VEHICLE', ewayBill: { vehicleNo: 'KL01CD4512' } });
    expect(trip(t.tripId)).toMatchObject({ status: 'STAGED', releasedBy: BILLING, loadCheckedBy: SECURITY });
    expect(batch('batch-ft-901')).toMatchObject({ qtyPhysical: 114, qtyReservedInProgress: 0 });
  });

  it('refuses release without the load check, and the driver cannot start before release', () => {
    const id = verifiedOrder('cust-005', [line('item-fort-sun', 6, 180)]);
    const t = assign([id]);
    expect(() => dispatch.releaseTrip(t.tripId, BILLING)).toThrow(/not been load-checked/);
    expect(() => dispatch.startTrip(t.tripId, { startOdometer: 31410, takenFromYardId: 'yard-1' }, DRIVER)).toThrow(/not released/);
    tickAll(t.tripId);
    security.signOffLoad(t.tripId, SECURITY);
    expect(() => dispatch.startTrip(t.tripId, { startOdometer: 31410, takenFromYardId: 'yard-1' }, DRIVER)).toThrow(/not released/);
    dispatch.releaseTrip(t.tripId, BILLING);
    expect(() => dispatch.releaseTrip(t.tripId, BILLING)).toThrow(/already released/);
    expect(dispatch.startTrip(t.tripId, { startOdometer: 31410, takenFromYardId: 'yard-1' }, DRIVER).status).toBe('OUT_FOR_DELIVERY');
  });

  it('lets only security tick and sign off, and only with every line ticked', () => {
    const id = verifiedOrder('cust-005', [line('item-fort-sun', 6, 180), line('item-fruit-88', 4, 28.8)]);
    const t = assign([id]);
    const [a, b] = order(id).items;
    expect(() => security.markLoaded(id, { lineIds: [a.id], loaded: true }, BILLING)).toThrow(/Only security/);
    security.markLoaded(id, { lineIds: [a.id], loaded: true }, SECURITY);
    expect(() => security.signOffLoad(t.tripId, SECURITY)).toThrow(/Tick every line/);
    security.markLoaded(id, { lineIds: [b.id], loaded: true }, SECURITY);
    expect(() => security.signOffLoad(t.tripId, ADMIN)).toThrow(/Only security/);
    expect(security.signOffLoad(t.tripId, SECURITY).status).toBe('LOAD_CHECKED');
    expect(order(id).status).toBe('LOAD_CHECKED');
    expect(() => security.markLoaded(id, { lineIds: [b.id], loaded: false }, SECURITY)).toThrow(/not on a truck that is loading/);
  });
});

describe('security flags and rechecks', () => {
  it('a flagged line sends the order to RECHECK and blocks sign-off until the godown confirms it', () => {
    const a = verifiedOrder('cust-005', [line('item-fort-sun', 6, 180)]);
    const b = verifiedOrder('cust-004', [line('item-mcc-9mm', 20, 141)], 'CREDIT');
    const t = assign([a, b]);
    tickAll(t.tripId);
    const [mcc] = order(b).items;
    expect(() => security.flagLoadLine(b, { lineId: mcc.id, issue: 'SHORT', foundQty: 20, reason: 'x' }, SECURITY)).toThrow(/not short/);
    security.flagLoadLine(b, { lineId: mcc.id, issue: 'SHORT', foundQty: 18, reason: 'Only 18 kg on the truck' }, SECURITY);
    expect(order(b)).toMatchObject({ status: 'RECHECK', recheckReason: expect.stringContaining('short — 18 of 20 Kg on the truck. Only 18 kg on the truck') });
    expect(order(b).items.every((l) => l.verifiedQty == null && !l.loaded)).toBe(true);
    expect(() => security.signOffLoad(t.tripId, SECURITY)).toThrow(/must be back on the truck/);
    expect(() => security.markLoaded(b, { lineIds: [mcc.id], loaded: true }, SECURITY)).toThrow(/recheck/);
    // The recheck sits in the godown queue; the stock stays reserved meanwhile.
    expect(inventory.pickingQueue().map((o) => [o.id, o.status])).toEqual([[b, 'RECHECK']]);
    expect(batch('batch-mc-881').qtyReservedInProgress).toBe(20);

    const back = pick(b);
    expect(back).toMatchObject({ status: 'LOADING', notification: expect.stringContaining(t.tripNumber) });
    expect(order(b)).toMatchObject({ status: 'LOADING', recheckReason: null, deliveryTripId: t.tripId });
    expect(() => security.signOffLoad(t.tripId, SECURITY)).toThrow(/Tick every line/); // security re-checks it
    tickAll(t.tripId);
    expect(security.signOffLoad(t.tripId, SECURITY).status).toBe('LOAD_CHECKED');
    const flagged = activityRows(db()).find((r) => r.action === 'LOAD_LINE_FLAGGED')!;
    expect(flagged).toMatchObject({ area: 'LOADING', statusFrom: 'LOADING', statusTo: 'RECHECK', trip: { id: t.tripId }, user: { role: 'SECURITY' } });
  });

  it('round-trips a recheck from staging back to staging, and from a load-checked truck back to the truck', () => {
    const staged = verifiedOrder('cust-003', [line('item-fruit-88', 6, 28.8)]);
    expect(() => orders.requestRecheck(staged, { reason: '' }, GODOWN)).toThrow(/why/);
    orders.requestRecheck(staged, { reason: 'Cartons look re-taped' }, GODOWN);
    expect(order(staged).status).toBe('RECHECK');
    expect(dispatch.dispatchStaging().map((o) => o.id)).not.toContain(staged);
    pick(staged);
    expect(order(staged).status).toBe('VERIFIED');
    expect(dispatch.dispatchStaging().map((o) => o.id)).toContain(staged);

    const onTruck = verifiedOrder('cust-005', [line('item-fort-sun', 6, 180)]);
    const t = assign([onTruck]);
    tickAll(t.tripId);
    security.signOffLoad(t.tripId, SECURITY);
    orders.requestRecheck(onTruck, { reason: 'Customer says last batch leaked' }, BILLING);
    expect(order(onTruck).status).toBe('RECHECK');
    expect(trip(t.tripId)).toMatchObject({ status: 'LOADING', loadCheckedBy: null }); // the sign-off no longer stands
    pick(onTruck);
    expect(order(onTruck)).toMatchObject({ status: 'LOADING', deliveryTripId: t.tripId });
    expect(order(onTruck).items.every((l) => !l.loaded)).toBe(true);
    // A confirmed shortage during a recheck takes the normal discrepancy route to billing.
    orders.requestRecheck(onTruck, { reason: 'Recount' }, SECURITY);
    const [l] = order(onTruck).items;
    inventory.verifyOrder(onTruck, { verificationResults: [{ orderItemId: l.id, verifiedQty: 5, isDiscrepancy: true, reason: 'SHORTAGE' }] }, GODOWN);
    expect(order(onTruck)).toMatchObject({ status: 'DISCREPANCY_FLAGGED', deliveryTripId: t.tripId });
    orders.adjustOrder(onTruck, { resubmitToInventory: true, adjustedItems: [line('item-fort-sun', 5, 180, 'gdn-chk', l.id)] }, BILLING);
    pick(onTruck);
    expect(order(onTruck)).toMatchObject({ status: 'LOADING', grandTotal: 945 });
  });
});

describe('edits until release', () => {
  it('re-picks only the changed lines; untouched lines keep their verification and stock', () => {
    const id = verifiedOrder('cust-005', [line('item-fort-sun', 6, 180), line('item-fruit-88', 10, 28.8)]);
    const [oil, sauce] = order(id).items;
    const r = orders.adjustOrder(id, { resubmitToInventory: true, adjustedItems: [line('item-fort-sun', 6, 180, 'gdn-chk', oil.id), line('item-fruit-88', 12, 28.8, 'gdn-chk', sauce.id)] }, BILLING);
    expect(r).toMatchObject({ status: 'PENDING_INVENTORY' });
    const after = order(id);
    expect(after.items.map((l) => [l.itemId, l.requestedQty, l.verifiedQty])).toEqual([
      ['item-fort-sun', 6, 6],
      ['item-fruit-88', 12, null],
    ]);
    expect(batch('batch-ft-901').qtyReservedInProgress).toBe(6);
    expect(batch('batch-fm-110').qtyReservedInProgress).toBe(12);
    expect(() => inventory.verifyOrder(id, { verificationResults: [{ orderItemId: oil.id, verifiedQty: 6, isDiscrepancy: false }] }, GODOWN)).toThrow(/has not been checked/);
    pick(id);
    expect(order(id).status).toBe('VERIFIED');
    // A rate-only change re-prices the line without sending it back.
    // A3: ₹175 is 2.8% under the ₹180 list price: a reason, no approval.
    orders.adjustOrder(id, { resubmitToInventory: true, adjustedItems: [{ ...line('item-fort-sun', 6, 175, 'gdn-chk', oil.id), rateReason: 'COMPETITOR' }, ...asLines(id).slice(1)] }, BILLING);
    expect(order(id)).toMatchObject({ status: 'VERIFIED' });
    expect(order(id).items[0]).toMatchObject({ unitPrice: 175, verifiedQty: 6, taxableAmount: 1050 });
    expect(() => orders.adjustOrder(id, { resubmitToInventory: true, adjustedItems: asLines(id) }, BILLING)).toThrow(/Nothing/);
    const edited = activityRows(db()).filter((x) => x.action === 'ADJUSTED').map((x) => x.detail);
    // Newest first: what changed, old → new, and the total.
    expect(edited).toEqual([
      'Lines adjusted: FORTUNE FRYOLA SUN 1 LTR: rate ₹180.00 → ₹175.00; total ₹1,521.00 → ₹1,490.00',
      "Lines adjusted: FRUITOMAN'S 8X8 SAUCE-200 GM: 10 → 12 Nos; total ₹1,457.00 → ₹1,521.00",
    ]);
  });

  it('an added line on a load-checked order sends it to the godown and back to security', () => {
    const a = verifiedOrder('cust-005', [line('item-fort-sun', 6, 180)]);
    const t = assign([a]);
    tickAll(t.tripId);
    security.signOffLoad(t.tripId, SECURITY);
    orders.adjustOrder(a, { resubmitToInventory: true, adjustedItems: [...asLines(a), line('item-milk-uht', 4, 259.2)] }, BILLING);
    expect(order(a)).toMatchObject({ status: 'PENDING_INVENTORY', deliveryTripId: t.tripId, grandTotal: 2223, roundOff: 0.36 });
    expect(trip(t.tripId).status).toBe('LOADING');
    expect(order(a).items.map((l) => [l.itemId, l.verifiedQty, l.loaded])).toEqual([
      ['item-fort-sun', 6, false],
      ['item-milk-uht', null, false],
    ]);
    expect(inventory.pickingQueue().map((o) => o.id)).toEqual([a]);
    pick(a);
    expect(order(a).status).toBe('LOADING');
    expect(() => security.signOffLoad(t.tripId, SECURITY)).toThrow(/Tick every line/);
    tickAll(t.tripId);
    security.signOffLoad(t.tripId, SECURITY);
    const r = dispatch.releaseTrip(t.tripId, BILLING);
    expect(order(a)).toMatchObject({ invoiceNo: r.generatedInvoices[0].invoiceNo, grandTotal: 2223 });
    expect(order(a).items).toHaveLength(2);
  });

  it('re-runs the credit check when an edit raises the total', () => {
    // ABC Food Services: ₹8,000 of headroom. ₹1,890 passes (warning); adding ₹6,510 of chicken goes over the limit.
    const id = verifiedOrder('cust-002', [line('item-fort-sun', 10, 180)], 'CREDIT');
    expect(order(id)).toMatchObject({ creditStatus: 'WARNED', grandTotal: 1890 });
    const t = assign([id]);
    const r = orders.adjustOrder(id, { resubmitToInventory: true, creditRequestNote: 'Banquet top-up', adjustedItems: [...asLines(id), line('item-ctl1001', 10, 620)] }, BILLING);
    expect(r).toMatchObject({ status: 'CREDIT_HOLD', grandTotal: 8400, creditCheck: { overrideRequired: true } });
    expect(order(id)).toMatchObject({ creditStatus: 'BLOCKED', creditRequestNote: 'Banquet top-up', deliveryTripId: t.tripId });
    expect(order(id).creditReasons[0]).toBe('Exceeds credit limit by ₹400.00');
    expect(batch('batch-b-2610-chk').qtyReservedInProgress).toBe(10); // stock stays reserved on hold
    orders.approveCreditOverride(id, { note: 'MD approved the top-up' }, ADMIN);
    expect(order(id)).toMatchObject({ status: 'PENDING_INVENTORY', creditApprovedAmount: 8400 });
    pick(id);
    expect(order(id).status).toBe('LOADING');
    // Lowering the total within what was approved needs no new decision.
    orders.adjustOrder(id, { resubmitToInventory: true, adjustedItems: asLines(id).map((l) => (l.itemId === 'item-ctl1001' ? { ...l, unitPrice: 600, rateReason: 'BULK' as const } : l)) }, BILLING);
    expect(order(id)).toMatchObject({ status: 'LOADING', creditStatus: 'OVERRIDDEN' });
  });
});

describe('revoke from truck', () => {
  it('returns the order to staging, makes security sign the rest off again, and cancels an emptied trip', () => {
    const a = verifiedOrder('cust-005', [line('item-fort-sun', 6, 180)]);
    const b = verifiedOrder('cust-004', [line('item-mcc-9mm', 20, 141)], 'CREDIT');
    const t = assign([a, b]);
    tickAll(t.tripId);
    security.signOffLoad(t.tripId, SECURITY);
    orders.revokeFromTrip(b, { reason: 'Lulu asked for tomorrow' }, BILLING);
    expect(order(b)).toMatchObject({ status: 'VERIFIED', deliveryTripId: null, tripStopPriority: null });
    expect(order(b).items.every((l) => !l.loaded && l.verifiedQty === l.requestedQty)).toBe(true);
    expect(dispatch.dispatchStaging().map((o) => o.id)).toEqual([b]);
    expect(trip(t.tripId)).toMatchObject({ status: 'LOADING' });
    expect(batch('batch-mc-881').qtyReservedInProgress).toBe(20); // still reserved: the order is still live
    expect(() => orders.revokeFromTrip(b, {}, BILLING)).toThrow(/not on a truck/);
    expect(activityRows(db()).find((r) => r.action === 'REVOKED_FROM_TRIP')).toMatchObject({
      area: 'LOADING', statusFrom: 'LOAD_CHECKED', statusTo: 'VERIFIED', detail: expect.stringContaining('Lulu asked for tomorrow'),
    });
    security.signOffLoad(t.tripId, SECURITY);
    expect(dispatch.releaseTrip(t.tripId, BILLING).generatedInvoices).toHaveLength(1);

    // Revoking the only order cancels the trip and frees the vehicle and driver.
    const t2 = assign([b], 'veh-dost', 'usr-rajesh');
    orders.revokeFromTrip(b, {}, BILLING);
    expect(trip(t2.tripId).status).toBe('CANCELLED');
    expect(dispatch.fleet().vehicles.find((v) => v.id === 'veh-dost')!.activeTrip).toBeNull();
    expect(assign([b], 'veh-dost', 'usr-rajesh').status).toBe('LOADING');
  });
});

describe('locking after release and trip start', () => {
  it('refuses edits, rechecks and revokes once released, and after the trip starts', () => {
    const id = verifiedOrder('cust-005', [line('item-fort-sun', 6, 180)]);
    const r = loadAndRelease({ vehicleId: 'veh-bolero', driverId: DRIVER, routeName: 'r', stops: [{ orderId: id, priority: 1 }] }, BILLING);
    const edit = () => orders.adjustOrder(id, { resubmitToInventory: true, adjustedItems: [line('item-fort-sun', 5, 180)] }, BILLING);
    expect(edit).toThrow(/released on TRIP-2026-0045 as CW-05696\/26-27; it can no longer be edited/);
    expect(() => orders.requestRecheck(id, { reason: 'x' }, SECURITY)).toThrow(/no longer be sent for a recheck/);
    expect(() => orders.revokeFromTrip(id, {}, BILLING)).toThrow(/no longer be revoked/);
    dispatch.startTrip(r.tripId, { startOdometer: 31410, takenFromYardId: 'yard-1' }, DRIVER);
    expect(edit).toThrow(/trip has started; it can no longer be edited/);
    expect(order(id).editable).toBe(false);
    // Counter pickups stay editable until they are paid.
    const counter = orders.createOrder({ customerId: 'cust-005', priceLevel: 'Cash & Carry', deliveryRequired: false, paymentMode: 'CASH', submitToInventory: true, items: [line('item-fruit-88', 2, 28.8)] }, BILLING);
    pick(counter.id);
    expect(orders.adjustOrder(counter.id, { resubmitToInventory: true, adjustedItems: [line('item-fruit-88', 3, 28.8)] }, BILLING).status).toBe('PENDING_INVENTORY');
    pick(counter.id);
    orders.counterComplete(counter.id, { components: [{ mode: 'CASH', amount: 97 }] }, BILLING);
    expect(() => orders.adjustOrder(counter.id, { resubmitToInventory: true, adjustedItems: [line('item-fruit-88', 1, 28.8)] }, BILLING)).toThrow(/completed at the counter/);
  });
});

describe('driver cheques', () => {
  const onRoad = (items: ReturnType<typeof line>[]) => {
    const id = verifiedOrder('cust-005', items);
    const r = loadAndRelease({ vehicleId: 'veh-bolero', driverId: DRIVER, routeName: 'r', stops: [{ orderId: id, priority: 1 }] }, BILLING);
    dispatch.startTrip(r.tripId, { startOdometer: 31410, takenFromYardId: 'yard-1' }, DRIVER);
    return { id, tripId: r.tripId };
  };
  const cheque = (amount: number, over: Record<string, unknown> = {}) => ({ mode: 'CHEQUE' as const, amount, reference: '004517', bankName: 'Federal Bank', chequeDate: localDate(), photoUrl: CHEQUE_PHOTO, ...over });

  it('needs the cheque number, bank, date and a photo', () => {
    const { id } = onRoad([line('item-fort-sun', 6, 180)]);
    const deliver = (c: Record<string, unknown>) => dispatch.deliverOrder(id, { podPhotoUrl: POD, receiverName: 'Chef', collection: [cheque(1134, c)] }, DRIVER);
    expect(() => deliver({ photoUrl: undefined })).toThrow(/photo of the cheque is mandatory/);
    expect(() => deliver({ photoUrl: 'not-an-image' })).toThrow(/photo of the cheque/);
    expect(() => deliver({ reference: '' })).toThrow(/6-digit cheque number/);
    expect(() => deliver({ reference: '4517' })).toThrow(/6-digit cheque number/);
    expect(() => deliver({ bankName: ' ' })).toThrow(/bank/);
    expect(() => deliver({ chequeDate: undefined })).toThrow(/date on the cheque/);
    const r = deliver({});
    expect(r.receiptNo).toBe('RCT-00001/26-27');
    const done = order(id);
    expect(done).toMatchObject({ status: 'DELIVERED', paymentMode: 'CHEQUE', paymentReference: '004517', amountReceived: 1134 });
    expect(done.receipts[0].components[0]).toEqual({ mode: 'CHEQUE', amount: 1134, reference: '004517', cheque: { bankName: 'Federal Bank', chequeDate: localDate(), photoUrl: CHEQUE_PHOTO } });
    const today = localDate();
    expect(collectionsRegister(db(), today, today)[0]).toMatchObject({ cheque: 1134, cash: 0, chequeDetails: `004517 · Federal Bank · ${today}` });
    expect(activityRows(db()).find((x) => x.action === 'DELIVERED')!.detail).toMatch(/cheque 004517, Federal Bank, dated .*cheque photo captured/);
  });

  it('keeps cheques out of the cash to hand over and out of the counter’s expected cash', () => {
    const { id, tripId } = onRoad([line('item-fort-sun', 6, 180), line('item-milk-uht', 4, 259.2)]);
    dispatch.deliverOrder(id, { podPhotoUrl: POD, receiverName: 'Chef', collection: [{ mode: 'CASH', amount: 223 }, cheque(2000)] }, DRIVER);
    expect(tripCash(db(), tripId)).toBe(223);
    dispatch.completeTrip(tripId, { endOdometer: 31432, parkedAtYardId: 'yard-1' }, DRIVER);
    const t = trip(tripId);
    expect(t).toMatchObject({ cashCollected: 223, chequeTotal: 2000 });
    expect(t.cheques).toEqual([expect.objectContaining({ number: '004517', bankName: 'Federal Bank', amount: 2000, customer: 'Hotel Sea Pearl', photoUrl: CHEQUE_PHOTO })]);
    expect(counterDay().pendingHandovers.map((p) => [p.id, p.cashCollected, p.cheques.length])).toEqual([[tripId, 223, 1]]);
    expect(() => receiveHandover({ tripId, amount: 2223 }, BILLING)).toThrow(/note/); // the cheque is not cash
    receiveHandover({ tripId, amount: 223 }, BILLING);
    expect(counterDay()).toMatchObject({ changeFloat: 4000, driverCash: 223 });
    openToday();
    // C2: the float is set aside; only the ₹223 cash is collected cash — the ₹2,000 cheque never is.
    const closing = closeCounter({ floatDenominations: FLOAT, denominations: { 200: 1, 20: 1, 2: 1, 1: 1 }, expenses: [] }, BILLING);
    expect(closing).toMatchObject({ expectedCash: 223, countedCash: 223, variance: 0, cashHandedToMd: 223 });
  });

  it('lets a cheque-only trip hand over with no cash', () => {
    const { id, tripId } = onRoad([line('item-fort-sun', 6, 180)]);
    dispatch.deliverOrder(id, { podPhotoUrl: POD, receiverName: 'Chef', collection: [cheque(1134)] }, DRIVER);
    dispatch.completeTrip(tripId, { endOdometer: 31432, parkedAtYardId: 'yard-1' }, DRIVER);
    expect(counterDay().pendingHandovers.map((p) => p.id)).toEqual([tripId]);
    expect(receiveHandover({ tripId, amount: 0 }, BILLING)).toMatchObject({ expected: 0, amount: 0 });
    expect(activityRows(db()).find((x) => x.action === 'CASH_HANDOVER')!.detail).toMatch(/1 cheque\(s\) 004517 ₹1,134.00 checked \(not cash\)/);
    expect(counterDay().driverCash).toBe(0);
  });
});

describe('Scenario 14 (testing-and-demo-script.md): recheck, an added item, revoke and a driver cheque', () => {
  it('replays the scenario on a fresh seed with the numbers the script quotes', () => {
    const seaPearl = orders.createOrder({ customerId: 'cust-005', priceLevel: 'Cash & Carry', deliveryRequired: true, paymentMode: 'CASH', submitToInventory: true, items: [line('item-fort-sun', 6, 180)] }, BILLING);
    const lulu = orders.createOrder({ customerId: 'cust-004', priceLevel: 'Cash & Carry', deliveryRequired: true, paymentMode: 'CREDIT', submitToInventory: true, items: [line('item-mcc-9mm', 20, 141)] }, BILLING);
    expect([seaPearl.orderNo, seaPearl.grandTotal, lulu.orderNo, lulu.grandTotal, lulu.creditStatus]).toEqual(['ORD-2026-0001', 1134, 'ORD-2026-0002', 2961, 'WARNED']);
    pick(seaPearl.id);
    pick(lulu.id);
    const t = assign([seaPearl.id, lulu.id]);
    expect(t.tripNumber).toBe(`TRIP-${new Date().getFullYear()}-0045`);
    security.markLoaded(seaPearl.id, { lineIds: order(seaPearl.id).items.map((l) => l.id), loaded: true }, SECURITY);
    security.flagLoadLine(lulu.id, { lineId: order(lulu.id).items[0].id, issue: 'SHORT', foundQty: 18, reason: 'Only 18 kg on the truck' }, SECURITY);
    expect(order(lulu.id).status).toBe('RECHECK');
    pick(lulu.id);
    expect(order(lulu.id).status).toBe('LOADING');
    orders.adjustOrder(seaPearl.id, { resubmitToInventory: true, adjustedItems: [...asLines(seaPearl.id), line('item-milk-uht', 4, 259.2)] }, BILLING);
    expect(order(seaPearl.id)).toMatchObject({ status: 'PENDING_INVENTORY', grandTotal: 2223, roundOff: 0.36, cgstAmount: 52.92 });
    pick(seaPearl.id);
    orders.revokeFromTrip(lulu.id, { reason: 'Lulu asked to deliver tomorrow' }, BILLING);
    expect(order(lulu.id).status).toBe('VERIFIED');
    tickAll(t.tripId);
    security.signOffLoad(t.tripId, SECURITY);
    const released = dispatch.releaseTrip(t.tripId, BILLING);
    expect(released.generatedInvoices.map((g) => [g.invoiceNo, g.ewbNo, !!g.irn])).toEqual([['CW-05696/26-27', '321000000001', true]]);
    expect(() => orders.adjustOrder(seaPearl.id, { resubmitToInventory: true, adjustedItems: asLines(seaPearl.id) }, BILLING)).toThrow(/no longer be edited/);
    dispatch.startTrip(t.tripId, { startOdometer: 31410, takenFromYardId: 'yard-1' }, DRIVER);
    const d = dispatch.deliverOrder(seaPearl.id, { podPhotoUrl: POD, receiverName: 'Head chef', collection: [cheque(2223)] }, DRIVER);
    expect(d.receiptNo).toBe('RCT-00001/26-27');
    dispatch.completeTrip(t.tripId, { endOdometer: 31432, parkedAtYardId: 'yard-1' }, DRIVER);
    expect(trip(t.tripId)).toMatchObject({ cashCollected: 0, chequeTotal: 2223, totalDistance: 22 });
    receiveHandover({ tripId: t.tripId, amount: 0 }, BILLING);
    expect(counterDay()).toMatchObject({ changeFloat: 4000, cashSales: 0, driverCash: 0 });
    const loading = activityRows(db()).filter((r) => r.area === 'LOADING').map((r) => r.action).reverse();
    expect(loading).toEqual([
      'ASSIGNED_FOR_LOADING', 'ASSIGNED_FOR_LOADING', 'TRIP_ASSIGNED', 'LOAD_LINE_FLAGGED', 'REVOKED_FROM_TRIP', 'LOAD_CHECKED', 'TRIP_LOAD_CHECKED',
    ]);
    expect(availableQty(batch('batch-mc-881'))).toBe(580); // Lulu's 20 kg still reserved in staging
  });

  function cheque(amount: number) {
    return { mode: 'CHEQUE' as const, amount, reference: '004517', bankName: 'Federal Bank', chequeDate: localDate(), photoUrl: CHEQUE_PHOTO };
  }
});
