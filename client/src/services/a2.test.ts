// A2: make the ERP match the real business, batch 2. World Market (WM-) twins merged into one product with Tally
// names per godown and the supervisor's review; collection owners (filters, totals, bulk assign, the A5 group
// change); the channel picks the invoice series (CLU / FLU now issued) with a per-order override; brands,
// categories and dormant items. The real-data part runs on a synthetic dataset — never real data in tests.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildDemoSeed } from '../data/demoHistory';
import { buildRealBook, DATASET_VERSION, type RealDataset } from '../data/realBook';
import { buildSeed } from '../data/seed';
import type { Database } from '../types';
import { CHANNEL_SERIES, channelOf, channelPriceLevel, inferChannel, setCustomerChannel } from './channels';
import { listReceivables } from './collections';
import { buildDashboard } from './dashboard';
import { getDb, incomingFor, resetDb } from './db';
import * as intercompany from './intercompany';
import * as inventory from './inventory';
import { filterItems, itemFacets, setItemDormant } from './itemMaster';
import { searchCustomers } from './lookups';
import * as opening from './opening';
import * as orders from './orders';
import { assignOwner, listOwners, matchesOwner, setOwnerStaff, totalsByOwner, UNASSIGNED } from './owners';
import { buildReport, reportCsv } from './reports';
import { setActingRole } from './roles';
import { loadAndRelease } from './testkit';
import { createTransfer } from './transfers';
import { confirmWmLink, itemUsage, linkWm, tallyNameAt, unlinkWm, wmNameKey, worldMarketLinks } from './worldMarket';

const ANJALI = 'usr-anjali';
const DIVYA = 'usr-divya';
const ARUN = 'usr-arun';
const MANOJ = 'usr-manoj';
const db = () => getDb() as Database;
const item = (id: string) => db().items.find((i) => i.id === id)!;
const customer = (id: string) => db().customers.find((c) => c.id === id)!;
const lastEvent = (action: string) => [...db().audit].reverse().find((e) => e.action === action)!;
const today = new Date().toLocaleDateString('en-CA');

/** A delivery order picked in full by the godown. */
function pickedOrder(customerId: string, itemId: string, quantity: number, unitPrice: number, extra: object = {}) {
  const o = orders.createOrder({ customerId, priceLevel: 'Cash & Carry', deliveryRequired: true, paymentMode: 'CASH', submitToInventory: true, items: [{ itemId, godownId: 'gdn-chk', quantity, unitPrice }], ...extra }, ANJALI);
  inventory.verifyOrder(o.id, { verificationResults: orders.getOrder(o.id).items.map((l) => ({ orderItemId: l.id, verifiedQty: l.requestedQty, isDiscrepancy: false })) }, MANOJ);
  return o.id;
}

/** A counter sale of FORTUNE FRYOLA SUN (₹180 + 5%) paid in cash. */
function counterSale(customerId: string, qty = 1, extra: object = {}, godownId = 'gdn-chk') {
  return orders.createCounterSale(
    { customerId, priceLevel: 'Cash & Carry', deliveryRequired: false, paymentMode: 'CASH', submitToInventory: false, items: [{ itemId: 'item-fort-sun', godownId, quantity: qty, unitPrice: 180 }], ...extra },
    { components: [{ mode: 'CASH', amount: Math.round(qty * 189) }] },
    ANJALI,
  );
}

beforeEach(() => resetDb(buildSeed()));
afterEach(() => setActingRole(null));

