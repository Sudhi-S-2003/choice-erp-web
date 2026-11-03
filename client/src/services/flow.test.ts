// End-to-end business-rule checks for the demo scenarios in testing-and-demo-script.md.
import { beforeEach, describe, expect, it } from 'vitest';
import { amountInWords, lineAmounts, orderTotals } from '../lib/calc';
import { buildDemoSeed } from '../data/demoHistory';
import { buildSeed } from '../data/seed';
import { assessCredit } from './credit';
import { getDb, resetDb } from './db';
import * as dispatch from './dispatch';
import { loadAndRelease } from './testkit';
import * as inventory from './inventory';
import * as orders from './orders';
import { updateSettings } from './settings';
import { availableQty } from './stock';
import { toCustomerView } from './views';

const BILLING = 'usr-anjali';
const GODOWN = 'usr-manoj';
const DRIVER = 'usr-suresh';
const ADMIN = 'usr-arun';
const POD = 'data:image/jpeg;base64,AAAA';

const batch = (id: string) => getDb().batches.find((b) => b.id === id)!;
const customer = (id: string) => getDb().customers.find((c) => c.id === id)!;
const standing = (id: string) => toCustomerView(getDb(), customer(id)).standing;
const verifyAll = (id: string) =>
  inventory.verifyOrder(id, { verificationResults: orders.getOrder(id).items.map((l) => ({ orderItemId: l.id, verifiedQty: l.requestedQty, isDiscrepancy: false })) }, GODOWN);

beforeEach(() => resetDb(buildSeed()));

describe('calculation engine', () => {
  it('matches the API spec example (17 × ₹580 @ 5%)', () => {
    const t = orderTotals([lineAmounts(17, 580, 5)]);
    expect(t).toMatchObject({ subtotal: 9860, cgstAmount: 246.5, sgstAmount: 246.5, igstAmount: 0, grandTotal: 10353, roundOff: 0 });
  });

  it('rounds the counter sale to the nearest rupee', () => {
    const t = orderTotals([lineAmounts(2, 28.8, 12), lineAmounts(1, 257.14, 18)]);
    expect(t).toMatchObject({ subtotal: 314.74, grandTotal: 368, roundOff: 0.06 });
  });

  it('charges IGST instead of CGST + SGST for inter-state supply', () => {
    expect(lineAmounts(10, 135, 5, true)).toEqual({ taxableAmount: 1350, cgstAmount: 0, sgstAmount: 0, igstAmount: 67.5, lineTotal: 1417.5 });
  });

  it('writes amounts in Indian words', () => {
    expect(amountInWords(125759)).toBe('Rupees One Lakh Twenty Five Thousand Seven Hundred Fifty Nine Only');
    expect(amountInWords(368.5)).toBe('Rupees Three Hundred Sixty Eight and Fifty Paise Only');
  });
});

describe('seed integrity', () => {
  it('bill-wise balances add up to every customer outstanding', () => {
    const db = getDb();
    for (const c of db.customers) {
      const sum = db.bills.filter((b) => b.customerId === c.id).reduce((s, b) => s + b.pending, 0);
      expect(sum, c.name).toBe(c.currentOutstanding);
    }
  });
});

