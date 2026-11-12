// A4: make the ERP match the real business, batch 4. Credit notes (goods, price correction, on account) with the supervisor
// above a limit; returned goods after godown inspection; stock adjustments, write-offs and releases as numbered documents;
// the office cash book with cash to the MD, Contra and petty cash; the netted reports, MD dashboard and activity log.
import { beforeEach, describe, expect, it } from 'vitest';
import { buildDemoSeed } from '../data/demoHistory';
import { DATASET_VERSION, buildRealBook, type RealDataset } from '../data/realBook';
import { DEMO_OFFICE_CASH, buildSeed } from '../data/seed';
import { reportsFor, buildReport, reportCsv, salesRegister, hsnSummaryReport, damageRegister } from './reports';
import type { Database } from '../types';
import { activityLog, activityRows, ACTIONS } from './activity';
import { buildLedger, receivables } from './collections';
import { closeCounter, counterDay, expectedCash } from './counter';
import * as cn from './creditNotes';
import { buildDashboard, marginOf } from './dashboard';
import { getDb, resetDb } from './db';
import * as inventory from './inventory';
import { itemMovements } from './movements';
import { fiscalYear, mintNo } from './numbering';
import * as office from './officeCash';
import * as opening from './opening';
import * as orders from './orders';
import { recordSupplierPayment } from './payables';
import { marginRows } from './pricing';
import { numbering, updateNumbering, updateSettings } from './settings';
import * as docs from './stockDocs';
import * as stocktake from './stocktake';
import { FLOAT, openToday } from './testkit';
import { rolePermissions, setActingRole } from './roles';

const ANJALI = 'usr-anjali';
const ARUN = 'usr-arun';
const MOHAN = 'usr-mohan';
const MANOJ = 'usr-manoj';
const db = () => getDb() as Database;
const today = () => orders.localDate();
const FY = fiscalYear();

const batch = (id: string) => db().batches.find((b) => b.id === id)!;
const customer = (id: string) => db().customers.find((c) => c.id === id)!;
const itemBy = (sku: string) => db().items.find((i) => i.sku === sku)!;
const batchOf = (sku: string, godownId = 'gdn-chk') => db().batches.find((b) => b.itemId === itemBy(sku).id && b.godownId === godownId)!;

const line = (sku: string, quantity: number, unitPrice: number, godownId = 'gdn-chk') => ({ itemId: itemBy(sku).id, godownId, quantity, unitPrice });
const saleBody = (customerId: string, items: ReturnType<typeof line>[]) => ({ customerId, priceLevel: 'Cash & Carry', deliveryRequired: false, paymentMode: 'CASH', submitToInventory: false, items });

/** A counter sale paid in cash. */
function cashSale(items: ReturnType<typeof line>[], customerId = 'cust-006') {
  const preview = lineTotal(items);
  return orders.createCounterSale(saleBody(customerId, items), { components: [{ mode: 'CASH', amount: preview }] }, ANJALI);
}
/** A counter sale wholly on account: a bill-wise entry, as any credit invoice. */
function creditSale(items: ReturnType<typeof line>[], customerId = 'cust-005') {
  const preview = lineTotal(items);
  return orders.createCounterSale(saleBody(customerId, items), { components: [], creditAmount: preview }, ANJALI);
}
const lineTotal = (items: ReturnType<typeof line>[]) =>
  Math.round(items.reduce((s, l) => s + l.quantity * l.unitPrice * (1 + db().items.find((i) => i.id === l.itemId)!.gstRate / 100), 0));

const goods = (o: { id: string; items: { id: string }[] }, qty: number[], extra: object = {}) =>
  cn.raiseCreditNote({ kind: 'GOODS_RETURN', orderId: o.id, reason: 'GOODS_RETURNED', lines: o.items.map((l, i) => ({ orderItemId: l.id, qty: qty[i] })).filter((l) => l.qty > 0), ...extra }, ANJALI);

const wholeLine = (lineId: string, good: number, damaged = 0, missing = 0, batchId?: string) => ({ lineId, goodQty: good, damagedQty: damaged, notReceivedQty: missing, godownId: 'gdn-chk', batchId });

beforeEach(() => {
  setActingRole(null);
  resetDb(buildSeed());
});

describe('credit notes: goods returned against an invoice', () => {
  it('takes rate and GST from the invoice, numbers CTL/CN-n (not zero-filled) and reduces the bill at once', () => {
    const o = creditSale([line('MILK-UHT', 10, 259.2)]);
    const before = customer('cust-005').currentOutstanding;
    const n = goods(o, [2]);
    expect(n).toMatchObject({ status: 'ISSUED', kind: 'GOODS_RETURN', cnNo: `CTL/CN-1/${FY}`, invoiceNo: o.invoiceNo, subtotal: 518.4, cgstAmount: 12.96, sgstAmount: 12.96, roundOff: -0.32, total: 544, onAccount: 0, cashRefunded: 0 });
    expect(n.lines[0]).toMatchObject({ qty: 2, rate: 259.2, gstRate: 5, hsnCode: '0401' });
    expect(n.allocations).toEqual([{ billId: db().bills.find((b) => b.orderId === o.id)!.id, ref: o.invoiceNo, amount: 544 }]);
    expect(db().bills.find((b) => b.orderId === o.id)!.pending).toBe(o.grandTotal - 544);
    expect(customer('cust-005').currentOutstanding).toBe(before - 544);
    expect(n.einvoice?.irn).toMatch(/^[0-9a-f]{64}$/); // a GST customer
    expect(activityRows(db()).find((r) => r.action === 'CREDIT_NOTE_ISSUED')).toMatchObject({ area: 'CREDIT_NOTES', doc: { kind: 'CREDIT_NOTE', no: n.cnNo }, customer: { id: 'cust-005' }, order: { id: o.id } });
  });

  it('refuses more than the invoiced quantity less earlier returns; a rejected note frees its quantity', () => {
    updateSettings({ ...db().settings, creditNoteLimit: 200 }, ARUN);
    const o = creditSale([line('MILK-UHT', 5, 259.2)]);
    expect(() => goods(o, [6])).toThrow(/more than the 5 Nos left/);
    const waiting = goods(o, [3]);
    expect(waiting.status).toBe('AWAITING_APPROVAL');
    expect(() => goods(o, [3])).toThrow(/2 Nos left/);
    cn.rejectCreditNote(waiting.id, { note: 'Not returned yet' }, ARUN);
    expect(goods(o, [3]).status).toBe('AWAITING_APPROVAL');
    updateSettings({ ...db().settings, creditNoteLimit: 5000 }, ARUN);
    expect(() => goods(o, [3])).toThrow(/2 Nos left/);
    expect(goods(o, [2]).status).toBe('ISSUED');
    expect(() => goods(o, [1])).toThrow(/0 Nos left/);
  });

  it('only a delivered invoice or a counter sale can take a note, and a reason is required', () => {
    const draft = orders.createOrder({ ...saleBody('cust-005', [line('MILK-UHT', 1, 259.2)]), deliveryRequired: true, submitToInventory: true }, ANJALI);
    expect(() => cn.raiseCreditNote({ kind: 'GOODS_RETURN', orderId: draft.id, reason: 'GOODS_RETURNED', lines: [{ orderItemId: draft.items[0].id, qty: 1 }] }, ANJALI)).toThrow(/no invoice yet/);
    const o = creditSale([line('MILK-UHT', 1, 259.2)]);
    expect(() => cn.raiseCreditNote({ kind: 'GOODS_RETURN', orderId: o.id, lines: [{ orderItemId: o.items[0].id, qty: 1 }] }, ANJALI)).toThrow();
    expect(() => goods(o, [1], { reason: 'OTHER' })).toThrow(/Add a note/);
    expect(goods(o, [1], { reason: 'OTHER', note: 'Customer changed the menu' }).note).toBe('Customer changed the menu');
    expect(() => cn.raiseCreditNote({ kind: 'GOODS_RETURN', orderId: o.id, reason: 'SCHEME', lines: [{ orderItemId: o.items[0].id, qty: 1 }] }, MANOJ)).toThrow(/Only billing/);
  });

  it('gives back only the share of an after-tax discount, so a full return nets to the invoice', () => {
    const body = { ...saleBody('cust-005', [line('MILK-UHT', 10, 259.2)]), discountAmount: 50, discountReason: 'PROMPT_PAYMENT' };
    const o = orders.createCounterSale(body, { components: [], creditAmount: 2672 }, ANJALI);
    expect(o.grandTotal).toBe(2672);
    const half = goods(o, [5]);
    expect(half).toMatchObject({ discountAmount: 25, total: 1336 });
    const rest = goods(o, [5]);
    expect(rest.total).toBe(1336);
    expect(half.total + rest.total).toBe(o.grandTotal);
    expect(db().bills.find((b) => b.orderId === o.id)!.pending).toBe(0);
  });

  it('uses IGST for an inter-state invoice and no IRN for an unregistered customer', () => {
    const o = creditSale([line('MILK-UHT', 2, 250)], 'cust-008'); // its customer price
    const n = goods(o, [1]);
    expect(n).toMatchObject({ isInterState: true, cgstAmount: 0, sgstAmount: 0, igstAmount: 12.5 });
    const walkIn = cashSale([line('MILK-UHT', 1, 259.2)]);
    expect(goods(walkIn, [1]).einvoice).toBeNull();
  });

  it('is an ordinary note in the seller book for a sale to the sister company, with no link to the buyer', () => {
    const o = creditSale([line('MILK-UHT', 2, 259.2)], 'cust-sister-fs');
    const n = goods(o, [1]);
    expect(n).toMatchObject({ status: 'ISSUED', cnNo: `CTL/CN-1/${FY}` });
    expect(customer('cust-sister-fs').currentOutstanding).toBe(o.grandTotal - n.total);
  });
});