describe('demo seed (A2)', () => {
  it('gives demo items brands and categories, WM- links (2 exact, 1 flagged, 1 WM-only) in CTL only', () => {
    const ctl = buildSeed(undefined, 'CTL');
    const fs = buildSeed(undefined, 'FS');
    expect(ctl.meta.schema).toBe(15); // A4
    expect(itemFacets(ctl.items)).toMatchObject({ dormant: 0 });
    expect(itemFacets(ctl.items).brands.map((b) => b.value)).toEqual(['2 M', 'CHOICE FARMS', 'CUISINARY', 'FORTUNE', 'FRUITOMAN', 'MCCAIN', 'MILKY MIST', 'PAGRO']);
    expect(itemFacets(ctl.items).brands.find((b) => b.value === 'PAGRO')).toEqual({ value: 'PAGRO', n: 2 });
    expect(itemFacets(ctl.items).categories.find((c) => c.value === 'SAUCES')).toEqual({ value: 'SAUCES', n: 2 });
    expect(ctl.items.find((i) => i.id === 'item-fort-sun')!.category).toBeNull(); // "Not Applicable" in Tally: no category
    expect(ctl.items.filter((i) => i.wmLink).map((i) => [i.sku, i.wmLink, !!i.wmCheck])).toEqual([
      ['MCC-9MM', 'EXACT', false],
      ['FORT-SUN', 'EXACT', false],
      ['FRUIT-88', 'NORMALISED', true],
      ['WM-PEAS', 'WM_ONLY', false],
    ]);
    const peas = ctl.items.find((i) => i.sku === 'WM-PEAS')!;
    expect(peas).toMatchObject({ name: 'GREEN PEAS FROZEN/PAGRO/1KG', tallyName: null, wmTallyName: 'WM-GREEN PEAS FROZEN/PAGRO/1KG' });
    expect(ctl.batches.filter((b) => b.itemId === peas.id).map((b) => [b.godownId, b.qtyPhysical])).toEqual([['gdn-wm', 24]]);
    // FS has no World Market: no WM-only product and no WM- names on its items.
    expect(fs.items.some((i) => i.wmLink || i.wmTallyName)).toBe(false);
    expect(fs.batches.some((b) => b.itemId === peas.id)).toBe(false);
  });

  it('gives each company invented collection owners and leaves some customers Unassigned', () => {
    const ctl = buildSeed(undefined, 'CTL');
    const fs = buildSeed(undefined, 'FS');
    expect(ctl.owners.map((o) => [o.name, o.tallyGroup, o.staffUserId])).toEqual([
      ['Billing counter', 'BILLING', null],
      ['Divya', 'DIVYA', 'usr-divya'],
      ['Lekha', 'LEKHA', null],
      ['Vishnu', 'VISHNU', null],
    ]);
    expect(ctl.customers.filter((c) => !c.ownerId).map((c) => c.code)).toEqual(['CUST-003', 'CUST-008', 'SIS-FS']);
    expect(fs.owners.map((o) => o.name)).toEqual(['Billing counter', 'Asha', 'Vishnu']);
    expect(fs.customers.filter((c) => !c.ownerId && !c.sisterCompany).map((c) => c.code)).toEqual(['FSC-102', 'FSC-103']);
  });

  it('sets the demo channels: Lulu → Lulu, walk-in and retail → Retail, the rest Institutional', () => {
    const channels = Object.fromEntries(db().customers.map((c) => [c.code, channelOf(c)]));
    expect(channels).toEqual({
      'CUST-001': 'INSTITUTIONAL', 'CUST-002': 'INSTITUTIONAL', 'CUST-003': 'RETAIL', 'CUST-004': 'LULU', 'CUST-005': 'INSTITUTIONAL',
      'CUST-006': 'RETAIL', 'CUST-007': 'INSTITUTIONAL', 'CUST-008': 'INSTITUTIONAL', 'SIS-FS': 'INSTITUTIONAL',
    });
    // A book without stored channels falls back on the customer type (and a Lulu name).
    expect(inferChannel({ customerType: 'SUPERMARKET', name: 'LULU HYPERMARKET TVM' })).toBe('LULU');
    expect(inferChannel({ customerType: 'WALKIN', name: 'CASH SALES' })).toBe('RETAIL');
    expect(inferChannel({ customerType: 'SUPERMARKET', name: 'Big Bazaar' })).toBe('INSTITUTIONAL');
    expect(searchCustomers('lulu')[0]).toMatchObject({ channel: 'LULU', seriesPrefix: 'CLU', owner: { name: 'Vishnu' } });
  });
});