describe('dual-stage credit control', () => {
  it('rates customer standing from utilisation and bill ageing', () => {
    expect(standing('cust-005').stage).toBe('GOOD');
    expect(standing('cust-006').stage).toBe('GOOD'); // cash-only counter account is never "blocked"
    const seabreeze = standing('cust-001');
    expect(seabreeze.stage).toBe('WARN');
    expect(seabreeze).toMatchObject({ overdueAmount: 170849, oldestOverdueDays: 12 });
    const saatvik = standing('cust-007');
    expect(saatvik.stage).toBe('BLOCK');
    expect(saatvik.reasons.join(' ')).toMatch(/overdue 47 days/);
  });

  it('warns but releases a credit order inside the limit with bills still in grace', () => {
    const o = orders.createOrder(
      {
        customerId: 'cust-001', priceLevel: 'INSTITUTIONAL', deliveryRequired: true, paymentMode: 'CREDIT', submitToInventory: true,
        items: [{ itemId: 'item-fort-sun', godownId: 'gdn-chk', quantity: 10, unitPrice: 172 }],
      },
      BILLING,
    );
    expect(o.status).toBe('PENDING_INVENTORY');
    expect(o.creditStatus).toBe('WARNED');
    expect(o.creditReasons.join(' ')).toMatch(/overdue/);
  });

  it('blocks on overdue days past grace even when the limit has room', () => {
    updateSettings({ creditWarnPct: 80, overdueGraceDays: 10, ewayThreshold: 0, nearExpiryDays: 30 }, ADMIN);
    const o = orders.createOrder(
      {
        customerId: 'cust-001', priceLevel: 'INSTITUTIONAL', deliveryRequired: true, paymentMode: 'CREDIT', submitToInventory: true,
        items: [{ itemId: 'item-fort-sun', godownId: 'gdn-chk', quantity: 1, unitPrice: 172 }],
      },
      BILLING,
    );
    expect(o.status).toBe('CREDIT_HOLD');
    expect(o.creditReasons[0]).toMatch(/CW-05391\/26-27 overdue 12 days \(grace 10\)/);
  });

  it('never holds cash-on-delivery orders', () => {
    const o = orders.createOrder(
      {
        customerId: 'cust-007', priceLevel: 'INSTITUTIONAL', deliveryRequired: true, paymentMode: 'CASH', submitToInventory: true,
        items: [{ itemId: 'item-fruit-88', godownId: 'gdn-chk', quantity: 1, unitPrice: 26.5 }],
      },
      BILLING,
    );
    expect(o).toMatchObject({ status: 'PENDING_INVENTORY', creditStatus: 'APPROVED' });
  });
});