describe('credit notes: the supervisor above the limit', () => {
  it('waits with no number and no credit; approval issues it, rejection leaves everything alone', () => {
    const o = creditSale([line('MILK-UHT', 25, 259.2)]);
    const before = customer('cust-005').currentOutstanding;
    const n = goods(o, [25]);
    expect(n).toMatchObject({ status: 'AWAITING_APPROVAL', cnNo: null, approvalReasons: ['Above billing\'s ₹5,000.00 limit'] });
    expect(customer('cust-005').currentOutstanding).toBe(before);
    expect(db().returnInspections).toHaveLength(0);
    expect(() => cn.approveCreditNote(n.id, {}, ANJALI)).toThrow(/Only the supervisor/);
    const done = cn.approveCreditNote(n.id, { note: 'Spoke to the chef' }, ARUN);
    expect(done).toMatchObject({ status: 'ISSUED', cnNo: `CTL/CN-1/${FY}`, decidedBy: ARUN, decisionNote: 'Spoke to the chef' });
    expect(customer('cust-005').currentOutstanding).toBe(before - done.total);
    expect(db().returnInspections).toHaveLength(1);
    expect(() => cn.approveCreditNote(n.id, {}, ARUN)).toThrow(/not waiting/);

    const o2 = creditSale([line('MILK-UHT', 25, 259.2)]);
    const n2 = goods(o2, [25]);
    expect(() => cn.rejectCreditNote(n2.id, { note: ' ' }, ARUN)).toThrow();
    const rejected = cn.rejectCreditNote(n2.id, { note: 'Goods never came back' }, ARUN);
    expect(rejected).toMatchObject({ status: 'REJECTED', cnNo: null });
    // No gap in the series: the next note takes the next number.
    expect(goods(o2, [1]).cnNo).toBe(`CTL/CN-2/${FY}`);
  });

  it('takes its limit from settings', () => {
    const o = creditSale([line('MILK-UHT', 10, 259.2)]);
    updateSettings({ ...db().settings, creditNoteLimit: 500 }, ARUN);
    expect(goods(o, [2]).status).toBe('AWAITING_APPROVAL');
    updateSettings({ ...db().settings, creditNoteLimit: 5000 }, ARUN);
    expect(goods(o, [2]).status).toBe('ISSUED');
  });
});

describe('credit notes: price correction and on account', () => {
  it('corrects a price by value only: GST at the invoice rate, no stock, no inspection, capped at the line', () => {
    const o = creditSale([line('MILK-UHT', 10, 259.2)]);
    const stock = batchOf('MILK-UHT').qtyPhysical;
    const note = { kind: 'PRICE_CORRECTION', orderId: o.id, reason: 'RATE_CORRECTION' };
    expect(() => cn.raiseCreditNote({ ...note, lines: [{ orderItemId: o.items[0].id, value: 3000 }] }, ANJALI)).toThrow(/more than the ₹2,592.00/);
    const n = cn.raiseCreditNote({ ...note, lines: [{ orderItemId: o.items[0].id, value: 100 }] }, ANJALI);
    expect(n).toMatchObject({ status: 'ISSUED', subtotal: 100, cgstAmount: 2.5, sgstAmount: 2.5, total: 105, inspectionId: null });
    expect(n.lines[0]).toMatchObject({ qty: null, rate: null });
    expect(batchOf('MILK-UHT').qtyPhysical).toBe(stock);
    expect(db().returnInspections).toHaveLength(0);
    // Value and goods on one line share the same room: only what is left can be credited.
    expect(() => cn.raiseCreditNote({ ...note, lines: [{ orderItemId: o.items[0].id, value: 2500 }] }, ANJALI)).toThrow(/₹2,492.00 of taxable value/);
  });

  it('puts an on-account credit on the customer, nets the outstanding and sets off against bills later', () => {
    const before = customer('cust-005').currentOutstanding;
    const billsBefore = db().bills.filter((b) => b.customerId === 'cust-005' && b.pending > 0).reduce((s, b) => s + b.pending, 0);
    const n = cn.raiseCreditNote({ kind: 'ON_ACCOUNT', customerId: 'cust-005', reason: 'SCHEME', lines: [{ itemId: itemBy('MILK-UHT').id, value: 1000 }] }, ANJALI);
    expect(n).toMatchObject({ status: 'ISSUED', invoiceNo: null, orderId: null, onAccount: 1050, total: 1050, allocations: [] });
    expect(customer('cust-005').currentOutstanding).toBe(before - 1050);
    expect(db().bills.filter((b) => b.customerId === 'cust-005' && b.pending > 0).reduce((s, b) => s + b.pending, 0)).toBe(billsBefore); // no bill reduced yet
    // Ledger, receivables and the credit check all use it.
    const ledger = buildLedger(db(), 'cust-005');
    expect(ledger.closingBalance).toBe(customer('cust-005').currentOutstanding);
    expect(ledger.entries.find((e) => e.kind === 'CREDIT_NOTE')).toMatchObject({ ref: n.cnNo, credit: 1050, creditNoteId: n.id });
    expect(ledger.credits).toEqual([{ id: n.id, cnNo: n.cnNo, issuedAt: n.issuedAt, total: 1050, onAccount: 1050 }]);
    expect(receivables(db()).find((r) => r.customer.id === 'cust-005')).toMatchObject({ onAccount: 1050 });
    expect(orders.creditCheckFor(db(), customer('cust-005'), { ...db().orders[0], grandTotal: 0, creditApprovedAmount: null } as never).previousOutstanding).toBe(before - 1050);

    // Setting off moves the credit onto a bill; the outstanding does not change twice.
    const after = customer('cust-005').currentOutstanding;
    const set = cn.setOffCredit(n.id, { amount: 300 }, ANJALI);
    expect(set.onAccount).toBe(750);
    expect(set.allocations[0].amount).toBe(300);
    expect(customer('cust-005').currentOutstanding).toBe(after);
    expect(() => cn.setOffCredit(n.id, { amount: 800 }, ANJALI)).toThrow(/up to the ₹750.00/);
    expect(cn.setOffCredit(n.id, {}, ANJALI).onAccount).toBe(0);
    expect(() => cn.setOffCredit(n.id, {}, ANJALI)).toThrow(/no credit left/);
    expect(buildLedger(db(), 'cust-005').credits).toEqual([]);
    expect(buildLedger(db(), 'cust-005').closingBalance).toBe(after);
  });

  it('keeps ageing net of credit on account and shows it on the report', () => {
    cn.raiseCreditNote({ kind: 'ON_ACCOUNT', customerId: 'cust-005', reason: 'SCHEME', lines: [{ itemId: itemBy('MILK-UHT').id, value: 1000 }] }, ANJALI);
    const row = (buildReport(db(), { report: 'AGEING', from: today(), to: today() }).rows as { customerId: string; onAccount: number; outstanding: number; notDue: number; d0_7: number; d8_15: number; d16_30: number; d30plus: number }[]).find((r) => r.customerId === 'cust-005')!;
    expect(row.onAccount).toBe(1050);
    expect(row.notDue + row.d0_7 + row.d8_15 + row.d16_30 + row.d30plus - row.onAccount).toBe(row.outstanding);
  });

  it('takes goods on an on-account note to the godown too, with no suggested batch', () => {
    const n = cn.raiseCreditNote({ kind: 'ON_ACCOUNT', customerId: 'cust-005', reason: 'GOODS_RETURNED', lines: [{ itemId: itemBy('MILK-UHT').id, qty: 2, rate: 250 }] }, ANJALI);
    expect(n).toMatchObject({ subtotal: 500, total: 525 });
    const r = db().returnInspections[0];
    expect(r.lines[0]).toMatchObject({ returnedQty: 2, godownId: null, batchId: null });
    expect(() => cn.raiseCreditNote({ kind: 'ON_ACCOUNT', customerId: 'cust-005', reason: 'SCHEME', lines: [{ value: 10 }] }, ANJALI)).toThrow(/Choose an item/);
    expect(() => cn.raiseCreditNote({ kind: 'ON_ACCOUNT', reason: 'SCHEME', lines: [{ itemId: itemBy('MILK-UHT').id, value: 10 }] }, ANJALI)).toThrow(/Choose the customer/);
  });

  it('puts the credit on account when the invoice was already paid, and credit above the bill too', () => {
    const paid = cashSale([line('MILK-UHT', 2, 259.2)], 'cust-005');
    const n = goods(paid, [1]);
    expect(n).toMatchObject({ allocations: [], onAccount: 272 });
    expect(cn.toCreditNoteView(db(), db().creditNotes[0]).customerHasOpenBills).toBe(true);
    const walkIn = goods(cashSale([line('MILK-UHT', 1, 259.2)]), [1]);
    expect(cn.toCreditNoteView(db(), db().creditNotes.find((x) => x.id === walkIn.id)!).customerHasOpenBills).toBe(false); // the button says so
    const o = creditSale([line('MILK-UHT', 4, 259.2)]);
    const bill = db().bills.find((b) => b.orderId === o.id)!;
    resetDbBillPaid(bill.id, 100);
    const m = goods(o, [2]); // ₹544 credit, ₹100 still open
    expect(m.allocations[0].amount).toBe(100);
    expect(m.onAccount).toBe(444);
  });
});

function resetDbBillPaid(billId: string, pending: number) {
  const d = structuredClone(db());
  d.bills.find((b) => b.id === billId)!.pending = pending;
  const c = d.customers.find((x) => x.id === d.bills.find((b) => b.id === billId)!.customerId)!;
  c.currentOutstanding = d.bills.filter((b) => b.customerId === c.id).reduce((s, b) => s + b.pending, 0);
  resetDb(d);
}

