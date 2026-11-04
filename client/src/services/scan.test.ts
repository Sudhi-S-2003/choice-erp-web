// F (point 13): Scan & identify end to end — register (nothing else saved), review, convert through the
// existing order and supplier-bill services, new products with maker-checker approval, discard.
import { beforeEach, describe, expect, it } from 'vitest';
import { buildDemoSeed } from '../data/demoHistory';
import { SCAN_SAMPLES } from '../data/scanSamples';
import { getDb, resetDb } from './db';
import * as orders from './orders';
import * as payables from './payables';
import { plausibleBill, plausibleOrder } from './reader';
import * as scan from './scan';
import type { Database, Extraction } from '../types';

const BILLING = 'usr-anjali';
const DIVYA = 'usr-divya'; // Billing + Purchase
const GODOWN = 'usr-manoj';
const ADMIN = 'usr-arun';

const db = () => getDb() as Database;
const lastEvent = () => db().audit[db().audit.length - 1];
const sample = (id: string) => SCAN_SAMPLES.find((s) => s.id === id)!;
const register = (id: string, actor = BILLING) => {
  const s = sample(id);
  return scan.registerScan({ file: { name: s.fileName, mimeType: 'image/png', url: s.url, sampleId: s.id }, extraction: structuredClone(s.extraction) }, actor);
};
const item = (sku: string) => db().items.find((i) => i.sku === sku)!;
const line = (id: string, n: number) => scan.getScan(id).analysis.lines.find((l) => l.line.lineNo === n)!;

beforeEach(() => resetDb(buildDemoSeed()));

