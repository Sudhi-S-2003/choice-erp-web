// Phase A business rules: demo history integrity, collections, counter closing and the
// management dashboard figures (testing-and-demo-script.md §8–§10).
import { beforeEach, describe, expect, it } from 'vitest';
import { buildDemoSeed } from '../data/demoHistory';
import { buildSeed } from '../data/seed';
import { ageBills } from './credit';
import { ageBucket, ageingBuckets, allocatePayment, buildLedger, recordCollection } from './collections';
import { raisePetty } from './officeCash';
import { cashVariance, closeCounter, counterDay, countCash, receiveHandover } from './counter';
import { buildDashboard, marginOf, onTimeStats, stageTimes } from './dashboard';
import { getDb, resetDb } from './db';
import * as dispatch from './dispatch';
import { FLOAT, loadAndRelease, openToday } from './testkit';
import * as inventory from './inventory';
import * as orders from './orders';
import { localDate } from './orders';
import { updateSettings } from './settings';
import { toCustomerView } from './views';
import type { AuditEvent, CustomerBill } from '../types';

const BILLING = 'usr-anjali';
const GODOWN = 'usr-manoj';
const POD = 'data:image/jpeg;base64,AAAA';

const customer = (id: string) => getDb().customers.find((c) => c.id === id)!;
const bill = (ref: string) => getDb().bills.find((b) => b.ref === ref)!;
const lastEvent = () => getDb().audit[getDb().audit.length - 1];
const verifyAll = (id: string) =>
  inventory.verifyOrder(id, { verificationResults: orders.getOrder(id).items.map((l) => ({ orderItemId: l.id, verifiedQty: l.requestedQty, isDiscrepancy: false })) }, GODOWN);

beforeEach(() => resetDb(buildSeed()));