describe('credit notes: cash goes back only for a cash sale', () => {
  it('always needs the supervisor, is paid from office cash, and leaves the balance unchanged', () => {
    const o = cashSale([line('MILK-UHT', 2, 259.2)], 'cust-005');
    const before = customer('cust-005').currentOutstanding;
    const n = goods(o, [1], { refundCash: true });
    expect(n).toMatchObject({ status: 'AWAITING_APPROVAL', approvalReasons: ['Cash goes back to the customer'] });
    expect(office.officeCashBalance(db())).toBe(DEMO_OFFICE_CASH);
    const done = cn.approveCreditNote(n.id, {}, ARUN);
    expect(done).toMatchObject({ cashRefunded: 272, onAccount: 0, allocations: [] });
    expect(office.officeCashBalance(db())).toBe(DEMO_OFFICE_CASH - 272);
    expect(customer('cust-005').currentOutstanding).toBe(before);
    const ledger = buildLedger(db(), 'cust-005');
    expect(ledger.entries.filter((e) => e.ref === done.cnNo).map((e) => [e.kind, e.debit, e.credit])).toEqual([['CASH_REFUND', 272, 0], ['CREDIT_NOTE', 0, 272]]);
    expect(ledger.closingBalance).toBe(before);
  });

  it('is refused on a credit invoice, above the cash received, and when office cash cannot cover it', () => {
    const o = creditSale([line('MILK-UHT', 2, 259.2)]);
    expect(() => goods(o, [1], { refundCash: true })).toThrow(/billed on account/);
    const split = orders.createCounterSale(saleBody('cust-005', [line('MILK-UHT', 2, 259.2)]), { components: [{ mode: 'CASH', amount: 100 }, { mode: 'UPI', amount: 444 }] }, ANJALI);
    expect(() => goods(split, [1], { refundCash: true })).toThrow(/₹100.00 of cash received/);
    expect(() => cn.raiseCreditNote({ kind: 'ON_ACCOUNT', customerId: 'cust-005', reason: 'SCHEME', refundCash: true, lines: [{ itemId: itemBy('MILK-UHT').id, value: 10 }] }, ANJALI)).toThrow(/only against a cash sale/);
  });

  it('refuses the approval when office cash is too low, and the note keeps waiting', () => {
    const o = cashSale([line('MILK-UHT', 2, 259.2)]);
    office.cashToMd({ amount: DEMO_OFFICE_CASH }, ANJALI);
    const n = goods(o, [1], { refundCash: true });
    expect(() => cn.approveCreditNote(n.id, {}, ARUN)).toThrow(/Office cash holds ₹0.00/);
    expect(db().creditNotes.find((x) => x.id === n.id)).toMatchObject({ status: 'AWAITING_APPROVAL', cnNo: null });
  });
});

describe('return inspection: stock moves only at the sign-off', () => {
  it('good to stock in the chosen batch, damaged to quarantine, not received flagged and acknowledged', () => {
    const o = creditSale([line('MILK-UHT', 10, 259.2)]);
    const b = batchOf('MILK-UHT');
    const physical = b.qtyPhysical;
    const n = goods(o, [6]);
    const r = db().returnInspections[0];
    expect(r).toMatchObject({ status: 'AWAITING_INSPECTION', cnNo: n.cnNo, creditNoteId: n.id });
    expect(r.lines[0]).toMatchObject({ returnedQty: 6, godownId: 'gdn-chk', batchId: b.id });
    expect(batch(b.id).qtyPhysical).toBe(physical); // not yet

    expect(() => cn.inspectReturn(r.id, { lines: [wholeLine(r.lines[0].id, 3, 1, 1, b.id)] }, MANOJ)).toThrow(/must add up to the 6/);
    expect(() => cn.inspectReturn(r.id, { lines: [wholeLine(r.lines[0].id, 3, 2, 1, b.id)] }, ANJALI)).toThrow(/Only the godown/);
    const done = cn.inspectReturn(r.id, { lines: [wholeLine(r.lines[0].id, 3, 2, 1, b.id)] }, MANOJ);
    expect(done).toMatchObject({ status: 'INSPECTED', notReceivedQty: 1, inspectedBy: MANOJ });
    expect(batch(b.id)).toMatchObject({ qtyPhysical: physical + 5, qtyQuarantinedDamaged: 2 });
    expect(db().creditNotes[0].lines[0]).toMatchObject({ goodQty: 3, damagedQty: 2, notReceivedQty: 1 });
    expect(() => cn.inspectReturn(r.id, { lines: [wholeLine(r.lines[0].id, 6, 0, 0, b.id)] }, MANOJ)).toThrow(/already signed off/);
    expect(activityLog({}).rows.filter((x) => x.action === 'RETURN_NOT_RECEIVED')).toHaveLength(1);
    expect(cn.toCreditNoteView(db(), db().creditNotes[0]).goodsStage).toBe('NOT_RECEIVED');

    expect(() => cn.acknowledgeReturnFlag(r.id, { note: 'x' }, MANOJ)).toThrow(/Only billing or the supervisor/);
    expect(cn.acknowledgeReturnFlag(r.id, { note: 'Driver found it in the van; credit stands' }, ARUN)).toMatchObject({ flagAckBy: ARUN });
    expect(() => cn.acknowledgeReturnFlag(r.id, { note: 'again' }, ARUN)).toThrow(/already acknowledged/);

    // The credit did not change at the sign-off; the movements and the damage register show the return.
    const m = itemMovements(itemBy('MILK-UHT').id);
    expect(m.movements.filter((x) => x.kind === 'RETURNED')).toMatchObject([{ docNo: n.cnNo, qty: 5, quarantined: 2 }]);
    expect(m.closing).toBe(db().batches.filter((x) => x.itemId === itemBy('MILK-UHT').id).reduce((s, x) => s + x.qtyPhysical, 0));
    expect(damageRegister(db(), today(), today()).filter((x) => x.source === 'Damaged return')).toMatchObject([{ quantity: 2, reference: n.cnNo, reason: 'Returned damaged' }]);
  });

  it('takes a new batch and posts World Market stock to the WM- name', () => {
    const i = itemBy('MCC-9MM');
    const wmBatch = batchOf('MCC-9MM', 'gdn-wm');
    const o = creditSale([line('MCC-9MM', 5, 141, 'gdn-wm')]);
    const n = goods(o, [3]);
    const r = db().returnInspections[0];
    expect(r.lines[0]).toMatchObject({ godownId: 'gdn-wm', tallyStockItem: i.wmTallyName });
    expect(() => cn.inspectReturn(r.id, { lines: [{ lineId: r.lines[0].id, goodQty: 3, damagedQty: 0, notReceivedQty: 0, godownId: 'gdn-wm' }] }, MANOJ)).toThrow(/choose a batch/);
    const wrong = batchOf('MCC-9MM', 'gdn-chk');
    expect(() => cn.inspectReturn(r.id, { lines: [{ lineId: r.lines[0].id, goodQty: 3, damagedQty: 0, notReceivedQty: 0, godownId: 'gdn-wm', batchId: wrong.id }] }, MANOJ)).toThrow(/not this item/);
    const physical = batch(wmBatch.id).qtyPhysical;
    cn.inspectReturn(r.id, { lines: [{ lineId: r.lines[0].id, goodQty: 2, damagedQty: 1, notReceivedQty: 0, godownId: 'gdn-wm', batchNumber: 'RET-77', expiryDate: '2027-12-31' }] }, MANOJ);
    const fresh = db().batches.find((b) => b.batchNumber === 'RET-77')!;
    expect(fresh).toMatchObject({ godownId: 'gdn-wm', itemId: i.id, qtyPhysical: 3, qtyQuarantinedDamaged: 1 });
    expect(batch(wmBatch.id).qtyPhysical).toBe(physical);
    expect(db().returnInspections[0].lines[0]).toMatchObject({ batchId: fresh.id, tallyStockItem: i.wmTallyName });
    expect(n.cnNo).toBeTruthy();
    // A return can go to Main instead: then it posts to the plain item.
    const o2 = creditSale([line('MCC-9MM', 1, 141, 'gdn-wm')]);
    goods(o2, [1]);
    const r2 = db().returnInspections[1];
    cn.inspectReturn(r2.id, { lines: [wholeLine(r2.lines[0].id, 1, 0, 0, wrong.id)] }, MANOJ);
    expect(db().returnInspections[1].lines[0]).toMatchObject({ godownId: 'gdn-chk', tallyStockItem: i.tallyName ?? i.name });
  });

  it('refuses a World Market-only product at Main', () => {
    const wmOnly = db().items.find((i) => i.wmLink === 'WM_ONLY')!;
    const n = cn.raiseCreditNote({ kind: 'ON_ACCOUNT', customerId: 'cust-005', reason: 'GOODS_RETURNED', lines: [{ itemId: wmOnly.id, qty: 1, rate: 80 }] }, ANJALI);
    const r = db().returnInspections[0];
    expect(n.inspectionId).toBe(r.id);
    expect(() => cn.inspectReturn(r.id, { lines: [{ lineId: r.lines[0].id, goodQty: 1, damagedQty: 0, notReceivedQty: 0, godownId: 'gdn-chk', batchNumber: 'X', expiryDate: '2027-01-01' }] }, MANOJ)).toThrow(/only as World Market stock/);
  });

  it('lets all the goods be not received: no batch needed, no stock moved', () => {
    const o = creditSale([line('MILK-UHT', 2, 259.2)]);
    goods(o, [2]);
    const r = db().returnInspections[0];
    const physical = batchOf('MILK-UHT').qtyPhysical;
    cn.inspectReturn(r.id, { lines: [{ lineId: r.lines[0].id, goodQty: 0, damagedQty: 0, notReceivedQty: 2 }] }, MANOJ);
    expect(batchOf('MILK-UHT').qtyPhysical).toBe(physical);
  });
});

