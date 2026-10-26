// Blueprint Module E (e-Invoice, e-Way Bill) and G2G transfers with delivery challans.
// Business rules (14 Oct): e-Way Bill on every dispatched bill (threshold 0), IRN for B2B only,
// delivery challan only for godown-to-godown transfers.
import { beforeEach, describe, expect, it } from 'vitest';
import { buildSeed } from '../data/seed';
import { sha256Hex } from '../lib/sha256';
import { ewayValidUpto, fullFiscalYear, irnFor, vehicleNoFor } from './compliance';
import { getDb, resetDb } from './db';
import { loadAndRelease } from './testkit';
import * as inventory from './inventory';
import * as orders from './orders';
import { updateSettings } from './settings';
import { createTransfer, listTransfers, receiveTransfer } from './transfers';

const BILLING = 'usr-anjali';
const GODOWN = 'usr-manoj';

const verifyAll = (id: string) =>
  inventory.verifyOrder(id, { verificationResults: orders.getOrder(id).items.map((l) => ({ orderItemId: l.id, verifiedQty: l.requestedQty, isDiscrepancy: false })) }, GODOWN);

const deliveryOrder = (customerId: string, qty: number, price = 190) => {
  const o = orders.createOrder(
    { customerId, priceLevel: 'Retail', deliveryRequired: true, paymentMode: 'CASH', submitToInventory: true, items: [{ itemId: 'item-fort-sun', godownId: 'gdn-chk', quantity: qty, unitPrice: price }] },
    BILLING,
  );
  verifyAll(o.id);
  return o.id;
};

beforeEach(() => resetDb(buildSeed()));

describe('helpers', () => {
  it('hashes like the reference SHA-256', () => {
    expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(sha256Hex('a'.repeat(1000))).toBe('41edece42d63e8d9bf515a9ba6932e1c20cbc9f5a5d134645adb5db1b9737ea3');
  });

  it('derives the IRN from GSTIN + financial year + type + number, deterministically', () => {
    const at = new Date('2026-10-14T10:00:00');
    expect(fullFiscalYear(at)).toBe('2026-27');
    expect(fullFiscalYear(new Date('2027-03-31T10:00:00'))).toBe('2026-27');
    const irn = irnFor('32AACCC9988L1Z3', 'INV', 'FW-05696/26-27', at);
    expect(irn).toBe(sha256Hex('32AACCC9988L1Z32026-27INVFW-05696/26-27'));
    expect(irn).toMatch(/^[0-9a-f]{64}$/);
    expect(irnFor('32AACCC9988L1Z3', 'INV', 'FW-05697/26-27', at)).not.toBe(irn);
  });

  it('gives one day per 200 km (or part), ending at midnight', () => {
    const at = new Date('2026-10-14T19:30:00');
    const end = (km: number) => new Date(ewayValidUpto(at, km));
    expect(end(7).getDate()).toBe(15);
    expect([end(7).getHours(), end(7).getMinutes()]).toEqual([23, 59]);
    expect(end(200).getDate()).toBe(15);
    expect(end(201).getDate()).toBe(16);
    expect(vehicleNoFor('KL-01-BR-7567')).toBe('KL01BR7567');
  });
});