describe('Scenario 1: credit hold → discrepancy → assign → load check → release → POD', () => {
  it('runs the full delivery lifecycle at the Cash & Carry default price', () => {
    expect(() =>
      orders.createOrder(
        {
          customerId: 'cust-002', priceLevel: 'Cash & Carry', deliveryRequired: true, paymentMode: 'CREDIT', submitToInventory: true,
          items: [{ itemId: 'item-ctl1001', godownId: 'gdn-chk', quantity: 20, unitPrice: 620 }],
        },
        BILLING,
      ),
    ).toThrow(/only 12/);

    const created = orders.createOrder(
      {
        customerId: 'cust-002', priceLevel: 'Cash & Carry', deliveryRequired: true, paymentMode: 'CREDIT', submitToInventory: true,
        priority: 'URGENT', creditRequestNote: 'Weekend banquet, MD aware',
        items: [
          { itemId: 'item-ctl1001', godownId: 'gdn-chk', quantity: 12, unitPrice: 620 },
          { itemId: 'item-ctl1001', godownId: 'gdn-wm', quantity: 5, unitPrice: 620 },
        ],
      },
      BILLING,
    );
    expect(created.orderNo).toMatch(/^ORD-\d{4}-0001$/);
    expect(created).toMatchObject({ grandTotal: 11067, status: 'CREDIT_HOLD', creditStatus: 'BLOCKED', priority: 'URGENT', creditRequestNote: 'Weekend banquet, MD aware' });
    expect(created.creditCheck).toMatchObject({ newProjectedOutstanding: 503067, overrideRequired: true });
    expect(created.creditReasons[0]).toBe('Exceeds credit limit by ₹3,067.00');
    expect(batch('batch-b-2610-chk').qtyReservedInProgress).toBe(12);

    expect(() => orders.approveCreditOverride(created.id, { note: '' }, ADMIN)).toThrow();
    orders.approveCreditOverride(created.id, { note: 'Approved by MD - key institutional account' }, ADMIN);
    expect(orders.getOrder(created.id)).toMatchObject({ status: 'PENDING_INVENTORY', creditStatus: 'OVERRIDDEN' });

    const [chk, ptt] = orders.getOrder(created.id).items;
    expect(() =>
      inventory.verifyOrder(created.id, {
        verificationResults: [
          { orderItemId: chk.id, verifiedQty: 10, isDiscrepancy: false },
          { orderItemId: ptt.id, verifiedQty: 5, isDiscrepancy: false },
        ],
      }, GODOWN),
    ).toThrow(/flagged/);
    const flagged = inventory.verifyOrder(created.id, {
      verificationResults: [
        { orderItemId: chk.id, verifiedQty: 10, isDiscrepancy: true, reason: 'DAMAGED', notes: '2 packs torn' },
        { orderItemId: ptt.id, verifiedQty: 5, isDiscrepancy: false },
      ],
    }, GODOWN);
    expect(flagged.status).toBe('DISCREPANCY_FLAGGED');
    expect(batch('batch-b-2610-chk')).toMatchObject({ qtyPhysical: 12, qtyReservedInProgress: 10, qtyQuarantinedDamaged: 2 });

    const adjusted = orders.adjustOrder(created.id, {
      resubmitToInventory: true,
      adjustedItems: [
        { itemId: 'item-ctl1001', godownId: 'gdn-chk', quantity: 10, unitPrice: 620 },
        { itemId: 'item-ctl1001', godownId: 'gdn-wm', quantity: 5, unitPrice: 620 },
      ],
    }, BILLING);
    // ₹9,765 is inside the ₹11,067 the supervisor approved: no second hold.
    expect(adjusted).toMatchObject({ status: 'PENDING_INVENTORY', grandTotal: 9765 });
    expect(availableQty(batch('batch-b-2610-chk'))).toBe(0);
    // Only the changed Chackai line goes back to the godown; the confirmed World Market line keeps its verification.
    expect(orders.getOrder(created.id).items.map((l) => [l.godownId, l.requestedQty, l.verifiedQty])).toEqual([
      ['gdn-chk', 10, null],
      ['gdn-wm', 5, 5],
    ]);

    verifyAll(created.id);
    expect(orders.getOrder(created.id).status).toBe('VERIFIED');

    const manifest = loadAndRelease(
      { vehicleId: 'veh-tata-ace', driverId: DRIVER, routeName: 'Route 1: Kazhakkoottam', stops: [{ orderId: created.id, priority: 1 }] },
      BILLING,
    );
    expect(manifest.generatedInvoices[0].invoiceNo).toBe('CW-05696/26-27');
    expect(manifest.tripNumber).toMatch(/-0045$/);
    const billed = orders.getOrder(created.id);
    expect(billed).toMatchObject({ status: 'ASSIGNED_TO_VEHICLE', creditAmount: 9765, collectable: 0 });
    expect(billed.dueDate).not.toBeNull();
    expect(batch('batch-b-2610-chk')).toMatchObject({ qtyPhysical: 2, qtyReservedInProgress: 0, qtyQuarantinedDamaged: 2 });
    expect(customer('cust-002').currentOutstanding).toBe(501765);
    expect(getDb().bills.find((b) => b.ref === 'CW-05696/26-27')).toMatchObject({ amount: 9765, customerId: 'cust-002' });

    expect(() =>
      loadAndRelease({ vehicleId: 'veh-tata-ace', driverId: 'usr-rajesh', routeName: 'x', stops: [{ orderId: created.id, priority: 1 }] }, BILLING),
    ).toThrow(/open trip/);

    expect(() => dispatch.startTrip(manifest.tripId, { startOdometer: 48000, takenFromYardId: 'yard-2' }, DRIVER)).toThrow(/below/);
    dispatch.startTrip(manifest.tripId, { startOdometer: 48250, takenFromYardId: 'yard-2' }, DRIVER);
    expect(orders.getOrder(created.id).status).toBe('OUT_FOR_DELIVERY');
    expect(() => dispatch.completeTrip(manifest.tripId, { endOdometer: 48278, parkedAtYardId: 'yard-2' }, DRIVER)).toThrow(/pending/);
    expect(() => dispatch.deliverOrder(created.id, { podPhotoUrl: '', receiverName: 'Chef Rajesh' }, DRIVER)).toThrow(/mandatory/);
    expect(() =>
      dispatch.deliverOrder(created.id, { podPhotoUrl: POD, receiverName: 'Chef Rajesh', collection: [{ mode: 'CASH', amount: 100 }] }, DRIVER),
    ).toThrow(/nothing to collect/);
    dispatch.deliverOrder(created.id, { podPhotoUrl: POD, receiverName: 'Chef Rajesh' }, DRIVER);
    expect(orders.getOrder(created.id)).toMatchObject({ status: 'DELIVERED', deliveredByDriverId: DRIVER, inventoryCheckerId: GODOWN, billingAgentId: BILLING, receiptIds: [] });

    expect(() => dispatch.completeTrip(manifest.tripId, { endOdometer: 48250, parkedAtYardId: 'yard-2' }, DRIVER)).toThrow(/greater/);
    expect(dispatch.completeTrip(manifest.tripId, { endOdometer: 48278, parkedAtYardId: 'yard-2' }, DRIVER)).toMatchObject({ status: 'TRIP_CLOSED', totalDistance: 28 });
    expect(getDb().vehicles.find((v) => v.id === 'veh-tata-ace')!.currentOdometer).toBe(48278);
  });

  it('collects cash-on-delivery as a split cash + UPI receipt', () => {
    const o = orders.createOrder(
      {
        customerId: 'cust-003', priceLevel: 'Cash & Carry', deliveryRequired: true, paymentMode: 'CASH', submitToInventory: true,
        items: [{ itemId: 'item-fort-sun', godownId: 'gdn-chk', quantity: 10, unitPrice: 180 }],
      },
      BILLING,
    );
    verifyAll(o.id);
    const m = loadAndRelease({ vehicleId: 'veh-dost', driverId: 'usr-rajesh', routeName: 'Central', stops: [{ orderId: o.id, priority: 1 }] }, BILLING);
    expect(m.generatedInvoices[0].invoiceNo).toBe('CR-03009/26-27');
    expect(orders.getOrder(o.id).collectable).toBe(1890);
    dispatch.startTrip(m.tripId, { startOdometer: 62890, takenFromYardId: 'yard-3' }, 'usr-rajesh');
    expect(() => dispatch.deliverOrder(o.id, { podPhotoUrl: POD, receiverName: 'Owner' }, 'usr-rajesh')).toThrow(/Collect/);
    const r = dispatch.deliverOrder(
      o.id,
      { podPhotoUrl: POD, receiverName: 'Owner', collection: [{ mode: 'CASH', amount: 1000 }, { mode: 'UPI', amount: 890, reference: 'UPI/77' }] },
      'usr-rajesh',
    );
    expect(r.receiptNo).toBe('RCT-00001/26-27');
    const done = orders.getOrder(o.id);
    expect(done).toMatchObject({ amountReceived: 1890, collectable: 0, paymentMode: 'SPLIT' });
    expect(done.receipts[0].components).toHaveLength(2);
    expect(customer('cust-003').currentOutstanding).toBe(5835);
  });
});