describe('the credit-note series', () => {
  it('is no longer read-only: it can be raised, not below what it used, and restarts in a new year', () => {
    expect(numbering().find((r) => r.key === 'CN')).toMatchObject({ prefix: 'CTL/CN', next: 1, highestUsed: 0, preview: `CTL/CN-1/${FY}` });
    updateNumbering({ CN: 281 }, ARUN);
    const o = creditSale([line('MILK-UHT', 2, 259.2)]);
    expect(goods(o, [1]).cnNo).toBe(`CTL/CN-281/${FY}`);
    expect(numbering().find((r) => r.key === 'CN')).toMatchObject({ next: 282, highestUsed: 281, lastUsed: `CTL/CN-281/${FY}` });
    expect(() => updateNumbering({ CN: 282 }, ARUN)).not.toThrow(); // unchanged
    updateNumbering({ CN: 300 }, ARUN);
    expect(() => updateNumbering({ CN: 200 }, ARUN)).toThrow(/must start above CTL\/CN-281/);
    const later = structuredClone(db());
    expect(mintNo(later, 'CN', new Date('2031-04-02T06:00:00Z'))).toBe('CTL/CN-1/31-32');
    resetDb(buildSeed(undefined, 'FS'));
    expect(numbering().find((r) => r.key === 'CN')).toMatchObject({ prefix: 'FS/CN', preview: `FS/CN-1/${FY}` });
  });
});

describe('netted in the reports and the MD dashboard', () => {
  it('nets the sales register and HSN summary, and each row still adds up', () => {
    const o = creditSale([line('MILK-UHT', 10, 259.2)]);
    const n = goods(o, [2]);
    const v = cn.raiseCreditNote({ kind: 'PRICE_CORRECTION', orderId: o.id, reason: 'RATE_CORRECTION', lines: [{ orderItemId: o.items[0].id, value: 100 }] }, ANJALI);
    const rows = salesRegister(db(), today(), today());
    expect(rows.map((r) => [r.docType, r.invoiceNo, r.total])).toEqual([['Invoice', o.invoiceNo, o.grandTotal], ['Credit note', n.cnNo, -n.total], ['Credit note', v.cnNo, -v.total]]);
    for (const r of rows) expect(Math.abs(r.taxable + r.cgst + r.sgst + r.igst + r.freight - r.discount + r.roundOff - r.total)).toBeLessThan(0.011);
    const report = buildReport(db(), { report: 'SALES', from: today(), to: today() });
    const figure = (label: string) => report.summary.find((s) => s.label === label)!.value;
    expect(figure('Invoices')).toBe(1);
    expect(figure('Gross invoiced')).toBe(o.grandTotal);
    expect(figure('Returns (credit notes)')).toBe(n.total + v.total);
    expect(figure('Net sales incl. GST')).toBe(o.grandTotal - n.total - v.total);

    const hsn = hsnSummaryReport(db(), today(), today());
    expect(hsn).toMatchObject([{ hsnCode: '0401', quantity: 8, taxable: 2592 - 518.4 - 100 }]);
    const hsnValue = hsn.reduce((s, r) => s + r.value, 0);
    const net = rows.reduce((s, r) => s + r.total, 0);
    const roundOff = rows.reduce((s, r) => s + r.roundOff, 0);
    expect(Math.abs(hsnValue + roundOff - net)).toBeLessThan(0.011);
  });

  it('nets the margin views: goods take value and cost out, a value-only note value only, not received keeps its cost', () => {
    const o = creditSale([line('MILK-UHT', 10, 259.2)]);
    const cost = 214;
    const gross = marginOf(db(), [db().orders[db().orders.length - 1]]);
    expect(gross).toMatchObject({ revenue: 2592, cost: 2140 });
    const n = goods(o, [2]);
    const v = cn.raiseCreditNote({ kind: 'PRICE_CORRECTION', orderId: o.id, reason: 'RATE_CORRECTION', lines: [{ orderItemId: o.items[0].id, value: 100 }] }, ANJALI);
    const notes = () => db().creditNotes;
    expect(marginOf(db(), [db().orders[db().orders.length - 1]], notes())).toMatchObject({ revenue: 2592 - 518.4 - 100, cost: 2140 - 2 * cost });
    const r = db().returnInspections[0];
    cn.inspectReturn(r.id, { lines: [wholeLine(r.lines[0].id, 1, 0, 1, batchOf('MILK-UHT').id)] }, MANOJ);
    expect(marginOf(db(), [db().orders[db().orders.length - 1]], notes())).toMatchObject({ cost: 2140 - cost });
    const row = marginRows(db(), db().orders.filter((x) => x.id === o.id), 'ITEM', notes())[0];
    expect(row).toMatchObject({ qty: 8, revenue: 1973.6, cost: 2140 - cost });
    expect(v.total + n.total).toBeGreaterThan(0);
    const report = buildReport(db(), { report: 'MARGIN', from: today(), to: today(), marginBy: 'ITEM', actorId: ARUN });
    expect(report.summary[0].value).toBe(1973.6);
  });

  it('shows gross, returns and net on the dashboard, and the same net in the register', () => {
    const o = creditSale([line('MILK-UHT', 10, 259.2)]);
    const n = goods(o, [2]);
    const d = buildDashboard(db(), 'TODAY');
    expect(d.returns).toMatchObject({ gross: o.grandTotal, returns: n.total, net: o.grandTotal - n.total, notes: 1, withGodown: 1, awaitingApproval: 0 });
    expect(d.returns.byKind.find((x) => x.kind === 'GOODS_RETURN')).toMatchObject({ count: 1, value: n.total });
    expect(d.kpis.salesToday).toBe(o.grandTotal - n.total);
    expect(d.kpis).toMatchObject({ grossMtd: o.grandTotal, returnsMtd: n.total, returnsToday: n.total });
    expect(d.trend[13].total).toBe(o.grandTotal - n.total);
    expect(d.typeSplit.reduce((s, t) => s + t.total, 0)).toBe(o.grandTotal - n.total);
    const sales = buildReport(db(), { report: 'SALES', from: today(), to: today() });
    expect(sales.totals).toMatchObject({ total: d.kpis.salesToday });
  });

  it('lists issued notes in the credit notes register, with CSV', () => {
    const o = creditSale([line('MILK-UHT', 10, 259.2)]);
    const n = goods(o, [2]);
    const waiting = goods(creditSale([line('CTL1001', 10, 620)]), [10]);
    const report = buildReport(db(), { report: 'CREDIT_NOTES', from: today(), to: today() });
    expect(report.rows).toHaveLength(1);
    expect(report.rows[0]).toMatchObject({ cnNo: n.cnNo, against: o.invoiceNo, total: n.total, toBills: n.total, goods: 'With the godown' });
    expect(report.summary.find((s) => s.label === 'Waiting for approval')?.value).toBe(waiting.total);
    const csv = reportCsv(report);
    expect(csv).toContain(n.cnNo);
    expect(csv.split('\r\n')[0]).toContain('Credit note');
  });
});

describe('stock documents: automatic adjustments', () => {
  it('a picking shortage makes a numbered adjustment at once, on the order and in the movements', () => {
    const o = orders.createOrder({ ...saleBody('cust-005', [line('MILK-UHT', 10, 259.2)]), deliveryRequired: true, submitToInventory: true }, ANJALI);
    const b = batch(db().orders.find((x) => x.id === o.id)!.items[0].batchId!);
    const before = b.qtyPhysical;
    inventory.verifyOrder(o.id, { verificationResults: [{ orderItemId: o.items[0].id, verifiedQty: 7, isDiscrepancy: true, reason: 'SHORTAGE' }] }, MANOJ);
    const doc = db().stockDocs[0];
    expect(doc).toMatchObject({ docNo: `ADJ-00001/${FY}`, kind: 'ADJUSTMENT', source: 'PICK_SHORTAGE', status: 'POSTED', reason: 'PICK_SHORTAGE', orderId: o.id });
    expect(doc.lines[0]).toMatchObject({ batchId: b.id, qty: -3, physicalBefore: before, physicalAfter: before - 3 });
    expect(batch(b.id).qtyPhysical).toBe(before - 3);
    expect(activityRows(db()).find((r) => r.action === 'STOCK_DOC_POSTED')).toMatchObject({ area: 'STOCK_DOCS', doc: { kind: 'STOCK_DOC', no: doc.docNo }, order: { id: o.id } });
    const m = itemMovements(b.itemId).movements.filter((x) => x.kind === 'SHORTAGE');
    expect(m).toHaveLength(1); // the shortage, not listed twice
    expect(m[0].note).toContain(doc.docNo);
  });

  it('a damaged or wrong-brand pick makes no adjustment', () => {
    const o = orders.createOrder({ ...saleBody('cust-005', [line('MILK-UHT', 10, 259.2)]), deliveryRequired: true, submitToInventory: true }, ANJALI);
    inventory.verifyOrder(o.id, { verificationResults: [{ orderItemId: o.items[0].id, verifiedQty: 7, isDiscrepancy: true, reason: 'DAMAGED' }] }, MANOJ);
    expect(db().stockDocs).toHaveLength(0);
  });

  it('an approved count makes one adjustment for its variances; a rejected one makes none', () => {
    const b = batchOf('FORT-SUN');
    const s = stocktake.createSchedule({ name: 'Oils', godownId: 'gdn-chk', scope: 'ITEMS', itemIds: [b.itemId], frequency: 'WEEKLY', startDate: today(), assignedTo: MANOJ }, ARUN);
    const c = stocktake.startCount(s.id, MANOJ);
    stocktake.submitCount(c.id, { lines: c.lines.map((l) => ({ lineId: l.id, countedQty: batch(l.batchId).qtyPhysical - 3 })) }, MANOJ);
    expect(db().stockDocs).toHaveLength(0);
    stocktake.approveCount(c.id, { note: 'Leaking bottles' }, ARUN);
    expect(db().stockDocs[0]).toMatchObject({ kind: 'ADJUSTMENT', source: 'STOCK_COUNT', status: 'POSTED', reason: 'COUNT_VARIANCE', countId: c.id, note: `${c.countNo}: Leaking bottles` });
    expect(db().stockDocs[0].lines.map((l) => l.qty)).toEqual(c.lines.map(() => -3));
    expect(activityRows(db())[0].action).toBe('STOCK_ADJUSTMENT_APPROVED'); // the approval stays the last word
    // The count's own movement row stays; the document adds no second one.
    expect(itemMovements(b.itemId).movements.filter((m) => m.docNo.startsWith('ADJ-'))).toHaveLength(0);
  });
});