describe('dispatch mints e-Invoices and e-Way Bills', () => {
  it('gives every dispatched bill an e-Way Bill with the vehicle as Part B, and IRNs to B2B buyers only', () => {
    const b2b = deliveryOrder('cust-003', 2); // THE CHINESE BOX: registered, ₹ well under 50,000
    const walkIn = deliveryOrder('cust-006', 1); // CASH SALES: unregistered
    const trip = loadAndRelease(
      { vehicleId: 'veh-tata-ace', driverId: 'usr-suresh', routeName: 'Central', stops: [{ orderId: b2b, priority: 1 }, { orderId: walkIn, priority: 2 }] },
      BILLING,
    );
    const [a, b] = [orders.getOrder(b2b), orders.getOrder(walkIn)];
    expect(a.grandTotal).toBeLessThan(50000);
    expect(a.ewayBill).toMatchObject({ ewbNo: '321000000001', docType: 'INV', docNo: a.invoiceNo, vehicleNo: 'KL01BR7567', distanceKm: 5, fromGodownId: 'gdn-chk' });
    expect(b.ewayBill?.ewbNo).toBe('321000000002');
    expect(a.einvoice?.irn).toBe(irnFor('32AAAPX****F1Z3', 'INV', a.invoiceNo!, new Date(a.invoicedAt!)));
    expect(a.einvoice?.ackNo).toMatch(/^\d{2}1000000000001$/);
    expect(JSON.parse(atob(a.einvoice!.signedQr.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')))).toMatchObject({ DocNo: a.invoiceNo, BuyerGstin: '32BBBPK8821L1Z2', Irn: a.einvoice!.irn });
    expect(b.einvoice).toBeNull();
    expect(trip.generatedInvoices).toEqual([
      { orderId: b2b, invoiceNo: a.invoiceNo, irn: a.einvoice!.irn, ewbNo: '321000000001' },
      { orderId: walkIn, invoiceNo: b.invoiceNo, irn: null, ewbNo: '321000000002' },
    ]);
    const actions = getDb().audit.map((e) => e.action);
    expect(actions.filter((x) => x === 'EINVOICE_GENERATED')).toHaveLength(1);
    expect(actions.filter((x) => x === 'EWAY_BILL_GENERATED')).toHaveLength(2);
  });

  it('respects a raised threshold, and counter sales get an IRN but no e-Way Bill', () => {
    updateSettings({ creditWarnPct: 80, overdueGraceDays: 30, ewayThreshold: 50000, nearExpiryDays: 30 }, 'usr-arun');
    const id = deliveryOrder('cust-003', 2);
    loadAndRelease({ vehicleId: 'veh-dost', driverId: 'usr-rajesh', routeName: 'Central', stops: [{ orderId: id, priority: 1 }] }, BILLING);
    expect(orders.getOrder(id).ewayBill).toBeNull();
    expect(orders.getOrder(id).einvoice).not.toBeNull();

    const sale = orders.createCounterSale(
      { customerId: 'cust-003', priceLevel: 'Retail', deliveryRequired: false, paymentMode: 'CASH', submitToInventory: false, items: [{ itemId: 'item-fort-sun', godownId: 'gdn-chk', quantity: 1, unitPrice: 190 }] },
      { components: [{ mode: 'CASH', amount: 200 }] },
      BILLING,
    );
    expect(sale.einvoice?.irn).toMatch(/^[0-9a-f]{64}$/);
    expect(sale.ewayBill).toBeNull();
  });

  it('uses IGST and the long distance for the inter-state buyer', () => {
    const id = deliveryOrder('cust-008', 2);
    loadAndRelease({ vehicleId: 'veh-bolero', driverId: 'usr-suresh', routeName: 'Nagercoil', stops: [{ orderId: id, priority: 1 }] }, BILLING);
    const o = orders.getOrder(id);
    expect(o.isInterState).toBe(true);
    expect(o.ewayBill?.distanceKm).toBe(86);
    expect(o.einvoice).not.toBeNull();
  });
});

describe('godown-to-godown transfers (delivery challan)', () => {
  const ft901 = () => getDb().batches.find((b) => b.id === 'batch-ft-901')!;

  it('dispatches on a challan with an e-Way Bill, then lands as the same batch at the other godown', () => {
    const before = ft901().qtyPhysical;
    const t = createTransfer({ fromGodownId: 'gdn-chk', toGodownId: 'gdn-ptt', vehicleId: 'veh-dost', takenFromYardId: 'yard-3', distanceKm: 4, lines: [{ batchId: 'batch-ft-901', qty: 20 }] }, GODOWN);
    expect(t.challanNo).toMatch(/^DC-00001\/\d{2}-\d{2}$/);
    expect(t.status).toBe('IN_TRANSIT');
    expect(t.ewayBill).toMatchObject({ docType: 'CHL', docNo: t.challanNo, vehicleNo: 'KL01BW8821', distanceKm: 4 });
    expect(t.totalValue).toBe(3020); // 20 × ₹151 last purchase rate
    expect(ft901().qtyPhysical).toBe(before - 20);
    expect(getDb().batches.some((b) => b.godownId === 'gdn-ptt' && b.batchNumber === 'FT-901')).toBe(false);

    const r = receiveTransfer(t.id, { parkedAtYardId: 'yard-3' }, 'usr-biju');
    expect(r.status).toBe('RECEIVED');
    const landed = getDb().batches.find((b) => b.godownId === 'gdn-ptt' && b.batchNumber === 'FT-901')!;
    expect(landed.qtyPhysical).toBe(20);
    expect(landed.expiryDate).toBe(ft901().expiryDate);
    expect(() => receiveTransfer(t.id, { parkedAtYardId: 'yard-3' }, 'usr-biju')).toThrow(/already received/);
    expect(listTransfers()[0]).toMatchObject({ id: t.id, receivedBy: 'usr-biju' });
    expect(getDb().audit.map((e) => e.action).slice(-2)).toEqual(['TRANSFER_DISPATCHED', 'TRANSFER_RECEIVED']);
  });

  it('refuses more than the free stock, the wrong godown, the same godown and a busy vehicle', () => {
    const free = ft901().qtyPhysical;
    const base = { fromGodownId: 'gdn-chk', toGodownId: 'gdn-ptt', vehicleId: 'veh-dost', takenFromYardId: 'yard-3', distanceKm: 4 };
    expect(() => createTransfer({ ...base, lines: [{ batchId: 'batch-ft-901', qty: free + 1 }] }, GODOWN)).toThrow(/free to move/);
    expect(() => createTransfer({ ...base, lines: [{ batchId: 'batch-ft-902', qty: 1 }] }, GODOWN)).toThrow(/not stored/);
    expect(() => createTransfer({ ...base, toGodownId: 'gdn-chk', lines: [{ batchId: 'batch-ft-901', qty: 1 }] }, GODOWN)).toThrow(/different godowns/);
    const id = deliveryOrder('cust-003', 1);
    loadAndRelease({ vehicleId: 'veh-dost', driverId: 'usr-rajesh', routeName: 'Central', stops: [{ orderId: id, priority: 1 }] }, BILLING);
    expect(() => createTransfer({ ...base, lines: [{ batchId: 'batch-ft-901', qty: 1 }] }, GODOWN)).toThrow(/is on TRIP-/);
    expect(getDb().transfers).toHaveLength(0);
  });
});