describe('Scenario 2: counter sale with split payment', () => {
  const counterBody = {
    customerId: 'cust-006', priceLevel: 'Cash & Carry', deliveryRequired: false, paymentMode: 'CASH', submitToInventory: false,
    items: [
      { itemId: 'item-fruit-88', godownId: 'gdn-chk', quantity: 2, unitPrice: 28.8 },
      { itemId: 'item-2m-white', godownId: 'gdn-chk', quantity: 1, unitPrice: 257.14 },
    ],
  };

  it('mints an FR invoice, issues one receipt and returns change', () => {
    const sale = orders.createCounterSale(
      counterBody,
      { components: [{ mode: 'UPI', amount: 200, reference: 'UPI/42890123' }, { mode: 'CASH', amount: 168 }], cashTendered: 200 },
      BILLING,
    );
    expect(sale).toMatchObject({ status: 'COMPLETED_COUNTER', invoiceNo: 'CR-03009/26-27', grandTotal: 368, paymentMode: 'SPLIT', amountReceived: 368, changeDue: 32 });
    expect(sale.receipts[0]).toMatchObject({ receiptNo: 'RCT-00001/26-27', total: 368, change: 32 });
    expect(batch('batch-fm-110').qtyPhysical).toBe(148);
    expect(batch('batch-2m-771').qtyPhysical).toBe(34);
  });

  it('rejects an unbalanced payment and rolls back', () => {
    expect(() => orders.createCounterSale(counterBody, { components: [{ mode: 'CASH', amount: 300 }] }, BILLING)).toThrow(/short/);
    expect(getDb().orders).toHaveLength(0);
    expect(getDb().receipts).toHaveLength(0);
  });

  it('puts part of a counter bill on account only when credit allows', () => {
    const body = { ...counterBody, customerId: 'cust-005' };
    const sale = orders.createCounterSale(body, { components: [{ mode: 'CASH', amount: 100 }], creditAmount: 268 }, BILLING);
    expect(sale.grandTotal).toBe(368);
    expect(sale).toMatchObject({ paymentMode: 'SPLIT', creditAmount: 268, amountReceived: 100, paymentStatus: 'PART_CREDIT' });
    expect(customer('cust-005').currentOutstanding).toBe(120268);
    expect(() =>
      orders.createCounterSale({ ...body, customerId: 'cust-007' }, { components: [], creditAmount: 368 }, BILLING),
    ).toThrow(/blocked/);
  });
});

