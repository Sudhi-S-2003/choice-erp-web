// A3: make the ERP match the real business, batch 3. Price lists per level (Lulu added) with dated changes, history
// and CSV; customer prices; a reason for any rate other than the price that applies; the price hold for a deep cut,
// a line below cost or a discount over billing's limit; the margin guard (cost hidden from billing); the invoice
// discount after tax; freight on its ledger; Tally's rounding. The real-data part runs on a synthetic dataset.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildRealBook, checkDataset, DATASET_VERSION, type RealDataset } from '../data/realBook';
import { buildSeed, openingBill } from '../data/seed';
import { lineAmounts, orderTotals, round2 } from '../lib/calc';
import type { Database, PurchaseBill } from '../types';
import { activityRows } from './activity';
import { channelPriceLevel } from './channels';
import { einvoiceJson, einvoiceValues, ewayValues } from './compliance';
import { buildDashboard } from './dashboard';
import { getDb, resetDb } from './db';
import * as inventory from './inventory';
import { searchItems } from './lookups';
import * as orders from './orders';
import * as pricing from './pricing';
import { buildReport, salesRegister } from './reports';
import { setActingRole } from './roles';
import { updateSettings } from './settings';
import { loadAndRelease } from './testkit';

const ANJALI = 'usr-anjali';
const DIVYA = 'usr-divya'; // Billing + Purchase
const ARUN = 'usr-arun';
const MOHAN = 'usr-mohan';
const MANOJ = 'usr-manoj';
const db = () => getDb() as Database;
const order = (id: string) => db().orders.find((o) => o.id === id)!;
const batch = (id: string) => db().batches.find((b) => b.id === id)!;
const events = (orderId: string, action: string) => db().audit.filter((e) => e.orderId === orderId && e.action === action);
const today = new Date().toLocaleDateString('en-CA');
const tomorrow = new Date(Date.now() + 86_400_000).toLocaleDateString('en-CA');
const OIL = 'item-fort-sun'; // Cash & Carry ₹180, cost ₹151
const SAUSAGE = 'item-saus-500'; // Institutional ₹195, Cash & Carry ₹197, cost ₹190

type Line = { itemId: string; godownId?: string; quantity: number; unitPrice: number; rateReason?: string | null; rateNote?: string | null };
const submit = (customerId: string, lines: Line[], extra: object = {}) =>
  orders.createOrder(
    { customerId, priceLevel: 'Cash & Carry', deliveryRequired: true, paymentMode: 'CASH', submitToInventory: true, items: lines.map((l) => ({ godownId: 'gdn-chk', ...l })), ...extra },
    ANJALI,
  );
const pick = (id: string) =>
  inventory.verifyOrder(id, { verificationResults: order(id).items.map((l) => ({ orderItemId: l.id, verifiedQty: l.requestedQty, isDiscrepancy: false })) }, MANOJ);

beforeEach(() => resetDb(buildSeed()));
afterEach(() => setActingRole(null));

describe('Tally rounding (round2)', () => {
  it('rounds an exact half paisa up, as Tally does (175.80 @ 5% → CGST 4.40, not 4.39)', () => {
    expect(round2((175.8 * 2.5) / 100)).toBe(4.4);
    expect(Math.round((((175.8 * 2.5) / 100) + Number.EPSILON) * 100) / 100).toBe(4.39); // the pre-A3 rounding
    expect(lineAmounts(1, 175.8, 5)).toMatchObject({ taxableAmount: 175.8, cgstAmount: 4.4, sgstAmount: 4.4, lineTotal: 184.6 });
    expect(round2(-0.005)).toBe(-0);
    expect(round2(1.005)).toBe(1.01);
    // The demo script's figures are unchanged: 17 × ₹580 @ 5% is still ₹10,353.00.
    expect(orderTotals([lineAmounts(17, 580, 5)]).grandTotal).toBe(10353);
  });
});

