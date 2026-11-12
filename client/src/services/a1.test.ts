// A1: two companies (separate books), per-company and per-financial-year numbering, godowns per company,
// sister-company goods (Incoming), opening balances, the real-data book builder (on a synthetic dataset —
// never real data in tests), the v11 migration, and the guards that keep real data out of git and dist.
import { execSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildDemoSeed } from '../data/demoHistory';
import { buildRealBook, NO_EXPIRY, type RealDataset } from '../data/realBook';
import { realDataFiles as stubFiles } from '../data/realDataFiles.stub';
import { buildSeed } from '../data/seed';
import { BOM } from '../lib/csv';
import { createOutbox } from '../lib/outbox';
import type { Database } from '../types';
import { activeBook, getDb, incomingFor, migrateV11, pendingGodownMoves, resetDb } from './db';
import { previewPriceCsv, priceSampleCsv } from './pricing';
import * as godowns from './godowns';
import * as intercompany from './intercompany';
import { fiscalYear, formatNo, istDate, mintNo, rollFinancialYear } from './numbering';
import * as opening from './opening';
import * as orders from './orders';
import * as purchase from './purchase';
import { setActingRole } from './roles';
import { numbering, updateNumbering } from './settings';
import { createTransfer } from './transfers';

const ANJALI = 'usr-anjali';
const DIVYA = 'usr-divya';
const ARUN = 'usr-arun';
const MANOJ = 'usr-manoj';

/** A counter sale of `qty` sauces (₹28.80 + 12% GST) to a customer, paid in cash. */
function counterSale(customerId: string, godownId: string, qty = 1) {
  const total = Math.round(qty * 28.8 * 1.12);
  return orders.createCounterSale(
    { customerId, priceLevel: 'Cash & Carry', deliveryRequired: false, paymentMode: 'CASH', submitToInventory: false, items: [{ itemId: 'item-fruit-88', godownId, quantity: qty, unitPrice: 28.8 }] },
    { components: [{ mode: 'CASH', amount: total }] },
    ANJALI,
  );
}

beforeEach(() => resetDb(buildSeed()));
afterEach(() => setActingRole(null));

describe('two companies, two books', () => {
  it('cuts a CTL book (Main + World Market) and an FS book (Main) with their own masters and the same users', () => {
    const ctl = buildSeed(undefined, 'CTL');
    const fs = buildSeed(undefined, 'FS');
    expect(ctl.meta).toMatchObject({ company: 'CTL', mode: 'demo', schema: 16 });
    expect(fs.meta).toMatchObject({ company: 'FS', mode: 'demo', schema: 16 });
    expect(ctl.companies.map((c) => c.code)).toEqual(['CTL']);
    expect(fs.companies.map((c) => [c.code, c.tallyName])).toEqual([['FS', 'FOOD SOLUTIONS']]);
    expect(ctl.godowns.map((g) => [g.id, g.name, g.tallyPosting])).toEqual([['gdn-chk', 'Main (Chackai)', 'MAIN_LOCATION'], ['gdn-wm', 'World Market', 'WM_ITEMS']]);
    expect(fs.godowns.map((g) => [g.id, g.name])).toEqual([['gdn-ptt', 'Main (Pettah)']]);
    // World Market holds what sat in the second godown; FS Main holds its own copy of the Pettah stock.
    expect(ctl.batches.filter((b) => b.godownId === 'gdn-wm').map((b) => b.batchNumber)).toContain('B-2610-WM');
    expect(fs.batches.every((b) => b.godownId === 'gdn-ptt')).toBe(true);
    expect(fs.customers.some((c) => ctl.customers.some((x) => x.id === c.id && !c.sisterCompany))).toBe(false);
    expect(fs.users).toEqual(ctl.users);
    expect(ctl.settings.invoicingCompanyCode).toBe('CTL');
    expect(fs.settings.invoicingCompanyCode).toBe('FS');
  });

  it('gives each company the other as a customer and a supplier ledger', () => {
    const ctl = buildSeed(undefined, 'CTL');
    const fs = buildSeed(undefined, 'FS');
    expect(ctl.customers.filter((c) => c.sisterCompany).map((c) => [c.code, c.sisterCompany])).toEqual([['SIS-FS', 'FS']]);
    expect(ctl.suppliers.filter((s) => s.sisterCompany).map((s) => s.code)).toEqual(['SIS-FS']);
    expect(fs.customers.filter((c) => c.sisterCompany).map((c) => [c.code, c.sisterCompany])).toEqual([['SIS-CTL', 'CTL']]);
    expect(fs.suppliers.filter((s) => s.sisterCompany).map((s) => s.code)).toEqual(['SIS-CTL']);
  });

  it('keeps the 30-day history in the CTL book only', () => {
    expect(buildDemoSeed(undefined, 'CTL').orders.length).toBeGreaterThan(100);
    expect(buildDemoSeed(undefined, 'FS').orders).toHaveLength(0);
  });

  it('switches the open book with resetDb and stamps every document and audit row with its company', () => {
    resetDb(buildSeed(undefined, 'FS'));
    expect(activeBook()).toEqual({ company: 'FS', mode: 'demo' });
    const sale = counterSale('cust-104', 'gdn-ptt');
    const db = getDb();
    expect(db.orders.find((o) => o.id === sale.id)?.companyCode).toBe('FS');
    expect(db.receipts.every((r) => r.companyCode === 'FS')).toBe(true);
    expect(db.audit.length).toBeGreaterThan(0);
    expect(db.audit.every((e) => e.companyCode === 'FS')).toBe(true);
    expect(db.bills.every((b) => b.companyCode === 'FS')).toBe(true);
  });
});

