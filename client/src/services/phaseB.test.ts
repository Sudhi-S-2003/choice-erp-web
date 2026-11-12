// Phase B: activity log (Module L), reports with CSV export (Module K) and godown alerts
// (testing-and-demo-script.md §11–§13).
import { beforeEach, describe, expect, it } from 'vitest';
import { buildDemoSeed } from '../data/demoHistory';
import { buildSeed } from '../data/seed';
import { round2 } from '../lib/calc';
import { BOM, csvCell, csvFileName, csvNumber, toCsv } from '../lib/csv';
import { ACTIONS, activityCsv, activityLog, activityRows, filterActivity, orderTransitions } from './activity';
import { inventoryAlerts } from './alerts';
import { recordCollection } from './collections';
import { raisePetty } from './officeCash';
import { closeCounter, receiveHandover } from './counter';
import { buildDashboard, periodStart, type DashboardPeriod } from './dashboard';
import { getDb, resetDb } from './db';
import * as dispatch from './dispatch';
import { FLOAT, loadAndRelease, openToday } from './testkit';
import * as inventory from './inventory';
import * as orders from './orders';
import { localDate } from './orders';
import { buildReport, damageRegister, receivablesAgeing, reportCsv, salesRegister, type AgeingRow, type ReportId } from './reports';
import { updateSettings } from './settings';
import type { Database } from '../types';

const BILLING = 'usr-anjali';
const GODOWN = 'usr-manoj';
const POD = 'data:image/jpeg;base64,AAAA';
const DAY_MS = 24 * 60 * 60 * 1000;

const verifyAll = (id: string) =>
  inventory.verifyOrder(id, { verificationResults: orders.getOrder(id).items.map((l) => ({ orderItemId: l.id, verifiedQty: l.requestedQty, isDiscrepancy: false })) }, GODOWN);

/** Minimal RFC 4180 reader, to prove what the writer produces parses back to the same cells. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = text.startsWith(BOM) ? 1 : 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r' && text[i + 1] === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      i++;
    } else cell += ch;
  }
  return rows;
}

/** Counter sale + collection + COD delivery trip + handover + closing + damage + settings: every Phase A action once. */
function runDay() {
  orders.createCounterSale(
    {
      customerId: 'cust-006', priceLevel: 'Cash & Carry', deliveryRequired: false, paymentMode: 'CASH', submitToInventory: false,
      items: [{ itemId: 'item-fruit-88', godownId: 'gdn-chk', quantity: 2, unitPrice: 28.8 }, { itemId: 'item-2m-white', godownId: 'gdn-chk', quantity: 1, unitPrice: 257.14 }],
    },
    { components: [{ mode: 'CASH', amount: 168 }, { mode: 'UPI', amount: 200, reference: 'UPI/1' }] },
    BILLING,
  );
  recordCollection({ customerId: 'cust-007', allocation: 'OLDEST_FIRST', components: [{ mode: 'CASH', amount: 30000 }, { mode: 'CHEQUE', amount: 50000, reference: '004512' }] }, BILLING);
  const box = orders.createOrder(
    { customerId: 'cust-003', priceLevel: 'Cash & Carry', deliveryRequired: true, paymentMode: 'CASH', submitToInventory: true, items: [{ itemId: 'item-fort-sun', godownId: 'gdn-chk', quantity: 10, unitPrice: 180 }] },
    BILLING,
  );
  verifyAll(box.id);
  const trip = loadAndRelease({ vehicleId: 'veh-dost', driverId: 'usr-rajesh', routeName: 'Central', stops: [{ orderId: box.id, priority: 1 }] }, BILLING);
  dispatch.startTrip(trip.tripId, { startOdometer: 62890, takenFromYardId: 'yard-3' }, 'usr-rajesh');
  dispatch.deliverOrder(box.id, { podPhotoUrl: POD, receiverName: 'Owner', collection: [{ mode: 'CASH', amount: 1000 }, { mode: 'UPI', amount: 890, reference: 'UPI/88213' }] }, 'usr-rajesh');
  dispatch.completeTrip(trip.tripId, { endOdometer: 62912, parkedAtYardId: 'yard-3' }, 'usr-rajesh');
  receiveHandover({ tripId: trip.tripId, amount: 1000 }, BILLING);
  inventory.logDamage({ godownId: 'gdn-chk', batchId: 'batch-exp-batch-09', quantity: 2, category: 'CARTON_CRUSHED', remarks: 'Dropped, "two" packs, split' }, GODOWN);
  updateSettings({ creditWarnPct: 75, overdueGraceDays: 30, ewayThreshold: 0, nearExpiryDays: 30 }, 'usr-arun');
  openToday();
  // C2: expected = ₹168 + ₹30,000 + ₹1,000 = ₹31,168 collected cash (the float is set aside); 62 × ₹500 is ₹168 short.
  closeCounter({ floatDenominations: FLOAT, denominations: { 500: 62 }, notes: 'Short — checked against the day book' }, BILLING);
  return { boxId: box.id, tripId: trip.tripId, tripNumber: trip.tripNumber };
}

beforeEach(() => resetDb(buildSeed()));