describe('demo history (decision 1)', () => {
  const base = buildSeed();
  const demo = buildDemoSeed();
  const today = localDate();

  it('keeps every customer outstanding equal to its open bills', () => {
    for (const c of demo.customers) {
      const sum = demo.bills.filter((b) => b.customerId === c.id).reduce((s, b) => s + b.pending, 0);
      expect(sum, c.name).toBe(c.currentOutstanding);
      expect(c.currentOutstanding).toBe(base.customers.find((x) => x.id === c.id)!.currentOutstanding);
    }
    // History credit bills are all settled; the open ones are exactly the opening balances.
    expect(demo.bills.filter((b) => b.pending > 0).map((b) => b.ref).sort()).toEqual(base.bills.map((b) => b.ref).sort());
  });

  it('does not disturb stock, odometers or the numbers the demo script mints next', () => {
    // History consumes only the DEMO e-Invoice Ack / e-Way Bill series; document numbers are untouched.
    expect({ ...demo.series, ACK: base.series.ACK, EWB: base.series.EWB }).toEqual(base.series);
    expect(demo.series.ACK).toBeGreaterThan(base.series.ACK);
    expect(demo.series.EWB).toBe(base.series.EWB + demo.orders.filter((o) => o.deliveryRequired).length);
    expect(demo.batches).toEqual(base.batches);
    expect(demo.vehicles).toEqual(base.vehicles);
    for (const v of demo.vehicles) {
      const last = demo.trips.filter((t) => t.vehicleId === v.id).sort((a, b) => b.closedAt!.localeCompare(a.closedAt!))[0];
      expect(last.endOdometer).toBe(v.currentOdometer);
    }
  });

  it('numbers history below the live series and never dates it today', () => {
    const fw = demo.orders.filter((o) => o.invoiceNo!.startsWith('FW')).map((o) => Number(o.invoiceNo!.slice(3, 8)));
    const fr = demo.orders.filter((o) => o.invoiceNo!.startsWith('FR')).map((o) => Number(o.invoiceNo!.slice(3, 8)));
    expect(Math.max(...fw)).toBeLessThan(5696);
    expect(Math.max(...fr)).toBeLessThan(3009);
    // A2: compared up to the year suffix — Lulu's history numbers (CLU-H0001/26-27) are longer than eight characters.
    const refs = [...demo.orders.map((o) => o.invoiceNo!.split('/')[0]), ...base.bills.map((b) => b.ref.split('/')[0])];
    expect(new Set(refs).size).toBe(refs.length);
    const lulu = demo.orders.filter((o) => o.customerId === 'cust-004');
    expect(lulu.length).toBeGreaterThan(0);
    expect(lulu.every((o) => /^CLU-H\d{4}\//.test(o.invoiceNo!))).toBe(true); // CLU-00001 is still minted next
    expect(demo.trips.length).toBeLessThanOrEqual(44);
    expect(demo.trips.map((t) => t.tripNumber.slice(-4))).toEqual(demo.trips.map((_, i) => String(i + 1).padStart(4, '0')));
    expect(demo.orders.every((o) => /^ORD-\d{4}-H\d{3}$/.test(o.orderNo))).toBe(true);
    expect(demo.receipts.every((r) => /^RCT-H\d{4}\//.test(r.receiptNo))).toBe(true);
    const dated = [...demo.orders.map((o) => o.createdAt), ...demo.receipts.map((r) => r.createdAt), ...demo.audit.map((e) => e.at)];
    expect(dated.every((iso) => localDate(new Date(iso)) < today)).toBe(true);
  });

  it('balances every customer ledger to its outstanding and every closing to its count', () => {
    for (const c of demo.customers) expect(buildLedger(demo, c.id).closingBalance, c.name).toBe(c.currentOutstanding);
    for (const cl of demo.counterClosings) {
      expect(countCash(cl.denominations)).toBe(cl.countedCash);
      expect(cl.variance).toBe(Math.round((cl.countedCash - cl.expectedCash) * 100) / 100);
    }
  });

  it('still shows the opener figures from testing-and-demo-script.md §1.3', () => {
    const d = buildDashboard(demo, 'MTD');
    expect(d.kpis).toMatchObject({ receivables: 2484458, overdue: 716249, overdueCustomers: 4, salesToday: 0 });
    expect(d.trend).toHaveLength(14);
    expect(d.kpis.marginMtd.pct).toBeGreaterThan(5);
  });
});

describe('receivables ageing', () => {
  it('buckets by days past due', () => {
    expect([0, 1, 7, 8, 15, 16, 30, 31, 47].map(ageBucket)).toEqual(['CURRENT', 'D0_7', 'D0_7', 'D8_15', 'D8_15', 'D16_30', 'D16_30', 'D30_PLUS', 'D30_PLUS']);
  });

  it('splits the seeded bill-wise outstanding', () => {
    const b = ageingBuckets(ageBills(getDb().bills));
    expect(b.map((x) => x.amount)).toEqual([1768209, 400849, 235400, 0, 80000]);
    expect(b.reduce((s, x) => s + x.amount, 0)).toBe(2484458);
  });
});

describe('collections against old bills', () => {
  const bills: CustomerBill[] = [
    { id: 'b2', customerId: 'c', ref: 'B-2', billDate: '2026-09-20', dueDate: '2026-10-05', amount: 300, pending: 300, orderId: null },
    { id: 'b1', customerId: 'c', ref: 'B-1', billDate: '2026-09-01', dueDate: '2026-09-16', amount: 500, pending: 200, orderId: null },
    { id: 'b3', customerId: 'c', ref: 'B-3', billDate: '2026-10-01', dueDate: '2026-10-16', amount: 100, pending: 100, orderId: null },
  ];

  it('allocates oldest bill first, part-paying the last one', () => {
    expect(allocatePayment(bills, 350)).toEqual([
      { billId: 'b1', ref: 'B-1', amount: 200 },
      { billId: 'b2', ref: 'B-2', amount: 150 },
    ]);
  });

  it('settles only the selected bills, and refuses more than they owe', () => {
    expect(allocatePayment(bills, 400, ['b3', 'b2'])).toEqual([
      { billId: 'b2', ref: 'B-2', amount: 300 },
      { billId: 'b3', ref: 'B-3', amount: 100 },
    ]);
    expect(() => allocatePayment(bills, 401, ['b3', 'b2'])).toThrow(/more than/);
    expect(() => allocatePayment(bills, 0)).toThrow(/amount/);
  });

  it('Saatvik pays the 47-day bill and its next credit order is released (demo §9)', () => {
    expect(toCustomerView(getDb(), customer('cust-007')).standing.stage).toBe('BLOCK');
    const r = recordCollection(
      {
        customerId: 'cust-007', allocation: 'SELECTED', billIds: [bill('CW-04987/26-27').id],
        components: [{ mode: 'CHEQUE', amount: 50000, reference: '004512' }, { mode: 'BANK', amount: 30000, reference: 'NEFT/7781203' }],
      },
      BILLING,
    );
    expect(r.receipt).toMatchObject({ receiptNo: 'RCT-00001/26-27', total: 80000, context: 'COLLECTION', orderId: null });
    expect(r.receipt.allocations).toEqual([{ billId: bill('CW-04987/26-27').id, ref: 'CW-04987/26-27', amount: 80000 }]);
    expect(bill('CW-04987/26-27').pending).toBe(0);
    expect(customer('cust-007').currentOutstanding).toBe(35400);
    expect(r.standing).toMatchObject({ stage: 'WARN', overdueAmount: 35400, oldestOverdueDays: 9 });
    expect(lastEvent()!.detail).toMatch(/BLOCK → WARN/);

    const o = orders.createOrder(
      {
        customerId: 'cust-007', priceLevel: 'Cash & Carry', deliveryRequired: true, paymentMode: 'CREDIT', submitToInventory: true,
        items: [{ itemId: 'item-mcc-9mm', godownId: 'gdn-chk', quantity: 10, unitPrice: 141 }],
      },
      BILLING,
    );
    expect(o).toMatchObject({ status: 'PENDING_INVENTORY', creditStatus: 'WARNED', grandTotal: 1481 });
    expect(buildLedger(getDb(), 'cust-007').closingBalance).toBe(35400);
  });

  it('oldest-first spills into the next bill; cheques need a number', () => {
    expect(() => recordCollection({ customerId: 'cust-007', allocation: 'OLDEST_FIRST', components: [{ mode: 'CHEQUE', amount: 100 }] }, BILLING)).toThrow(/Cheque number/);
    recordCollection({ customerId: 'cust-007', allocation: 'OLDEST_FIRST', components: [{ mode: 'CASH', amount: 100000 }], cashTendered: 100000 }, BILLING);
    expect(bill('CW-04987/26-27').pending).toBe(0);
    expect(bill('CW-05420/26-27').pending).toBe(15400);
    expect(customer('cust-007').currentOutstanding).toBe(15400);
    expect(() => recordCollection({ customerId: 'cust-007', allocation: 'OLDEST_FIRST', components: [{ mode: 'UPI', amount: 20000 }] }, BILLING)).toThrow(/Advance/);
  });
});

describe('counter closing & driver cash handover', () => {
  it('matches the blueprint example: ₹34,200 counted against ₹34,500 expected', () => {
    expect(cashVariance({ 500: 59, 200: 14, 100: 16, 50: 6, 20: 0, 10: 0, 5: 0, 2: 0, 1: 0 }, 34500)).toEqual({ counted: 34200, variance: -300 });
  });

  it('expects counter cash + driver cash with the float kept out, and logs the variance', () => {
    // Counter sale: ₹168 cash of a ₹368 bill.
    orders.createCounterSale(
      {
        customerId: 'cust-006', priceLevel: 'Cash & Carry', deliveryRequired: false, paymentMode: 'CASH', submitToInventory: false,
        items: [{ itemId: 'item-fruit-88', godownId: 'gdn-chk', quantity: 2, unitPrice: 28.8 }, { itemId: 'item-2m-white', godownId: 'gdn-chk', quantity: 1, unitPrice: 257.14 }],
      },
      { components: [{ mode: 'CASH', amount: 168 }, { mode: 'UPI', amount: 200, reference: 'UPI/1' }] },
      BILLING,
    );
    // Old bill collected in cash at the counter.
    recordCollection({ customerId: 'cust-003', allocation: 'OLDEST_FIRST', components: [{ mode: 'CASH', amount: 5835 }] }, BILLING);
    // COD delivery: ₹1,000 cash + ₹890 UPI; the cash stays with the driver until handover.
    const box = orders.createOrder(
      { customerId: 'cust-003', priceLevel: 'Cash & Carry', deliveryRequired: true, paymentMode: 'CASH', submitToInventory: true, items: [{ itemId: 'item-fort-sun', godownId: 'gdn-chk', quantity: 10, unitPrice: 180 }] },
      BILLING,
    );
    verifyAll(box.id);
    const t = loadAndRelease({ vehicleId: 'veh-dost', driverId: 'usr-rajesh', routeName: 'Central', stops: [{ orderId: box.id, priority: 1 }] }, BILLING);
    dispatch.startTrip(t.tripId, { startOdometer: 62890, takenFromYardId: 'yard-3' }, 'usr-rajesh');
    dispatch.deliverOrder(box.id, { podPhotoUrl: POD, receiverName: 'Owner', collection: [{ mode: 'CASH', amount: 1000 }, { mode: 'UPI', amount: 890, reference: 'UPI/88213' }] }, 'usr-rajesh');
    expect(buildDashboard(getDb(), 'TODAY').fleet).toMatchObject({ cashWithDrivers: 1000, tripsOnRoad: 1 });
    expect(() => receiveHandover({ tripId: t.tripId, amount: 1000 }, BILLING)).toThrow(/still on the road/);
    dispatch.completeTrip(t.tripId, { endOdometer: 62912, parkedAtYardId: 'yard-3' }, 'usr-rajesh');
    expect(counterDay().pendingHandovers.map((p) => p.id)).toEqual([t.tripId]);
    expect(() => receiveHandover({ tripId: t.tripId, amount: 900 }, BILLING)).toThrow(/note/);
    receiveHandover({ tripId: t.tripId, amount: 1000 }, BILLING);
    expect(() => receiveHandover({ tripId: t.tripId, amount: 1000 }, BILLING)).toThrow(/already/);
    expect(buildDashboard(getDb(), 'TODAY').fleet).toMatchObject({ cashWithDrivers: 0, kmToday: 22 });

    const day = counterDay();
    expect(day).toMatchObject({ changeFloat: 4000, opening: null, cashSales: 168, cashCollections: 5835, driverCash: 1000 });
    // C2: ₹168 + ₹5,835 + ₹1,000 = ₹7,003 collected cash; the ₹4,000 float is counted separately.
    // A4: the ₹150 tea is a petty cash voucher from office cash, so it is no longer in the expected figure or the count.
    raisePetty({ headId: 'head-05', paidTo: 'Tea stall', amount: 150, note: 'Tea' }, BILLING);
    const input = { floatDenominations: FLOAT, denominations: { 500: 14 } };
    expect(() => closeCounter(input, BILLING)).toThrow(/Count the ₹4,000.00 change float/);
    openToday();
    expect(() => closeCounter(input, BILLING)).toThrow(/short by ₹3.00/);
    const closing = closeCounter({ ...input, notes: 'Coins short; checked' }, BILLING);
    expect(closing).toMatchObject({ changeFloat: 4000, expectedCash: 7003, countedCash: 7000, variance: -3, cashToOffice: 7000 });
    expect(lastEvent()).toMatchObject({ action: 'CASH_VARIANCE' });
    expect(() => closeCounter({ ...input, notes: 'again' }, BILLING)).toThrow(/already closed/);
    expect(buildDashboard(getDb(), 'TODAY').exceptions.cashVariance).toMatchObject({ withVariance: 1, shortage: -3 });
  });
});

describe('dashboard maths', () => {
  it('computes gross margin on taxable value at the estimated cost', () => {
    const sale = orders.createCounterSale(
      {
        customerId: 'cust-006', priceLevel: 'Cash & Carry', deliveryRequired: false, paymentMode: 'CASH', submitToInventory: false,
        items: [{ itemId: 'item-fruit-88', godownId: 'gdn-chk', quantity: 2, unitPrice: 28.8 }, { itemId: 'item-2m-white', godownId: 'gdn-chk', quantity: 1, unitPrice: 257.14 }],
      },
      { components: [{ mode: 'CASH', amount: 368 }] },
      BILLING,
    );
    // 314.74 taxable − (2 × 22.40 + 214.00) cost
    expect(marginOf(getDb(), [getDb().orders.find((o) => o.id === sale.id)!])).toEqual({ revenue: 314.74, cost: 258.8, margin: 55.94, pct: 17.77 });
    expect(buildDashboard(getDb(), 'TODAY').kpis).toMatchObject({ salesToday: 368, invoicesToday: 1, collectionsToday: 368 });
  });

  it('rates delivery on time against wanted-by', () => {
    expect(onTimeStats([])).toEqual({ delivered: 0, onTime: 0, late: 0, pct: null });
    expect(
      onTimeStats([
        { wantedBy: '2026-10-10', deliveredAt: new Date(2026, 9, 10, 15).toISOString() },
        { wantedBy: '2026-10-11', deliveredAt: new Date(2026, 9, 10, 15).toISOString() },
        { wantedBy: '2026-10-09', deliveredAt: new Date(2026, 9, 10, 15).toISOString() },
        { wantedBy: '2026-10-12', deliveredAt: null },
      ]),
    ).toEqual({ delivered: 3, onTime: 2, late: 1, pct: 66.67 });
  });

  it('averages stage times from the audit trail', () => {
    const at = (h: number, m: number) => new Date(2026, 9, 12, h, m).toISOString();
    const e = (orderId: string, action: string, a: string): AuditEvent => ({ id: `${orderId}${action}${a}`, at: a, userId: 'u', orderId, action, detail: '' });
    const events = [
      e('o1', 'SUBMITTED', at(9, 0)), e('o1', 'VERIFIED', at(9, 40)), e('o1', 'ASSIGNED_TO_VEHICLE', at(10, 0)), e('o1', 'DELIVERED', at(11, 0)),
      // Re-verified after a discrepancy: measured from the first submit to the final verification.
      e('o2', 'SUBMITTED', at(9, 0)), e('o2', 'VERIFIED', at(9, 30)), e('o2', 'SUBMITTED', at(10, 0)), e('o2', 'VERIFIED', at(10, 20)),
    ];
    expect(stageTimes(events, '2026-10-01')).toEqual({
      billedToVerified: { minutes: 60, orders: 2 },
      verifiedToDispatched: { minutes: 20, orders: 1 },
      dispatchedToDelivered: { minutes: 60, orders: 1 },
    });
  });

  it('flags items at or below their reorder level', () => {
    expect(buildDashboard(getDb(), 'MTD').lowStock.map((i) => i.sku)).toEqual(['EXP-TEST', 'CTL1001']);
  });
});

describe('Phase A demo script (testing-and-demo-script.md §8–§10) on the demo seed', () => {
  beforeEach(() => resetDb(buildDemoSeed()));

  it('replays Scenarios 1–6, then the dashboard tour, the Saatvik collection and the counter closing', () => {
    const line = (itemId: string, godownId: string, quantity: number, unitPrice: number) => ({ itemId, godownId, quantity, unitPrice });
    const base = { deliveryRequired: true, submitToInventory: true };
    const settings = { creditWarnPct: 80, ewayThreshold: 0, nearExpiryDays: 30 };

    // §2 Scenario 1: ABC Food Services, override, damage flagged, CW-05696 on TRIP-0045, delivered, closed at 48,278 km
    const s1 = orders.createOrder({ ...base, customerId: 'cust-002', priceLevel: 'Cash & Carry', paymentMode: 'CREDIT', priority: 'URGENT', items: [line('item-ctl1001', 'gdn-chk', 12, 620), line('item-ctl1001', 'gdn-wm', 5, 620)] }, BILLING);
    orders.approveCreditOverride(s1.id, { note: 'Approved by MD - key institutional account' }, 'usr-arun');
    const [chk, ptt] = orders.getOrder(s1.id).items;
    inventory.verifyOrder(s1.id, { verificationResults: [{ orderItemId: chk.id, verifiedQty: 10, isDiscrepancy: true, reason: 'DAMAGED' }, { orderItemId: ptt.id, verifiedQty: 5, isDiscrepancy: false }] }, GODOWN);
    orders.adjustOrder(s1.id, { resubmitToInventory: true, adjustedItems: [line('item-ctl1001', 'gdn-chk', 10, 620), line('item-ctl1001', 'gdn-wm', 5, 620)] }, BILLING);
    verifyAll(s1.id);
    const t1 = loadAndRelease({ vehicleId: 'veh-tata-ace', driverId: 'usr-suresh', routeName: 'r', stops: [{ orderId: s1.id, priority: 1 }] }, BILLING);
    dispatch.startTrip(t1.tripId, { startOdometer: 48250, takenFromYardId: 'yard-2' }, 'usr-suresh');
    dispatch.deliverOrder(s1.id, { podPhotoUrl: POD, receiverName: 'Chef Rajesh (Head Kitchen)' }, 'usr-suresh');
    dispatch.completeTrip(t1.tripId, { endOdometer: 48278, parkedAtYardId: 'yard-2' }, 'usr-suresh');
    // §3 Scenario 2: counter sale CR-03009, ₹168 cash + ₹200 UPI → RCT-00001
    orders.createCounterSale(
      { ...base, deliveryRequired: false, submitToInventory: false, customerId: 'cust-006', priceLevel: 'Cash & Carry', paymentMode: 'CASH', items: [line('item-fruit-88', 'gdn-chk', 2, 28.8), line('item-2m-white', 'gdn-chk', 1, 257.14)] },
      { components: [{ mode: 'CASH', amount: 168 }, { mode: 'UPI', amount: 200, reference: 'UPI/42890123' }], cashTendered: 200 },
      BILLING,
    );
    // §4 Scenario 3: 2 kg of green peas quarantined
    inventory.logDamage({ godownId: 'gdn-chk', batchId: 'batch-exp-batch-09', quantity: 2, category: 'CARTON_CRUSHED', remarks: 'Carton crushed during pallet restack.' }, GODOWN);
    // §5 Scenario 4: Saatvik credit order rejected, re-raised as COD
    const s4 = orders.createOrder({ ...base, customerId: 'cust-007', priceLevel: 'Cash & Carry', paymentMode: 'CREDIT', items: [line('item-mcc-9mm', 'gdn-chk', 10, 141)] }, BILLING);
    orders.rejectCreditOverride(s4.id, { note: 'Collect advance - account overdue' }, 'usr-arun');
    orders.createOrder({ ...base, orderId: s4.id, customerId: 'cust-007', priceLevel: 'Cash & Carry', paymentMode: 'CASH', items: [line('item-mcc-9mm', 'gdn-chk', 10, 141)] }, BILLING);
    // §6 Scenario 5: Cape Comorin (IGST, credit) + THE JADE WOK (COD) on Rajesh's TRIP-0046
    const cape = orders.createOrder({ ...base, customerId: 'cust-008', priceLevel: 'Cash & Carry', paymentMode: 'CREDIT', items: [line('item-mcc-9mm', 'gdn-chk', 10, 141)] }, BILLING);
    const box = orders.createOrder({ ...base, customerId: 'cust-003', priceLevel: 'Cash & Carry', paymentMode: 'CASH', items: [line('item-fort-sun', 'gdn-chk', 10, 180)] }, BILLING);
    verifyAll(cape.id);
    verifyAll(box.id);
    const t2 = loadAndRelease({ vehicleId: 'veh-dost', driverId: 'usr-rajesh', routeName: 'r', stops: [{ orderId: box.id, priority: 1 }, { orderId: cape.id, priority: 2 }] }, BILLING);
    dispatch.startTrip(t2.tripId, { startOdometer: 62890, takenFromYardId: 'yard-3' }, 'usr-rajesh');
    dispatch.deliverOrder(box.id, { podPhotoUrl: POD, receiverName: 'Owner', collection: [{ mode: 'CASH', amount: 1000 }, { mode: 'UPI', amount: 890, reference: 'UPI/88213' }] }, 'usr-rajesh');
    dispatch.deliverOrder(cape.id, { podPhotoUrl: POD, receiverName: 'Chef' }, 'usr-rajesh');
    // §7 Scenario 6: grace 10 days blocks an SEABREEZE credit order, then back to 30
    updateSettings({ ...settings, overdueGraceDays: 10 }, 'usr-arun');
    expect(orders.createOrder({ ...base, customerId: 'cust-001', priceLevel: 'Cash & Carry', paymentMode: 'CREDIT', items: [line('item-fort-sun', 'gdn-chk', 1, 180)] }, BILLING).status).toBe('CREDIT_HOLD');
    updateSettings({ ...settings, overdueGraceDays: 30 }, 'usr-arun');

    // §8 Scenario 7: the MD dashboard after Scenarios 1–6 (Rajesh still on the road)
    const tour = buildDashboard(getDb(), 'TODAY');
    expect(tour.kpis).toMatchObject({ salesToday: 13504, invoicesToday: 4, collectionsToday: 2258, receiptsToday: 2, receivables: 2495704, overdue: 716249, overdueCustomers: 4 });
    expect(tour.fleet).toMatchObject({ tripsOnRoad: 1, kmToday: 28, cashWithDrivers: 1000 });
    expect(tour.flow.byStatus).toMatchObject({ CREDIT_HOLD: 1, PENDING_INVENTORY: 1 });
    expect(tour.godowns[0]).toMatchObject({ quarantinedValue: 1192 });
    expect(tour.lowStock.map((i) => [i.sku, i.available, i.reorderLevel])).toEqual([['CTL1001', 0, 20], ['EXP-TEST', 6, 10]]);
    expect(tour.exceptions.creditOverrides).toEqual({ count: 1, value: 11067 });
    expect(tour.exceptions.discrepancies.find((d) => d.reason === 'DAMAGED')).toEqual({ reason: 'DAMAGED', count: 1, value: 1024 });
    expect(tour.exceptions.damage.find((d) => d.category === 'CARTON_CRUSHED')).toEqual({ category: 'CARTON_CRUSHED', count: 1, value: 168 });
    expect(tour.flow.onTime).toMatchObject({ delivered: 3, onTime: 3 });
    expect(tour.ageing.map((a) => a.amount)).toEqual([1779455, 400849, 235400, 0, 80000]);
    expect(tour.topRisk[0].customer.id).toBe('cust-007');

    // §9 Scenario 8: Saatvik pays CW-04987 — ₹30,000 cash + ₹50,000 cheque → RCT-00003, Blocked → Warning
    const r = recordCollection(
      {
        customerId: 'cust-007', allocation: 'SELECTED', billIds: [bill('CW-04987/26-27').id],
        components: [{ mode: 'CASH', amount: 30000 }, { mode: 'CHEQUE', amount: 50000, reference: '004512' }],
      },
      BILLING,
    );
    expect(r.receipt.receiptNo).toBe('RCT-00003/26-27');
    expect(r.standing).toMatchObject({ stage: 'WARN', overdueAmount: 35400, oldestOverdueDays: 9, available: 64600 });
    const again = orders.createOrder({ ...base, customerId: 'cust-007', priceLevel: 'Cash & Carry', paymentMode: 'CREDIT', items: [line('item-mcc-9mm', 'gdn-chk', 10, 141)] }, BILLING);
    expect(again).toMatchObject({ status: 'PENDING_INVENTORY', creditStatus: 'WARNED', grandTotal: 1481 });
    const paid = buildDashboard(getDb(), 'TODAY');
    expect(paid.kpis).toMatchObject({ receivables: 2415704, overdue: 636249, overdueCustomers: 4, collectionsToday: 82258 });
    expect(paid.ageing.find((a) => a.key === 'D30_PLUS')!.amount).toBe(0);

    // §10 Scenario 9: Rajesh closes at 62,912 km; the counter receives ₹1,000 and closes ₹100 short
    dispatch.completeTrip(t2.tripId, { endOdometer: 62912, parkedAtYardId: 'yard-3' }, 'usr-rajesh');
    expect(buildDashboard(getDb(), 'TODAY').fleet).toMatchObject({ cashWithDrivers: 1000, kmToday: 50 });
    receiveHandover({ tripId: t2.tripId, amount: 1000 }, BILLING);
    expect(buildDashboard(getDb(), 'TODAY').fleet.cashWithDrivers).toBe(0);
    openToday();
    expect(counterDay()).toMatchObject({ changeFloat: 4000, cashSales: 168, cashCollections: 30000, driverCash: 1000 });
    // C2: expected ₹168 + ₹30,000 + ₹1,000 = ₹31,168 collected cash; the float is set aside first.
    // A4: the ₹120 tea is a petty cash voucher from office cash, so the drawer keeps it: ₹31,068 counted, still ₹100 short.
    raisePetty({ headId: 'head-05', paidTo: 'Tea stall', amount: 120, note: 'Tea & snacks' }, BILLING);
    const counted = { 500: 61, 200: 2, 100: 1, 20: 3, 5: 1, 2: 1, 1: 1 };
    expect(() => closeCounter({ floatDenominations: FLOAT, denominations: counted }, BILLING)).toThrow(/short by ₹100/);
    const closing = closeCounter({ floatDenominations: FLOAT, denominations: counted, notes: '₹100 short — checked against the day book' }, BILLING);
    expect(closing).toMatchObject({ expectedCash: 31168, countedCash: 31068, variance: -100, cashToOffice: 31068, changeFloat: 4000 });
    expect(buildDashboard(getDb(), 'TODAY').exceptions.cashVariance).toMatchObject({ closings: 1, withVariance: 1, shortage: -100 });
  });
});