describe('stock documents: raised by the godown, approved by the supervisor', () => {
  const raise = (kind: string, batchId: string, qty: number, reason: string, note?: string) => docs.raiseStockDoc({ kind, reason, note, lines: [{ batchId, qty }] }, MANOJ);

  it('a manual adjustment waits, then moves physical stock; rejection leaves it', () => {
    const b = batchOf('MILK-UHT');
    const before = b.qtyPhysical;
    const d = raise('ADJUSTMENT', b.id, -4, 'SHORT_FOUND');
    expect(d).toMatchObject({ docNo: `ADJ-00001/${FY}`, status: 'AWAITING_APPROVAL', source: 'MANUAL' });
    expect(batch(b.id).qtyPhysical).toBe(before);
    expect(() => docs.approveStockDoc(d.id, {}, MANOJ)).toThrow(/Only the supervisor/);
    const done = docs.approveStockDoc(d.id, { note: 'Recounted' }, ARUN);
    expect(done).toMatchObject({ status: 'POSTED', decidedBy: ARUN });
    expect(done.lines[0]).toMatchObject({ physicalBefore: before, physicalAfter: before - 4, costRate: 214, value: -856 });
    expect(batch(b.id).qtyPhysical).toBe(before - 4);
    expect(itemMovements(b.itemId).movements.find((m) => m.docNo === d.docNo)).toMatchObject({ kind: 'ADJUSTED', qty: -4 });

    const e = raise('ADJUSTMENT', b.id, 5, 'EXCESS_FOUND');
    docs.rejectStockDoc(e.id, { note: 'Wrong rack' }, ARUN);
    expect(batch(b.id).qtyPhysical).toBe(before - 4);
    expect(() => docs.approveStockDoc(e.id, {}, ARUN)).toThrow(/not waiting/);
    expect(() => docs.rejectStockDoc(raise('ADJUSTMENT', b.id, 5, 'EXCESS_FOUND').id, { note: '' }, ARUN)).toThrow();
  });

  it('refuses a manual adjustment that would cut into reserved or quarantined stock', () => {
    const b = batchOf('MILK-UHT');
    inventory.logDamage({ godownId: 'gdn-chk', batchId: b.id, quantity: 70, category: 'LEAKING' }, MANOJ);
    expect(() => raise('ADJUSTMENT', b.id, -11, 'SHORT_FOUND')).toThrow(/only 10 Nos is free/);
    const d = raise('ADJUSTMENT', b.id, -10, 'SHORT_FOUND');
    inventory.logDamage({ godownId: 'gdn-chk', batchId: b.id, quantity: 5, category: 'LEAKING' }, MANOJ);
    expect(() => docs.approveStockDoc(d.id, {}, ARUN)).toThrow(/below the 75 reserved or quarantined/);
  });

  it('a write-off clears quarantine at cost; a release returns it to sale; both only from quarantine', () => {
    const b = batchOf('MILK-UHT');
    const before = b.qtyPhysical;
    expect(() => raise('WRITE_OFF', b.id, 1, 'DAMAGED')).toThrow(/only 0 Nos is in quarantine/);
    inventory.logDamage({ godownId: 'gdn-chk', batchId: b.id, quantity: 10, category: 'LEAKING' }, MANOJ);
    const w = raise('WRITE_OFF', b.id, 6, 'EXPIRED');
    expect(w.docNo).toBe(`WO-00001/${FY}`);
    expect(batch(b.id)).toMatchObject({ qtyPhysical: before, qtyQuarantinedDamaged: 10 });
    expect(() => raise('RELEASE', b.id, 5, 'WRONGLY_QUARANTINED')).toThrow(/only 4 Nos is in quarantine and not already on another document/);
    const r = raise('RELEASE', b.id, 4, 'WRONGLY_QUARANTINED');
    expect(r.docNo).toBe(`REL-00001/${FY}`);
    const done = docs.approveStockDoc(w.id, {}, ARUN);
    expect(done.lines[0]).toMatchObject({ costRate: 214, value: 1284, quarantinedBefore: 10, quarantinedAfter: 4 });
    expect(batch(b.id)).toMatchObject({ qtyPhysical: before - 6, qtyQuarantinedDamaged: 4 });
    docs.approveStockDoc(r.id, {}, ARUN);
    expect(batch(b.id)).toMatchObject({ qtyPhysical: before - 6, qtyQuarantinedDamaged: 0 });
    const m = itemMovements(b.itemId).movements;
    expect(m.find((x) => x.docNo === w.docNo)).toMatchObject({ kind: 'WRITTEN_OFF', qty: -6, quarantined: -6 });
    expect(m.find((x) => x.docNo === r.docNo)).toMatchObject({ kind: 'RELEASED', qty: 0, quarantined: -4 });
    // The damage register shows them, and the total is what entered less what left.
    const rows = damageRegister(db(), today(), today());
    expect(rows.filter((x) => x.source === 'Write-off')).toMatchObject([{ quantity: -6, value: -1284, writtenOff: 1284, reference: w.docNo }]);
    expect(rows.filter((x) => x.source === 'Release')).toMatchObject([{ quantity: -4, value: -856, writtenOff: 0 }]);
    const report = buildReport(db(), { report: 'DAMAGE', from: today(), to: today() });
    expect(report.totals).toMatchObject({ value: 0, writtenOff: 1284 });
    // Valued at the last purchase rate of the book, fixed at posting.
    expect(buildReport(db(), { report: 'STOCK_DOCS', from: today(), to: today(), actorId: ARUN }).summary.find((s) => s.label === 'Written off at cost')?.value).toBe(1284);
  });

  it('asks for a reason and a note on Other, one godown per document, the godown only', () => {
    const b = batchOf('MILK-UHT');
    inventory.logDamage({ godownId: 'gdn-chk', batchId: b.id, quantity: 2, category: 'LEAKING' }, MANOJ);
    expect(() => raise('WRITE_OFF', b.id, 1, 'WRONGLY_QUARANTINED')).toThrow(/reason from the list/);
    expect(() => raise('WRITE_OFF', b.id, 1, 'OTHER')).toThrow(/Add a note/);
    expect(raise('WRITE_OFF', b.id, 1, 'OTHER', 'Fell in the drain').note).toBe('Fell in the drain');
    expect(() => docs.raiseStockDoc({ kind: 'WRITE_OFF', reason: 'DAMAGED', lines: [{ batchId: b.id, qty: 1 }] }, ANJALI)).toThrow(/Only the godown/);
    const other = batchOf('MILK-UHT', 'gdn-wm');
    inventory.logDamage({ godownId: 'gdn-wm', batchId: other.id, quantity: 1, category: 'LEAKING' }, MANOJ);
    expect(() => docs.raiseStockDoc({ kind: 'RELEASE', reason: 'REPACKED', lines: [{ batchId: b.id, qty: 1 }, { batchId: other.id, qty: 1 }] }, MANOJ)).toThrow(/one godown/);
  });

  it('never shows cost to billing or the godown: not in their list, their reports or any audit entry', () => {
    const b = batchOf('MILK-UHT');
    inventory.logDamage({ godownId: 'gdn-chk', batchId: b.id, quantity: 2, category: 'LEAKING' }, MANOJ);
    const w = raise('WRITE_OFF', b.id, 2, 'DAMAGED');
    const adjust = raise('ADJUSTMENT', b.id, -1, 'SHORT_FOUND');
    const forManoj = docs.listStockDocs(MANOJ);
    for (const d of forManoj) {
      expect(d.totalValue).toBeNull();
      expect(d.lines.every((l) => l.costRate == null && l.value == null)).toBe(true);
    }
    expect(docs.listStockDocs(ARUN).find((d) => d.id === w.id)?.totalValue).toBe(428); // what it would post at
    docs.approveStockDoc(w.id, {}, ARUN);
    docs.approveStockDoc(adjust.id, {}, ARUN);
    expect(docs.listStockDocs(ANJALI).flatMap((d) => d.lines).every((l) => l.value == null && l.costRate == null)).toBe(true);
    expect(docs.listStockDocs(MOHAN).find((d) => d.id === w.id)?.lines[0].value).toBe(428);
    setActingRole('BILLING');
    expect(docs.listStockDocs('usr-divya').every((d) => d.totalValue === null)).toBe(true); // Divya acting as billing
    setActingRole(null);
    const docAudit = db().audit.filter((e) => e.action.startsWith('STOCK_DOC'));
    expect(docAudit.length).toBeGreaterThan(0);
    for (const e of docAudit) expect(e.detail).not.toMatch(/₹|cost/i);
    const billingReports = reportsFor(rolePermissions('BILLING')).map((r) => r.id);
    expect(billingReports).not.toContain('STOCK_DOCS');
    expect(billingReports).not.toContain('DAMAGE');
    expect(billingReports).toEqual(expect.arrayContaining(['CREDIT_NOTES', 'OFFICE_CASH', 'PETTY_CASH']));
    expect(() => buildReport(db(), { report: 'STOCK_DOCS', from: today(), to: today(), actorId: ANJALI })).toThrow(/see cost/);
    expect(JSON.stringify(cn.creditNotes())).not.toMatch(/lastPurchaseRate|costRate/);
  });

  it('shows every manual document on the MD dashboard, whatever became of it', () => {
    const b = batchOf('MILK-UHT');
    inventory.logDamage({ godownId: 'gdn-chk', batchId: b.id, quantity: 3, category: 'LEAKING' }, MANOJ);
    const w = raise('WRITE_OFF', b.id, 2, 'DAMAGED');
    docs.approveStockDoc(w.id, {}, ARUN);
    const rel = raise('RELEASE', b.id, 1, 'REPACKED');
    docs.rejectStockDoc(rel.id, { note: 'Still leaking' }, ARUN);
    const waiting = raise('ADJUSTMENT', b.id, -1, 'SHORT_FOUND');
    const d = buildDashboard(db(), 'TODAY').stockDocs;
    expect(d.manual.map((x) => [x.docNo, x.status, x.value]).sort()).toEqual([[waiting.docNo, 'AWAITING_APPROVAL', null], [rel.docNo, 'REJECTED', null], [w.docNo, 'POSTED', 428]].sort());
    expect(d).toMatchObject({ waiting: 1, writeOffs: { count: 1, value: 428 } });
  });
});