describe('price lists and customer prices (demo seed)', () => {
  it('keeps four lists per company, Lulu included; the Lulu channel defaults to the Lulu list', () => {
    const oil = searchItems('ffs')[0];
    expect(oil.prices).toMatchObject({ INSTITUTIONAL: 172, 'Cash & Carry': 180, Retail: 190, Lulu: 180, MRP: 195 });
    expect(channelPriceLevel({ defaultPriceLevel: 'Cash & Carry' }, 'LULU')).toBe('Lulu');
    const lists = pricing.priceLists({});
    expect(lists.blank).toEqual({ INSTITUTIONAL: 0, 'Cash & Carry': 0, Retail: 0, Lulu: 0 });
    expect(lists.rows.find((r) => r.item.id === SAUSAGE)!.levels.Lulu).toMatchObject({ price: 194, source: 'SEED' });
    expect(db().settings).toMatchObject({ rateCutHoldPct: 5, minMarginPct: 3, discountLimitAmount: 500, discountLimitPct: 2, discountLedger: 'Trade Discount', freightLedger: 'CARRIAGE OUTWARDS' });
    expect(buildSeed(undefined, 'FS').settings).toMatchObject({ discountLedger: 'DISCOUNT ALLOWED', freightLedger: 'PACKING AND FORWARDING' });
  });

  it('a customer price overrides the level price; otherwise the level, else none', () => {
    const mayo = db().items.find((i) => i.id === 'item-cuis-mayo')!;
    expect(pricing.applicablePrice(db(), 'cust-002', mayo, 'Cash & Carry')).toMatchObject({ source: 'CUSTOMER', price: 122 });
    expect(pricing.applicablePrice(db(), 'cust-001', mayo, 'Cash & Carry')).toMatchObject({ source: 'LEVEL', price: 126.68 });
    expect(pricing.applicablePrice(db(), 'cust-001', mayo, 'MRP')).toMatchObject({ source: 'LEVEL', price: 145 });
    expect(pricing.customerPrices('cust-002').map((p) => [p.item.name, p.unitPrice, p.levelPrice])).toEqual([['CUISINARY VALUE MAYO REGULAR 1KG', 122, 126.68]]);
  });

  it('only the supervisor or purchase edits a list; a change can wait for its date, is audited and kept in the history', () => {
    const body = { itemId: OIL, level: 'Cash & Carry', price: 185, effectiveFrom: today, reason: 'Supplier increase' };
    expect(() => pricing.setListPrice(body, ANJALI)).toThrow(/supervisor or purchase/);
    expect(() => pricing.setListPrice(body, MOHAN)).toThrow(/supervisor or purchase/);
    expect(() => pricing.setListPrice({ ...body, effectiveFrom: '2020-01-01' }, ARUN)).toThrow(/back-dated/);
    pricing.setListPrice({ ...body, price: 186, effectiveFrom: tomorrow, reason: 'From tomorrow' }, DIVYA);
    expect(searchItems('ffs')[0].prices['Cash & Carry']).toBe(180); // not yet
    expect(pricing.priceLists({ search: 'fortune' }).rows[0].levels['Cash & Carry'].scheduled).toEqual({ price: 186, effectiveFrom: tomorrow });
    expect(pricing.levelPrice(db(), { id: OIL, mrp: 195 }, 'Cash & Carry', tomorrow)).toBe(186);
    pricing.setListPrice(body, ARUN);
    expect(searchItems('ffs')[0].prices['Cash & Carry']).toBe(185);
    const h = pricing.priceHistory(OIL);
    expect(h.changes.map((c) => [c.priceLevel, c.oldPrice, c.newPrice, c.effectiveFrom, c.reason])).toEqual([
      ['Cash & Carry', 180, 185, today, 'Supplier increase'],
      ['Cash & Carry', 180, 186, tomorrow, 'From tomorrow'],
    ]);
    expect(activityRows(db()).filter((r) => r.action === 'PRICE_CHANGED').map((r) => r.detail)).toEqual([
      'FORTUNE FRYOLA SUN 1 LTR · Cash & Carry: ₹180.00 → ₹185.00 from today: Supplier increase',
      `FORTUNE FRYOLA SUN 1 LTR · Cash & Carry: ₹180.00 → ₹186.00 from ${tomorrow}: From tomorrow`,
    ]);
    pricing.cancelScheduledPrice({ itemId: OIL, level: 'Cash & Carry', effectiveFrom: tomorrow }, ARUN);
    expect(pricing.levelPrice(db(), { id: OIL, mrp: 195 }, 'Cash & Carry', tomorrow)).toBe(185);
  });

  it('offers a sample CSV: three example rows that pass the import and change nothing until confirmed', () => {
    const csv = pricing.priceSampleCsv();
    const lines = csv.split('\r\n');
    expect(lines[0]).toBe('\ufeffsku,tally_name,item,brand,category,unit,institutional,cash_and_carry,retail,lulu,effective_from');
    expect(lines).toHaveLength(5); // the header, three rows and the last line end
    expect(lines[1]).toMatch(/^CTL1001,.*,,632\.40,,,$/); // one list, from today: 2% above ₹620
    expect(lines[2].endsWith(tomorrow)).toBe(true); // every list, from tomorrow
    expect(lines[3].startsWith(',')).toBe(true); // no SKU: the item is found by its name
    const before = db().prices.length;
    expect(pricing.previewPriceCsv(csv)).toMatchObject({ valid: 3, invalid: 0, changes: 6, unchanged: 0 });
    expect(db().prices).toHaveLength(before);
    expect(pricing.importPriceCsv(csv, { reason: 'Trying the sample' }, DIVYA)).toEqual({ changes: 6, items: 3 });
    resetDb(buildSeed(undefined, 'FS'));
    expect(pricing.previewPriceCsv(pricing.priceSampleCsv())).toMatchObject({ valid: 3, invalid: 0, changes: 6 });
  });

  it('exports the lists as CSV and imports an edited file only when every row is valid (one audit entry)', () => {
    const csv = pricing.exportPriceCsv();
    expect(csv.split('\r\n')[0]).toBe('﻿sku,tally_name,item,brand,category,unit,institutional,cash_and_carry,retail,lulu,effective_from');
    expect(csv).toContain('FORT-SUN,,FORTUNE FRYOLA SUN 1 LTR,FORTUNE,,Nos,172.00,180.00,190.00,180.00,');
    const bad = 'sku,cash_and_carry,lulu\nFORT-SUN,182,\nNOPE-1,10,\nMILK-UHT,abc,\nFRUIT-88,30,2020-01-01';
    const p = pricing.previewPriceCsv(bad.replace('2020-01-01', '').replace(',30,', ',30,'));
    expect(p).toMatchObject({ valid: 2, invalid: 2 });
    expect(p.rows.filter((r) => !r.ok).map((r) => r.error)).toEqual(['Unknown item "NOPE-1"', 'cash_and_carry: "abc" is not a price above zero']);
    expect(() => pricing.importPriceCsv(bad, { reason: 'Revision' }, ARUN)).toThrow(/refused/);
    const good = `sku,cash_and_carry,lulu,effective_from\nFORT-SUN,182,178,\nMILK-UHT,,250,${tomorrow}\nCUIS-MAYO,126.68,,`;
    expect(pricing.previewPriceCsv(good)).toMatchObject({ valid: 3, invalid: 0, changes: 3, unchanged: 1 });
    expect(() => pricing.importPriceCsv(good, { reason: 'Revision' }, ANJALI)).toThrow(/supervisor or purchase/);
    expect(pricing.importPriceCsv(good, { reason: 'November revision' }, DIVYA)).toEqual({ changes: 3, items: 2 });
    expect(searchItems('ffs')[0].prices).toMatchObject({ 'Cash & Carry': 182, Lulu: 178 });
    expect(activityRows(db()).filter((r) => r.action === 'PRICE_LIST_IMPORTED').map((r) => r.detail)).toEqual([
      '3 price(s) changed on 2 item(s) from a CSV (Cash & Carry 1, Lulu (S) 2): November revision',
    ]);
  });

  it('customer prices are the supervisor’s: add, edit, remove, each audited', () => {
    const body = { customerId: 'cust-005', itemId: OIL, price: 175, reason: 'Season contract' };
    expect(() => pricing.setCustomerPrice(body, ANJALI)).toThrow(/supervisor/);
    expect(() => pricing.setCustomerPrice(body, DIVYA)).toThrow(/supervisor/);
    pricing.setCustomerPrice(body, ARUN);
    pricing.setCustomerPrice({ ...body, price: 176, reason: 'Revised' }, ARUN);
    expect(pricing.customerPriceOf(db(), 'cust-005', OIL)).toMatchObject({ unitPrice: 176, source: 'MANUAL' });
    pricing.removeCustomerPrice({ customerId: 'cust-005', itemId: OIL, reason: 'Contract ended' }, ARUN);
    expect(pricing.customerPriceOf(db(), 'cust-005', OIL)).toBeNull();
    expect(activityRows(db()).filter((r) => r.area === 'PRICING').map((r) => r.detail)).toEqual([
      'Hotel Sea Pearl · FORTUNE FRYOLA SUN 1 LTR: customer price ₹176.00 removed (the Cash & Carry price applies): Contract ended',
      'Hotel Sea Pearl · FORTUNE FRYOLA SUN 1 LTR: ₹175.00 → ₹176.00: Revised',
      'Hotel Sea Pearl · FORTUNE FRYOLA SUN 1 LTR: no customer price → ₹175.00: Season contract',
    ]);
  });
});