describe('CSV helper', () => {
  it('quotes commas, quotes and line breaks, and keeps ₹ as UTF-8 text', () => {
    expect(csvCell('plain')).toBe('plain');
    expect(csvCell('Kazhakkoottam, Technopark')).toBe('"Kazhakkoottam, Technopark"');
    expect(csvCell('2" pipe')).toBe('"2"" pipe"');
    expect(csvCell('line 1\nline 2')).toBe('"line 1\nline 2"');
    expect(csvCell('cr\rlf')).toBe('"cr\rlf"');
    expect(csvCell('₹1,250.00 short')).toBe('"₹1,250.00 short"');
    expect(csvCell('₹500')).toBe('₹500');
    expect(csvCell(null)).toBe('');
    expect(csvCell(undefined)).toBe('');
    expect(csvCell(true)).toBe('Yes');
  });

  it('writes ₹ amounts as plain decimals, quantities without padding', () => {
    expect(csvNumber(286223)).toBe('286223.00');
    expect(csvNumber(1234.5)).toBe('1234.50');
    expect(csvNumber(-0.004)).toBe('0.00');
    expect(csvNumber(-100)).toBe('-100.00');
    expect(csvNumber(17, null)).toBe('17');
    expect(csvNumber(2.375, null)).toBe('2.375');
    expect(csvNumber(8.5, null)).toBe('8.5');
    expect(csvNumber(3, 0)).toBe('3');
    expect(csvNumber(Number.NaN)).toBe('');
    expect(csvCell(-100)).toBe('-100.00'); // numbers are never mistaken for formulas
  });

  it('neutralises spreadsheet formulas in text', () => {
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell('+91 98470')).toBe("'+91 98470");
    expect(csvCell('-5 short')).toBe("'-5 short");
    expect(csvCell('@sum')).toBe("'@sum");
  });

  it('starts with a BOM, ends lines with CRLF and parses back to the same cells', () => {
    const cells = [
      ['CW-05696/26-27', 'ABC, "The" Bakers', 'Line\nbreak', 10353, 0.5, 2.375],
      ['CR-03008/26-27', 'ദിവ്യ ₹', '', -1, 0, 17],
    ];
    const csv = toCsv(['Invoice', 'Customer', 'Note', 'Total', 'Round-off', 'Qty'], cells, [undefined, undefined, undefined, 2, 2, null]);
    expect(csv.startsWith(BOM)).toBe(true);
    expect(csv.endsWith('\r\n')).toBe(true);
    expect(csv.split('\r\n')).toHaveLength(4); // header, 2 rows, trailing empty
    expect(parseCsv(csv)).toEqual([
      ['Invoice', 'Customer', 'Note', 'Total', 'Round-off', 'Qty'],
      ['CW-05696/26-27', 'ABC, "The" Bakers', 'Line\nbreak', '10353.00', '0.50', '2.375'],
      ['CR-03008/26-27', 'ദിവ്യ ₹', '', '-1.00', '0.00', '17'],
    ]);
  });

  it('names files after the report and range', () => {
    expect(csvFileName('Sales register', '2026-10-01', '2026-10-13')).toBe('sales-register_2026-10-01_to_2026-10-13.csv');
    expect(csvFileName('HSN-wise tax summary', '2026-10-13', '2026-10-13')).toBe('hsn-wise-tax-summary_2026-10-13.csv');
    expect(csvFileName('Stock position', '2026-10-13')).toBe('stock-position_2026-10-13.csv');
  });
});