describe('office cash', () => {
  it('starts each demo book from the invented balance, CTL with a stable figure after the history', () => {
    expect(office.officeCashBalance(db())).toBe(DEMO_OFFICE_CASH);
    expect(office.officeCashBalance(buildSeed(undefined, 'FS'))).toBe(DEMO_OFFICE_CASH);
    const demo = buildDemoSeed();
    expect(office.officeCashBalance(demo)).toBe(DEMO_OFFICE_CASH);
    expect(demo.mdCashVouchers.length).toBeGreaterThan(5);
    expect(demo.pettyVouchers.length).toBeGreaterThan(5);
    expect(demo.pettyVouchers.every((v) => v.status === 'PAID' && demo.expenseHeads.some((h) => h.id === v.headId))).toBe(true);
    // Never below zero at any point in the book, and it reconciles with the closings and vouchers.
    expect(office.officeCashRows(demo).every((r) => r.balance >= 0)).toBe(true);
    const sum = (xs: { amount: number }[]) => xs.reduce((s, x) => s + x.amount, 0);
    const counted = demo.counterClosings.reduce((s, c) => s + c.cashToOffice, 0);
    expect(Math.round((DEMO_OFFICE_CASH + counted - sum(demo.mdCashVouchers) - sum(demo.pettyVouchers)) * 100) / 100).toBe(DEMO_OFFICE_CASH);
    expect(demo.counterClosings.every((c) => c.expenses.length === 0)).toBe(true);
  });

  it('counter closing moves the counted cash in, float outside, E supplier cash still off the expected figure', () => {
    orders.createCounterSale(saleBody('cust-006', [line('MILK-UHT', 2, 259.2)]), { components: [{ mode: 'CASH', amount: 544 }] }, ANJALI);
    const bill = db().purchaseBills.find((b) => b.pending > 0)!;
    const pay = recordSupplierPayment({ supplierId: bill.supplierId, mode: 'CASH', amount: 44, allocation: 'OLDEST_FIRST', billIds: [] }, 'usr-divya');
    openToday();
    office.raisePetty({ headId: 'head-05', paidTo: 'Tea stall', amount: 120 }, ANJALI);
    const day = counterDay();
    expect(day).toMatchObject({ cashSales: 544, supplierCash: 44, officeCash: DEMO_OFFICE_CASH - 120 });
    expect(day.pettyToday).toMatchObject([{ amount: 120 }]);
    expect(expectedCash(day, day.supplierCash)).toBe(500); // petty cash is not in it
    const c = closeCounter({ floatDenominations: FLOAT, denominations: { 500: 1 } }, ANJALI);
    expect(c).toMatchObject({ expectedCash: 500, countedCash: 500, variance: 0, cashToOffice: 500, expenses: [{ paymentId: pay.id, amount: 44 }] });
    expect(office.officeCashBalance(db())).toBe(DEMO_OFFICE_CASH - 120 + 500);
    const rows = office.officeCashRows(db());
    expect(rows[rows.length - 1]).toMatchObject({ kind: 'COUNTER_CLOSING', ref: today(), cashIn: 500, closingId: c.id });
    expect(db().audit.find((e) => e.action === 'COUNTER_CLOSED')?.detail).toContain('moved to office cash');
  });

  it('cash to the MD: a numbered Payment, any amount the office holds, any number of times, never below zero', () => {
    const v = office.cashToMd({ amount: 4000 }, ANJALI);
    expect(v).toMatchObject({ voucherNo: `CMD-00001/${FY}`, debitLedger: 'CASH TAKEN BY MD', creditLedger: 'CASH IN HAND - OFFICE' });
    expect(office.cashToMd({ amount: 1000, note: 'Rent' }, ARUN).voucherNo).toBe(`CMD-00002/${FY}`);
    expect(office.officeCashBalance(db())).toBe(5000);
    expect(() => office.cashToMd({ amount: 5001 }, ANJALI)).toThrow(/Office cash holds ₹5,000.00/);
    expect(() => office.cashToMd({ amount: 1 }, MANOJ)).toThrow(/Only billing or the supervisor/);
    expect(() => office.cashToMd({ amount: 1 }, MOHAN)).toThrow(/Only billing or the supervisor/); // the MD stays view-only
    expect(activityRows(db()).find((r) => r.action === 'CASH_TO_MD')).toMatchObject({ area: 'OFFICE_CASH', doc: { kind: 'VOUCHER' } });
  });

  it('Contra: cash to a bank, from a bank, and bank to bank (which moves no office cash)', () => {
    const [a, b] = db().bankAccounts;
    const dep = office.recordContra({ type: 'DEPOSIT', amount: 3000, toBankId: a.id, reference: 'Slip 44' }, ANJALI);
    expect(dep).toMatchObject({ voucherNo: `CTR-00001/${FY}`, type: 'DEPOSIT', fromBankId: null, toBankId: a.id });
    expect(office.officeCashBalance(db())).toBe(7000);
    office.recordContra({ type: 'WITHDRAWAL', amount: 500, fromBankId: b.id }, ARUN);
    expect(office.officeCashBalance(db())).toBe(7500);
    office.recordContra({ type: 'BANK_TO_BANK', amount: 99999, fromBankId: a.id, toBankId: b.id }, ANJALI);
    expect(office.officeCashBalance(db())).toBe(7500);
    expect(office.officeCashRows(db()).filter((r) => r.kind === 'BANK_DEPOSIT' || r.kind === 'BANK_WITHDRAWAL')).toHaveLength(2);
    expect(() => office.recordContra({ type: 'DEPOSIT', amount: 9000, toBankId: a.id }, ANJALI)).toThrow(/Office cash holds/);
    expect(() => office.recordContra({ type: 'DEPOSIT', amount: 1 }, ANJALI)).toThrow(/Choose the bank/);
    expect(() => office.recordContra({ type: 'BANK_TO_BANK', amount: 1, fromBankId: a.id, toBankId: a.id }, ANJALI)).toThrow(/two different banks/);
  });

  it('petty cash: billing pays up to the limit, above it the supervisor approves or rejects', () => {
    const head = db().expenseHeads[0].id;
    const small = office.raisePetty({ headId: head, paidTo: 'Loading crew', amount: 2000 }, ANJALI);
    expect(small).toMatchObject({ voucherNo: `PCV-00001/${FY}`, status: 'PAID' });
    expect(office.officeCashBalance(db())).toBe(8000);
    const big = office.raisePetty({ headId: head, paidTo: 'Loading crew', amount: 2000.5 }, ANJALI);
    expect(big.status).toBe('AWAITING_APPROVAL');
    expect(office.officeCashBalance(db())).toBe(8000);
    expect(() => office.approvePetty(big.id, {}, ANJALI)).toThrow(/Only the supervisor/);
    expect(office.approvePetty(big.id, { note: 'Festival' }, ARUN)).toMatchObject({ status: 'PAID', decidedBy: ARUN, decisionNote: 'Festival' });
    expect(office.officeCashBalance(db())).toBe(5999.5);
    const rejected = office.raisePetty({ headId: head, paidTo: 'Anyone', amount: 3000 }, ANJALI);
    office.rejectPetty(rejected.id, { note: 'Pay by bank' }, ARUN);
    expect(office.officeCashBalance(db())).toBe(5999.5);
    expect(() => office.raisePetty({ headId: head, paidTo: 'Anyone', amount: 9000 }, ANJALI)).toThrow(/Office cash holds/);
    expect(() => office.raisePetty({ headId: head, paidTo: ' ', amount: 10 }, ANJALI)).toThrow();
    expect(() => office.raisePetty({ headId: head, paidTo: 'x', amount: 10 }, ARUN)).toThrow(/Only billing/);
    // A voucher waiting can lose out to other payments: the approval checks the balance again.
    const later = office.raisePetty({ headId: head, paidTo: 'Painter', amount: 5000 }, ANJALI);
    office.cashToMd({ amount: 2000 }, ANJALI);
    expect(() => office.approvePetty(later.id, {}, ARUN)).toThrow(/Office cash holds/);
    const report = buildReport(db(), { report: 'PETTY_CASH', from: today(), to: today() });
    expect(report.rows).toMatchObject([{ head: db().expenseHeads[0].name, vouchers: 2, paid: 4000.5, waiting: 5000, rejected: 3000 }]);
  });

  it('banks and expense heads are per company and the supervisor keeps them', () => {
    expect(db().bankAccounts.map((b) => b.name)).toEqual(['Anantha Demo Bank', 'Malabar Demo Bank', 'Kerala Demo Co-op Bank']);
    expect(buildSeed(undefined, 'FS').bankAccounts.map((b) => b.name)).toEqual(['Pettah Demo Bank', 'Kovalam Demo Co-op Bank']);
    expect(() => office.saveBank({ name: 'New' }, ANJALI)).toThrow(/Only the supervisor/);
    const bank = office.saveBank({ name: 'New Demo Bank' }, ARUN);
    expect(() => office.saveBank({ name: 'new demo bank' }, ARUN)).toThrow(/already on the list/);
    office.saveBank({ id: bank.id, name: 'New Demo Bank', active: false }, ARUN);
    expect(() => office.recordContra({ type: 'DEPOSIT', amount: 1, toBankId: bank.id }, ANJALI)).toThrow(/no longer in use/);
    const head = office.saveExpenseHead({ name: 'Generator diesel' }, ARUN);
    expect(office.raisePetty({ headId: head.id, paidTo: 'Pump', amount: 100 }, ANJALI).status).toBe('PAID');
    office.saveExpenseHead({ id: head.id, name: 'Generator diesel', active: false }, ARUN);
    expect(() => office.raisePetty({ headId: head.id, paidTo: 'Pump', amount: 100 }, ANJALI)).toThrow(/no longer in use/);
    expect(activityRows(db()).filter((r) => r.action === 'BANK_LIST_CHANGED' || r.action === 'EXPENSE_HEAD_CHANGED').every((r) => r.area === 'SETTINGS')).toBe(true);
  });

  it('the opening import brings the cash balance in; a re-import replaces it', () => {
    resetDb(buildRealBook(syntheticDataset()));
    expect(office.officeCashBalance(db())).toBe(0);
    expect(() => office.cashToMd({ amount: 1 }, ANJALI)).toThrow(/Office cash holds ₹0.00/);
    opening.postOpening('CASH_BANK', 'account,kind,amount\nCASH IN HAND - OFFICE,CASH,15000\nBank OD,BANK,-2500', {}, ARUN);
    expect(office.officeCashBalance(db())).toBe(15000);
    expect(office.officeCashRows(db())).toMatchObject([{ kind: 'OPENING', cashIn: 15000 }]);
    office.cashToMd({ amount: 10000 }, ANJALI);
    expect(() => opening.postOpening('CASH_BANK', 'account,kind,amount\nCASH IN HAND - OFFICE,CASH,9000', { replace: true }, ARUN)).toThrow(/already paid out/);
    opening.postOpening('CASH_BANK', 'account,kind,amount\nCASH IN HAND - OFFICE,CASH,12000', { replace: true }, ARUN);
    expect(office.officeCashBalance(db())).toBe(2000);
  });

  it('the cash book report carries the running balance, in and out, and CSV', () => {
    office.cashToMd({ amount: 1000 }, ANJALI);
    office.raisePetty({ headId: 'head-01', paidTo: 'Crew', amount: 500 }, ANJALI);
    const report = buildReport(db(), { report: 'OFFICE_CASH', from: today(), to: today() });
    expect(report.rows).toMatchObject([
      { kind: 'Brought forward', balance: 10000 },
      { kind: 'Cash to MD', cashOut: 1000, balance: 9000 },
      { kind: 'Petty cash', cashOut: 500, balance: 8500 },
    ]);
    expect(report.totals).toMatchObject({ cashIn: 0, cashOut: 1500 });
    expect(report.summary.find((s) => s.label === 'Closing balance')?.value).toBe(8500);
    expect(reportCsv(report)).toContain('Brought forward');
    const earlier = buildReport(db(), { report: 'OFFICE_CASH', from: '2000-01-01', to: today() });
    expect(earlier.rows[0]).toMatchObject({ balance: 0 });
    expect(earlier.rows[1]).toMatchObject({ kind: 'Opening balance', cashIn: 10000, balance: 10000 });
  });

  it('the MD dashboard shows the cash position: office, drawer, drivers, collectors, and the period movements', () => {
    orders.createCounterSale(saleBody('cust-006', [line('MILK-UHT', 2, 259.2)]), { components: [{ mode: 'CASH', amount: 544 }] }, ANJALI);
    office.cashToMd({ amount: 1000 }, ANJALI);
    office.recordContra({ type: 'DEPOSIT', amount: 2000, toBankId: db().bankAccounts[0].id }, ANJALI);
    office.raisePetty({ headId: 'head-01', paidTo: 'Crew', amount: 500 }, ANJALI);
    office.raisePetty({ headId: 'head-01', paidTo: 'Crew', amount: 2500 }, ANJALI);
    let c = buildDashboard(db(), 'TODAY').cash;
    expect(c).toMatchObject({ officeBalance: 6500, inDrawer: 544, toMd: 1000, toMdVouchers: 1, deposited: 2000, petty: 500, pettyWaiting: 1, fromClosings: 0 });
    openToday();
    closeCounter({ floatDenominations: FLOAT, denominations: { 500: 1, 20: 2, 2: 2 } }, ANJALI);
    c = buildDashboard(db(), 'TODAY').cash;
    expect(c).toMatchObject({ officeBalance: 7044, inDrawer: 0, fromClosings: 544 });
  });
});