describe('rate changes on a line', () => {
  it('needs a reason for any other rate, audits it per line, and holds a cut of more than 5%', () => {
    expect(() => submit('cust-005', [{ itemId: OIL, quantity: 2, unitPrice: 175 }])).toThrow(/₹175.00 differs from the list price ₹180.00 — choose a reason/);
    expect(() => submit('cust-005', [{ itemId: OIL, quantity: 2, unitPrice: 175, rateReason: 'OTHER', rateNote: 'x' }])).toThrow(/choose a reason/);
    const ok = submit('cust-005', [{ itemId: OIL, quantity: 2, unitPrice: 175, rateReason: 'COMPETITOR', rateNote: 'Metro rate' }]);
    expect(ok.status).toBe('PENDING_INVENTORY'); // 2.8% under: a reason, no approval
    expect(order(ok.id).items[0]).toMatchObject({ listPrice: 180, priceSource: 'LEVEL', rateReason: 'COMPETITOR', rateNote: 'Metro rate' });
    expect(events(ok.id, 'RATE_OVERRIDE').map((e) => e.detail)).toEqual(['FORTUNE FRYOLA SUN 1 LTR: ₹175.00 instead of the Cash & Carry price ₹180.00 (-2.78%) — Matching a competitor: Metro rate']);
    const above = submit('cust-005', [{ itemId: OIL, quantity: 1, unitPrice: 190, rateReason: 'CUSTOMER_AGREED' }]);
    expect(above.status).toBe('PENDING_INVENTORY'); // above the list: a reason only

    const cut = submit('cust-005', [{ itemId: OIL, quantity: 4, unitPrice: 170, rateReason: 'CLEARANCE' }]); // 5.6% under
    expect(cut.status).toBe('PRICE_HOLD');
    expect(order(cut.id).priceHoldReasons).toEqual(['FORTUNE FRYOLA SUN 1 LTR: ₹170.00 is 5.56% below the list price ₹180.00 (more than 5%)']);
    expect(batch('batch-ft-901').qtyReservedInProgress).toBe(2 + 1 + 4); // stock stays reserved on hold
    expect(() => orders.approvePriceHold(cut.id, { note: 'ok' }, ANJALI)).toThrow(/supervisor/);
    orders.approvePriceHold(cut.id, { note: 'Clearance agreed' }, ARUN);
    expect(order(cut.id)).toMatchObject({ status: 'PENDING_INVENTORY', priceApproval: { by: ARUN, note: 'Clearance agreed', lines: [{ itemId: OIL, rate: 170 }], discount: 0 } });
    expect(activityRows(db()).filter((r) => r.order?.id === cut.id).map((r) => [r.action, r.statusFrom, r.statusTo]).reverse()).toEqual([
      ['RATE_OVERRIDE', null, 'DRAFT'],
      ['PRICE_HOLD', 'DRAFT', 'PRICE_HOLD'],
      ['PRICE_APPROVED', 'PRICE_HOLD', 'PRICE_HOLD'],
      ['SUBMITTED', 'PRICE_HOLD', 'PENDING_INVENTORY'],
    ]);
  });

  it('a customer price is the one checked: billing at the list price for that customer needs a reason', () => {
    const r = submit('cust-002', [{ itemId: 'item-cuis-mayo', quantity: 1, unitPrice: 122 }]);
    expect(order(r.id).items[0]).toMatchObject({ priceSource: 'CUSTOMER', listPrice: 122 });
    expect(() => submit('cust-002', [{ itemId: 'item-cuis-mayo', quantity: 1, unitPrice: 126.68 }])).toThrow(/differs from the customer price ₹122.00/);
  });

  it('rejecting returns the order to Draft and releases the stock; an approval covers the same or higher rates only', () => {
    const cut = submit('cust-005', [{ itemId: OIL, quantity: 4, unitPrice: 170, rateReason: 'CLEARANCE' }]);
    expect(() => orders.rejectPriceHold(cut.id, { note: '' }, ARUN)).toThrow();
    orders.rejectPriceHold(cut.id, { note: 'Not at that rate' }, ARUN);
    expect(order(cut.id).status).toBe('DRAFT');
    expect(batch('batch-ft-901').qtyReservedInProgress).toBe(0);

    const held = submit('cust-005', [{ itemId: OIL, quantity: 4, unitPrice: 170, rateReason: 'CLEARANCE' }]);
    orders.approvePriceHold(held.id, { note: 'ok' }, ARUN);
    pick(held.id);
    const lines = () => order(held.id).items.map((l) => ({ lineId: l.id, itemId: l.itemId, godownId: l.godownId, quantity: l.requestedQty, unitPrice: l.unitPrice, rateReason: l.rateReason, rateNote: l.rateNote }));
    orders.adjustOrder(held.id, { resubmitToInventory: true, adjustedItems: lines().map((l) => ({ ...l, unitPrice: 171 })) }, ANJALI);
    expect(order(held.id).status).toBe('VERIFIED'); // a higher rate than approved: still covered
    orders.adjustOrder(held.id, { resubmitToInventory: true, adjustedItems: lines().map((l) => ({ ...l, unitPrice: 165 })) }, ANJALI);
    expect(order(held.id).status).toBe('PRICE_HOLD'); // lower than approved: held again
    orders.approvePriceHold(held.id, { note: 'Fine' }, ARUN);
    expect(order(held.id).status).toBe('VERIFIED'); // picked lines go back to staging
  });

  it('an instant counter sale that needs approval is refused (it goes through a counter pickup)', () => {
    expect(() =>
      orders.createCounterSale(
        { customerId: 'cust-006', priceLevel: 'Cash & Carry', deliveryRequired: false, paymentMode: 'CASH', submitToInventory: false, items: [{ itemId: OIL, godownId: 'gdn-chk', quantity: 1, unitPrice: 160, rateReason: 'CLEARANCE' }] },
        { components: [{ mode: 'CASH', amount: 168 }] },
        ANJALI,
      ),
    ).toThrow(/price approval.*counter pickup/);
    expect(db().orders).toHaveLength(0);
  });
});