describe('inter-state supply', () => {
  it('bills IGST with a Tamil Nadu place of supply', () => {
    const o = orders.createOrder(
      {
        customerId: 'cust-008', priceLevel: 'Cash & Carry', deliveryRequired: true, paymentMode: 'CREDIT', submitToInventory: true,
        items: [{ itemId: 'item-mcc-9mm', godownId: 'gdn-chk', quantity: 10, unitPrice: 141 }],
      },
      BILLING,
    );
    expect(o).toMatchObject({ isInterState: true, placeOfSupply: '33', placeOfSupplyLabel: '33-Tamil Nadu', igstAmount: 70.5, cgstAmount: 0, sgstAmount: 0, grandTotal: 1481, roundOff: 0.5 });
  });
});

describe('invoicing company', () => {
  // A1: World Market is a CTL godown (it took the old second godown's stock); each company invoices its own sales.
  it('issues CTL invoices for stock from World Market, a CTL godown', () => {
    const sale = orders.createCounterSale(
      {
        customerId: 'cust-006', priceLevel: 'Cash & Carry', deliveryRequired: false, paymentMode: 'CASH', submitToInventory: false,
        items: [{ itemId: 'item-fruit-88', godownId: 'gdn-wm', quantity: 1, unitPrice: 28.8 }],
      },
      { components: [{ mode: 'CASH', amount: 32 }] },
      BILLING,
    );
    expect(sale.items[0].godown).toMatchObject({ companyId: 'co-ctl', name: 'World Market', tallyPosting: 'WM_ITEMS' });
    expect(getDb().orders.find((o) => o.id === sale.id)?.companyCode).toBe('CTL');
    expect(sale.company).toMatchObject({ code: 'CTL', name: 'Choice Trade Links', gstin: '32AAAPX****F1Z3', pan: 'AAAPX****F', bankBranch: 'Kumarapuram' });
  });
});

describe('Scenario 3: ad-hoc damage quarantine', () => {
  it('removes quarantined stock from availability without double counting', () => {
    expect(availableQty(batch('batch-exp-batch-09'))).toBe(8);
    inventory.logDamage({ godownId: 'gdn-chk', batchId: 'batch-exp-batch-09', quantity: 2, category: 'LEAKING', remarks: 'Carton crushed' }, GODOWN);
    expect(batch('batch-exp-batch-09')).toMatchObject({ qtyPhysical: 8, qtyQuarantinedDamaged: 2 });
    expect(availableQty(batch('batch-exp-batch-09'))).toBe(6);
    expect(() => inventory.logDamage({ godownId: 'gdn-wm', batchId: 'batch-exp-batch-09', quantity: 1, category: 'EXPIRED' }, GODOWN)).toThrow(/godown/);
    expect(() => inventory.logDamage({ godownId: 'gdn-chk', batchId: 'batch-exp-batch-09', quantity: 7, category: 'EXPIRED' }, GODOWN)).toThrow(/Only 6/);
  });
});

describe('priority & wanted-by', () => {
  const order = (over: Record<string, unknown>) =>
    orders.createOrder(
      {
        customerId: 'cust-005', priceLevel: 'INSTITUTIONAL', deliveryRequired: true, paymentMode: 'CREDIT', submitToInventory: true,
        items: [{ itemId: 'item-fort-sun', godownId: 'gdn-chk', quantity: 1, unitPrice: 172 }],
        ...over,
      },
      BILLING,
    );

  it('sorts the picking queue: counter pickup, then urgent, then soonest wanted-by', () => {
    const later = order({ wantedBy: '2099-01-02' });
    const sooner = order({ wantedBy: '2099-01-01' });
    const urgent = order({ wantedBy: '2099-01-05', priority: 'URGENT' });
    const counter = order({ deliveryRequired: false });
    expect(inventory.pickingQueue().map((o) => o.id)).toEqual([counter.id, urgent.id, sooner.id, later.id]);
  });

  it('rejects a wanted-by date in the past', () => {
    expect(() => order({ wantedBy: '2020-01-01' })).toThrow(/past/);
  });
});