describe('reports reconcile with the source data and the MD dashboard', () => {
  const now = new Date();
  const today = localDate(now);
  let db: Database;
  const report = (id: ReportId, period: DashboardPeriod = 'MTD') => buildReport(db, { report: id, from: periodStart(period, now), to: today }, now);

  beforeEach(() => {
    resetDb(buildDemoSeed(now));
    runDay();
    db = getDb() as Database;
  });

  it('sales register: every invoice once, and each row adds up', () => {
    const rows = salesRegister(db, '2000-01-01', today);
    const invoiced = db.orders.filter((o) => o.invoiceNo && o.invoicedAt && o.status !== 'CANCELLED');
    expect(rows).toHaveLength(invoiced.length);
    expect(new Set(rows.map((r) => r.invoiceNo)).size).toBe(rows.length);
    for (const r of rows) expect(round2(r.taxable + r.cgst + r.sgst + r.igst + r.freight + r.roundOff), r.invoiceNo).toBe(r.total);
    expect(rows.some((r) => r.igst > 0) || rows.every((r) => r.placeOfSupply.startsWith('32'))).toBe(true);
  });

  it('sales totals match the dashboard for today, month to date and every period split', () => {
    const d = buildDashboard(db, 'L30', now);
    expect(report('SALES', 'TODAY').totals.total).toBe(d.kpis.salesToday);
    expect(report('SALES', 'TODAY').rows).toHaveLength(d.kpis.invoicesToday);
    expect(report('SALES', 'MTD').totals.total).toBe(d.kpis.salesMtd);
    expect(report('SALES', 'MTD').rows).toHaveLength(d.kpis.invoicesMtd);
    expect(report('SALES', 'L30').totals.total).toBeCloseTo(d.typeSplit.reduce((s, t) => s + t.total, 0), 2);
    expect(report('SALES', 'L30').totals.taxable).toBeCloseTo(d.typeSplit.reduce((s, t) => s + t.margin.revenue, 0), 2);
  });

  it('HSN summary carries the same taxable value and tax as the sales register', () => {
    for (const period of ['TODAY', 'MTD', 'L30'] as DashboardPeriod[]) {
      const sales = report('SALES', period).totals;
      const hsn = report('HSN', period);
      expect(hsn.totals.taxable).toBeCloseTo(sales.taxable!, 2);
      expect(hsn.totals.cgst).toBeCloseTo(sales.cgst!, 2);
      expect(hsn.totals.sgst).toBeCloseTo(sales.sgst!, 2);
      expect(hsn.totals.igst).toBeCloseTo(sales.igst!, 2);
      expect(round2(hsn.totals.value! + sales.freight! + sales.roundOff!)).toBeCloseTo(sales.total!, 2);
      expect(new Set(hsn.rows.map((r) => `${r.hsnCode}|${r.gstRate}|${r.uom}`)).size).toBe(hsn.rows.length);
    }
  });

  it('collections register: modes add up per receipt and match the dashboard', () => {
    const d = buildDashboard(db, 'MTD', now);
    const today = report('COLLECTIONS', 'TODAY');
    const mtd = report('COLLECTIONS', 'MTD');
    expect(today.totals.total).toBe(d.kpis.collectionsToday);
    expect(today.rows).toHaveLength(d.kpis.receiptsToday);
    expect(mtd.totals.total).toBe(d.kpis.collectionsMtd);
    for (const r of mtd.rows as unknown as { cash: number; upi: number; card: number; bank: number; cheque: number; total: number; receiptNo: string }[]) {
      expect(round2(r.cash + r.upi + r.card + r.bank + r.cheque), r.receiptNo).toBe(r.total);
    }
    // Today: ₹368 counter (₹168 cash + ₹200 UPI) + ₹80,000 collection (₹30,000 cash + ₹50,000 cheque) + ₹1,890 COD (₹1,000 cash + ₹890 UPI).
    expect(today.totals).toMatchObject({ cash: 31168, upi: 1090, cheque: 50000, total: 82258 });
  });

  it('receivables ageing matches the dashboard buckets, receivables and overdue', () => {
    const d = buildDashboard(db, 'MTD', now);
    const r = report('AGEING');
    const keys: Record<string, keyof AgeingRow> = { CURRENT: 'notDue', D0_7: 'd0_7', D8_15: 'd8_15', D16_30: 'd16_30', D30_PLUS: 'd30plus' };
    for (const b of d.ageing) expect(r.totals[keys[b.key] as string], b.label).toBeCloseTo(b.amount, 2);
    expect(r.totals.outstanding).toBeCloseTo(d.kpis.receivables, 2);
    expect(r.totals.overdue).toBeCloseTo(d.kpis.overdue, 2);
    for (const row of r.rows as unknown as AgeingRow[]) {
      expect(round2(row.notDue + row.d0_7 + row.d8_15 + row.d16_30 + row.d30plus), row.customer).toBeCloseTo(row.outstanding, 2);
    }
  });

  it('stock position values match the dashboard godown health', () => {
    const d = buildDashboard(db, 'MTD', now);
    const r = report('STOCK');
    expect(r.rows).toHaveLength(db.batches.length);
    expect(r.totals.value).toBeCloseTo(d.godowns.reduce((s, g) => s + g.stockValue, 0), 2);
    expect(r.totals.quarantinedValue).toBeCloseTo(d.godowns.reduce((s, g) => s + g.quarantinedValue, 0), 2);
    const nearExpiry = r.summary.find((s) => s.label.startsWith('Near expiry'))!;
    expect(nearExpiry.value).toBeCloseTo(d.godowns.reduce((s, g) => s + g.nearExpiryValue, 0), 2);
    for (const row of r.rows as unknown as { physical: number; reserved: number; quarantined: number; available: number }[]) {
      expect(row.available).toBeCloseTo(row.physical - row.reserved - row.quarantined, 3);
    }
  });

  it('damage register matches the dashboard exceptions for each period', () => {
    for (const period of ['TODAY', 'MTD', 'L30'] as DashboardPeriod[]) {
      const d = buildDashboard(db, period, now);
      const rows = damageRegister(db, d.from, today);
      const logged = rows.filter((r) => r.source === 'Damage logger');
      const picked = rows.filter((r) => r.source === 'Pick discrepancy');
      expect(logged).toHaveLength(d.exceptions.damage.reduce((s, x) => s + x.count, 0));
      expect(round2(logged.reduce((s, r) => s + r.value, 0))).toBeCloseTo(d.exceptions.damage.reduce((s, x) => s + x.value, 0), 2);
      const quarantinedPicks = d.exceptions.discrepancies.filter((x) => x.reason === 'DAMAGED' || x.reason === 'EXPIRED');
      expect(picked).toHaveLength(quarantinedPicks.reduce((s, x) => s + x.count, 0));
      expect(round2(picked.reduce((s, r) => s + r.value, 0))).toBeCloseTo(quarantinedPicks.reduce((s, x) => s + x.value, 0), 2);
    }
    expect(report('DAMAGE', 'TODAY').rows).toMatchObject([{ source: 'Damage logger', item: 'PAGRO GREEN PEAS-1KG (Near-Expiry Alert)', quantity: 2, value: 168 }]);
  });

  it('exports every column and a totals row that equals the on-screen totals', () => {
    for (const id of ['SALES', 'HSN', 'COLLECTIONS', 'AGEING', 'STOCK', 'DAMAGE'] as ReportId[]) {
      const r = report(id);
      const parsed = parseCsv(reportCsv(r));
      expect(parsed[0], id).toEqual(r.columns.map((c) => c.label));
      const hasTotals = r.columns.some((c) => c.total);
      // A2: the collections register and the ageing add a blank line, a heading and one line per owner (+ Unassigned).
      const owners = r.byOwner ? 2 + r.byOwner.rows.length : 0;
      expect(parsed, id).toHaveLength(1 + r.rows.length + (hasTotals ? 1 : 0) + owners);
      if (hasTotals) {
        const last = parsed[parsed.length - 1 - owners];
        expect(last[0]).toBe('TOTAL');
        r.columns.forEach((c, i) => {
          if (c.total) expect(Number(last[i]), `${id}.${c.key}`).toBeCloseTo(r.totals[c.key] ?? 0, 2);
        });
      }
    }
    // Remarks with commas and quotes survive the round trip.
    const damage = parseCsv(reportCsv(report('DAMAGE', 'TODAY')));
    expect(damage[1]).toContain('Dropped, "two" packs, split');
  });

  it('validates the range', () => {
    expect(() => buildReport(db, { report: 'SALES', from: today, to: '2000-01-01' }, now)).toThrow(/start date/);
    expect(() => buildReport(db, { report: 'SALES', from: '13/10/2026', to: today }, now)).toThrow(/YYYY-MM-DD/);
    expect(() => buildReport(db, { report: 'NOPE' as ReportId, from: today, to: today }, now)).toThrow();
  });
});