describe('margin guard', () => {
  it('holds a line below cost, warns below the minimum margin, and never shows billing the cost', () => {
    // Institutional ₹195 against cost ₹190 = 2.56%: under the 3% minimum, a warning only.
    const thin = submit('cust-005', [{ itemId: SAUSAGE, quantity: 2, unitPrice: 195 }], { priceLevel: 'INSTITUTIONAL' });
    expect(thin.status).toBe('PENDING_INVENTORY');
    const preview = pricing.pricePreview({ customerId: 'cust-005', priceLevel: 'INSTITUTIONAL', items: [{ itemId: SAUSAGE, quantity: 2, unitPrice: 195 }] }, ANJALI);
    expect(preview.warnings).toEqual(['Chicken Sausages 500g: below the minimum margin (3%)']);
    expect(preview.lines[0]).not.toHaveProperty('cost');
    expect(preview.lines[0]).not.toHaveProperty('marginPct');
    expect(pricing.pricePreview({ customerId: 'cust-005', priceLevel: 'INSTITUTIONAL', items: [{ itemId: SAUSAGE, quantity: 2, unitPrice: 195 }] }, MOHAN).lines[0]).toMatchObject({ cost: 190, marginPct: 2.56 });

    // ₹188 at Cash & Carry (₹197) is a 4.6% cut — within 5% — but below cost: held.
    const below = submit('cust-005', [{ itemId: SAUSAGE, quantity: 3, unitPrice: 188, rateReason: 'COMPETITOR' }]);
    expect(below.status).toBe('PRICE_HOLD');
    expect(order(below.id).priceHoldReasons).toEqual(['Chicken Sausages 500g: ₹188.00 is below cost']);
    // What billing can read: the order (no purchase rate on its items), its trail, the hold reasons.
    const view = orders.getOrder(below.id);
    expect(view.items[0].item).not.toHaveProperty('lastPurchaseRate');
    expect(JSON.stringify(orders.orderAudit(below.id).map((e) => e.detail))).not.toMatch(/190/);
    expect(() => pricing.priceReview(below.id, ANJALI)).toThrow(/supervisor, the MD and purchase/);
    const review = pricing.priceReview(below.id, ARUN);
    expect(review.check.lines[0]).toMatchObject({ rate: 188, listPrice: 197, cost: 190, marginPct: -1.06, belowCost: true, cutHold: false });
    expect(pricing.priceReview(below.id, DIVYA).check.lines[0].cost).toBe(190); // purchase sees cost
    setActingRole('BILLING'); // Divya on the billing desk: flags only
    expect(() => pricing.priceReview(below.id, DIVYA)).toThrow(/supervisor, the MD and purchase/);
    expect(pricing.pricePreview({ customerId: 'cust-005', priceLevel: 'Cash & Carry', items: [{ itemId: SAUSAGE, quantity: 1, unitPrice: 188 }] }, DIVYA).lines[0]).not.toHaveProperty('cost');
    setActingRole('PURCHASE');
    expect(pricing.priceReview(below.id, DIVYA).check.lines[0].cost).toBe(190);
  });

  it('cost is the last purchase rate in the book (a supplier bill), else the item’s purchase rate', () => {
    expect(pricing.costOf(db(), SAUSAGE)).toBe(190);
    const seed = buildSeed();
    const sup = seed.suppliers[0];
    const bill: PurchaseBill = {
      ...openingBill(sup), id: 'pb-test', billRef: 'PB-00099/26-27', status: 'MATCHED', createdAt: new Date().toISOString(),
      lines: [{ poLineId: 'x', itemId: SAUSAGE, qty: 10, rate: 199, gstRate: 12, taxableAmount: 1990, cgstAmount: 119.4, sgstAmount: 119.4, igstAmount: 0, lineTotal: 2228.8, expectedQty: 10, expectedRate: 199, expectedGstRate: 12 }],
    };
    seed.purchaseBills.push(bill);
    resetDb(seed);
    expect(pricing.costOf(db(), SAUSAGE)).toBe(199);
    // Now even the ₹197 Cash & Carry list price is below cost.
    expect(submit('cust-005', [{ itemId: SAUSAGE, quantity: 1, unitPrice: 197 }]).status).toBe('PRICE_HOLD');
  });

  it('gives the supervisor, the MD and purchase a margin view by item, brand or customer; billing is refused', () => {
    const a = submit('cust-005', [{ itemId: OIL, quantity: 10, unitPrice: 180 }, { itemId: SAUSAGE, quantity: 2, unitPrice: 197 }]);
    pick(a.id);
    loadAndRelease({ vehicleId: 'veh-tata-ace', driverId: 'usr-suresh', routeName: 'Kovalam', stops: [{ orderId: a.id, priority: 1 }] });
    const q = { report: 'MARGIN' as const, from: today, to: today };
    expect(() => buildReport(db(), { ...q, actorId: ANJALI })).toThrow(/supervisor, the MD and purchase/);
    expect(() => buildReport(db(), q)).toThrow(/supervisor, the MD and purchase/);
    const byItem = buildReport(db(), { ...q, actorId: MOHAN });
    expect(byItem.rows.map((r) => [r.label, r.revenue, r.cost, r.margin, r.pct])).toEqual([
      ['Chicken Sausages 500g', 394, 380, 14, 3.55],
      ['FORTUNE FRYOLA SUN 1 LTR', 1800, 1510, 290, 16.11],
    ]);
    expect(buildReport(db(), { ...q, actorId: DIVYA, marginBy: 'BRAND' }).rows.map((r) => r.label)).toEqual(['CHOICE FARMS', 'FORTUNE']);
    const byCustomer = buildReport(db(), { ...q, actorId: ARUN, marginBy: 'CUSTOMER' });
    expect(byCustomer.totals).toMatchObject({ revenue: 2194, cost: 1890, margin: 304 });
    expect(buildDashboard(db(), 'TODAY').kpis.marginToday).toMatchObject({ revenue: 2194, cost: 1890, margin: 304 });
    expect(buildDashboard(db(), 'TODAY').marginViews.CUSTOMER).toHaveLength(1);
  });
});