describe('credit rules', () => {
  it('holds every credit order for an account already over limit', () => {
    const o = orders.createOrder(
      {
        customerId: 'cust-007', priceLevel: 'INSTITUTIONAL', deliveryRequired: true, paymentMode: 'CREDIT', submitToInventory: true,
        items: [{ itemId: 'item-fruit-88', godownId: 'gdn-chk', quantity: 1, unitPrice: 26.5 }],
      },
      BILLING,
    );
    expect(o.status).toBe('CREDIT_HOLD');
    orders.rejectCreditOverride(o.id, { note: 'Collect advance first' }, ADMIN);
    expect(orders.getOrder(o.id).status).toBe('DRAFT');
    expect(batch('batch-fm-110').qtyReservedInProgress).toBe(0);
  });

  it('lets billing reopen a rejected draft and resubmit it as cash on delivery', () => {
    const base = {
      customerId: 'cust-007', priceLevel: 'Cash & Carry' as const, deliveryRequired: true, submitToInventory: true,
      items: [{ itemId: 'item-mcc-9mm', godownId: 'gdn-chk', quantity: 10, unitPrice: 141 }],
    };
    const o = orders.createOrder({ ...base, paymentMode: 'CREDIT' }, BILLING);
    expect(o.grandTotal).toBe(1481);
    expect(o.roundOff).toBe(0.5);
    orders.rejectCreditOverride(o.id, { note: 'Collect advance first' }, ADMIN);
    expect(orders.createOrder({ ...base, orderId: o.id, paymentMode: 'CREDIT' }, BILLING).status).toBe('CREDIT_HOLD');
    orders.rejectCreditOverride(o.id, { note: 'Switch to COD' }, ADMIN);
    const cod = orders.createOrder({ ...base, orderId: o.id, paymentMode: 'CASH' }, BILLING);
    expect(cod).toMatchObject({ id: o.id, orderNo: o.orderNo, status: 'PENDING_INVENTORY' });
    expect(getDb().orders).toHaveLength(1);
  });

  it('assessment is a pure function the order screen can preview with', () => {
    const db = getDb();
    const a = assessCredit(customer('cust-002'), db.bills, db.settings, 11067, 'CREDIT');
    expect(a).toMatchObject({ stage: 'BLOCK', availableAfter: -3067 });
  });
});