describe('receivables ageing buckets', () => {
  it('places each seeded bill by days past due', () => {
    const rows = receivablesAgeing(getDb() as Database);
    const saatvik = rows.find((r) => r.customerId === 'cust-007')!;
    expect(saatvik).toMatchObject({ d30plus: 80000, d8_15: 35400, d0_7: 0, d16_30: 0, notDue: 0, outstanding: 115400, overdue: 115400, oldestDays: 47, openBills: 2 });
    expect(rows[0].overdue).toBeGreaterThanOrEqual(rows[rows.length - 1].overdue); // most overdue first
    expect(rows.every((r) => r.outstanding !== 0)).toBe(true);
  });

  it('moves a bill across the 7 / 15 / 30 day edges', () => {
    const now = new Date();
    const at = (overdueDays: number) => {
      const db = buildSeed(now);
      const bill = db.bills.find((b) => b.ref === 'CW-04987/26-27')!;
      bill.dueDate = localDate(new Date(now.getTime() - overdueDays * DAY_MS));
      const row = receivablesAgeing(db, now).find((r) => r.customerId === 'cust-007')!;
      return Object.entries({ notDue: row.notDue, d0_7: row.d0_7, d8_15: row.d8_15, d16_30: row.d16_30, d30plus: row.d30plus }).find(([k, v]) => v >= 80000 && k)![0];
    };
    expect(at(-3)).toBe('notDue');
    expect(at(7)).toBe('d0_7');
    expect(at(8)).toBe('d8_15');
    expect(at(15)).toBe('d8_15');
    expect(at(16)).toBe('d16_30');
    expect(at(30)).toBe('d16_30');
    expect(at(31)).toBe('d30plus');
  });
});

describe('godown alerts', () => {
  it('lists the seeded low-stock items with their shortfall, by godown and in total', () => {
    const a = inventoryAlerts(getDb() as Database);
    const dash = buildDashboard(getDb() as Database, 'TODAY');
    expect(a.lowStock.map((l) => l.itemId)).toEqual(dash.lowStock.map((l) => l.id));
    const chicken = a.lowStock.find((l) => l.sku === 'CTL1001')!;
    expect(chicken).toMatchObject({ available: 17, reorderLevel: 20, shortfall: 3 });
    expect(chicken.byGodown.map((g) => g.available)).toEqual([12, 5]);
    const peas = a.lowStock.find((l) => l.sku === 'EXP-TEST')!;
    expect(peas).toMatchObject({ available: 8, reorderLevel: 10, shortfall: 2 });
    for (const l of a.lowStock) expect(l.byGodown.reduce((s, g) => s + g.available, 0)).toBeCloseTo(l.available, 3);
  });

  it('includes an item exactly at its reorder level (shortfall 0) but not one above it', () => {
    const db = buildSeed();
    db.items.find((i) => i.sku === 'CTL1001')!.reorderLevel = 17;
    expect(inventoryAlerts(db).lowStock.find((l) => l.sku === 'CTL1001')).toMatchObject({ shortfall: 0 });
    db.items.find((i) => i.sku === 'CTL1001')!.reorderLevel = 16;
    expect(inventoryAlerts(db).lowStock.find((l) => l.sku === 'CTL1001')).toBeUndefined();
  });

  it('counts reserved stock as gone when comparing with the reorder level', () => {
    expect(inventoryAlerts(getDb() as Database).lowStock.find((l) => l.sku === 'MCC-9MM')).toBeUndefined(); // 940 on hand, reorder at 300
    orders.createOrder(
      {
        customerId: 'cust-001', priceLevel: 'INSTITUTIONAL', deliveryRequired: true, paymentMode: 'CASH', submitToInventory: true,
        items: [{ itemId: 'item-mcc-9mm', godownId: 'gdn-chk', quantity: 600, unitPrice: 135 }, { itemId: 'item-mcc-9mm', godownId: 'gdn-wm', quantity: 50, unitPrice: 135 }],
      },
      BILLING,
    );
    const mcc = inventoryAlerts(getDb() as Database).lowStock.find((l) => l.sku === 'MCC-9MM')!;
    expect(mcc).toMatchObject({ available: 290, reorderLevel: 300, shortfall: 10 });
    expect(mcc.byGodown.map((g) => g.available)).toEqual([0, 290]);
  });

  it('flags batches within nearExpiryDays and expired ones, and follows the setting', () => {
    const now = new Date();
    const db = buildSeed(now);
    db.batches.find((b) => b.batchNumber === 'CS-441')!.expiryDate = localDate(new Date(now.getTime() - 3 * DAY_MS));
    let a = inventoryAlerts(db, now);
    expect(a.expiring.map((e) => [e.batchNumber, e.expired])).toEqual([
      ['CS-441', true],
      ['EXP-BATCH-09', false],
    ]);
    expect(a.expiring[1]).toMatchObject({ daysLeft: 10, onShelf: 8, available: 8, valueAtCost: 672 });
    expect(a.count).toBe(a.lowStock.length + 2);
    db.settings.nearExpiryDays = 5;
    a = inventoryAlerts(db, now);
    expect(a.expiring.map((e) => e.batchNumber)).toEqual(['CS-441']);
    db.settings.nearExpiryDays = 30;
    // Batch exactly at the edge: 30 days out is included, 32 is not.
    db.batches.find((b) => b.batchNumber === 'EXP-BATCH-09')!.expiryDate = localDate(new Date(now.getTime() + 32 * DAY_MS));
    expect(inventoryAlerts(db, now).expiring.map((e) => e.batchNumber)).toEqual(['CS-441']);
  });

  it('drops a batch once all of it is quarantined from the damage logger', () => {
    inventory.logDamage({ godownId: 'gdn-chk', batchId: 'batch-exp-batch-09', quantity: 8, category: 'EXPIRED' }, GODOWN);
    const a = inventoryAlerts(getDb() as Database);
    expect(a.expiring).toHaveLength(0);
  });
});