describe('the invoice discount, after tax', () => {
  it('keeps GST on the full value, posts a separate line before the round-off, and needs a reason', () => {
    expect(orderTotals([lineAmounts(10, 180, 5)], 0, 30)).toEqual({ subtotal: 1800, cgstAmount: 45, sgstAmount: 45, igstAmount: 0, extraCharges: 0, discountAmount: 30, roundOff: 0, grandTotal: 1860 });
    expect(orderTotals([lineAmounts(3, 126.68, 12)], 0, 10.5)).toMatchObject({ subtotal: 380.04, cgstAmount: 22.8, discountAmount: 10.5, roundOff: -0.14, grandTotal: 415 });
    expect(() => submit('cust-005', [{ itemId: OIL, quantity: 10, unitPrice: 180 }], { discountAmount: 30 })).toThrow(/Discount: choose a reason/);
    const r = submit('cust-005', [{ itemId: OIL, quantity: 10, unitPrice: 180 }], { discountAmount: 30, discountReason: 'PROMPT_PAYMENT' });
    expect(order(r.id)).toMatchObject({ status: 'PENDING_INVENTORY', subtotal: 1800, cgstAmount: 45, discountAmount: 30, grandTotal: 1860, discountReason: 'PROMPT_PAYMENT' });
    expect(events(r.id, 'DISCOUNT_SET').map((e) => e.detail)).toEqual([`${order(r.id).orderNo}: discount ₹0.00 → ₹30.00 after tax (Prompt payment)`]);
  });

  it('holds a discount above billing’s limit (₹500 and 2% of the invoice) for the supervisor', () => {
    // 2% of ₹1,890 = ₹37.80 is the lower limit here.
    const check = pricing.pricePreview({ customerId: 'cust-005', priceLevel: 'Cash & Carry', items: [{ itemId: OIL, quantity: 10, unitPrice: 180 }], discountAmount: 40, discountReason: 'ROUNDING' }, ANJALI);
    expect(check.discount).toMatchObject({ gross: 1890, pct: 2.12, allowed: 37.8, over: true });
    const held = submit('cust-005', [{ itemId: OIL, quantity: 10, unitPrice: 180 }], { discountAmount: 40, discountReason: 'ROUNDING' });
    expect(held.status).toBe('PRICE_HOLD');
    expect(order(held.id).priceHoldReasons).toEqual(["Discount ₹40.00 (2.12% of the invoice) is above billing's limit of ₹500.00 and 2% of the invoice"]);
    orders.approvePriceHold(held.id, { note: 'Loyal customer' }, ARUN);
    expect(order(held.id).priceApproval).toMatchObject({ discount: 40, lines: [] });
    updateSettings({ ...db().settings, discountLimitPct: 0 }, ARUN); // amount limit only
    expect(submit('cust-005', [{ itemId: OIL, quantity: 10, unitPrice: 180 }], { discountAmount: 400, discountReason: 'SCHEME' }).status).toBe('PENDING_INVENTORY');
    expect(() => updateSettings({ ...db().settings, rateCutHoldPct: 10 }, ANJALI)).toThrow(/supervisor/);
  });

  it('carries the discount and the freight to the invoice, the sales register and consistent e-Invoice / e-Way Bill values', () => {
    const r = submit('cust-005', [{ itemId: OIL, quantity: 10, unitPrice: 180 }], { discountAmount: 30, discountReason: 'PROMPT_PAYMENT' });
    pick(r.id);
    loadAndRelease({ vehicleId: 'veh-tata-ace', driverId: 'usr-suresh', routeName: 'Kovalam', stops: [{ orderId: r.id, priority: 1, extraCharges: 100 }] });
    const o = order(r.id);
    expect(o).toMatchObject({ subtotal: 1800, cgstAmount: 45, sgstAmount: 45, extraCharges: 100, discountAmount: 30, roundOff: 0, grandTotal: 1960 });
    const ev = einvoiceValues(o);
    expect(ev).toMatchObject({ AssVal: 1800, CgstVal: 45, SgstVal: 45, Discount: 30, OthChrg: 100, RndOffAmt: 0, TotInvVal: 1960 });
    expect(round2(ev.AssVal + ev.CgstVal + ev.SgstVal + ev.IgstVal + ev.CesVal + ev.OthChrg - ev.Discount + ev.RndOffAmt)).toBe(ev.TotInvVal);
    const json = einvoiceJson(db(), o);
    expect(json.ItemList.reduce((s, l) => s + l.AssAmt, 0)).toBe(1800); // GST base untouched by the discount
    const ew = ewayValues(o);
    expect(ew).toEqual({ totalValue: 1800, cgstValue: 45, sgstValue: 45, igstValue: 0, cessValue: 0, otherValue: 70, totInvValue: 1960 });
    expect(round2(ew.totalValue + ew.cgstValue + ew.sgstValue + ew.igstValue + ew.otherValue)).toBe(ew.totInvValue);
    const row = salesRegister(db(), today, today)[0];
    expect(row).toMatchObject({ taxable: 1800, cgst: 45, sgst: 45, freight: 100, discount: 30, roundOff: 0, total: 1960 });
    expect(round2(row.taxable + row.cgst + row.sgst + row.igst + row.freight - row.discount + row.roundOff)).toBe(row.total);
  });
});