describe('per-company, per-financial-year numbering', () => {
  it('uses CTL CW / CR and FS FW / FR prefixes with their own counters', () => {
    expect(counterSale('cust-006', 'gdn-chk').invoiceNo).toBe(`CR-03009/${fiscalYear()}`);
    resetDb(buildSeed(undefined, 'FS'));
    expect(counterSale('cust-104', 'gdn-ptt').invoiceNo).toBe(`FR-00801/${fiscalYear()}`);
    expect(counterSale('cust-105', 'gdn-ptt').invoiceNo).toBe(`FW-01201/${fiscalYear()}`);
    expect(numbering().map((r) => r.prefix)).toEqual(['FW', 'FR', 'FLU', 'FS/CN', 'RCT', 'DC', 'PO', 'GRN', 'PB', 'PAY']);
  });

  it('defines the Lulu and credit-note series (credit notes not zero-filled; A4: they can be raised like the others)', () => {
    const ctl = buildSeed(undefined, 'CTL');
    expect(formatNo(ctl.series, 'LULU', 577, '26-27')).toBe('CLU-00577/26-27');
    expect(formatNo(ctl.series, 'CN', 281, '26-27')).toBe('CTL/CN-281/26-27');
    expect(formatNo(buildSeed(undefined, 'FS').series, 'CN', 49, '26-27')).toBe('FS/CN-49/26-27');
    expect(numbering().find((r) => r.key === 'CN')).toMatchObject({ prefix: 'CTL/CN', highestUsed: 0 });
    expect(updateNumbering({ CN: 5 }, ARUN).CN).toBe(5); // A4
    expect(updateNumbering({ LULU: 577 }, ARUN).LULU).toBe(577);
  });

  it('takes the financial year from the Indian business date and restarts the counters in a new year', () => {
    expect(fiscalYear(new Date('2027-03-31T18:00:00Z'))).toBe('26-27'); // 23:30 IST, 31 March
    expect(fiscalYear(new Date('2027-03-31T19:00:00Z'))).toBe('27-28'); // 00:30 IST, 1 April
    expect(istDate(new Date('2026-11-02T19:00:00Z'))).toBe('2026-11-03');
    const db = structuredClone(buildSeed(new Date('2026-11-03T06:00:00Z'))) as Database;
    expect(mintNo(db, 'INST', new Date('2026-11-03T06:00:00Z'))).toBe('CW-05696/26-27');
    expect(mintNo(db, 'INST', new Date('2027-03-31T19:00:00Z'))).toBe('CW-00001/27-28');
    expect(db.series).toMatchObject({ fy: '27-28', INST: 2, RET: 1, RCT: 1 });
    expect(db.series.tripNo).toBe(45); // running counters never restart
    expect(rollFinancialYear(db, new Date('2027-05-01T06:00:00Z'))).toBe('27-28');
  });
});