describe('activity log (Module L)', () => {
  it('records every Phase A action with an area and the records it touched', () => {
    const { boxId, tripId, tripNumber } = runDay();
    const rows = activityRows(getDb() as Database);
    const find = (action: string) => rows.find((r) => r.action === action)!;
    expect(find('COLLECTION')).toMatchObject({ area: 'COLLECTIONS', customer: { id: 'cust-007' }, receipt: { receiptNo: expect.stringMatching(/^RCT-/) }, user: { id: BILLING } });
    expect(find('CASH_HANDOVER')).toMatchObject({ area: 'CASH', trip: { id: tripId, tripNumber } });
    expect(find('COUNTER_CLOSED')).toMatchObject({ area: 'CASH', closing: { date: localDate() } });
    expect(find('CASH_VARIANCE')).toMatchObject({ area: 'CASH', closing: { date: localDate() } });
    expect(find('SETTINGS_CHANGED')).toMatchObject({ area: 'SETTINGS', user: { id: 'usr-arun' }, detail: 'creditWarnPct: 80 → 75' });
    expect(find('DAMAGE_LOGGED')).toMatchObject({ area: 'DAMAGE', batch: { batchNumber: 'EXP-BATCH-09', godownId: 'gdn-chk' } });
    expect(find('TRIP_ASSIGNED')).toMatchObject({ area: 'LOADING', trip: { id: tripId }, user: { id: BILLING } });
    expect(find('TRIP_LOAD_CHECKED')).toMatchObject({ area: 'LOADING', trip: { id: tripId }, user: { id: 'usr-security', role: 'SECURITY' } });
    expect(find('LOAD_CHECKED')).toMatchObject({ area: 'LOADING', order: { id: boxId }, statusFrom: 'LOADING', statusTo: 'LOAD_CHECKED' });
    expect(find('TRIP_RELEASED')).toMatchObject({ area: 'DISPATCH', trip: { id: tripId }, detail: expect.stringContaining('CR-') });
    expect(find('TRIP_STARTED')).toMatchObject({ area: 'DELIVERY', trip: { id: tripId }, detail: expect.stringContaining('62890 km') });
    expect(find('TRIP_CLOSED')).toMatchObject({ area: 'DELIVERY', trip: { id: tripId } });
    expect(find('DELIVERED')).toMatchObject({ order: { id: boxId }, customer: { id: 'cust-003' }, trip: { id: tripId }, receipt: { context: 'DELIVERY' } });
    expect(find('COUNTER_SALE')).toMatchObject({ area: 'SALES', customer: { id: 'cust-006' }, receipt: { context: 'COUNTER' } });
    expect(rows.every((r) => r.area !== 'OTHER')).toBe(true);
  });

  it('knows every action the demo history and services write', () => {
    resetDb(buildDemoSeed());
    runDay();
    const unknown = [...new Set(getDb().audit.map((e) => e.action))].filter((a) => !ACTIONS[a]);
    expect(unknown).toEqual([]);
    // History entries that are not about one order still link somewhere.
    const loose = activityRows(getDb() as Database).filter((r) => !r.order && r.action !== 'SETTINGS_CHANGED');
    // E: purchase history links to its supplier and document (PO, receiving note, bill, payment voucher).
    expect(loose.every((r) => r.customer || r.trip || r.batch || r.closing || r.supplier || r.doc)).toBe(true);
  });

  it('lists newest first and replays order status before → after', () => {
    const { boxId } = runDay();
    const rows = activityRows(getDb() as Database);
    for (let i = 1; i < rows.length; i++) expect(rows[i - 1].at >= rows[i].at).toBe(true);
    const trail = rows.filter((r) => r.order?.id === boxId).reverse();
    expect(trail.map((r) => [r.action, r.statusFrom, r.statusTo])).toEqual([
      ['SUBMITTED', null, 'PENDING_INVENTORY'],
      ['VERIFIED', 'PENDING_INVENTORY', 'VERIFIED'],
      ['ASSIGNED_FOR_LOADING', 'VERIFIED', 'LOADING'],
      ['LOAD_CHECKED', 'LOADING', 'LOAD_CHECKED'],
      ['ASSIGNED_TO_VEHICLE', 'LOAD_CHECKED', 'ASSIGNED_TO_VEHICLE'],
      ['EINVOICE_GENERATED', 'ASSIGNED_TO_VEHICLE', 'ASSIGNED_TO_VEHICLE'],
      ['EWAY_BILL_GENERATED', 'ASSIGNED_TO_VEHICLE', 'ASSIGNED_TO_VEHICLE'],
      ['OUT_FOR_DELIVERY', 'ASSIGNED_TO_VEHICLE', 'OUT_FOR_DELIVERY'],
      ['DELIVERED', 'OUT_FOR_DELIVERY', 'DELIVERED'],
    ]);
    expect(orderTransitions(getDb().audit).size).toBe(getDb().audit.filter((e) => e.orderId).length);
  });

  it('filters by user, area, action, date range, order and free text', () => {
    const { tripNumber } = runDay();
    const rows = activityRows(getDb() as Database);
    const today = localDate();
    expect(filterActivity(rows, { userId: 'usr-rajesh' }).every((r) => r.user?.id === 'usr-rajesh')).toBe(true);
    expect(filterActivity(rows, { area: 'CASH' }).map((r) => r.action).sort()).toEqual(['CASH_HANDOVER', 'CASH_VARIANCE', 'COUNTER_CLOSED', 'COUNTER_OPENED']);
    expect(filterActivity(rows, { action: 'COLLECTION' })).toHaveLength(1);
    expect(filterActivity(rows, { from: today, to: today })).toHaveLength(rows.length);
    expect(filterActivity(rows, { to: '2000-01-01' })).toHaveLength(0);
    expect(filterActivity(rows, { q: tripNumber.toLowerCase() }).map((r) => r.action)).toEqual(
      expect.arrayContaining(['TRIP_ASSIGNED', 'ASSIGNED_FOR_LOADING', 'TRIP_LOAD_CHECKED', 'TRIP_RELEASED', 'TRIP_STARTED', 'TRIP_CLOSED', 'CASH_HANDOVER']),
    );
    const invoice = getDb().orders.find((o) => o.invoiceNo?.startsWith('CR-'))!.invoiceNo!;
    expect(filterActivity(rows, { q: invoice }).length).toBeGreaterThan(0);
    expect(filterActivity(rows, { q: 'saatvik rct' }).map((r) => r.action)).toEqual(['COLLECTION']);
    expect(filterActivity(rows, { q: 'EXP-BATCH-09' }).map((r) => r.action)).toEqual(['DAMAGE_LOGGED']);
    expect(() => filterActivity(rows, { from: today, to: '2000-01-01' })).toThrow(/start date/);
    const log = activityLog({ area: 'CASH' });
    expect(log.rows).toHaveLength(4); // C2 adds the counter opening (float count)
    expect(log.byArea.CASH).toBe(4);
    expect(log.byArea.DELIVERY).toBeGreaterThan(0); // other areas keep their counts for the filter chips
  });

  it('is append-only: earlier entries never change', () => {
    resetDb(buildDemoSeed());
    const before = structuredClone(getDb().audit);
    runDay();
    const after = getDb().audit;
    expect(after.length).toBeGreaterThan(before.length);
    expect(after.slice(0, before.length)).toEqual(before);
  });

  it('exports the filtered log as CSV', () => {
    runDay();
    const rows = filterActivity(activityRows(getDb() as Database), { area: 'DAMAGE' });
    const parsed = parseCsv(activityCsv(rows));
    expect(parsed[0].slice(0, 6)).toEqual(['Date & time', 'User', 'Role', 'Area', 'Action', 'Detail']);
    expect(parsed).toHaveLength(2);
    expect(parsed[1]).toEqual(expect.arrayContaining(['Manoj K', 'INVENTORY', 'Damage & quarantine', 'Stock quarantined', 'EXP-BATCH-09']));
  });
});