describe('real data (synthetic v3 dataset)', () => {
  function dataset(): RealDataset {
    const party = (name: string) => ({ tallyName: name, name, group: 'Sundry Debtors', gstin: '', stateCode: '32', address: 'Test Road', area: 'Test', pincode: '695001', phone: '', email: '', creditDays: 15, creditLimit: 0 });
    const it = (over: Partial<RealDataset['items'][number]>): RealDataset['items'][number] => ({
      tallyName: 'X', name: 'X', unit: 'Nos', decimals: 3, hsn: '1512', gstRate: 5, group: 'Other', rate: null, purchaseRate: null, mrp: 0, estQty: 0, estQtyWm: 0,
      wmTallyName: null, wmLink: null, wmNote: null, brand: null, category: null, dormant: false, ...over,
    });
    return {
      marker: ['CHOICE-REAL-DATA', 'LOCAL-ONLY'].join('/'),
      version: DATASET_VERSION,
      builtAt: '2026-11-03T10:00:00+00:00',
      company: { code: 'CTL', tallyName: 'TEST CO', name: 'TEST CO', gstin: '', pan: '', stateCode: '32', address: '', city: '', pincode: '695001', phone: '1', email: 'a@b.test', bankName: '', bankBranch: '', bankAccount: '', bankIfsc: '' },
      sister: { code: 'FS', ledger: null },
      godowns: [{ code: 'MAIN', name: 'Main', tallyName: 'Main Location', tallyPosting: 'MAIN_LOCATION' }],
      series: { INST: { voucherType: 'I', last: 1, lastNo: null, lastDate: null }, RET: { voucherType: 'R', last: 1, lastNo: null, lastDate: null }, LULU: { voucherType: 'L', last: 1, lastNo: null, lastDate: null }, CN: { voucherType: 'C', last: 1, lastNo: null, lastDate: null } },
      units: [{ name: 'Nos', decimals: 3 }],
      items: [
        it({ tallyName: 'ALPHA OIL', name: 'ALPHA OIL', rate: 101, rateDate: '2026-10-02', purchaseRate: 90, estQty: 5, levelRates: { 'Cash & Carry': [100, '2026-09-02'], INSTITUTIONAL: [96, '2026-08-01'], S: [98, '2026-10-02'] } }),
        it({ tallyName: 'BETA PASTE', name: 'BETA PASTE', rate: 55, rateDate: '2026-07-31', estQty: 2, levelRates: { 'Cash & Carry': [55, '2026-07-31'] } }),
        it({ tallyName: 'GAMMA NEVER SOLD', name: 'GAMMA NEVER SOLD', dormant: true }),
      ],
      customers: [
        { ...party('HOTEL ONE'), customerType: 'HORECA', priceLevel: 'Cash & Carry', seenInSamples: true, channel: 'INSTITUTIONAL', channelSource: 'SAMPLES', ownerGroup: null, rates: [[0, 97.5, 6, '2026-10-01', 'Cash & Carry']] },
        { ...party('LULU TEST'), customerType: 'SUPERMARKET', priceLevel: 'Lulu', seenInSamples: true, channel: 'LULU', channelSource: 'SAMPLES', ownerGroup: null, rates: [] },
      ],
      suppliers: [],
      owners: [],
      banks: [],
      expenseHeads: [],
      samples: { days: 17, from: '20260401', to: '20261002', salesVouchers: 3, estimateDays: 10 },
    };
  }

  it('starts each list from the latest sampled rate for its level (else any level), leaves never-sampled items blank, and seeds customer prices with count and date', () => {
    const real = buildRealBook(dataset(), new Date('2026-11-03T06:00:00Z'));
    const p = (i: number) => Object.fromEntries(real.prices.filter((x) => x.itemId === real.items[i].id).map((x) => [x.priceLevel, [x.unitPrice, x.sampledAt]]));
    expect(p(0)).toEqual({ INSTITUTIONAL: [96, '2026-08-01'], 'Cash & Carry': [100, '2026-09-02'], Retail: [101, '2026-10-02'], Lulu: [98, '2026-10-02'] });
    expect(p(1)).toEqual({ INSTITUTIONAL: [55, '2026-07-31'], 'Cash & Carry': [55, '2026-07-31'], Retail: [55, '2026-07-31'], Lulu: [55, '2026-07-31'] });
    expect(p(2)).toEqual({});
    expect(real.customerPrices).toEqual([
      expect.objectContaining({ customerId: real.customers[0].id, itemId: real.items[0].id, unitPrice: 97.5, source: 'SAMPLES', sampleCount: 6, lastDate: '2026-10-01', levelLabel: 'Cash & Carry' }),
    ]);
    expect(real.customers[1].defaultPriceLevel).toBe('Lulu');
    expect(real.settings).toMatchObject({ rateCutHoldPct: 5, discountLedger: 'Trade Discount', freightLedger: 'CARRIAGE OUTWARDS' });
    resetDb(real);
    // The customer's sampled rate applies on their orders; a never-sampled item has no price, so any rate needs a reason.
    const preview = pricing.pricePreview({ customerId: real.customers[0].id, priceLevel: 'Cash & Carry', items: [{ itemId: real.items[0].id, quantity: 1, unitPrice: 97.5 }, { itemId: real.items[2].id, quantity: 1, unitPrice: 40 }] }, ANJALI);
    expect(preview.lines.map((l) => [l.source, l.listPrice, l.needsReason])).toEqual([['CUSTOMER', 97.5, false], ['NONE', null, true]]);
    expect(preview.lines[0].customer).toEqual({ source: 'SAMPLES', sampleCount: 6, lastDate: '2026-10-01', levelLabel: 'Cash & Carry' });
    expect(preview.missing).toEqual(['GAMMA NEVER SOLD: no list price — choose a reason for the rate typed']);
  });

  it('refuses a dataset built before the current format', () => {
    expect(DATASET_VERSION).toBe(6); // A5
    expect(() => checkDataset({ ...dataset(), version: 4 }, 'CTL')).toThrow(/older version of the app: rebuild it/);
    expect(() => checkDataset(dataset(), 'FS')).toThrow(/not a real dataset for FS/);
    expect(checkDataset(dataset(), 'CTL').version).toBe(6);
  });
});