// The app runs on the demo seed (30 days of history); the numbers must come out the same on both.
describe.each([
  ['base seed', buildSeed],
  ['demo seed with 30-day history', buildDemoSeed],
])('demo script sequence (testing-and-demo-script.md §2–§6) on the %s', (_, seed) => {
  beforeEach(() => resetDb(seed()));

  it('mints the document numbers the script quotes when run in order', () => {
    const line = (itemId: string, godownId: string, quantity: number, unitPrice: number) => ({ itemId, godownId, quantity, unitPrice });
    const base = { deliveryRequired: true, submitToInventory: true };

    // Scenario 1
    const s1 = orders.createOrder({ ...base, customerId: 'cust-002', priceLevel: 'Cash & Carry', paymentMode: 'CREDIT', priority: 'URGENT', items: [line('item-ctl1001', 'gdn-chk', 12, 620), line('item-ctl1001', 'gdn-wm', 5, 620)] }, BILLING);
    expect(s1).toMatchObject({ status: 'CREDIT_HOLD', grandTotal: 11067 });
    orders.approveCreditOverride(s1.id, { note: 'ok' }, ADMIN);
    const [chk, ptt] = orders.getOrder(s1.id).items;
    inventory.verifyOrder(s1.id, { verificationResults: [{ orderItemId: chk.id, verifiedQty: 10, isDiscrepancy: true, reason: 'DAMAGED' }, { orderItemId: ptt.id, verifiedQty: 5, isDiscrepancy: false }] }, GODOWN);
    expect(orders.adjustOrder(s1.id, { resubmitToInventory: true, adjustedItems: [line('item-ctl1001', 'gdn-chk', 10, 620), line('item-ctl1001', 'gdn-wm', 5, 620)] }, BILLING)).toMatchObject({ status: 'PENDING_INVENTORY', grandTotal: 9765 });
    verifyAll(s1.id);
    const t1 = loadAndRelease({ vehicleId: 'veh-tata-ace', driverId: DRIVER, routeName: 'r', stops: [{ orderId: s1.id, priority: 1 }] }, BILLING);
    expect(t1.generatedInvoices[0].invoiceNo).toBe('CW-05696/26-27');

    // Scenario 2
    const s2 = orders.createCounterSale(
      { ...base, deliveryRequired: false, submitToInventory: false, customerId: 'cust-006', priceLevel: 'Cash & Carry', paymentMode: 'CASH', items: [line('item-fruit-88', 'gdn-chk', 2, 28.8), line('item-2m-white', 'gdn-chk', 1, 257.14)] },
      { components: [{ mode: 'CASH', amount: 168 }, { mode: 'UPI', amount: 200, reference: 'UPI/42890123' }], cashTendered: 200 },
      BILLING,
    );
    expect(s2).toMatchObject({ invoiceNo: 'CR-03009/26-27', changeDue: 32 });
    expect(s2.receipts[0].receiptNo).toBe('RCT-00001/26-27');

    // Scenario 4 (Saatvik COD recovery) mints nothing
    const s4 = orders.createOrder({ ...base, customerId: 'cust-007', priceLevel: 'Cash & Carry', paymentMode: 'CREDIT', items: [line('item-mcc-9mm', 'gdn-chk', 10, 141)] }, BILLING);
    expect(s4).toMatchObject({ status: 'CREDIT_HOLD', grandTotal: 1481, roundOff: 0.5 });
    orders.rejectCreditOverride(s4.id, { note: 'advance' }, ADMIN);
    orders.createOrder({ ...base, orderId: s4.id, customerId: 'cust-007', priceLevel: 'Cash & Carry', paymentMode: 'CASH', items: [line('item-mcc-9mm', 'gdn-chk', 10, 141)] }, BILLING);

    // Scenario 5
    const cape = orders.createOrder({ ...base, customerId: 'cust-008', priceLevel: 'Cash & Carry', paymentMode: 'CREDIT', items: [line('item-mcc-9mm', 'gdn-chk', 10, 141)] }, BILLING);
    const box = orders.createOrder({ ...base, customerId: 'cust-003', priceLevel: 'Cash & Carry', paymentMode: 'CASH', items: [line('item-fort-sun', 'gdn-chk', 10, 180)] }, BILLING);
    expect(cape).toMatchObject({ status: 'PENDING_INVENTORY', igstAmount: 70.5, grandTotal: 1481 });
    expect(box.grandTotal).toBe(1890);
    verifyAll(cape.id);
    verifyAll(box.id);
    const t2 = loadAndRelease({ vehicleId: 'veh-dost', driverId: 'usr-rajesh', routeName: 'r', stops: [{ orderId: box.id, priority: 1 }, { orderId: cape.id, priority: 2 }] }, BILLING);
    expect(t2.generatedInvoices.map((g) => g.invoiceNo)).toEqual(['CR-03010/26-27', 'CW-05697/26-27']);
    dispatch.startTrip(t2.tripId, { startOdometer: 62890, takenFromYardId: 'yard-3' }, 'usr-rajesh');
    const r = dispatch.deliverOrder(box.id, { podPhotoUrl: POD, receiverName: 'Owner', collection: [{ mode: 'CASH', amount: 1000 }, { mode: 'UPI', amount: 890, reference: 'UPI/88213' }] }, 'usr-rajesh');
    expect(r.receiptNo).toBe('RCT-00002/26-27');
    expect(s1.orderNo).toMatch(/-0001$/);
    expect(t1.tripNumber).toMatch(/-0045$/);
    expect(t2.tripNumber).toMatch(/-0046$/);
  });
});