/**
 * The demo script's Scenarios 1–9 (testing-and-demo-script.md §2–§10) without their checks, which
 * phaseA.test.ts already makes; Phase B's scenarios §11–§13 run on the state it leaves.
 */
function replayDemoScript() {
  const line = (itemId: string, godownId: string, quantity: number, unitPrice: number) => ({ itemId, godownId, quantity, unitPrice });
  const base = { deliveryRequired: true, submitToInventory: true };
  const settings = { creditWarnPct: 80, ewayThreshold: 0, nearExpiryDays: 30 };
  const s1 = orders.createOrder({ ...base, customerId: 'cust-002', priceLevel: 'Cash & Carry', paymentMode: 'CREDIT', priority: 'URGENT', items: [line('item-ctl1001', 'gdn-chk', 12, 620), line('item-ctl1001', 'gdn-wm', 5, 620)] }, BILLING);
  orders.approveCreditOverride(s1.id, { note: 'Approved by MD - key institutional account' }, 'usr-arun');
  const [chk, ptt] = orders.getOrder(s1.id).items;
  inventory.verifyOrder(s1.id, { verificationResults: [{ orderItemId: chk.id, verifiedQty: 10, isDiscrepancy: true, reason: 'DAMAGED' }, { orderItemId: ptt.id, verifiedQty: 5, isDiscrepancy: false }] }, GODOWN);
  orders.adjustOrder(s1.id, { resubmitToInventory: true, adjustedItems: [line('item-ctl1001', 'gdn-chk', 10, 620), line('item-ctl1001', 'gdn-wm', 5, 620)] }, BILLING);
  verifyAll(s1.id);
  const t1 = loadAndRelease({ vehicleId: 'veh-tata-ace', driverId: 'usr-suresh', routeName: 'Route A: Kazhakkoottam / Technopark', stops: [{ orderId: s1.id, priority: 1 }] }, BILLING);
  dispatch.startTrip(t1.tripId, { startOdometer: 48250, takenFromYardId: 'yard-2' }, 'usr-suresh');
  dispatch.deliverOrder(s1.id, { podPhotoUrl: POD, receiverName: 'Chef Rajesh (Head Kitchen)' }, 'usr-suresh');
  dispatch.completeTrip(t1.tripId, { endOdometer: 48278, parkedAtYardId: 'yard-2' }, 'usr-suresh');
  orders.createCounterSale(
    { ...base, deliveryRequired: false, submitToInventory: false, customerId: 'cust-006', priceLevel: 'Cash & Carry', paymentMode: 'CASH', items: [line('item-fruit-88', 'gdn-chk', 2, 28.8), line('item-2m-white', 'gdn-chk', 1, 257.14)] },
    { components: [{ mode: 'CASH', amount: 168 }, { mode: 'UPI', amount: 200, reference: 'UPI/42890123' }], cashTendered: 200 },
    BILLING,
  );
  inventory.logDamage({ godownId: 'gdn-chk', batchId: 'batch-exp-batch-09', quantity: 2, category: 'CARTON_CRUSHED', remarks: 'Carton crushed during pallet restack.' }, GODOWN);
  const s4 = orders.createOrder({ ...base, customerId: 'cust-007', priceLevel: 'Cash & Carry', paymentMode: 'CREDIT', items: [line('item-mcc-9mm', 'gdn-chk', 10, 141)] }, BILLING);
  orders.rejectCreditOverride(s4.id, { note: 'Collect advance - account overdue' }, 'usr-arun');
  orders.createOrder({ ...base, orderId: s4.id, customerId: 'cust-007', priceLevel: 'Cash & Carry', paymentMode: 'CASH', items: [line('item-mcc-9mm', 'gdn-chk', 10, 141)] }, BILLING);
  const cape = orders.createOrder({ ...base, customerId: 'cust-008', priceLevel: 'Cash & Carry', paymentMode: 'CREDIT', items: [line('item-mcc-9mm', 'gdn-chk', 10, 141)] }, BILLING);
  const box = orders.createOrder({ ...base, customerId: 'cust-003', priceLevel: 'Cash & Carry', paymentMode: 'CASH', items: [line('item-fort-sun', 'gdn-chk', 10, 180)] }, BILLING);
  verifyAll(cape.id);
  verifyAll(box.id);
  const t2 = loadAndRelease({ vehicleId: 'veh-dost', driverId: 'usr-rajesh', routeName: 'Route C: Kollam (NH 66)', stops: [{ orderId: box.id, priority: 1 }, { orderId: cape.id, priority: 2 }] }, BILLING);
  dispatch.startTrip(t2.tripId, { startOdometer: 62890, takenFromYardId: 'yard-3' }, 'usr-rajesh');
  dispatch.deliverOrder(box.id, { podPhotoUrl: POD, receiverName: 'Owner', collection: [{ mode: 'CASH', amount: 1000 }, { mode: 'UPI', amount: 890, reference: 'UPI/88213' }] }, 'usr-rajesh');
  dispatch.deliverOrder(cape.id, { podPhotoUrl: POD, receiverName: 'Chef' }, 'usr-rajesh');
  updateSettings({ ...settings, overdueGraceDays: 10 }, 'usr-arun');
  orders.createOrder({ ...base, customerId: 'cust-001', priceLevel: 'Cash & Carry', paymentMode: 'CREDIT', items: [line('item-fort-sun', 'gdn-chk', 1, 180)] }, BILLING);
  updateSettings({ ...settings, overdueGraceDays: 30 }, 'usr-arun');
  const bill = getDb().bills.find((b) => b.ref === 'CW-04987/26-27')!;
  recordCollection({ customerId: 'cust-007', allocation: 'SELECTED', billIds: [bill.id], components: [{ mode: 'CASH', amount: 30000 }, { mode: 'CHEQUE', amount: 50000, reference: '004512' }] }, BILLING);
  orders.createOrder({ ...base, customerId: 'cust-007', priceLevel: 'Cash & Carry', paymentMode: 'CREDIT', items: [line('item-mcc-9mm', 'gdn-chk', 10, 141)] }, BILLING);
  dispatch.completeTrip(t2.tripId, { endOdometer: 62912, parkedAtYardId: 'yard-3' }, 'usr-rajesh');
  receiveHandover({ tripId: t2.tripId, amount: 1000 }, BILLING);
  openToday();
  // A4: the ₹120 tea is a petty cash voucher from office cash; the drawer keeps it, so ₹31,068 is counted and it is still ₹100 short.
  raisePetty({ headId: 'head-05', paidTo: 'Tea stall', amount: 120, note: 'Tea & snacks' }, BILLING);
  closeCounter(
    { floatDenominations: FLOAT, denominations: { 500: 61, 200: 2, 100: 1, 20: 3, 5: 1, 2: 1, 1: 1 }, notes: '₹100 short — checked against the day book' },
    BILLING,
  );
  return { s1: s1.id, t1: t1.tripId, t2: t2.tripId };
}