describe('the audit trail and the demo', () => {
  it('names every new action, so the activity log never shows a raw code', () => {
    const o = creditSale([line('MILK-UHT', 2, 259.2)]);
    goods(o, [1]);
    office.cashToMd({ amount: 1 }, ANJALI);
    const seen = new Set(buildDemoSeed().audit.map((e) => e.action));
    for (const a of [...seen, ...db().audit.map((e) => e.action)]) expect(ACTIONS[a], a).toBeTruthy();
  });

  it('keeps the demo history out of the scenario numbers: credit notes start clean, the document series untouched', () => {
    const base = buildSeed();
    const demo = buildDemoSeed();
    expect(demo.creditNotes).toEqual([]);
    expect(demo.returnInspections).toEqual([]);
    expect(demo.series.CN).toBe(1);
    for (const k of ['ADJ', 'WO', 'REL', 'CMD', 'CTR', 'PCV'] as const) expect(demo.series[k]).toBe(base.series[k]);
    expect(demo.stockDocs.every((d) => d.source === 'PICK_SHORTAGE' && d.status === 'POSTED' && d.docNo.startsWith('ADJ-H'))).toBe(true);
    expect(demo.stockDocs.length).toBe(demo.discrepancies.filter((d) => d.reason === 'SHORTAGE' && d.batchId && d.requestedQty > d.verifiedQty).length);
  });
});

function syntheticDataset(): RealDataset {
  const party = { tallyName: 'SYNTH PARTY', name: 'SYNTH PARTY', group: 'Sundry Debtors', gstin: '', stateCode: '32', address: 'Somewhere', area: 'Somewhere', pincode: '695001', phone: '', email: '', creditDays: 7, creditLimit: 0 };
  return {
    marker: ['CHOICE-REAL-DATA', 'LOCAL-ONLY'].join('/'),
    version: DATASET_VERSION,
    builtAt: '2026-11-05T00:00:00+00:00',
    company: { code: 'CTL', tallyName: 'SYNTH CO', name: 'SYNTH CO', gstin: '32AAAAA0000A1Z5', pan: 'AAAAA0000A', stateCode: '32', address: '', city: '', pincode: '', phone: '', email: '', bankName: '', bankBranch: '', bankAccount: '', bankIfsc: '' },
    sister: { code: 'FS', ledger: null },
    godowns: [{ code: 'MAIN', name: 'Main', tallyName: 'Main Location', tallyPosting: 'MAIN_LOCATION' }],
    series: { INST: { voucherType: 'a', last: 10, lastNo: null, lastDate: null }, RET: { voucherType: 'b', last: 10, lastNo: null, lastDate: null }, LULU: { voucherType: 'c', last: 10, lastNo: null, lastDate: null }, CN: { voucherType: 'Credit Note', last: 280, lastNo: null, lastDate: null } },
    units: [{ name: 'Nos', decimals: 0 }],
    items: [],
    customers: [{ ...party, customerType: 'HORECA', priceLevel: 'Cash & Carry', seenInSamples: true, channel: 'INSTITUTIONAL', channelSource: 'DEFAULT', ownerGroup: null }],
    suppliers: [],
    owners: [],
    banks: [{ tallyName: 'SYNTH BANK 00000' }],
    expenseHeads: [{ tallyName: 'SYNTH HEAD A', group: 'OFFICE AND GENERAL', sampledCount: 9 }, { tallyName: 'SYNTH HEAD B', group: 'RENT', sampledCount: 0 }],
    samples: { days: 17, from: '20260401', to: '20261002', salesVouchers: 10, estimateDays: 10 },
  };
}

describe('real data (synthetic v4 dataset)', () => {
  it('takes banks and expense heads from the dataset, office cash from zero and the credit-note series from Tally', () => {
    const book = buildRealBook(syntheticDataset());
    expect(book.bankAccounts).toMatchObject([{ name: 'SYNTH BANK 00000', tallyName: 'SYNTH BANK 00000', active: true }]);
    expect(book.expenseHeads.map((h) => [h.name, h.group, h.sampledCount])).toEqual([['SYNTH HEAD A', 'OFFICE AND GENERAL', 9], ['SYNTH HEAD B', 'RENT', 0]]);
    expect(book.officeCash).toEqual([]);
    expect(book.series.CN).toBe(281);
    expect(book.settings).toMatchObject({ creditNoteLimit: 5000, pettyCashLimit: 2000, officeCashLedger: 'CASH IN HAND - OFFICE', mdCashLedger: 'CASH TAKEN BY MD' });
    resetDb(book);
    expect(office.listCashLists().heads[0].name).toBe('SYNTH HEAD A'); // most used first
    expect(numbering().find((r) => r.key === 'CN')?.preview).toBe(`CTL/CN-281/${FY}`);
  });
});