describe('the channel picks the invoice series', () => {
  it('issues CLU-00001 to Lulu while the CW and CR counters stay where the demo script expects them', () => {
    const lulu = pickedOrder('cust-004', 'item-fort-sun', 1, 180);
    const sea = pickedOrder('cust-005', 'item-fort-sun', 3, 180);
    const jade = pickedOrder('cust-003', 'item-fort-sun', 2, 180);
    const t = loadAndRelease({ vehicleId: 'veh-tata-ace', driverId: 'usr-suresh', routeName: 'r', stops: [{ orderId: jade, priority: 1 }, { orderId: sea, priority: 2 }, { orderId: lulu, priority: 3 }] }, ANJALI);
    expect(t.generatedInvoices.map((g) => g.invoiceNo)).toEqual(['CR-03009/26-27', 'CW-05696/26-27', 'CLU-00001/26-27']);
    expect(db().series).toMatchObject({ INST: 5697, RET: 3010, LULU: 2 });
    expect(counterSale('cust-006').invoiceNo).toBe('CR-03010/26-27'); // walk-in: Retail
  });

  it('lets billing bill one order on another channel with a reason (audited); the series follows the order', () => {
    expect(() => counterSale('cust-005', 1, { channel: 'LULU' })).toThrow(/Give a reason for billing Hotel Sea Pearl as Lulu/);
    const sale = counterSale('cust-005', 1, { channel: 'RETAIL', channelReason: 'Walked in, paid cash at the counter' });
    expect(sale).toMatchObject({ invoiceNo: 'CR-03009/26-27', channel: 'RETAIL', channelReason: 'Walked in, paid cash at the counter' });
    expect(lastEvent('ORDER_CHANNEL_SET')).toMatchObject({ orderId: sale.id, detail: expect.stringMatching(/billed as Retail \(series CR\) instead of Institutional: Walked in/) });
    // The customer's own channel needs no reason and writes no extra entry.
    const before = db().audit.filter((e) => e.action === 'ORDER_CHANNEL_SET').length;
    expect(counterSale('cust-005', 1, { channel: 'INSTITUTIONAL' })).toMatchObject({ invoiceNo: 'CW-05696/26-27', channelReason: null });
    expect(db().audit.filter((e) => e.action === 'ORDER_CHANNEL_SET')).toHaveLength(before);
  });

  it('keeps the override on a draft through submission and release', () => {
    const id = pickedOrder('cust-001', 'item-fort-sun', 1, 180, { channel: 'LULU', channelReason: 'Lulu franchise order placed through Seabreeze' });
    const t = loadAndRelease({ vehicleId: 'veh-tata-ace', driverId: 'usr-suresh', routeName: 'r', stops: [{ orderId: id, priority: 1 }] }, ANJALI);
    expect(t.generatedInvoices[0].invoiceNo).toBe('CLU-00001/26-27');
  });

  it('lets billing or the supervisor change a customer default channel (audited), never the sister company', () => {
    expect(() => setCustomerChannel('cust-002', { channel: 'RETAIL', reason: 'x' }, ANJALI)).toThrow(/reason/);
    expect(() => setCustomerChannel('cust-002', { channel: 'RETAIL', reason: 'Now buys over the counter' }, MANOJ)).toThrow(/Only billing or the supervisor/);
    setCustomerChannel('cust-002', { channel: 'RETAIL', reason: 'Now buys over the counter' }, ANJALI);
    expect(customer('cust-002')).toMatchObject({ channel: 'RETAIL', channelSource: 'MANUAL' });
    expect(lastEvent('CUSTOMER_CHANNEL_CHANGED')).toMatchObject({ detail: 'ABC Food Services: channel Institutional → Retail (series CR): Now buys over the counter', refs: { customerId: 'cust-002' } });
    expect(() => setCustomerChannel('cust-sister-fs', { channel: 'RETAIL', reason: 'test reason' }, ARUN)).toThrow(/always billed on the institutional series/);
  });

  it('sets the default price level from the channel (A3: Lulu → the Lulu list)', () => {
    expect(channelPriceLevel({ defaultPriceLevel: 'INSTITUTIONAL' }, 'INSTITUTIONAL')).toBe('INSTITUTIONAL');
    expect(channelPriceLevel({ defaultPriceLevel: 'INSTITUTIONAL' }, 'RETAIL')).toBe('Cash & Carry');
    expect(channelPriceLevel({ defaultPriceLevel: 'Cash & Carry' }, 'LULU')).toBe('Lulu');
    expect(CHANNEL_SERIES).toEqual({ INSTITUTIONAL: 'INST', RETAIL: 'RET', LULU: 'LULU' });
  });

  it('issues FLU in Food Solutions for a Lulu-channel order', () => {
    resetDb(buildSeed(undefined, 'FS'));
    const sale = orders.createCounterSale(
      { customerId: 'cust-102', channel: 'LULU', channelReason: 'Lulu Trivandrum, billed through the bakery', priceLevel: 'Cash & Carry', deliveryRequired: false, paymentMode: 'CASH', submitToInventory: false, items: [{ itemId: 'item-fort-sun', godownId: 'gdn-ptt', quantity: 1, unitPrice: 180 }] },
      { components: [{ mode: 'CASH', amount: 189 }] },
      ANJALI,
    );
    expect(sale.invoiceNo).toBe('FLU-00001/26-27');
  });

  it('numbers the demo history’s Lulu invoices CLU-H… so CLU-00001 is still next', () => {
    const demo = buildDemoSeed();
    const lulu = demo.orders.filter((o) => o.customerId === 'cust-004').map((o) => o.invoiceNo!);
    expect(lulu.length).toBeGreaterThan(0);
    expect(lulu.every((n) => /^CLU-H\d{4}\/\d{2}-\d{2}$/.test(n))).toBe(true);
    expect(demo.series).toMatchObject({ INST: 5696, RET: 3009, LULU: 1 });
    expect(demo.orders.filter((o) => o.customerId !== 'cust-004').every((o) => /^C[WR]-\d{5}\//.test(o.invoiceNo!))).toBe(true);
  });
});

describe('collection owners', () => {
  it('assigns one customer or many (supervisor, with a reason); each change is audited and waits for A5 in Tally', () => {
    expect(() => assignOwner({ customerIds: ['cust-003'], ownerId: 'own-lekha', reason: 'New area' }, ANJALI)).toThrow(/Only the supervisor/);
    expect(() => assignOwner({ customerIds: ['cust-003'], ownerId: 'own-lekha', reason: '' }, ARUN)).toThrow(/reason/);
    expect(() => assignOwner({ customerIds: ['cust-sister-fs'], ownerId: 'own-lekha', reason: 'test reason' }, ARUN)).toThrow(/sister company/);
    const r = assignOwner({ customerIds: ['cust-003', 'cust-008', 'cust-001'], ownerId: 'own-lekha', reason: 'Lekha takes the city route' }, ARUN);
    expect(r).toMatchObject({ changed: 2, unchanged: 1, owner: { name: 'Lekha' } });
    expect(customer('cust-003')).toMatchObject({ ownerId: 'own-lekha', tallyGroup: 'Sundry Debtors', tallyGroupPending: 'LEKHA' });
    const entries = db().audit.filter((e) => e.action === 'CUSTOMER_OWNER_CHANGED');
    expect(entries.map((e) => e.refs?.customerId)).toEqual(['cust-003', 'cust-008']);
    expect(entries[0].detail).toBe('THE JADE WOK: collection owner Unassigned → Lekha (bulk, 3 customers); Tally group Sundry Debtors → LEKHA at the next sync (A5): Lekha takes the city route');
    // Back to where Tally has it: nothing pending any more.
    assignOwner({ customerIds: ['cust-003'], ownerId: null, reason: 'Moved back' }, ARUN);
    expect(customer('cust-003')).toMatchObject({ ownerId: null, tallyGroupPending: null });
    expect(lastEvent('CUSTOMER_OWNER_CHANGED').detail).toMatch(/Lekha → Unassigned; Tally group stays Sundry Debtors: Moved back/);
  });

  it('totals receivables and overdue by owner (Unassigned last, the sister ledger left out) and filters by owner', () => {
    const rows = listReceivables();
    const totals = totalsByOwner(db(), rows);
    expect(totals.map((t) => [t.name, t.customers, t.outstanding])).toEqual([
      ['Billing counter', 0, 0],
      ['Divya', 2, 235400],
      ['Lekha', 2, 778223],
      ['Vishnu · Sales', 1, 1420000],
      ['Unassigned', 2, 50835],
    ]);
    expect(totals.reduce((s, t) => s + t.outstanding, 0)).toBe(db().customers.reduce((s, c) => s + c.currentOutstanding, 0));
    expect(rows.filter((r) => matchesOwner(r.customer, UNASSIGNED)).map((r) => r.customer.code).sort()).toEqual(['CUST-003', 'CUST-008']);
    expect(rows.filter((r) => matchesOwner(r.customer, 'own-divya')).map((r) => r.customer.code).sort()).toEqual(['CUST-005', 'CUST-007']);
    expect(listOwners().unassigned.customerCount).toBe(2);
    // The MD dashboard shows the same split (owners with nothing due are left out).
    expect(buildDashboard(db()).byOwner.map((t) => [t.name, t.outstanding, t.overdue > 0])).toEqual([
      ['Divya', 235400, true],
      ['Lekha', 778223, true],
      ['Vishnu · Sales', 1420000, true],
      ['Unassigned', 50835, false],
    ]);
  });

  it('filters the receivables ageing and the collections register by owner, with totals by owner in the CSV', () => {
    const all = buildReport(db(), { report: 'AGEING', from: today, to: today });
    expect(all.byOwner!.labels).toEqual(['Customers', 'Outstanding', 'Overdue']);
    expect(all.byOwner!.rows.map((r) => [r.owner, r.count, r.amount])).toEqual([
      ['Billing counter', 0, 0],
      ['Divya', 2, 235400],
      ['Lekha', 2, 778223],
      ['Vishnu · Sales', 1, 1420000],
      ['Unassigned', 2, 50835],
    ]);
    const lekha = buildReport(db(), { report: 'AGEING', from: today, to: today, owner: 'own-lekha' });
    expect((lekha.rows as { customer: string; owner: string }[]).map((r) => [r.customer, r.owner])).toEqual([
      ['SEABREEZE CAFE - UD', 'Lekha'], // most overdue first
      ['ABC Food Services', 'Lekha'],
    ]);
    expect(lekha.byOwner!.rows).toEqual([{ owner: 'Lekha', count: 2, amount: 778223, overdue: lekha.totals.overdue }]);
    const csv = reportCsv(lekha);
    expect(csv).toContain('TOTALS BY COLLECTION OWNER,Customers,Outstanding,Overdue');
    expect(csv).toMatch(/\r?\nLekha,2,778223\.00,/);
    // Collections: a payment from a Divya customer shows under Divya.
    counterSale('cust-005');
    const coll = buildReport(db(), { report: 'COLLECTIONS', from: today, to: today, owner: 'own-divya' });
    expect((coll.rows as { customer: string; owner: string }[]).map((r) => [r.customer, r.owner])).toEqual([['Hotel Sea Pearl', 'Divya']]);
    expect(buildReport(db(), { report: 'COLLECTIONS', from: today, to: today, owner: UNASSIGNED }).rows).toHaveLength(0);
  });

  it('links an owner to one staff member (supervisor; audited), who gets "My customers"', () => {
    expect(() => setOwnerStaff('own-lekha', { staffUserId: 'usr-divya' }, ARUN)).toThrow(/already linked to Divya/);
    setOwnerStaff('own-lekha', { staffUserId: ANJALI }, ARUN);
    expect(listOwners().owners.find((o) => o.id === 'own-lekha')).toMatchObject({ staff: { fullName: 'Anjali M (Billing)' }, customerCount: 2 });
    expect(lastEvent('OWNER_STAFF_LINKED').detail).toBe('Collection owner Lekha linked to Anjali M (Billing)');
    setOwnerStaff('own-lekha', { staffUserId: null }, ARUN);
    expect(lastEvent('OWNER_STAFF_LINKED').detail).toBe('Collection owner Lekha unlinked from Anjali M (Billing)');
    expect(() => setOwnerStaff('own-lekha', { staffUserId: ANJALI }, DIVYA)).toThrow(/Only the supervisor/);
  });
});

describe('World Market items', () => {
  it('posts Main stock to the plain item and World Market stock to the WM- item', () => {
    const main = { tallyPosting: 'MAIN_LOCATION' as const };
    const wm = { tallyPosting: 'WM_ITEMS' as const };
    expect(tallyNameAt(item('item-mcc-9mm'), main)).toBe('MCCAIN FRENCH FRIES 9 MM-KG');
    expect(tallyNameAt(item('item-mcc-9mm'), wm)).toBe('WM-MCCAIN FRENCH FRIES 9 MM-KG');
    expect(tallyNameAt(item('item-ctl1001'), wm)).toBe('WM-Chicken Breast Boneless 2kg'); // no WM- item yet: A5 creates it
    expect(tallyNameAt(item('item-wm-peas'), main)).toBeNull();
    expect(wmNameKey("WM-FRUITOMAN'S 8X8 SAUCE - 200 GM".replace(/^WM-/, ''))).toBe(wmNameKey("FRUITOMAN'S 8X8 SAUCE-200 GM"));
  });

  it('lists every link for review, flagged first, with products that hold World Market stock but have no WM- item', () => {
    const v = worldMarketLinks();
    expect(v).toMatchObject({ applies: true, counts: { EXACT: 2, NORMALISED: 1, MANUAL: 0, WM_ONLY: 1, NONE: 5, check: 1 } });
    expect(v.rows[0]).toMatchObject({ link: 'NORMALISED', check: true, item: { sku: 'FRUIT-88' }, wmTallyName: "WM-FRUITOMAN'S 8X8 SAUCE - 200 GM", stockMain: 150, stockWm: 90 });
    resetDb(buildSeed(undefined, 'FS'));
    expect(worldMarketLinks()).toMatchObject({ applies: false, rows: [] });
  });

  it('confirms a flagged link (supervisor; audited)', () => {
    expect(() => confirmWmLink('item-fruit-88', ANJALI)).toThrow(/Only the supervisor/);
    confirmWmLink('item-fruit-88', ARUN);
    expect(item('item-fruit-88').wmCheck).toBe(false);
    expect(lastEvent('WM_LINK_CONFIRMED').detail).toMatch(/FRUITOMAN'S 8X8 SAUCE-200 GM: World Market item WM-FRUITOMAN'S 8X8 SAUCE - 200 GM confirmed as its twin/);
    expect(() => confirmWmLink('item-fruit-88', ARUN)).toThrow(/not waiting for a check/);
  });

  it('unlinks a twin into a World Market-only product with the World Market stock, only before that stock is used', () => {
    expect(() => unlinkWm('item-mcc-9mm', { reason: '' }, ARUN)).toThrow(/reason/);
    const p = unlinkWm('item-mcc-9mm', { reason: 'Different pack size at World Market' }, ARUN);
    expect(p).toMatchObject({ name: 'MCCAIN FRENCH FRIES 9 MM-KG (WM)', sku: 'MCC-9MM-WM', tallyName: null, wmTallyName: 'WM-MCCAIN FRENCH FRIES 9 MM-KG', wmLink: 'WM_ONLY', shortCode: null });
    expect(db().batches.filter((b) => b.itemId === p.id).map((b) => [b.godownId, b.qtyPhysical])).toEqual([['gdn-wm', 340]]);
    expect(db().batches.filter((b) => b.itemId === 'item-mcc-9mm').map((b) => b.godownId)).toEqual(['gdn-chk']);
    expect(item('item-mcc-9mm')).toMatchObject({ wmTallyName: null, wmLink: null });
    expect(db().prices.filter((x) => x.itemId === p.id).map((x) => x.unitPrice)).toEqual([135, 141, 148, 138]); // A3: + Lulu
    expect(lastEvent('WM_LINK_REMOVED').detail).toMatch(/is now a World Market-only product with the World Market stock; Different pack size/);

    // FORT-SUN's World Market stock is on an order: it can no longer be unlinked.
    orders.createOrder({ customerId: 'cust-005', priceLevel: 'Cash & Carry', deliveryRequired: true, paymentMode: 'CASH', submitToInventory: true, items: [{ itemId: 'item-fort-sun', godownId: 'gdn-wm', quantity: 2, unitPrice: 180 }] }, ANJALI);
    expect(itemUsage(db(), 'item-fort-sun', new Set(['gdn-wm']))).toEqual(['1 order(s)', 'reserved or quarantined stock']);
    expect(() => unlinkWm('item-fort-sun', { reason: 'test reason' }, ARUN)).toThrow(/already used by 1 order\(s\), reserved or quarantined stock/);
  });

  it('links a World Market-only product to a main product: same unit and GST, target not already linked', () => {
    expect(() => linkWm('item-wm-peas', { targetItemId: 'item-mcc-9mm' }, ARUN)).toThrow(/already linked to WM-MCCAIN/);
    expect(() => linkWm('item-wm-peas', { targetItemId: 'item-milk-uht' }, ARUN)).toThrow(/Units differ: WM-GREEN PEAS FROZEN\/PAGRO\/1KG is in Kg, MILKY MIST UHT CREAM 1LTR in Nos/);
    expect(() => linkWm('item-mcc-9mm', { targetItemId: 'item-exp-test' }, ARUN)).toThrow(/not a World Market-only product/);
    expect(() => linkWm('item-wm-peas', { targetItemId: 'item-exp-test' }, ANJALI)).toThrow(/Only the supervisor/);
    // A different GST rate is refused too.
    const db0 = db();
    resetDb({ ...db0, items: db0.items.map((i) => (i.id === 'item-exp-test' ? { ...i, gstRate: 12 } : i)) });
    expect(() => linkWm('item-wm-peas', { targetItemId: 'item-exp-test' }, ARUN)).toThrow(/GST rates differ: WM-GREEN PEAS FROZEN\/PAGRO\/1KG 5%, PAGRO GREEN PEAS-1KG \(Near-Expiry Alert\) 12%/);
    resetDb(db0);
    const linked = linkWm('item-wm-peas', { targetItemId: 'item-exp-test' }, ARUN);
    expect(linked).toMatchObject({ wmTallyName: 'WM-GREEN PEAS FROZEN/PAGRO/1KG', wmLink: 'MANUAL', wmCheck: false });
    expect(db().items.some((i) => i.id === 'item-wm-peas')).toBe(false);
    expect(db().prices.some((p) => p.itemId === 'item-wm-peas')).toBe(false);
    expect(db().batches.filter((b) => b.itemId === 'item-exp-test').map((b) => [b.godownId, b.batchNumber, b.qtyPhysical])).toEqual([
      ['gdn-chk', 'EXP-BATCH-09', 8],
      ['gdn-wm', 'GPW-301', 24],
    ]);
    expect(lastEvent('WM_LINK_ADDED').detail).toMatch(/WM-GREEN PEAS FROZEN\/PAGRO\/1KG linked to PAGRO GREEN PEAS-1KG \(Near-Expiry Alert\): its World Market stock \(24 Kg\)/);
    expect(worldMarketLinks().counts).toMatchObject({ MANUAL: 1, WM_ONLY: 0, NONE: 5 });
  });

  it('on the demo with 30 days of history (Scenario 20): the WM-only peas link by hand; a used twin cannot be unlinked', () => {
    resetDb(buildDemoSeed());
    expect(() => unlinkWm('item-mcc-9mm', { reason: 'Try it' }, ARUN)).toThrow(/World Market stock is already used by \d+ order\(s\)/);
    confirmWmLink('item-fruit-88', ARUN);
    linkWm('item-wm-peas', { targetItemId: 'item-exp-test' }, ARUN);
    expect(worldMarketLinks().counts).toMatchObject({ EXACT: 2, NORMALISED: 1, MANUAL: 1, WM_ONLY: 0, NONE: 5, check: 0 });
  });

  it('never stocks a World Market-only product at Main (transfer, opening import)', () => {
    expect(() =>
      createTransfer({ fromGodownId: 'gdn-wm', toGodownId: 'gdn-chk', vehicleId: 'veh-dost', takenFromYardId: 'yard-3', distanceKm: 4, lines: [{ batchId: 'batch-gpw-301', qty: 2 }] }, MANOJ),
    ).toThrow(/exists in Tally only as World Market stock/);
    const p = opening.previewOpening('STOCK', 'item,godown,qty,rate\nWM-PEAS,GDN-CHK,5,84\nWM-MCCAIN FRENCH FRIES 9 MM-KG,GDN-CHK,5,117\nWM-MCCAIN FRENCH FRIES 9 MM-KG,GDN-WM,5,117');
    expect(p.rows.map((r) => [r.ok, r.error])).toEqual([
      [false, 'WM-GREEN PEAS FROZEN/PAGRO/1KG is World Market stock: use the World Market godown'],
      [false, 'WM-MCCAIN FRENCH FRIES 9 MM-KG is World Market stock: use the World Market godown'],
      [true, null],
    ]);
    expect(p.rows[2].cells[0]).toBe('MCCAIN FRENCH FRIES 9 MM-KG');
  });

  it('sends a sale shipped from World Market to the sister with the WM- name, matched to the plain product there', () => {
    counterSale('cust-sister-fs', 2, {}, 'gdn-wm');
    const inv = incomingFor('FS', 'demo')[0];
    expect(inv.lines[0]).toMatchObject({ sku: 'FORT-SUN', tallyName: 'WM-FORTUNE FRYOLA SUN 1 LTR' });
    resetDb(buildSeed(undefined, 'FS'));
    expect(intercompany.matchIncomingItem(db().items, { sku: 'X-1', name: 'Fryola', tallyName: 'WM-FORTUNE FRYOLA SUN 1 LTR' })?.id).toBe('item-fort-sun');
  });
});

describe('item master: brands, categories, dormant items', () => {
  it('filters by brand and category and hides dormant items from billing unless asked', () => {
    setItemDormant('item-exp-test', { dormant: true, reason: 'Season over' }, ARUN);
    expect(lastEvent('ITEM_MARKED_DORMANT').detail).toBe('PAGRO GREEN PEAS-1KG (Near-Expiry Alert) (EXP-TEST) marked dormant: hidden from billing search: Season over');
    const items = db().items;
    expect(filterItems(items, { brand: 'CHOICE FARMS' }).map((i) => i.sku)).toEqual(['CTL1001', 'CTL1002', 'SAUS-500']); // A3: + the sausages
    expect(filterItems(items, { category: 'SAUCES' }).map((i) => i.sku)).toEqual(['FRUIT-88', 'CUIS-MAYO']);
    expect(filterItems(items, { showDormant: false }).some((i) => i.sku === 'EXP-TEST')).toBe(false);
    expect(filterItems(items, { showDormant: true }).some((i) => i.sku === 'EXP-TEST')).toBe(true);
    expect(itemFacets(items).dormant).toBe(1);
    expect(() => setItemDormant('item-exp-test', { dormant: false }, ANJALI)).toThrow(/Only the supervisor/);
    setItemDormant('item-exp-test', { dormant: false }, ARUN);
    expect(lastEvent('ITEM_MARKED_ACTIVE').detail).toBe('PAGRO GREEN PEAS-1KG (Near-Expiry Alert) (EXP-TEST) marked active');
  });
});

/** A synthetic dataset in the builder's v2 format — no client data. */
function syntheticDataset(): RealDataset {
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
    godowns: [
      { code: 'MAIN', name: 'Main', tallyName: 'Main Location', tallyPosting: 'MAIN_LOCATION' },
      { code: 'WM', name: 'World Market', tallyName: 'Main Location (WM- items)', tallyPosting: 'WM_ITEMS' },
    ],
    series: { INST: { voucherType: 'I', last: 100, lastNo: null, lastDate: null }, RET: { voucherType: 'R', last: 20, lastNo: null, lastDate: null }, LULU: { voucherType: 'L', last: 5, lastNo: null, lastDate: null }, CN: { voucherType: 'C', last: 9, lastNo: null, lastDate: null } },
    units: [{ name: 'Nos', decimals: 3 }],
    items: [
      it({ tallyName: 'GAMMA SAUCE 1KG', name: 'GAMMA SAUCE 1KG', brand: 'GAMMA', category: 'SAUCES', rate: 90, estQty: 6, estQtyWm: 2, wmTallyName: 'WM- GAMMA SAUCE 1KG', wmLink: 'EXACT' }),
      it({ tallyName: 'DELTA WHIP-KG', name: 'DELTA WHIP-KG', estQty: 0, estQtyWm: 3, wmTallyName: 'WM-DELTA WHIP - KG', wmLink: 'NORMALISED' }),
      it({ tallyName: null, name: 'EPSILON PATTY', estQtyWm: 4, wmTallyName: 'WM-EPSILON PATTY', wmLink: 'WM_ONLY', wmNote: null }),
      it({ tallyName: 'ZETA OLD STOCK', name: 'ZETA OLD STOCK', dormant: true }),
    ],
    customers: [
      { ...party('LULU TEST MALL'), customerType: 'SUPERMARKET', priceLevel: 'Cash & Carry', seenInSamples: true, channel: 'LULU', channelSource: 'SAMPLES', ownerGroup: 'OWNER ONE' },
      { ...party('CORNER STORES'), customerType: 'HORECA', priceLevel: 'Cash & Carry', seenInSamples: false, channel: 'RETAIL', channelSource: 'GROUP', ownerGroup: null },
      { ...party('HOTEL QUIET'), customerType: 'HORECA', priceLevel: 'INSTITUTIONAL', seenInSamples: false, channel: 'INSTITUTIONAL', channelSource: 'DEFAULT', ownerGroup: null },
    ],
    suppliers: [],
    owners: [{ tallyGroup: 'OWNER ONE', name: 'Owner one', title: 'Accountant' }],
    banks: [],
    expenseHeads: [],
    samples: { days: 17, from: '20260401', to: '20261002', salesVouchers: 10, estimateDays: 10 },
  };
}

describe('real-data book (synthetic v2 dataset)', () => {
  it('keeps one product per twin with Tally names per godown, splits the estimate, flags normalised links and dormant items', () => {
    const real = buildRealBook(syntheticDataset(), new Date('2026-11-03T06:00:00Z'));
    expect(real.items.map((i) => [i.name, i.tallyName, i.wmTallyName, i.wmLink, !!i.wmCheck, !!i.dormant])).toEqual([
      ['GAMMA SAUCE 1KG', 'GAMMA SAUCE 1KG', 'WM- GAMMA SAUCE 1KG', 'EXACT', false, false],
      ['DELTA WHIP-KG', 'DELTA WHIP-KG', 'WM-DELTA WHIP - KG', 'NORMALISED', true, false],
      ['EPSILON PATTY', null, 'WM-EPSILON PATTY', 'WM_ONLY', false, false],
      ['ZETA OLD STOCK', 'ZETA OLD STOCK', null, null, false, true],
    ]);
    const stock = (name: string) => real.batches.filter((b) => b.itemId === real.items.find((i) => i.name === name)!.id).map((b) => [b.godownId, b.qtyPhysical, b.source]);
    expect(stock('GAMMA SAUCE 1KG')).toEqual([['gdn-main', 6, 'ESTIMATE'], ['gdn-wm', 2, 'ESTIMATE']]);
    expect(stock('DELTA WHIP-KG')).toEqual([['gdn-wm', 3, 'ESTIMATE']]);
    expect(stock('EPSILON PATTY')).toEqual([['gdn-wm', 4, 'ESTIMATE']]);
    expect(real.items[0]).toMatchObject({ brand: 'GAMMA', category: 'SAUCES' });
  });

  it('maps channels (with their source) and owners from the Sundry Debtors sub-groups; Lulu continues CLU from Tally', () => {
    const real = buildRealBook(syntheticDataset(), new Date('2026-11-03T06:00:00Z'));
    expect(real.owners).toEqual([{ id: 'own-r01', name: 'Owner one', title: 'Accountant', tallyGroup: 'OWNER ONE', staffUserId: null }]);
    expect(real.customers.map((c) => [c.name, c.channel, c.channelSource, c.ownerId])).toEqual([
      ['LULU TEST MALL', 'LULU', 'SAMPLES', 'own-r01'],
      ['CORNER STORES', 'RETAIL', 'GROUP', null],
      ['HOTEL QUIET', 'INSTITUTIONAL', 'DEFAULT', null],
    ]);
    resetDb(real);
    const sale = orders.createCounterSale(
      { customerId: real.customers[0].id, priceLevel: 'Cash & Carry', deliveryRequired: false, paymentMode: 'CASH', submitToInventory: false, items: [{ itemId: real.items[0].id, godownId: 'gdn-wm', quantity: 1, unitPrice: 90 }] },
      { components: [{ mode: 'CASH', amount: 95 }] },
      ANJALI,
    );
    expect(sale.invoiceNo).toBe('CLU-00006/26-27');
  });
});