describe('Phase B demo script (testing-and-demo-script.md §11–§13) on the demo seed', () => {
  beforeEach(() => resetDb(buildDemoSeed()));

  it('replays Scenarios 1–9, then the activity log, the reports and the godown alerts', () => {
    const { t2 } = replayDemoScript();
    const db = () => getDb() as Database;
    const today = localDate();

    // §11 Scenario 10: activity log
    const log = activityLog({ from: today, to: today });
    // C1 adds 10 Security & loading entries: per order assigned + load checked (3 orders), per trip assigned + signed off (2 trips).
    // C2 adds the counter opening (the float count) under Cash & counter.
    // A4 adds the ₹120 tea as a petty cash voucher under Office cash.
    expect(log.rows).toHaveLength(56);
    // E adds the Purchase and Stock-take areas, F Scanned documents and Customer e-mail (nothing in them today:
    // automatic e-mails are recorded in the outbox, not the activity log).
    expect(log.byArea).toEqual({ ORDERS: 9, CREDIT: 2, PICKING: 4, DAMAGE: 1, SALES: 1, LOADING: 10, DISPATCH: 11, DELIVERY: 10, COLLECTIONS: 1, CASH: 4, PURCHASE: 0, STOCKTAKE: 0, SCAN: 0, EMAIL: 0, STAFF: 0, SETTINGS: 2, PRICING: 0, CREDIT_NOTES: 0, STOCK_DOCS: 0, OFFICE_CASH: 1, TALLY: 0, OTHER: 0 }); // A3 adds Prices & discounts (nothing today)
    const trail = filterActivity(activityRows(db()), { q: 'CW-05696' }).reverse();
    expect(trail.map((r) => [r.action, r.statusFrom, r.statusTo, r.user?.name])).toEqual([
      ['SUBMITTED', null, 'CREDIT_HOLD', 'Anjali M'],
      ['CREDIT_OVERRIDE_APPROVED', 'CREDIT_HOLD', 'PENDING_INVENTORY', 'Arun Varma'],
      ['DISCREPANCY_FLAGGED', 'PENDING_INVENTORY', 'DISCREPANCY_FLAGGED', 'Manoj K'],
      ['ADJUSTED', 'DISCREPANCY_FLAGGED', 'DISCREPANCY_FLAGGED', 'Anjali M'],
      ['SUBMITTED', 'DISCREPANCY_FLAGGED', 'PENDING_INVENTORY', 'Anjali M'],
      ['VERIFIED', 'PENDING_INVENTORY', 'VERIFIED', 'Manoj K'],
      ['ASSIGNED_FOR_LOADING', 'VERIFIED', 'LOADING', 'Anjali M'],
      ['LOAD_CHECKED', 'LOADING', 'LOAD_CHECKED', 'Vinod S'],
      ['ASSIGNED_TO_VEHICLE', 'LOAD_CHECKED', 'ASSIGNED_TO_VEHICLE', 'Anjali M'],
      ['EINVOICE_GENERATED', 'ASSIGNED_TO_VEHICLE', 'ASSIGNED_TO_VEHICLE', 'Anjali M'],
      ['EWAY_BILL_GENERATED', 'ASSIGNED_TO_VEHICLE', 'ASSIGNED_TO_VEHICLE', 'Anjali M'],
      ['TRIP_RELEASED', null, null, 'Anjali M'],
      ['OUT_FOR_DELIVERY', 'ASSIGNED_TO_VEHICLE', 'OUT_FOR_DELIVERY', 'Suresh Kumar'],
      ['DELIVERED', 'OUT_FOR_DELIVERY', 'DELIVERED', 'Suresh Kumar'],
    ]);
    const cash = filterActivity(log.rows, { area: 'CASH' }).reverse();
    expect(cash.map((r) => r.action)).toEqual(['CASH_HANDOVER', 'COUNTER_OPENED', 'COUNTER_CLOSED', 'CASH_VARIANCE']);
    expect(cash[0].trip?.id).toBe(t2);
    expect(filterActivity(log.rows, { area: 'COLLECTIONS' })[0]).toMatchObject({ receipt: { receiptNo: 'RCT-00003/26-27' }, customer: { id: 'cust-007' } });
    expect(filterActivity(log.rows, { userId: 'usr-rajesh' }).map((r) => r.action).reverse()).toEqual(['OUT_FOR_DELIVERY', 'OUT_FOR_DELIVERY', 'TRIP_STARTED', 'DELIVERED', 'DELIVERED', 'TRIP_CLOSED']);
    expect(filterActivity(log.rows, { area: 'SETTINGS' }).map((r) => r.detail).reverse()).toEqual(['overdueGraceDays: 30 → 10', 'overdueGraceDays: 10 → 30']);

    // §12 Scenario 11: reports for today, reconciled with the dashboard
    const run = (id: ReportId) => buildReport(db(), { report: id, from: today, to: today });
    const dash = buildDashboard(db(), 'TODAY');
    const sales = run('SALES');
    expect(sales.totals).toEqual({ taxable: 12824.74, cgst: 304.1, sgst: 304.1, igst: 70.5, freight: 0, discount: 0, roundOff: 0.56, total: 13504 });
    expect(sales.totals.total).toBe(dash.kpis.salesToday);
    expect(salesRegister(db(), today, today).map((r) => [r.invoiceNo, r.total, r.paymentMode, r.placeOfSupply])).toEqual([
      ['CW-05696/26-27', 9765, 'Credit (on account)', '32-Kerala'],
      ['CR-03009/26-27', 368, 'Split', '32-Kerala'],
      ['CR-03010/26-27', 1890, 'Split', '32-Kerala'],
      ['CW-05697/26-27', 1481, 'Credit (on account)', '33-Tamil Nadu'],
    ]);
    const hsn = run('HSN');
    expect(hsn.rows.map((r) => [r.hsnCode, r.gstRate, r.quantity, r.taxable])).toEqual([
      ['0207', 5, 15, 9300],
      ['1512', 5, 10, 1800],
      ['1806', 18, 1, 257.14],
      ['2004', 5, 10, 1410],
      ['2103', 12, 2, 57.6],
    ]);
    expect(hsn.totals).toMatchObject({ totalTax: 678.7, value: 13503.44 });
    const coll = run('COLLECTIONS');
    expect(coll.totals).toEqual({ cash: 31168, upi: 1090, card: 0, bank: 0, cheque: 50000, total: 82258 });
    expect(coll.totals.total).toBe(dash.kpis.collectionsToday);
    expect(coll.rows.map((r) => [r.receiptNo, r.context, r.against])).toEqual([
      ['RCT-00001/26-27', 'Counter sale', 'CR-03009/26-27'],
      ['RCT-00002/26-27', 'On delivery', 'CR-03010/26-27'],
      ['RCT-00003/26-27', 'Against old bills', 'CW-04987/26-27'],
    ]);
    const ageing = run('AGEING');
    expect(ageing.totals).toMatchObject({ notDue: 1779455, d0_7: 400849, d8_15: 235400, d16_30: 0, d30plus: 0, outstanding: 2415704, overdue: 636249 });
    expect(ageing.rows.find((r) => r.customerId === 'cust-007')).toMatchObject({ d8_15: 35400, outstanding: 35400, oldestDays: 9 });
    const stock = run('STOCK');
    // A2: + 24 kg × ₹84 of the World Market-only green peas (₹2,016) at World Market.
    // A3: + 30 packs × ₹190 of the near-cost sausages (₹5,700) at Main (Chackai).
    expect(stock.totals).toEqual({ value: 205799.2, quarantinedValue: 1192 });
    expect(stock.summary.map((s) => s.value)).toEqual([132229.2, 73570, 1192, 504]);
    const damage = run('DAMAGE');
    expect(damage.rows.map((r) => [r.source, r.reason, r.quantity, r.value])).toEqual([
      ['Pick discrepancy', 'Damaged at pick', 2, 1024],
      ['Damage logger', 'Carton crushed', 2, 168],
    ]);

    // §13 Scenario 12: godown alerts → quarantine the expiring peas from the damage logger
    let alerts = inventoryAlerts(db());
    expect(alerts.count).toBe(3);
    expect(alerts.lowStock.map((l) => [l.sku, l.available, l.reorderLevel, l.shortfall, l.byGodown.map((g) => g.available)])).toEqual([
      ['CTL1001', 0, 20, 20, [0, 0]],
      ['EXP-TEST', 6, 10, 4, [6, 0]],
    ]);
    expect(alerts.expiring.map((e) => [e.batchNumber, e.daysLeft, e.onShelf, e.available, e.valueAtCost])).toEqual([['EXP-BATCH-09', 10, 6, 6, 504]]);
    inventory.logDamage({ godownId: 'gdn-chk', batchId: 'batch-exp-batch-09', quantity: 6, category: 'EXPIRED', remarks: 'Pulled from the rack, 10 days to expiry' }, GODOWN);
    alerts = inventoryAlerts(db());
    expect(alerts.count).toBe(2);
    expect(alerts.expiring).toEqual([]);
    expect(alerts.lowStock.find((l) => l.sku === 'EXP-TEST')).toMatchObject({ available: 0, shortfall: 10 });
    expect(activityRows(db())[0]).toMatchObject({ action: 'DAMAGE_LOGGED', area: 'DAMAGE', user: { id: GODOWN }, batch: { batchNumber: 'EXP-BATCH-09' } });
    expect(run('DAMAGE').totals.value).toBe(1696); // + 6 kg × ₹84
    expect(buildDashboard(db(), 'TODAY').godowns[0]).toMatchObject({ quarantinedValue: 1696, nearExpiryValue: 0 });
  });
});