describe('Scenario 22 (testing-and-demo-script.md §15h) on the demo seed', () => {
  it('replays credit notes, returns, stock documents and office cash with the numbers it quotes', () => {
    resetDb(buildDemoSeed());
    const bal = () => office.officeCashBalance(db());
    const milk = () => batchOf('MILK-UHT');
    const head = (name: string) => db().expenseHeads.find((h) => h.name === name)!.id;
    expect(bal()).toBe(10000);

    // Step 1: petty cash, the limit and the supervisor.
    expect(office.raisePetty({ headId: head('Tea and snacks'), paidTo: 'Tea stall', amount: 350 }, ANJALI)).toMatchObject({ voucherNo: `PCV-00001/${FY}`, status: 'PAID' });
    expect(bal()).toBe(9650);
    const big = office.raisePetty({ headId: head('Loading and unloading'), paidTo: 'Loading crew', amount: 2500 }, ANJALI);
    expect(big).toMatchObject({ voucherNo: `PCV-00002/${FY}`, status: 'AWAITING_APPROVAL' });
    expect(bal()).toBe(9650);
    office.approvePetty(big.id, { note: 'Festival load' }, ARUN);
    expect(bal()).toBe(7150);

    // Step 2: cash to the MD and Contra.
    expect(office.cashToMd({ amount: 5000 }, ANJALI).voucherNo).toBe(`CMD-00001/${FY}`);
    expect(bal()).toBe(2150);
    expect(() => office.cashToMd({ amount: 3000 }, ANJALI)).toThrow(/Office cash holds ₹2,150.00/);
    const [anantha, malabar] = db().bankAccounts;
    expect(office.recordContra({ type: 'WITHDRAWAL', amount: 8000, fromBankId: anantha.id }, ANJALI).voucherNo).toBe(`CTR-00001/${FY}`);
    expect(bal()).toBe(10150);
    office.recordContra({ type: 'DEPOSIT', amount: 3000, toBankId: malabar.id }, ANJALI);
    expect(bal()).toBe(7150);
    office.recordContra({ type: 'BANK_TO_BANK', amount: 1000, fromBankId: anantha.id, toBankId: malabar.id }, ANJALI);
    expect(bal()).toBe(7150);

    // Step 3: goods returned against an invoice; the godown signs off.
    expect(milk().qtyPhysical).toBe(80);
    const before = customer('cust-005').currentOutstanding;
    const o = creditSale([line('MILK-UHT', 10, 259.2)]);
    expect(o).toMatchObject({ invoiceNo: `CW-05696/${FY}`, grandTotal: 2722 });
    expect(milk().qtyPhysical).toBe(70);
    const n1 = goods(o, [2]);
    expect(n1).toMatchObject({ cnNo: `CTL/CN-1/${FY}`, subtotal: 518.4, total: 544, status: 'ISSUED' });
    expect(customer('cust-005').currentOutstanding).toBe(before + 2722 - 544);
    expect(milk().qtyPhysical).toBe(70); // not yet
    const r = db().returnInspections[0];
    cn.inspectReturn(r.id, { lines: [wholeLine(r.lines[0].id, 1, 1, 0, milk().id)] }, MANOJ);
    expect(milk()).toMatchObject({ qtyPhysical: 72, qtyQuarantinedDamaged: 1 });

    // Step 4: above the limit, rejected; on account, set off; a price correction.
    const onAccount = (value: number) => cn.raiseCreditNote({ kind: 'ON_ACCOUNT', customerId: 'cust-005', reason: 'SCHEME', lines: [{ itemId: itemBy('MILK-UHT').id, value }] }, ANJALI);
    const held = onAccount(6000);
    expect(held).toMatchObject({ status: 'AWAITING_APPROVAL', cnNo: null, total: 6300 });
    cn.rejectCreditNote(held.id, { note: 'Scheme not agreed' }, ARUN);
    const n2 = onAccount(1000);
    expect(n2).toMatchObject({ cnNo: `CTL/CN-2/${FY}`, total: 1050, onAccount: 1050 });
    expect(cn.setOffCredit(n2.id, {}, ANJALI)).toMatchObject({ onAccount: 0 });
    const n3 = cn.raiseCreditNote({ kind: 'PRICE_CORRECTION', orderId: o.id, reason: 'RATE_CORRECTION', lines: [{ orderItemId: o.items[0].id, value: 100 }] }, ANJALI);
    expect(n3).toMatchObject({ cnNo: `CTL/CN-3/${FY}`, total: 105 });
    expect(customer('cust-005').currentOutstanding).toBe(before + 2722 - 544 - 1050 - 105);

    // Step 5: a cash refund on a cash sale.
    const cashInvoice = cashSale([line('MILK-UHT', 2, 259.2)]);
    expect(cashInvoice).toMatchObject({ invoiceNo: `CR-03009/${FY}`, grandTotal: 544 });
    const refund = goods(cashInvoice, [1], { refundCash: true });
    expect(refund).toMatchObject({ status: 'AWAITING_APPROVAL', cnNo: null, total: 272 });
    expect(cn.approveCreditNote(refund.id, {}, ARUN)).toMatchObject({ cnNo: `CTL/CN-4/${FY}`, cashRefunded: 272 });
    expect(bal()).toBe(6878);
    const r2 = db().returnInspections[1];
    cn.inspectReturn(r2.id, { lines: [wholeLine(r2.lines[0].id, 1, 0, 0, milk().id)] }, MANOJ);
    expect(milk()).toMatchObject({ qtyPhysical: 71, qtyQuarantinedDamaged: 1 });

    // Step 6: write-off, release, a manual adjustment.
    const wo = docs.raiseStockDoc({ kind: 'WRITE_OFF', reason: 'DAMAGED', lines: [{ batchId: milk().id, qty: 1 }] }, MANOJ);
    expect(wo.docNo).toBe(`WO-00001/${FY}`);
    expect(docs.approveStockDoc(wo.id, {}, ARUN).lines[0]).toMatchObject({ costRate: 214, value: 214 });
    expect(milk()).toMatchObject({ qtyPhysical: 70, qtyQuarantinedDamaged: 0 });
    inventory.logDamage({ godownId: 'gdn-chk', batchId: milk().id, quantity: 3, category: 'CARTON_CRUSHED', remarks: 'Fell off the rack' }, MANOJ);
    const rel = docs.raiseStockDoc({ kind: 'RELEASE', reason: 'WRONGLY_QUARANTINED', lines: [{ batchId: milk().id, qty: 2 }] }, MANOJ);
    expect(rel.docNo).toBe(`REL-00001/${FY}`);
    docs.approveStockDoc(rel.id, {}, ARUN);
    expect(milk()).toMatchObject({ qtyPhysical: 70, qtyQuarantinedDamaged: 1 });
    const adj = docs.raiseStockDoc({ kind: 'ADJUSTMENT', reason: 'SHORT_FOUND', lines: [{ batchId: milk().id, qty: -2 }] }, MANOJ);
    expect(adj.docNo).toBe(`ADJ-00001/${FY}`);
    docs.approveStockDoc(adj.id, { note: 'Recounted' }, ARUN);
    expect(milk().qtyPhysical).toBe(68);

    // Step 7: the closing moves the counted cash to office cash.
    openToday();
    expect(counterDay()).toMatchObject({ cashSales: 544, supplierCash: 0, officeCash: 6878 });
    const closing = closeCounter({ floatDenominations: FLOAT, denominations: { 500: 1, 20: 2, 2: 2 } }, ANJALI);
    expect(closing).toMatchObject({ expectedCash: 544, countedCash: 544, variance: 0, cashToOffice: 544 });
    expect(bal()).toBe(7422);

    // Step 8: the MD dashboard and the reports.
    const d = buildDashboard(db(), 'TODAY');
    expect(d.returns).toMatchObject({ gross: 3266, returns: 1971, net: 1295, notes: 4, withGodown: 0 });
    expect(d.returns.byKind.map((x) => [x.kind, x.count, x.value])).toEqual([['GOODS_RETURN', 2, 816], ['PRICE_CORRECTION', 1, 105], ['ON_ACCOUNT', 1, 1050]]);
    expect(d.kpis.salesToday).toBe(1295);
    expect(d.stockDocs).toMatchObject({ writeOffs: { count: 1, value: 214 }, releases: { count: 1, value: 428 }, adjustments: { count: 1, auto: 0, value: -428 }, waiting: 0 });
    expect(d.stockDocs.manual).toHaveLength(3);
    expect(d.cash).toMatchObject({ officeBalance: 7422, inDrawer: 0, fromClosings: 544, toMd: 5000, toMdVouchers: 1, deposited: 3000, withdrawn: 8000, petty: 2850, refunds: 272 });
    const on = today();
    expect(buildReport(db(), { report: 'SALES', from: on, to: on }).totals).toMatchObject({ total: 1295 });
    expect(buildReport(db(), { report: 'CREDIT_NOTES', from: on, to: on }).totals).toMatchObject({ total: 1971, toBills: 1699, onAccount: 0, cashRefunded: 272 });
    expect(buildReport(db(), { report: 'OFFICE_CASH', from: on, to: on }).totals).toMatchObject({ cashIn: 8544, cashOut: 11122 });
    expect(buildReport(db(), { report: 'PETTY_CASH', from: on, to: on }).rows).toMatchObject([{ head: 'Loading and unloading', paid: 2500 }, { head: 'Tea and snacks', paid: 350 }]);
    expect(buildReport(db(), { report: 'STOCK_DOCS', from: on, to: on, actorId: MOHAN }).rows).toHaveLength(3);
    expect(activityLog({ from: on, to: on }).byArea).toMatchObject({ CREDIT_NOTES: 11, STOCK_DOCS: 6, OFFICE_CASH: 7 });
    expect(numbering().find((x) => x.key === 'CN')).toMatchObject({ next: 5, lastUsed: `CTL/CN-4/${FY}` });
  });
});