describe('registering a scan', () => {
  it('records the document and what was read, and creates nothing else', () => {
    const before = { orders: db().orders.length, items: db().items.length, bills: db().purchaseBills.length };
    const row = register('order-notepad-seapearl');
    expect(row).toMatchObject({ scanNo: expect.stringMatching(/^SCN-00001\//), kind: 'CUSTOMER_ORDER', status: 'NEEDS_REVIEW', sample: true, simulated: true, scannedBy: 'Anjali M', created: null });
    expect({ orders: db().orders.length, items: db().items.length, bills: db().purchaseBills.length }).toEqual(before);
    expect(lastEvent()).toMatchObject({ action: 'SCAN_READ', userId: BILLING, refs: { scanId: row.id } });
    expect(lastEvent()!.detail).toMatch(/simulated reading.*6 line\(s\), 4 matched, 2 for a person to check; customer Hotel Sea Pearl/);
  });

  it('is for the desk the document belongs to', () => {
    expect(() => register('order-notepad-seapearl', GODOWN)).toThrow(/Only billing staff or the supervisor/);
    expect(() => register('bill-kcc-0457', BILLING)).toThrow(/Only purchase or the supervisor/);
    expect(register('bill-kcc-0457', DIVYA).kind).toBe('SUPPLIER_BILL');
    expect(register('order-notepad-seapearl', ADMIN).kind).toBe('CUSTOMER_ORDER');
  });

  it('refuses an empty reading or a missing file', () => {
    const s = sample('order-whatsapp-seabreeze');
    expect(() => scan.registerScan({ file: { name: 'x.png', mimeType: 'image/png', url: s.url, sampleId: null }, extraction: { ...s.extraction, lines: [] } }, BILLING)).toThrow(/Nothing readable/);
    expect(() => scan.registerScan({ file: { name: 'x.gif', mimeType: 'image/gif', url: 'data:image/gif;base64,AA', sampleId: null }, extraction: s.extraction }, BILLING)).toThrow(/photo \(JPEG, PNG or WebP\) or a PDF/);
    expect(() => scan.registerScan({ file: { name: 'x.png', mimeType: 'image/png', url: 'https://example.com/x.png', sampleId: null }, extraction: s.extraction }, BILLING)).toThrow(/file is missing/);
  });
});

describe('the handwritten customer order', () => {
  it('matches the customer by name and each line by code or name, at the Cash & Carry price', () => {
    const { id } = register('order-notepad-seapearl');
    const { analysis: a } = scan.getScan(id);
    expect(a.party).toMatchObject({ partyId: 'cust-005', needsChoice: false });
    expect(a.priceLevel).toBe('Cash & Carry');
    const rows = a.lines.map((l) => [l.line.lineNo, l.itemId && db().items.find((i) => i.id === l.itemId)!.shortCode, l.qty, l.rate, l.state]);
    expect(rows).toEqual([
      [1, 'MFF', 25, 141, 'MATCHED'],
      [2, 'FFS', 24, 180, 'MATCHED'],
      [3, 'CVM', 6, 126.68, 'MATCHED'],
      [4, 'MMC', 12, 259.2, 'MATCHED'],
      [5, 'CBB', 5, 620, 'NEEDS_CHOICE'], // unclear writing: best guess pre-selected, a person decides
      [6, null, 10, null, 'UNMATCHED'],
    ]);
    expect(line(id, 4).qtyNote).toBe('No unit written: taken as Nos');
    expect(line(id, 1).godownId).toBe('gdn-chk'); // most free stock
    expect(line(id, 6).suggestion).toMatchObject({ name: 'Amul Butter 500g', primaryUom: 'Nos', hsnCode: '0405', gstRate: 12, group: 'Dairy' });
    expect(a.needsReview).toBe(true);
  });

  it('a person’s choices are applied (and a price level change re-prices)', () => {
    const { id } = register('order-notepad-seapearl');
    const a = scan.getScan(id, { picks: { 5: item('CTL1001').id }, priceLevel: 'INSTITUTIONAL' }).analysis;
    expect(a.lines[4]).toMatchObject({ how: 'PERSON', state: 'MATCHED', rate: 580 });
    expect(a.lines[0].rate).toBe(135);
  });

  it('confirms as a DRAFT through order entry’s rules: every line converted or left off with a reason', () => {
    const { id } = register('order-notepad-seapearl');
    const a = scan.getScan(id).analysis;
    const lines = a.lines.slice(0, 4).map((l) => ({ lineNo: l.line.lineNo, itemId: l.itemId!, godownId: l.godownId!, quantity: l.qty!, unitPrice: l.rate! }));
    const base = { customerId: 'cust-005', priceLevel: 'Cash & Carry', deliveryRequired: true, paymentMode: 'CREDIT' };
    expect(() => scan.convertToOrder(id, { ...base, lines }, BILLING)).toThrow(/Line 5, 6 still need a product/);
    expect(() => scan.convertToOrder(id, { ...base, lines, skipped: [{ lineNo: 5, reason: 'x' }, { lineNo: 5, reason: 'y' }, { lineNo: 6, reason: 'z' }] }, BILLING)).toThrow(/Line 5 is used twice/);
    expect(() => scan.convertToOrder(id, { ...base, lines, skipped: [{ lineNo: 9, reason: 'x' }] }, BILLING)).toThrow(/Line 9 is not on/);
    expect(() => scan.convertToOrder(id, { ...base, lines: [...lines, { lineNo: 5, itemId: item('CTL1001').id, godownId: 'gdn-chk', quantity: 2.5, unitPrice: 620 }], skipped: [{ lineNo: 6, reason: 'Not stocked' }] }, BILLING)).toThrow(/sold in whole Pack/);
    expect(() => scan.convertToOrder(id, { ...base, lines, skipped: [{ lineNo: 5, reason: 'Ask' }, { lineNo: 6, reason: 'Not stocked' }] }, GODOWN)).toThrow(/Only billing staff/);
    expect(db().orders.filter((o) => o.customerId === 'cust-005' && o.status === 'DRAFT')).toHaveLength(0); // nothing half-saved

    const r = scan.convertToOrder(
      id,
      { ...base, lines: [...lines, { lineNo: 5, itemId: item('CTL1001').id, godownId: 'gdn-chk', quantity: 5, unitPrice: 620 }], skipped: [{ lineNo: 6, reason: 'We don’t stock Amul butter; told the customer' }] },
      BILLING,
    );
    const order = orders.getOrder(r.orderId);
    expect(order).toMatchObject({ status: 'DRAFT', customerId: 'cust-005', priceLevel: 'Cash & Carry', paymentMode: 'CREDIT' });
    expect(order.items.map((l) => [l.itemId, l.requestedQty, l.unitPrice, l.reservedQty])).toEqual([
      [item('MCC-9MM').id, 25, 141, 0],
      [item('FORT-SUN').id, 24, 180, 0],
      [item('CUIS-MAYO').id, 6, 126.68, 0],
      [item('MILK-UHT').id, 12, 259.2, 0],
      [item('CTL1001').id, 5, 620, 0],
    ]);
    const s = scan.getScan(id);
    expect(s).toMatchObject({ status: 'CONVERTED', created: { kind: 'ORDER', no: order.orderNo }, confirmedBy: 'Anjali M' });
    expect(s.conversion.map((c) => c.how)).toEqual(['AUTO', 'AUTO', 'AUTO', 'AUTO', 'PERSON', 'SKIPPED']);
    const evts = db().audit.filter((e) => e.orderId === r.orderId).map((e) => e.action);
    expect(evts).toEqual(['DRAFT_SAVED', 'SCAN_CONVERTED']);
    expect(lastEvent()!.detail).toMatch(/confirmed as draft ORD-2026-0001 for Hotel Sea Pearl.*4 as read, 1 chosen or changed on review, 1 left off \(line 6: We don’t stock Amul butter/);
    expect(() => scan.convertToOrder(id, { ...base, lines, skipped: [] }, BILLING)).toThrow(/already converted/);
    expect(() => scan.discardScan(id, { note: 'x' }, BILLING)).toThrow(/already converted/);
  });

  it('the draft then goes to the godown as usual: stock reserved, credit checked (a warning near the limit)', () => {
    const { id } = register('order-whatsapp-seabreeze');
    const a = scan.getScan(id).analysis;
    expect(a.party).toMatchObject({ partyId: 'cust-001', confidence: 0.98 });
    expect(a.lines.every((l) => l.state === 'MATCHED')).toBe(true);
    expect(scan.getScan(id).status).toBe('READ');
    expect(a.lines[0].rateNote).toMatch(/Written ₹135.00; Cash & Carry price is ₹141.00/);
    expect(a.lines[1]).toMatchObject({ qty: 24, qtyNote: '2 dozen = 24 Nos' });
    const lines = a.lines.map((l) => ({ lineNo: l.line.lineNo, itemId: l.itemId!, godownId: l.godownId!, quantity: l.qty!, unitPrice: l.rate! }));
    const r = scan.convertToOrder(id, { customerId: 'cust-001', priceLevel: 'Cash & Carry', deliveryRequired: true, paymentMode: 'CREDIT', lines }, BILLING);
    expect(scan.getScan(id).conversion.every((c) => c.how === 'AUTO')).toBe(true);
    const draft = orders.getOrder(r.orderId);
    // Billing submits the draft from order entry: SEABREEZE is near its limit, so the credit check holds it.
    const res = orders.adjustOrder(r.orderId, { adjustedItems: draft.items.map((l) => ({ itemId: l.itemId, godownId: l.godownId, quantity: l.requestedQty, unitPrice: l.unitPrice })), resubmitToInventory: true }, BILLING);
    expect(res.status).toBe('PENDING_INVENTORY');
    expect(orders.getOrder(r.orderId)).toMatchObject({ creditStatus: 'WARNED', creditReasons: [expect.stringMatching(/overdue/), expect.stringMatching(/% of credit limit used/)] });
    expect(orders.getOrder(r.orderId).items.every((l) => l.reservedQty === l.requestedQty)).toBe(true);
  });
});

describe('the supplier bill', () => {
  it('matches the supplier by GSTIN, its receiving note by the invoice number, and each line to its PO line', () => {
    const { id } = register('bill-kcc-0457', DIVYA);
    const { analysis: a } = scan.getScan(id);
    expect(a.party).toMatchObject({ partyId: 'sup-001', confidence: 1 });
    expect(a.grn).toMatchObject({ nos: [expect.stringMatching(/^GRN-H0006\//)], poNos: [expect.stringMatching(/^PO-H0006\//)], reason: expect.stringMatching(/KCC\/26-27\/0457 is on GRN-H0006/) });
    expect(a.lines.map((l) => [l.state, l.qty, l.rate, l.expectedQty, l.expectedRate])).toEqual([
      ['MATCHED', 12, 252, 12, 252],
      ['MATCHED', 4, 525, 4, 512],
      ['UNMATCHED', 10, null, null, null],
    ]);
    expect(a.lines[1].rateNote).toBe('Billed ₹525.00; PO rate ₹512.00: the 3-way check will flag it');
    expect(a.lines[2].suggestion).toMatchObject({ name: 'Chicken Drumstick (Skin-On) 1kg', primaryUom: 'Pack', gstRate: 5, hsnCode: '0207', purchaseRate: 238, taxFrom: 'as printed on the document' });
    expect(a.duplicateOf).toBeNull();
  });

  it('goes through the existing bill service: the rate and the printed total surface as in a typed bill', () => {
    const { id } = register('bill-kcc-0457', DIVYA);
    const a = scan.getScan(id).analysis;
    const matched = a.lines.filter((l) => l.poLineId);
    const body = {
      bill: {
        supplierId: 'sup-001',
        supplierBillNo: 'KCC/26-27/0457',
        billDate: '2026-10-24',
        grnIds: a.grn!.ids,
        lines: matched.map((l) => ({ poLineId: l.poLineId!, qty: l.qty!, rate: l.rate!, gstRate: l.gstRate! })),
        supplierTotal: 7879,
      },
      lineMap: matched.map((l) => ({ lineNo: l.line.lineNo, poLineId: l.poLineId! })),
      skipped: [{ lineNo: 3, reason: 'Not ordered; not on the receiving note' }],
    };
    expect(() => scan.convertToBill(id, body, BILLING)).toThrow(/Only purchase or the supervisor/);
    const r = scan.convertToBill(id, body, DIVYA);
    const bill = db().purchaseBills.find((b) => b.id === r.billId)!;
    expect(bill).toMatchObject({ billRef: expect.stringMatching(/^PB-00001\//), status: 'AWAITING_ACCEPTANCE', total: 7879, pending: 7879 });
    expect(bill.flags.map((f) => [f.kind, f.amount])).toEqual([['RATE', 54.6], ['TOTAL', 2499]]);
    expect(db().goodsReceipts.find((g) => a.grn!.ids.includes(g.id))!.billId).toBe(bill.id);
    expect(scan.getScan(id)).toMatchObject({ status: 'CONVERTED', created: { kind: 'BILL', no: bill.billRef } });
    expect(db().audit.filter((e) => e.refs?.billId === bill.id).map((e) => e.action)).toEqual(['BILL_ENTERED', 'SCAN_CONVERTED']);
    expect(db().audit.find((e) => e.action === 'BILL_ENTERED' && e.refs?.billId === bill.id)!.detail).toMatch(/read from scanned document SCN-00001/);
    // The supervisor accepts the differences exactly as for a typed bill.
    payables.acceptBillDifference(bill.id, { note: 'Breast price rise agreed; drumsticks to be returned' }, ADMIN);

    // Scanning the same invoice again: flagged as already entered, and the bill service refuses it.
    const again = register('bill-kcc-0457', DIVYA);
    expect(scan.getScan(again.id).analysis).toMatchObject({ duplicateOf: bill.billRef, needsReview: true });
    expect(() => scan.convertToBill(again.id, body, DIVYA)).toThrow(/already entered as PB-00001/);
    expect(scan.getScan(again.id).status).toBe('NEEDS_REVIEW');
  });

  it('a line not on the receiving note cannot be billed against it', () => {
    const { id } = register('bill-kcc-0457', DIVYA);
    const a = scan.getScan(id).analysis;
    const breastPoLine = a.lines[1].poLineId!;
    const body = {
      bill: { supplierId: 'sup-001', supplierBillNo: 'KCC/26-27/0457', billDate: '2026-10-24', grnIds: a.grn!.ids, lines: [{ poLineId: breastPoLine, qty: 4, rate: 525, gstRate: 5 }] },
      lineMap: [{ lineNo: 2, poLineId: breastPoLine }, { lineNo: 3, poLineId: 'pol-nowhere' }],
      skipped: [{ lineNo: 1, reason: 'x' }],
    };
    expect(() => scan.convertToBill(id, body, DIVYA)).toThrow(/matched to a PO line that is not on the bill/);
  });
});

describe('new products from unmatched lines', () => {
  const amul = { name: 'Amul Butter 500g', primaryUom: 'Nos', gstRate: 12, hsnCode: '0405', shortCode: 'ABT', group: 'Dairy', sellingPrice: 285 };

  it('waits for approval by someone else, then exists and resolves the scanned line', () => {
    const { id } = register('order-notepad-seapearl');
    const src = { source: { scanId: id, lineNo: 6 } };
    expect(() => scan.requestProduct({ ...amul, ...src, hsnCode: '04A5' }, BILLING)).toThrow(/HSN is 4, 6 or 8 digits/);
    expect(() => scan.requestProduct({ ...amul, ...src, gstRate: 7 }, BILLING)).toThrow(/GST rate is 0, 5, 12, 18 or 28%/);
    expect(() => scan.requestProduct({ ...amul, ...src, shortCode: 'MFF' }, BILLING)).toThrow(/MFF is already the shorthand for MCCAIN/);
    expect(() => scan.requestProduct({ ...amul, ...src, name: 'Chicken Nuggets 1kg' }, BILLING)).toThrow(/already on the item master/);
    expect(() => scan.requestProduct({ ...amul, ...src }, GODOWN)).toThrow(/Only billing staff/);
    const req = scan.requestProduct({ ...amul, ...src }, BILLING);
    expect(req).toMatchObject({ requestNo: 'NPR-0001', status: 'PENDING', uomPrecision: 0, itemId: null });
    expect(db().items.some((i) => i.name === 'Amul Butter 500g')).toBe(false); // nothing exists yet
    expect(line(id, 6).state).toBe('PENDING_PRODUCT');
    expect(() => scan.requestProduct({ ...amul, ...src }, BILLING)).toThrow(/already waiting for approval as NPR-0001/);

    expect(() => scan.approveProduct(req.id, { purchaseRate: 240, sellingPrice: 285 }, BILLING)).toThrow(/Only purchase or the supervisor/);
    expect(() => scan.approveProduct(req.id, { purchaseRate: 300, sellingPrice: 285 }, DIVYA)).toThrow(/selling price is below the purchase rate/);
    const { item: created } = scan.approveProduct(req.id, { purchaseRate: 240, sellingPrice: 285, mrp: 290, note: 'Customer orders it weekly' }, DIVYA);
    expect(created).toMatchObject({ sku: 'CTL1003', id: 'item-ctl1003', shortCode: 'ABT', primaryUom: 'Nos', gstRate: 12, hsnCode: '0405', lastPurchaseRate: 240, mrp: 290, reorderLevel: 0 });
    expect(db().prices.filter((p) => p.itemId === created.id).map((p) => p.unitPrice)).toEqual([285, 285, 285, 285]); // A3: the Lulu list too
    expect(line(id, 6)).toMatchObject({ itemId: created.id, how: 'NEW_PRODUCT', state: 'MATCHED', rate: 285, qty: 10 });
    expect(lastEvent()).toMatchObject({ action: 'PRODUCT_APPROVED', userId: DIVYA, refs: { productRequestId: req.id, scanId: id } });
    expect(() => scan.approveProduct(req.id, { purchaseRate: 240, sellingPrice: 285 }, ADMIN)).toThrow(/already approved/);
  });

  it('the person who asked can’t approve it; a rejection keeps the line open', () => {
    const { id } = register('bill-kcc-0457', DIVYA);
    const req = scan.requestProduct({ name: 'Chicken Drumstick (Skin-on) 1kg', primaryUom: 'Pack', gstRate: 5, hsnCode: '0207', shortCode: null, group: 'Frozen chicken', purchaseRate: 238, source: { scanId: id, lineNo: 3 } }, DIVYA);
    expect(() => scan.approveProduct(req.id, { purchaseRate: 238, sellingPrice: 270 }, DIVYA)).toThrow(/someone else/);
    expect(() => scan.rejectProduct(req.id, { note: ' ' }, ADMIN)).toThrow(/Add a note/);
    scan.rejectProduct(req.id, { note: 'Not a line we will stock' }, ADMIN);
    expect(line(id, 3)).toMatchObject({ state: 'UNMATCHED', request: { status: 'REJECTED', decisionNote: 'Not a line we will stock' } });
    // A rejected line can be asked for again.
    expect(scan.requestProduct({ name: 'Chicken Drumstick 1kg', primaryUom: 'Pack', gstRate: 5, hsnCode: '0207', group: 'Frozen chicken', source: { scanId: id, lineNo: 3 } }, DIVYA).requestNo).toBe('NPR-0002');
  });

  it('an approved product that is not on the PO still can’t be billed against the receiving note', () => {
    const { id } = register('bill-kcc-0457', DIVYA);
    const req = scan.requestProduct({ name: 'Chicken Drumstick (Skin-on) 1kg', primaryUom: 'Pack', gstRate: 5, hsnCode: '0207', group: 'Frozen chicken', source: { scanId: id, lineNo: 3 } }, DIVYA);
    scan.approveProduct(req.id, { purchaseRate: 238, sellingPrice: 270 }, ADMIN);
    expect(line(id, 3).state).toBe('NOT_ON_PO');
  });
});

describe('discarding and the desk lists', () => {
  it('needs a reason; the list shows status, who scanned and who confirmed', () => {
    const a = register('order-notepad-seapearl');
    const b = register('order-whatsapp-seabreeze');
    register('bill-kcc-0457', DIVYA);
    expect(() => scan.discardScan(a.id, { note: '' }, BILLING)).toThrow(/Add a note/);
    scan.discardScan(a.id, { note: 'Customer phoned to cancel' }, BILLING);
    expect(lastEvent()).toMatchObject({ action: 'SCAN_DISCARDED', refs: { scanId: a.id } });
    expect(() => scan.convertToOrder(a.id, { customerId: 'cust-005', priceLevel: 'Cash & Carry', deliveryRequired: true, paymentMode: 'CASH', lines: [] }, BILLING)).toThrow();
    const list = scan.listScans('CUSTOMER_ORDER');
    expect(list.map((r) => [r.scanNo.slice(0, 9), r.status, r.partyName])).toEqual([
      ['SCN-00002', 'READ', 'Seabreeze Cafe UD'],
      ['SCN-00001', 'DISCARDED', 'Hotel Sea Pearl, Kovalam'],
    ]);
    expect(list[1]).toMatchObject({ discardedBy: 'Anjali M', discardReason: 'Customer phoned to cancel' });
    expect(scan.listScans('SUPPLIER_BILL')).toHaveLength(1);
    expect(b.status).toBe('READ');
  });
});

describe('the simulated reader for other uploads', () => {
  it('makes a plausible, deterministic reading from the masters that the engine can work with', () => {
    const o1: Extraction = plausibleOrder(db(), 'photo.jpg:12345');
    expect(plausibleOrder(db(), 'photo.jpg:12345')).toEqual(o1);
    expect(o1).toMatchObject({ kind: 'CUSTOMER_ORDER', reader: { simulated: true } });
    const { id } = scan.registerScan({ file: { name: 'photo.jpg', mimeType: 'image/jpeg', url: 'data:image/jpeg;base64,AAAA', sampleId: null }, extraction: o1 }, BILLING);
    const a = scan.getScan(id).analysis;
    expect(a.party.partyId).not.toBeNull();
    expect(a.lines.filter((l) => l.itemId).length).toBeGreaterThanOrEqual(3);
    const bill = plausibleBill(db(), 'bill.pdf:999');
    expect(bill.party.gstin).toBe('32AAKFK7701Q1ZY'); // the only unbilled receiving note is Kerala Cold Chain's
    const r = scan.registerScan({ file: { name: 'bill.pdf', mimeType: 'application/pdf', url: 'data:application/pdf;base64,JVBERi0=', sampleId: null }, extraction: bill }, DIVYA);
    expect(scan.getScan(r.id).analysis.lines.every((l) => l.state === 'MATCHED')).toBe(true);
  });
});