describe('godowns per company', () => {
  it('lets only the supervisor add one, and keeps a godown in use from being deactivated or moved', () => {
    expect(() => godowns.createGodown({ name: 'Kazhakkoottam', code: 'GDN-KZK', address: 'NH 66, Kazhakkoottam', pincode: '695582', tallyPosting: 'MAIN_LOCATION' }, ANJALI)).toThrow(/Only the supervisor/);
    const g = godowns.createGodown({ name: 'Kazhakkoottam', code: 'gdn-kzk', address: 'NH 66, Kazhakkoottam', pincode: '695582', tallyPosting: 'MAIN_LOCATION' }, ARUN);
    expect(g).toMatchObject({ code: 'GDN-KZK', companyId: 'co-ctl', active: true });
    expect(() => godowns.createGodown({ name: 'World Market', code: 'GDN-WM2', address: 'x road', pincode: '695001', tallyPosting: 'WM_ITEMS' }, ARUN)).toThrow(/already a godown/);
    expect(() => godowns.setGodownActive('gdn-wm', false, ARUN)).toThrow(/batch\(es\) still hold stock/);
    expect(godowns.manageGodowns().godowns.find((x) => x.id === 'gdn-chk')?.blockers.join()).toMatch(/hold stock/);
    expect(godowns.setGodownActive(g.id, false, ARUN).active).toBe(false);
    expect(getDb().audit.map((e) => e.action)).toEqual(expect.arrayContaining(['GODOWN_ADDED', 'GODOWN_DEACTIVATED']));
  });

  it('moves an empty godown to the sister company, which adds it when its book opens', () => {
    const g = godowns.createGodown({ name: 'Vizhinjam', code: 'GDN-VZJ', address: 'Harbour Road, Vizhinjam', pincode: '695521', tallyPosting: 'MAIN_LOCATION' }, ARUN);
    godowns.moveGodown(g.id, { to: 'FS' }, ARUN);
    expect(getDb().godowns.find((x) => x.id === g.id)).toMatchObject({ active: false, movedTo: 'FS' });
    expect(pendingGodownMoves('FS')).toHaveLength(1);
    resetDb(buildSeed(undefined, 'FS'));
    expect(godowns.applyGodownMoves()).toBe(1);
    expect(getDb().godowns.map((x) => [x.code, x.companyId, x.active])).toEqual([['GDN-PTT', 'co-fs', true], ['GDN-VZJ', 'co-fs', true]]);
    expect(pendingGodownMoves('FS')).toHaveLength(0);
  });

  it('keeps transfers within one company: CTL Main ↔ World Market works, an inactive godown does not', () => {
    const t = createTransfer({ fromGodownId: 'gdn-chk', toGodownId: 'gdn-wm', vehicleId: 'veh-dost', takenFromYardId: 'yard-3', distanceKm: 4, lines: [{ batchId: 'batch-ft-901', qty: 5 }] }, MANOJ);
    expect(t.challanNo).toMatch(/^DC-00001\//);
    expect(t.companyCode ?? getDb().transfers[0].companyCode).toBe('CTL');
    resetDb(buildSeed(undefined, 'FS'));
    expect(() => createTransfer({ fromGodownId: 'gdn-ptt', toGodownId: 'gdn-chk', vehicleId: 'veh-dost', takenFromYardId: 'yard-3', distanceKm: 4, lines: [{ batchId: 'batch-ft-902', qty: 5 }] }, MANOJ)).toThrow(/Godown/);
  });
});

describe('sister-company goods', () => {
  it('turns a CTL sale to FS into Incoming on the FS purchase desk, then a receiving note and a matched bill', () => {
    const sale = counterSale('cust-sister-fs', 'gdn-chk', 10);
    expect(sale.invoiceNo).toMatch(/^CW-05696\//); // institutional series, like any B2B sale
    const inv = incomingFor('FS', 'demo')[0];
    expect(inv).toMatchObject({ fromCompany: 'CTL', toCompany: 'FS', invoiceNo: sale.invoiceNo, grandTotal: 323, subtotal: 288, irn: expect.any(String) });
    expect(inv.lines).toEqual([expect.objectContaining({ sku: 'FRUIT-88', qty: 10, rate: 28.8, gstRate: 12 })]);
    expect(incomingFor('CTL', 'demo')).toHaveLength(0);

    // The FS book: no stock or ledger moved until FS receives it.
    resetDb(buildSeed(undefined, 'FS'));
    const before = getDb().batches.filter((b) => b.itemId === 'item-fruit-88').reduce((s, b) => s + b.qtyPhysical, 0);
    const [row] = intercompany.listIncoming();
    expect(row).toMatchObject({ stage: 'NEW', matches: ['item-fruit-88'] });
    expect(() => intercompany.receiveIncoming(row.id, { godownId: 'gdn-ptt', assignedTo: MANOJ, items: [] }, ANJALI)).toThrow(/Only purchase or the supervisor/);
    const { grnId } = intercompany.receiveIncoming(row.id, { godownId: 'gdn-ptt', assignedTo: MANOJ, items: [] }, DIVYA);
    expect(intercompany.listIncoming()[0].stage).toBe('AWAITING_INSPECTION');
    expect(() => intercompany.billIncoming(row.id, {}, DIVYA)).toThrow(/waiting for the godown/);
    const grn = getDb().goodsReceipts.find((g) => g.id === grnId)!;
    expect(grn).toMatchObject({ supplierId: 'sup-sister-ctl', supplierDocNo: sale.invoiceNo, status: 'AWAITING_INSPECTION' });
    purchase.inspectGrn(grnId, { lines: grn.lines.map((l) => ({ grnLineId: l.id, receivedQty: 10, batchNumber: 'CTL-2611', expiryDate: '2027-06-30', condition: 'GOOD', acceptedQty: 10 })) }, MANOJ);
    expect(getDb().batches.filter((b) => b.itemId === 'item-fruit-88').reduce((s, b) => s + b.qtyPhysical, 0)).toBe(before + 10);
    expect(intercompany.listIncoming()[0].stage).toBe('TO_BILL');
    const bill = intercompany.billIncoming(row.id, {}, DIVYA);
    expect(bill).toMatchObject({ supplierBillNo: sale.invoiceNo, status: 'MATCHED', total: 323, supplierTotal: 323 });
    expect(intercompany.listIncoming()[0]).toMatchObject({ stage: 'BILLED', billRef: bill.billRef });
    expect(() => intercompany.receiveIncoming(row.id, { godownId: 'gdn-ptt', assignedTo: MANOJ, items: [] }, DIVYA)).toThrow(/already received/);
    expect(getDb().audit.map((e) => e.action)).toEqual(expect.arrayContaining(['INCOMING_RECEIVED', 'INCOMING_BILLED']));
  });

  it('asks for the product of an invoice line the buyer cannot match, and resetting the seller drops its invoices', () => {
    const fsBook = buildSeed(undefined, 'FS');
    const unknown = { lineNo: 1, sku: 'X-1', name: 'Unknown sauce', tallyName: null };
    expect(intercompany.matchIncomingItem(fsBook.items, unknown)).toBeNull();
    expect(intercompany.matchIncomingItem(fsBook.items, { ...unknown, name: "fruitoman's 8x8  sauce-200 gm" })?.id).toBe('item-fruit-88');
    counterSale('cust-sister-fs', 'gdn-chk', 2);
    expect(incomingFor('FS', 'demo')).toHaveLength(1);
    resetDb(buildSeed()); // Reset demo of CTL
    expect(incomingFor('FS', 'demo')).toHaveLength(0);
  });
});

describe('opening balances import', () => {
  beforeEach(() => resetDb(buildSeed(undefined, 'FS')));

  it('validates every row, refuses a file with unknown items or parties, and posts customer bills as OPENING', () => {
    const bad = 'customer,bill_ref,bill_date,due_date,amount\nFSC-101,FW-01001/26-27,2026-10-01,,5000\nNobody Ltd,X-1,2026-10-01,,100\nFSC-102,FW-01002/26-27,2999-01-01,,100';
    const p = opening.previewOpening('CUSTOMER_BILLS', bad);
    expect(p).toMatchObject({ valid: 1, invalid: 2, replaces: 4 });
    expect(p.rows.filter((r) => !r.ok).map((r) => r.error)).toEqual([expect.stringMatching(/Unknown customer “Nobody Ltd”/), expect.stringMatching(/not in the future/)]);
    expect(() => opening.postOpening('CUSTOMER_BILLS', bad, { replace: true }, ARUN)).toThrow(/2 row\(s\) are refused/);
    const good = 'customer,bill_ref,bill_date,due_date,amount\nFSC-101,FW-01001/26-27,2026-10-01,,5000\n"Pettah Bake House (DEMO)",FW-01002/26-27,2026-10-20,2026-11-30,"1,250.50"';
    expect(() => opening.postOpening('CUSTOMER_BILLS', good, {}, ARUN)).toThrow(/confirm/);
    expect(() => opening.postOpening('CUSTOMER_BILLS', good, { replace: true }, DIVYA)).toThrow(/Only the supervisor/);
    expect(opening.postOpening('CUSTOMER_BILLS', good, { replace: true }, ARUN)).toMatchObject({ valid: 2, total: 6250.5 });
    const db = getDb();
    expect(db.bills.filter((b) => b.opening).map((b) => [b.customerId, b.ref, b.dueDate, b.pending])).toEqual([
      ['cust-101', 'FW-01001/26-27', '2026-10-22', 5000],
      ['cust-102', 'FW-01002/26-27', '2026-11-30', 1250.5],
    ]);
    expect(db.customers.find((c) => c.id === 'cust-101')?.currentOutstanding).toBe(5000);
    expect(db.customers.find((c) => c.id === 'cust-103')?.currentOutstanding).toBe(0); // its seed bill was replaced
    expect(db.audit.find((e) => e.action === 'OPENING_IMPORTED')).toMatchObject({ companyCode: 'FS', detail: expect.stringMatching(/2 bill\(s\) for 2 customer\(s\)/) });
  });

  it('offers a sample CSV for each kind whose rows pass the import, in either company and in a real book', () => {
    const kinds = ['STOCK', 'CUSTOMER_BILLS', 'SUPPLIER_BILLS', 'CASH_BANK'] as const;
    const refused = () => kinds.map((k) => opening.previewOpening(k, opening.openingSample(k)).invalid);
    resetDb(buildSeed());
    expect(refused()).toEqual([0, 0, 0, 0]);
    expect(opening.previewOpening('STOCK', opening.openingSample('STOCK')).valid).toBe(3); // with a World Market row
    resetDb(buildSeed(undefined, 'FS'));
    expect(refused()).toEqual([0, 0, 0, 0]);
    expect(opening.previewOpening('STOCK', opening.openingSample('STOCK')).valid).toBe(2); // FS has no World Market
    expect(opening.previewOpening('CUSTOMER_BILLS', opening.openingSample('CUSTOMER_BILLS'))).toMatchObject({ valid: 2, total: 17300.5 });
    resetDb(buildRealBook(syntheticDataset(), new Date('2026-11-03T06:00:00Z')));
    expect(refused()).toEqual([0, 0, 0, 0]);
    expect(previewPriceCsv(priceSampleCsv())).toMatchObject({ valid: 2, invalid: 0 }); // one item has no price yet
    expect(opening.postOpening('CASH_BANK', opening.openingSample('CASH_BANK'), {}, ARUN)).toMatchObject({ valid: 3, total: 125000 });
  });

  it('imports stock (replacing estimates), supplier payables and cash/bank; go-live locks them', () => {
    expect(opening.openingSample('STOCK').split('\r\n')[0]).toBe(`${BOM}item,godown,qty,rate,batch,expiry`);
    const stock = 'item,godown,qty,rate,batch,expiry\nFRUIT-88,GDN-PTT,120,22.40,FM-OPEN,2027-05-15\nFORTUNE FRYOLA SUN 1 LTR,Main (Pettah),30,151,,';
    expect(opening.postOpening('STOCK', stock, {}, ARUN)).toMatchObject({ valid: 2, total: 7218 });
    expect(getDb().batches.filter((b) => b.source === 'OPENING').map((b) => [b.batchNumber, b.qtyPhysical, b.expiryDate])).toEqual([['FM-OPEN', 120, '2027-05-15'], ['OPENING', 30, NO_EXPIRY]]);
    expect(() => opening.postOpening('STOCK', stock, {}, ARUN)).toThrow(/confirm/);
    expect(opening.previewOpening('STOCK', 'item,godown,qty,rate\nFRUIT-88,GDN-CHK,1,1').rows[0].error).toMatch(/Unknown godown/);

    const pay = 'supplier,bill_no,bill_date,due_date,amount\nSUP-001,KCC/26-27/0400,2026-10-10,,12000';
    opening.postOpening('SUPPLIER_BILLS', pay, { replace: true }, ARUN);
    expect(getDb().purchaseBills.filter((b) => b.status === 'OPENING').map((b) => [b.supplierBillNo, b.pending])).toEqual([['KCC/26-27/0400', 12000]]);
    expect(getDb().suppliers.find((s) => s.id === 'sup-001')?.openingBalance).toBe(12000);
    expect(getDb().suppliers.find((s) => s.id === 'sup-005')?.openingBalance).toBe(0);

    opening.postOpening('CASH_BANK', 'account,kind,amount\nCASH IN HAND - OFFICE,CASH,15000\nBank OD,BANK,-2500', {}, ARUN);
    expect(opening.openingStatus().counts.CASH_BANK).toEqual({ entries: 2, total: 12500 });

    opening.markGoLive(ARUN);
    expect(() => opening.postOpening('CASH_BANK', 'account,kind,amount\nCASH IN HAND - OFFICE,CASH,1', { replace: true }, ARUN)).toThrow(/Go-live was marked/);
    expect(opening.openingStatus().imports.map((i) => i.kind)).toEqual(['CASH_BANK', 'SUPPLIER_BILLS', 'STOCK']);
  });
});

/** A synthetic dataset in the builder's format — no client data. */
function syntheticDataset(): RealDataset {
  const party = (name: string, gstin = '') => ({ tallyName: name, name, group: 'Sundry Debtors', gstin, stateCode: '32', address: 'Test Road', area: 'Test', pincode: '695001', phone: '', email: '', creditDays: 15, creditLimit: 0 });
  return {
    marker: ['CHOICE-REAL-DATA', 'LOCAL-ONLY'].join('/'),
    version: 6, // A3: the dataset format moved to 3 (sampled rates per level and per customer); the extra fields are optional
    builtAt: '2026-11-03T10:00:00+00:00',
    company: { code: 'CTL', tallyName: 'TEST CO', name: 'TEST CO', gstin: '32AACCC9988L1Z1', pan: 'AACCC9988L', stateCode: '32', address: '', city: '', pincode: '695001', phone: '1', email: 'a@b.test', bankName: 'Bank', bankBranch: 'Br', bankAccount: '1234567890', bankIfsc: 'TEST0000001' },
    sister: { code: 'FS', ledger: { ...party('SISTER LEDGER'), group: 'Sundry Creditors for Purchases' } },
    godowns: [
      { code: 'MAIN', name: 'Main', tallyName: 'Main Location', tallyPosting: 'MAIN_LOCATION' },
      { code: 'WM', name: 'World Market', tallyName: 'Main Location (WM- items)', tallyPosting: 'WM_ITEMS' },
    ],
    series: { INST: { voucherType: 'I', last: 100, lastNo: null, lastDate: null }, RET: { voucherType: 'R', last: 20, lastNo: null, lastDate: null }, LULU: { voucherType: 'L', last: 5, lastNo: null, lastDate: null }, CN: { voucherType: 'C', last: 9, lastNo: null, lastDate: null } },
    units: [{ name: 'Nos', decimals: 3 }, { name: 'Kg', decimals: 3 }],
    items: [
      // A2 (dataset v2): the builder merges WM-ALPHA OIL 1L into ALPHA OIL 1L (World Market stock of the same product).
      { tallyName: 'ALPHA OIL 1L', name: 'ALPHA OIL 1L', unit: 'Nos', decimals: 3, hsn: '1512', gstRate: 5, group: 'Oils', rate: 150, purchaseRate: 140, mrp: 0, estQty: 12, estQtyWm: 4, wmTallyName: 'WM-ALPHA OIL 1L', wmLink: 'EXACT', wmNote: null, brand: 'ALPHA', category: null, dormant: false },
      { tallyName: 'BETA RICE', name: 'BETA RICE', unit: 'Kg', decimals: 3, hsn: '1006', gstRate: 0, group: 'Other', rate: null, purchaseRate: null, mrp: 0, estQty: 0, estQtyWm: 0, wmTallyName: null, wmLink: null, wmNote: null, brand: null, category: null, dormant: true },
    ],
    customers: [
      { ...party('CASH SALES'), customerType: 'WALKIN', priceLevel: 'Cash & Carry', seenInSamples: true, channel: 'RETAIL', channelSource: 'GROUP', ownerGroup: null },
      { ...party('HOTEL TEST', '32AAHFK5101M1ZJ'), customerType: 'HORECA', priceLevel: 'INSTITUTIONAL', seenInSamples: true, channel: 'INSTITUTIONAL', channelSource: 'SAMPLES', ownerGroup: 'TEST OWNER' },
    ],
    suppliers: [{ ...party('SUPPLIER TEST'), group: 'Sundry Creditors for Purchases', creditDays: null }],
    owners: [{ tallyGroup: 'TEST OWNER', name: 'Test owner', title: null }],
    banks: [],
    expenseHeads: [],
    samples: { days: 17, from: '20260401', to: '20261002', salesVouchers: 10, estimateDays: 10 },
  };
}

describe('real-data book builder (synthetic dataset)', () => {
  it('starts each way of being paid on the bank the samples show, and leaves the rest for the supervisor', () => {
    const ds = syntheticDataset();
    ds.banks = [{ tallyName: 'FIRST DEMO BANK' }, { tallyName: 'SECOND DEMO BANK' }];
    ds.tallyMap = { voucherTypes: {}, ledgers: {}, tenderBanks: { UPI: 'SECOND DEMO BANK', CHEQUE: 'SECOND DEMO BANK', CARD: 'NOT A BANK IN THE BOOK' } };
    const db = buildRealBook(ds, new Date('2026-11-03T06:00:00Z'));
    expect(db.tally.mapping.tenderBanks).toEqual({ UPI: 'bank-r02', BANK: null, CARD: null, CHEQUE: 'bank-r02' });
    expect(db.bankAccounts.find((b) => b.id === 'bank-r02')?.name).toBe('SECOND DEMO BANK');
    delete ds.tallyMap.tenderBanks;
    expect(buildRealBook(ds, new Date('2026-11-03T06:00:00Z')).tally.mapping.tenderBanks).toEqual({ UPI: null, BANK: null, CARD: null, CHEQUE: null });
  });

  it('continues numbering from Tally, applies the interim rules and labels the stock as estimated', () => {
    const db = buildRealBook(syntheticDataset(), new Date('2026-11-03T06:00:00Z'));
    expect(db.meta).toMatchObject({ company: 'CTL', mode: 'real', source: 'REAL_DATASET' });
    expect(db.series).toMatchObject({ INST: 101, RET: 21, LULU: 6, CN: 10, fy: '26-27', prefix: { INST: 'CW' } });
    // A2: one product for the twin pair (its WM- item holds the World Market stock); see a2.test.ts for the rest.
    expect(db.items.map((i) => [i.name, i.wmLink, i.uomPrecision, i.reorderLevel])).toEqual([['ALPHA OIL 1L', 'EXACT', 3, 0], ['BETA RICE', null, 3, 0]]);
    expect(db.prices.filter((p) => p.itemId === db.items[0].id).map((p) => p.unitPrice)).toEqual([150, 150, 150, 150]); // A3: + the Lulu list (no level rates in the synthetic set: the latest rate everywhere)
    expect(db.prices.some((p) => p.itemId === db.items[1].id)).toBe(false); // no sampled rate: billing types it
    expect(db.batches.map((b) => [b.godownId, b.qtyPhysical, b.source])).toEqual([['gdn-main', 12, 'ESTIMATE'], ['gdn-wm', 4, 'ESTIMATE']]);
    expect(db.opening.stockEstimated).toBe(true);
    expect(db.customers.map((c) => [c.name, c.customerType, c.defaultPriceLevel, c.currentOutstanding, c.sisterCompany ?? null])).toEqual([
      ['CASH SALES', 'WALKIN', 'Cash & Carry', 0, null],
      ['HOTEL TEST', 'HORECA', 'INSTITUTIONAL', 0, null],
      ['SISTER LEDGER', 'HORECA', 'Cash & Carry', 0, 'FS'],
    ]);
    expect(db.suppliers.map((s) => [s.name, s.paymentTermsDays, s.openingBalance])).toEqual([['SUPPLIER TEST', 30, 0], ['SISTER LEDGER', 15, 0]]);
    expect(db.bills).toHaveLength(0);

    // The opening stock import replaces the estimate.
    resetDb(db);
    opening.postOpening('STOCK', `item,godown,qty,rate\nALPHA OIL 1L,GDN-MAIN,50,140\n${db.items[0].sku},World Market,9,140`, { replace: true }, ARUN);
    expect(getDb().batches.map((b) => [b.godownId, b.qtyPhysical, b.source])).toEqual([['gdn-main', 50, 'OPENING'], ['gdn-wm', 9, 'OPENING']]);
    expect(getDb().opening.stockEstimated).toBe(false);
  });
});

describe('v11 migration', () => {
  it('moves a v11 localStorage demo into the CTL book: Pettah becomes World Market, FW / FR continue as CW / CR', () => {
    const cur = buildSeed();
    const { meta: _m, opening: _o, series: _s, ...rest } = cur;
    const legacy = {
      ...rest,
      companies: [...buildSeed(undefined, 'FS').companies, ...cur.companies],
      godowns: [
        { id: 'gdn-chk', companyId: 'co-ctl', code: 'GDN-CHK', name: 'Godown 1 (Chackai)', address: 'a', pincode: '695024' },
        { id: 'gdn-ptt', companyId: 'co-fs', code: 'GDN-PTT', name: 'Godown 2 (Pettah)', address: 'b', pincode: '695024' },
      ],
      customers: cur.customers.filter((c) => !c.sisterCompany),
      suppliers: cur.suppliers.filter((s) => !s.sisterCompany),
      series: { orderNo: 3, tripNo: 46, FW: 5698, FR: 3011, RCT: 4, ACK: 2, EWB: 2, DC: 1, PO: 1, GRN: 1, PB: 1, PAY: 1, SC: 1, SCN: 1, NPR: 1, NTC: 1 },
    };
    const db = migrateV11(legacy);
    expect(db.meta).toMatchObject({ company: 'CTL', mode: 'demo', schema: 16, source: 'MIGRATED_V11' });
    expect(db.companies.map((c) => c.code)).toEqual(['CTL']);
    expect(db.godowns.map((g) => [g.id, g.name, g.companyId, g.tallyPosting])).toEqual([['gdn-chk', 'Main (Chackai)', 'co-ctl', 'MAIN_LOCATION'], ['gdn-ptt', 'World Market', 'co-ctl', 'WM_ITEMS']]);
    expect(db.series).toMatchObject({ INST: 5698, RET: 3011, RCT: 4, tripNo: 46, prefix: { INST: 'CW', RET: 'CR' } });
    expect(db.customers.filter((c) => c.sisterCompany).map((c) => c.code)).toEqual(['SIS-FS']);
    expect(db.audit.every((e) => e.companyCode === 'CTL')).toBe(true);
  });
});

describe('the phone outbox is tagged by company', () => {
  it('keeps the company and mode on each queued item', () => {
    let raw: string | null = null;
    const box = createOutbox({ storage: { getItem: () => raw, setItem: (_k, v) => void (raw = v) }, key: 'k', run: async () => undefined });
    box.enqueue({ op: 'verifyOrder', args: [], label: 'x', refs: [], role: 'INVENTORY', company: 'FS', mode: 'demo' });
    expect(box.items()[0]).toMatchObject({ company: 'FS', mode: 'demo' });
  });
});

describe('real data stays local', () => {
  const clientRoot = fileURLToPath(new URL('../..', import.meta.url));

  it('git tracks nothing under the real-data folder, and .gitignore keeps it out', () => {
    let tracked = '';
    try {
      tracked = execSync('git ls-files -- src/data/real "../essential docs"', { cwd: clientRoot, encoding: 'utf8' });
    } catch {
      return; // no git here (e.g. an exported copy): nothing can be tracked
    }
    expect(tracked.trim()).toBe('');
    const ignore = readFileSync(join(clientRoot, '..', '.gitignore'), 'utf8');
    expect(ignore).toContain('client/src/data/real/');
    expect(ignore).toContain('/essential docs/');
  });

  it('production builds get the empty stub and dist is checked for real-data markers', () => {
    expect(Object.keys(stubFiles)).toHaveLength(0);
    const config = readFileSync(join(clientRoot, 'vite.config.ts'), 'utf8');
    expect(config).toContain('realDataFiles.stub.ts');
    expect(JSON.parse(readFileSync(join(clientRoot, 'package.json'), 'utf8')).scripts.build).toContain('node scripts/check-dist.mjs');
  });

  it('no committed file contains the real company or party identifiers (checked when the local dataset exists)', () => {
    const dir = join(clientRoot, 'src', 'data', 'real');
    if (!existsSync(dir)) return;
    const secrets = new Set<string>();
    for (const f of readdirSync(dir).filter((n) => n.endsWith('.json'))) {
      const ds = JSON.parse(readFileSync(join(dir, f), 'utf8')) as RealDataset;
      for (const v of [ds.company.gstin, ds.company.pan, ds.company.bankAccount]) if (v && v.length >= 8) secrets.add(v);
      for (const p of [...ds.customers, ...ds.suppliers]) if (p.gstin) secrets.add(p.gstin);
    }
    let files: string[] = [];
    try {
      files = execSync('git ls-files --cached --others --exclude-standard', { cwd: join(clientRoot, '..'), encoding: 'utf8' }).split('\n').filter(Boolean);
    } catch {
      return;
    }
    const root = join(clientRoot, '..');
    const leaks = files.filter((f) => !/\.(png|jpg|jpeg|webp|ico|woff2?|pdf)$/i.test(f) && existsSync(join(root, f))).filter((f) => {
      const text = readFileSync(join(root, f), 'utf8');
      return [...secrets].some((s) => text.includes(s));
    });
    expect(leaks).toEqual([]);
  });
});
