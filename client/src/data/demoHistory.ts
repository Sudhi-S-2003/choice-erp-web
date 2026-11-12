// DEMO DATA — 30 days of simulated operations so the management dashboard, customer ledgers and
// counter closings have something to show on the first click. None of it is real Choice data.
// buildDemoSeed() layers it over buildSeed(); the base seed (and the original tests) stay history-free.
//
// Consistency rules the history keeps:
//  - It covers the 30 days before seed time, never today, and skips Sundays.
//  - Every historical credit invoice is fully settled by a later collection receipt, so each
//    customer's open bills are still exactly the opening balances and add up to currentOutstanding.
//  - Stock, vehicle odometers and credit standing are untouched: the base seed is "now". Trips
//    are laid out backwards from each vehicle's current odometer; past damage logs are stock that
//    has already been written off and disposed of, so it is no longer in quarantine.
//  - Trips follow the C1 dispatch flow: assigned for loading, load-checked by security, then released
//    by billing (invoice, IRN and e-Way Bill at release), so stage times and the activity log replay.
//  - Every order is priced at its customer's default level (Cash & Carry for every customer since C1).
//  - Numbering stays below what the demo script mints next: CW < 05696, CR < 03009 (skipping the
//    opening-bill numbers) and TRIP-0001…0044 (next is 0045). Orders and receipts have no spare
//    lower numbers, so history carries an H marker: ORD-2026-H001, RCT-H0001/26-27.
// The generator is seeded, so every reset produces the same history relative to the seed date.
// E: purchase history (POs, receiving notes, supplier bills, payments) is layered on afterwards by
// addPurchaseHistory() in purchaseHistory.ts, which keeps stock, rates and every figure above unchanged.
import { lineAmounts, orderTotals, round2, round3 } from '../lib/calc';
import type {
  AuditEvent,
  CompanyCode,
  CashHandover,
  CounterClosing,
  CounterOpening,
  Customer,
  CustomerBill,
  Database,
  DamageAuditLog,
  DeliveryTrip,
  DiscrepancyReason,
  MdCashVoucher,
  OfficeCashEntry,
  OrderItem,
  PaymentComponent,
  PettyVoucher,
  PickDiscrepancy,
  Receipt,
  SalesOrder,
  StockDoc,
  TenderMode,
} from '../types';
import { seriesFor } from '../services/channels';
import { dispatchGodownFor, issueEInvoice, issueEwayBill, needsEInvoice, needsEwayBill, shortIrn } from '../services/compliance';
import { floatBreakdown } from '../lib/denominations';
import { addPurchaseHistory } from './purchaseHistory';
import { DEMO_OFFICE_CASH, buildSeed } from './seed';

const DAYS = 30;
const MAX_TRIPS = 44;
const POD_PLACEHOLDER =
  "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='480' height='320'><rect width='480' height='320' fill='%23f1f5f9'/><text x='240' y='150' font-family='sans-serif' font-size='20' text-anchor='middle' fill='%23475569'>Signed delivery copy on file</text><text x='240' y='182' font-family='sans-serif' font-size='14' text-anchor='middle' fill='%2394a3b8'>Demo history · photo not stored</text></svg>";
const GEO = '8.5241° N, 76.9366° E (simulated · Trivandrum)';

const CHECKERS = ['usr-manoj', 'usr-manoj', 'usr-biju'];
const SECURITY = 'usr-security';
const RECEIVERS = ['Store manager', 'Head chef', 'Kitchen supervisor', 'Purchase in-charge', 'Owner', 'Receiving clerk'];
// A4: each petty expense of the history is a paid voucher with its generic head (the drawer no longer pays them).
const EXPENSES = ['Tea & snacks', 'Loading charges', 'Courier', 'Stationery', 'Auto fare to bank'];
const EXPENSE_HEAD: Record<string, string> = { 'Tea & snacks': 'Tea and snacks', 'Loading charges': 'Loading and unloading', Courier: 'Courier', Stationery: 'Stationery', 'Auto fare to bank': 'Local conveyance' };

/** mulberry32: small deterministic PRNG so the demo history is identical on every reset. */
function prng(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const localDate = (d: Date) => d.toLocaleDateString('en-CA');
const fiscalYear = (d: Date) => {
  const start = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1;
  return `${String(start % 100).padStart(2, '0')}-${String((start + 1) % 100).padStart(2, '0')}`;
};
const addMin = (d: Date, minutes: number) => new Date(d.getTime() + minutes * 60000);

interface Plan {
  order: SalesOrder;
  /** Delivery orders: when the godown verified, and any discrepancy loop before that. */
  submittedAt: Date;
  verifiedAt: Date | null;
  checkerId: string | null;
  discrepancy: { reason: DiscrepancyReason; itemIndex: number; requested: number; flaggedAt: Date; adjustedAt: Date } | null;
  override: { approvedAt: Date } | null;
  /** Payment collected with the order (counter or on delivery). */
  tender: PaymentComponent[];
  change: number;
  /** Credit invoices: when and how the bill was paid off. */
  settle: { at: Date; mode: TenderMode } | null;
  tripIndex: number | null;
}

export function addDemoHistory(db: Database, now: Date = new Date()): Database {
  const rnd = prng(20261013);
  const int = (lo: number, hi: number) => lo + Math.floor(rnd() * (hi - lo + 1));
  const pick = <T>(xs: T[]) => xs[Math.floor(rnd() * xs.length)];
  const chance = (p: number) => rnd() < p;
  const customer = (id: string) => db.customers.find((c) => c.id === id)!;

  const dayAt = (daysAgo: number, h: number, m: number) => {
    const d = new Date(now);
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - daysAgo);
    d.setHours(h, m, 0, 0);
    return d;
  };

  const priceOf = (itemId: string, level: SalesOrder['priceLevel']) => db.prices.find((p) => p.itemId === itemId && p.priceLevel === level)!.unitPrice;
  const batchFor = (itemId: string, godownId: string) => db.batches.find((b) => b.itemId === itemId && b.godownId === godownId) ?? db.batches.find((b) => b.itemId === itemId)!;

  let lineSeq = 0;
  function lines(order: SalesOrder, wanted: [string, number, number][], linesWanted: number): OrderItem[] {
    const chosen = [...wanted].sort(() => rnd() - 0.5).slice(0, linesWanted);
    return chosen.map(([sku, lo, hi]) => {
      const itemId = `item-${sku.toLowerCase()}`;
      const batch = batchFor(itemId, chance(0.75) ? 'gdn-chk' : 'gdn-wm');
      const qty = int(lo, hi);
      const unitPrice = priceOf(itemId, order.priceLevel);
      return {
        id: `oi-h${String(++lineSeq).padStart(4, '0')}`,
        orderId: order.id,
        itemId,
        batchId: batch.id,
        godownId: batch.godownId,
        requestedQty: qty,
        verifiedQty: qty,
        unitPrice,
        gstRate: db.items.find((i) => i.id === itemId)!.gstRate,
        ...lineAmounts(qty, unitPrice, db.items.find((i) => i.id === itemId)!.gstRate, order.isInterState),
        isDiscrepancy: false,
        discrepancyReason: null,
        discrepancyNotes: null,
        reservedQty: 0,
        loaded: true,
      };
    });
  }

  let orderSeq = 0;
  function newOrder(c: Customer, createdAt: Date, opts: { delivery: boolean; paymentMode: SalesOrder['paymentMode']; wantedBy: string; agent: string }): SalesOrder {
    const id = `ord-h${String(++orderSeq).padStart(3, '0')}`;
    const level = c.defaultPriceLevel;
    const iso = createdAt.toISOString();
    return {
      id, orderNo: '', invoiceNo: null, customerId: c.id, billingAgentId: opts.agent, inventoryCheckerId: null, priceLevel: level, status: 'DRAFT',
      priority: opts.delivery && chance(0.15) ? 'URGENT' : 'STANDARD', wantedBy: opts.wantedBy, deliveryRequired: opts.delivery,
      deliveryTripId: null, tripStopPriority: null, placeOfSupply: c.stateCode, isInterState: c.stateCode !== db.settings.companyStateCode,
      subtotal: 0, cgstAmount: 0, sgstAmount: 0, igstAmount: 0, extraCharges: 0, discountAmount: 0, roundOff: 0, grandTotal: 0,
      paymentMode: opts.paymentMode, paymentReference: null, amountReceived: 0, creditAmount: 0, receiptIds: [],
      creditStatus: null, creditReasons: [], creditRequestNote: null, creditOverrideApproved: false, creditOverrideBy: null, creditOverrideNote: null,
      creditApprovedAmount: null, invoicedAt: null, dueDate: null, podPhotoUrl: null, podReceiverName: null, podNotes: null, podGeo: null,
      deliveredByDriverId: null, deliveredAt: null, discrepancyNote: null, discrepancyFlaggedAt: null, recheckReason: null, recheckRequestedBy: null, recheckRequestedAt: null, billingOwnerId: null, pickerId: null, einvoice: null, ewayBill: null, items: [], createdAt: iso, updatedAt: iso,
    };
  }

  const finish = (o: SalesOrder) => Object.assign(o, orderTotals(o.items, o.extraCharges, o.discountAmount));

  /** Cash, UPI, card or a cash + UPI split, as the counter and drivers see them. */
  function tenderFor(total: number, allowCard: boolean): { tender: PaymentComponent[]; change: number } {
    const r = rnd();
    const upiRef = () => `UPI/${int(40000000, 99999999)}`;
    if (r < 0.5) {
      const notes = total <= 500 ? Math.ceil(total / 100) * 100 : Math.ceil(total / 500) * 500;
      return { tender: [{ mode: 'CASH', amount: total, reference: null }], change: chance(0.6) ? round2(notes - total) : 0 };
    }
    if (r < 0.8) return { tender: [{ mode: 'UPI', amount: total, reference: upiRef() }], change: 0 };
    if (allowCard && r < 0.9) return { tender: [{ mode: 'CARD', amount: total, reference: `AUTH${int(100000, 999999)}` }], change: 0 };
    const cash = Math.min(total - 1, Math.round((total * int(30, 70)) / 100 / 100) * 100 || 100);
    return { tender: [{ mode: 'CASH', amount: cash, reference: null }, { mode: 'UPI', amount: round2(total - cash), reference: upiRef() }], change: 0 };
  }

  const plans: Plan[] = [];
  const operatingDays: number[] = [];
  for (let d = DAYS; d >= 1; d--) if (dayAt(d, 12, 0).getDay() !== 0) operatingDays.push(d);
  const isOperating = (d: number) => operatingDays.includes(d);

  // Credit invoices are paid a few days later — by bank transfer, cheque or UPI, at the counter or online.
  function settlement(d: number, c: Customer): Plan['settle'] {
    let paidAgo = d - int(3, Math.max(3, Math.min(c.creditDays, d - 2)));
    while (!isOperating(paidAgo) && paidAgo < d - 1) paidAgo++; // counter is shut on Sundays
    const mode: TenderMode = c.customerType === 'SUPERMARKET' ? 'BANK' : pick(['BANK', 'BANK', 'CHEQUE', 'UPI', 'CASH']);
    return { at: dayAt(paidAgo, int(11, 16), int(0, 59)), mode };
  }

  const HORECA_LINES: [string, number, number][] = [['CTL1001', 6, 24], ['CTL1002', 10, 40], ['MCC-9MM', 40, 160], ['MILK-UHT', 12, 48], ['FORT-SUN', 20, 80], ['CUIS-MAYO', 8, 30], ['FRUIT-88', 24, 96], ['2M-WHITE', 4, 15]];
  const LULU_LINES: [string, number, number][] = [['MCC-9MM', 150, 300], ['FORT-SUN', 80, 200], ['MILK-UHT', 40, 90], ['CTL1002', 30, 60], ['FRUIT-88', 120, 300], ['CUIS-MAYO', 20, 50], ['2M-WHITE', 10, 25]];
  const RETAIL_LINES: [string, number, number][] = [['FRUIT-88', 12, 36], ['FORT-SUN', 4, 12], ['CUIS-MAYO', 2, 6], ['MILK-UHT', 3, 10], ['CTL1002', 2, 6]];
  const COUNTER_LINES: [string, number, number][] = [['FRUIT-88', 1, 6], ['FORT-SUN', 1, 5], ['MILK-UHT', 1, 4], ['CUIS-MAYO', 1, 3], ['2M-WHITE', 1, 2], ['MCC-9MM', 2, 10], ['CTL1002', 1, 3], ['CTL1001', 1, 2]];
  const HORECA = ['cust-001', 'cust-002', 'cust-005', 'cust-008', 'cust-007'];

  for (const d of operatingDays) {
    const date = localDate(dayAt(d, 12, 0));

    // Walk-in counter sales through the day.
    const walkIns = int(5, 9);
    for (let i = 0; i < walkIns; i++) {
      const at = dayAt(d, 9 + Math.floor((i * 10) / walkIns), int(0, 59));
      const o = newOrder(customer('cust-006'), at, { delivery: false, paymentMode: 'CASH', wantedBy: date, agent: chance(0.7) ? 'usr-divya' : 'usr-anjali' });
      o.items = lines(o, COUNTER_LINES, int(1, 3));
      finish(o);
      const { tender, change } = tenderFor(o.grandTotal, true);
      plans.push({ order: o, submittedAt: at, verifiedAt: null, checkerId: null, discrepancy: null, override: null, tender, change, settle: null, tripIndex: null });
    }

    // Delivery orders: HoReCa most days, THE JADE WOK every few days, Lulu twice a week.
    const deliveries: { c: Customer; credit: boolean }[] = [];
    for (const id of [...HORECA].sort(() => rnd() - 0.5).slice(0, int(3, 5))) {
      const c = customer(id);
      // Recent credit sales are the open opening bills; history credit stops 8 days back. Saatvik is COD only.
      deliveries.push({ c, credit: id !== 'cust-007' && d >= 8 && chance(0.7) });
    }
    if (d % 3 === 0) deliveries.push({ c: customer('cust-003'), credit: false });
    if (d >= 8 && (d % 7 === 2 || d % 7 === 5)) deliveries.push({ c: customer('cust-004'), credit: true });

    // One supervisor override every fourth credit day, counting back from the most recent one.
    const creditDays = operatingDays.filter((x) => x >= 8);
    let overrideToday = (creditDays.length - 1 - creditDays.indexOf(d)) % 4 !== 0;
    deliveries.forEach(({ c, credit }, i) => {
      const late = chance(0.1);
      const created = late ? dayAt(d + 1, 17, int(0, 50)) : dayAt(d, 9, 0 + i * 25 + int(0, 15));
      const wantedBy = late ? localDate(dayAt(d + 1, 12, 0)) : chance(0.2) ? localDate(dayAt(d - 1, 12, 0)) : date;
      const codMode: SalesOrder['paymentMode'] = chance(0.7) ? 'CASH' : 'UPI';
      const o = newOrder(c, created, { delivery: true, paymentMode: credit ? 'CREDIT' : codMode, wantedBy, agent: chance(0.75) ? 'usr-anjali' : 'usr-divya' });
      o.items = lines(o, c.customerType === 'SUPERMARKET' ? LULU_LINES : c.customerType === 'RETAIL' ? RETAIL_LINES : HORECA_LINES, c.customerType === 'SUPERMARKET' ? int(5, 7) : int(3, 5));
      const checkerId = pick(CHECKERS);
      let t = addMin(late ? dayAt(d, 8, 40) : created, int(25, 80));
      let discrepancy: Plan['discrepancy'] = null;
      if (chance(0.07)) {
        const itemIndex = int(0, o.items.length - 1);
        const line = o.items[itemIndex];
        const requested = line.requestedQty;
        const found = Math.max(1, requested - int(1, Math.max(1, Math.floor(requested / 4))));
        Object.assign(line, { requestedQty: found, verifiedQty: found, ...lineAmounts(found, line.unitPrice, line.gstRate, o.isInterState) });
        discrepancy = { reason: pick<DiscrepancyReason>(['SHORTAGE', 'SHORTAGE', 'DAMAGED', 'EXPIRED', 'WRONG_BRAND_BATCH']), itemIndex, requested, flaggedAt: t, adjustedAt: addMin(t, int(10, 25)) };
        t = addMin(discrepancy.adjustedAt, int(15, 35));
      }
      finish(o);
      const override = credit && c.customerType === 'HORECA' && !overrideToday ? { approvedAt: addMin(created, int(10, 30)) } : null;
      if (override) overrideToday = true;
      if (override) t = addMin(t, 30);
      o.creditStatus = credit ? (override ? 'OVERRIDDEN' : chance(0.5) ? 'WARNED' : 'APPROVED') : 'APPROVED';
      const tend = credit ? { tender: [], change: 0 } : tenderFor(o.grandTotal, false);
      plans.push({ order: o, submittedAt: created, verifiedAt: t, checkerId, discrepancy, override, tender: tend.tender, change: 0, settle: credit ? settlement(d, c) : null, tripIndex: null });
    });
  }

  // --- Trips: one or two per day, at most 44 in all so TRIP-2026-0045 is still next -----------
  const trips: DeliveryTrip[] = [];
  const tripPlans = new Map<number, Plan[]>();
  const deliveryByDay = new Map<number, Plan[]>();
  for (const d of operatingDays) {
    const date = localDate(dayAt(d, 12, 0));
    deliveryByDay.set(d, plans.filter((p) => p.order.deliveryRequired && localDate(p.verifiedAt!) === date));
  }
  let spareSecondTrips = MAX_TRIPS - operatingDays.length;
  const vehiclePairs = [['veh-tata-ace', 'veh-dost'], ['veh-bolero', 'veh-tata-ace'], ['veh-dost', 'veh-bolero']];
  const routes = ['Route A: Kazhakkoottam / Technopark', 'Route B: Kovalam / Coast', 'Route C: Kollam (NH 66)', 'Route D: City / Statue', 'Route E: Nagercoil (inter-state)'];
  operatingDays.forEach((d, dayIndex) => {
    const todays = deliveryByDay.get(d)!.sort((a, b) => a.verifiedAt!.getTime() - b.verifiedAt!.getTime());
    if (!todays.length) return;
    const two = todays.length >= 3 && spareSecondTrips > 0;
    if (two) spareSecondTrips--;
    const groups = two ? [todays.slice(0, Math.ceil(todays.length / 2)), todays.slice(Math.ceil(todays.length / 2))] : [todays];
    const [v1, v2] = vehiclePairs[dayIndex % 3];
    const drivers = dayIndex % 2 ? ['usr-rajesh', 'usr-suresh'] : ['usr-suresh', 'usr-rajesh'];
    groups.forEach((group, g) => {
      const ready = new Date(Math.max(...group.map((p) => p.verifiedAt!.getTime())));
      // Released (invoiced) at manifestAt; assigned for loading just after the last pick, load-checked
      // just before release. No extra random draws, so the rest of the history is unchanged.
      const manifestAt = addMin(ready, int(10, 30));
      const assignedAt = addMin(ready, 2);
      const loadCheckedAt = addMin(manifestAt, -3);
      const startedAt = addMin(manifestAt, int(15, 30));
      let at = startedAt;
      group.forEach((p, stop) => {
        at = addMin(at, int(25, 50));
        p.tripIndex = trips.length;
        Object.assign(p.order, { tripStopPriority: stop + 1, deliveredAt: at.toISOString(), invoicedAt: manifestAt.toISOString() });
      });
      const closedAt = addMin(at, int(30, 50));
      trips.push({
        id: `trip-h${String(trips.length + 1).padStart(2, '0')}`,
        tripNumber: '',
        vehicleId: g === 0 ? v1 : v2,
        driverId: drivers[g],
        routeName: pick(routes),
        startOdometer: null,
        endOdometer: null,
        totalDistance: int(18, 62),
        status: 'TRIP_CLOSED',
        loadCheckedBy: SECURITY,
        loadCheckedAt: loadCheckedAt.toISOString(),
        releasedBy: 'usr-anjali',
        releasedAt: manifestAt.toISOString(),
        securityId: SECURITY,
        collectorId: null, // history: every trip's cash came straight to the billing counter
        startedAt: startedAt.toISOString(),
        closedAt: closedAt.toISOString(),
        createdAt: assignedAt.toISOString(),
        updatedAt: closedAt.toISOString(),
        takenFromYardId: null,
        recordedYardId: null,
        parkedAtYardId: null,
      });
      tripPlans.set(trips.length - 1, group);
    });
  });
  trips.forEach((t, i) => (t.tripNumber = `TRIP-${new Date(t.createdAt).getFullYear()}-${String(i + 1).padStart(4, '0')}`));
  // Odometers run backwards from each vehicle's current reading, so the next trip starts where history ends.
  for (const v of db.vehicles) {
    let reading = v.currentOdometer;
    for (const t of trips.filter((x) => x.vehicleId === v.id).reverse()) {
      t.endOdometer = reading;
      t.startOdometer = reading - t.totalDistance!;
      reading = t.startOdometer - int(0, 6); // yard moves between runs
    }
  }
  // D: yards. Each run is taken from where the vehicle was last parked, and the last run parks at the
  // vehicle's seeded yard, so there is no location mismatch in the history. Most runs come back to the
  // yard they left; every third one started from the next yard along. Draws nothing from the PRNG.
  const yardIds = db.yards.map((y) => y.id);
  for (const v of db.vehicles) {
    const runs = trips.filter((x) => x.vehicleId === v.id);
    let parked = v.currentYardId;
    for (let k = runs.length - 1; k >= 0; k--) {
      const taken = k % 3 === 0 && parked ? yardIds[(yardIds.indexOf(parked) + 1) % yardIds.length] : parked;
      Object.assign(runs[k], { parkedAtYardId: parked, takenFromYardId: taken, recordedYardId: taken });
      parked = taken;
    }
  }

  // --- Document numbers ---------------------------------------------------------------------
  for (const p of plans) if (!p.order.deliveryRequired) p.order.invoicedAt = addMin(new Date(p.order.createdAt), int(2, 6)).toISOString();
  const used = new Set(db.bills.map((b) => b.ref.slice(0, 8)));
  // A1: the company's own prefixes (CTL: CW / CR), counting down from the demo starts.
  // A2: the channel picks the series. Lulu's history is on the Lulu series, which the demo starts at CLU-00001, so
  // it carries an H marker (CLU-H0001/26-27) like orders and receipts.
  const next = { INST: db.series.INST - 1, RET: db.series.RET - 1 };
  let luluSeq = 0;
  const lulu = plans.filter((p) => seriesFor(customer(p.order.customerId)) === 'LULU').sort((a, b) => a.order.invoicedAt!.localeCompare(b.order.invoicedAt!));
  for (const p of lulu) p.order.invoiceNo = `${db.series.prefix.LULU}-H${String(++luluSeq).padStart(4, '0')}/${fiscalYear(new Date(p.order.invoicedAt!))}`;
  for (const p of [...plans].sort((a, b) => b.order.invoicedAt!.localeCompare(a.order.invoicedAt!))) {
    const c = customer(p.order.customerId);
    const k = seriesFor(c);
    if (k === 'LULU') continue;
    const s = db.series.prefix[k];
    while (used.has(`${s}-${String(next[k]).padStart(5, '0')}`)) next[k]--;
    p.order.invoiceNo = `${s}-${String(next[k]--).padStart(5, '0')}/${fiscalYear(new Date(p.order.invoicedAt!))}`;
  }
  plans.sort((a, b) => a.order.createdAt.localeCompare(b.order.createdAt));
  plans.forEach((p, i) => (p.order.orderNo = `ORD-${new Date(p.order.createdAt).getFullYear()}-H${String(i + 1).padStart(3, '0')}`));

  // --- Settle orders, receipts, bills, handovers & audit -------------------------------------
  const receipts: Receipt[] = [];
  const bills: CustomerBill[] = [];
  const audit: AuditEvent[] = [];
  const discrepancies: PickDiscrepancy[] = [];
  let evt = 0;
  const log = (at: Date | string, userId: string, orderId: string | null, action: string, detail: string, refs?: AuditEvent['refs']) =>
    audit.push({ id: `evt-h${String(++evt).padStart(4, '0')}`, at: typeof at === 'string' ? at : at.toISOString(), userId, orderId, action, detail, ...(refs && { refs }) });
  const inr = (n: number) => `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const receipt = (r: Omit<Receipt, 'id' | 'receiptNo' | 'change' | 'allocations'> & Partial<Pick<Receipt, 'change' | 'allocations'>>) => {
    const full: Receipt = { change: 0, allocations: [], ...r, id: `rct-h${String(receipts.length + 1).padStart(4, '0')}`, receiptNo: '' };
    receipts.push(full);
    return full;
  };

  for (const p of plans) {
    const o = p.order;
    const c = customer(o.customerId);
    if (!o.deliveryRequired) {
      const r = receipt({ orderId: o.id, customerId: c.id, components: p.tender, total: o.grandTotal, change: p.change, context: 'COUNTER', createdBy: o.billingAgentId, createdAt: o.invoicedAt! });
      Object.assign(o, { status: 'COMPLETED_COUNTER', amountReceived: o.grandTotal, receiptIds: [r.id], paymentMode: p.tender.length > 1 ? 'SPLIT' : p.tender[0].mode, creditStatus: null });
      o.paymentReference = p.tender.map((t) => t.reference).filter(Boolean).join(', ') || null;
      o.updatedAt = o.invoicedAt!;
      log(o.invoicedAt!, o.billingAgentId, o.id, 'COUNTER_SALE', `Invoice ${o.invoiceNo} (${o.paymentMode})`, { receiptId: r.id });
      continue;
    }

    const trip = trips[p.tripIndex!];
    const vehicle = db.vehicles.find((v) => v.id === trip.vehicleId)!;
    Object.assign(o, {
      status: 'DELIVERED', inventoryCheckerId: p.checkerId, deliveryTripId: trip.id, podPhotoUrl: POD_PLACEHOLDER, podReceiverName: pick(RECEIVERS), podGeo: GEO,
      deliveredByDriverId: trip.driverId, updatedAt: o.deliveredAt!,
    });
    if (p.override) {
      log(p.submittedAt, o.billingAgentId, o.id, 'SUBMITTED', 'Credit blocked (exceeds credit limit); held for supervisor approval');
      o.creditRequestNote = 'Regular account; payment cheque expected this week';
      Object.assign(o, { creditOverrideApproved: true, creditOverrideBy: 'usr-arun', creditOverrideNote: 'Approved - long-standing account, MD informed', creditApprovedAmount: o.grandTotal });
      log(p.override.approvedAt, 'usr-arun', o.id, 'CREDIT_OVERRIDE_APPROVED', o.creditOverrideNote!);
    } else {
      log(p.submittedAt, o.billingAgentId, o.id, 'SUBMITTED', `Submitted to inventory; stock reserved${o.creditStatus === 'WARNED' ? ' — credit warning: overdue bills within grace' : ''}`);
    }
    if (p.discrepancy) {
      const x = p.discrepancy;
      const line = o.items[x.itemIndex];
      const item = db.items.find((i) => i.id === line.itemId)!;
      discrepancies.push({
        id: `dsc-h${String(discrepancies.length + 1).padStart(3, '0')}`, orderId: o.id, itemId: line.itemId, batchId: line.batchId, godownId: line.godownId,
        reason: x.reason, requestedQty: x.requested, verifiedQty: line.requestedQty, checkerId: p.checkerId!, at: x.flaggedAt.toISOString(),
      });
      log(x.flaggedAt, p.checkerId!, o.id, 'DISCREPANCY_FLAGGED', `${item.name}: requested ${x.requested}, found ${line.requestedQty} sound`);
      log(x.adjustedAt, o.billingAgentId, o.id, 'ADJUSTED', `Lines adjusted; new total ₹${o.grandTotal}`);
      log(addMin(x.adjustedAt, 1), o.billingAgentId, o.id, 'SUBMITTED', 'Submitted to inventory; stock reserved');
    }
    log(p.verifiedAt!, p.checkerId!, o.id, 'VERIFIED', 'All lines picked and verified; staged at dispatch bay');
    log(trip.createdAt, 'usr-anjali', o.id, 'ASSIGNED_FOR_LOADING', `${trip.tripNumber} stop ${o.tripStopPriority} on ${vehicle.regNumber}; waiting for the security load check`, { tripId: trip.id });
    log(trip.loadCheckedAt!, SECURITY, o.id, 'LOAD_CHECKED', `${o.items.length} line(s) checked on ${vehicle.regNumber} (${trip.tripNumber} stop ${o.tripStopPriority})`, { tripId: trip.id });
    log(o.invoicedAt!, 'usr-anjali', o.id, 'ASSIGNED_TO_VEHICLE', `Invoice ${o.invoiceNo}; released on ${trip.tripNumber} stop ${o.tripStopPriority} on ${vehicle.regNumber}`, { tripId: trip.id });
    log(trip.startedAt!, trip.driverId, o.id, 'OUT_FOR_DELIVERY', `${trip.tripNumber} departed at ${trip.startOdometer} km`, { tripId: trip.id });

    let delivery = '';
    let deliveryReceipt: string | undefined;
    if (o.paymentMode === 'CREDIT') {
      const billDate = localDate(new Date(o.invoicedAt!));
      const due = new Date(o.invoicedAt!);
      due.setDate(due.getDate() + c.creditDays);
      o.creditAmount = o.grandTotal;
      o.dueDate = localDate(due);
      const bill: CustomerBill = { id: `bill-h${String(bills.length + 1).padStart(3, '0')}`, customerId: c.id, ref: o.invoiceNo!, billDate, dueDate: o.dueDate, amount: o.grandTotal, pending: 0, orderId: o.id };
      bills.push(bill);
      const ref = p.settle!.mode === 'CHEQUE' ? String(int(100000, 999999)) : p.settle!.mode === 'BANK' ? `NEFT/${int(1000000, 9999999)}` : p.settle!.mode === 'UPI' ? `UPI/${int(40000000, 99999999)}` : null;
      const r = receipt({
        orderId: null, customerId: c.id, components: [{ mode: p.settle!.mode, amount: o.grandTotal, reference: ref }], total: o.grandTotal, context: 'COLLECTION',
        allocations: [{ billId: bill.id, ref: bill.ref, amount: o.grandTotal }], createdBy: 'usr-anjali', createdAt: p.settle!.at.toISOString(),
      });
      log(p.settle!.at, 'usr-anjali', null, 'COLLECTION', `${r.id}: ${inr(o.grandTotal)} from ${c.name} against ${bill.ref} ${inr(o.grandTotal)}`, { customerId: c.id, receiptId: r.id });
    } else {
      const r = receipt({ orderId: o.id, customerId: c.id, components: p.tender, total: o.grandTotal, context: 'DELIVERY', createdBy: trip.driverId, createdAt: o.deliveredAt! });
      Object.assign(o, { amountReceived: o.grandTotal, receiptIds: [r.id], paymentMode: p.tender.length > 1 ? 'SPLIT' : p.tender[0].mode });
      o.paymentReference = p.tender.map((t) => t.reference).filter(Boolean).join(', ') || null;
      delivery = `; ${r.id} for ₹${o.grandTotal}`;
      deliveryReceipt = r.id;
    }
    log(o.deliveredAt!, trip.driverId, o.id, 'DELIVERED', `Received by ${o.podReceiverName}; POD photo captured${delivery}`, { tripId: trip.id, receiptId: deliveryReceipt });
  }

  // Receipt numbers in date order, then patch the ids quoted in audit details.
  receipts.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  receipts.forEach((r, i) => (r.receiptNo = `RCT-H${String(i + 1).padStart(4, '0')}/${fiscalYear(new Date(r.createdAt))}`));
  const rctNo = new Map(receipts.map((r) => [r.id, r.receiptNo]));
  for (const e of audit) e.detail = e.detail.replace(/rct-h\d{4}/g, (id) => rctNo.get(id) ?? id);

  const handovers: CashHandover[] = [];
  trips.forEach((t, i) => {
    const stops = [...tripPlans.get(i)!].sort((a, b) => a.order.tripStopPriority! - b.order.tripStopPriority!);
    const reg = db.vehicles.find((v) => v.id === t.vehicleId)!.regNumber;
    const driverName = db.users.find((u) => u.id === t.driverId)!.fullName.split(' (')[0];
    log(t.createdAt, 'usr-anjali', null, 'TRIP_ASSIGNED', `${t.tripNumber} (${t.routeName}) on ${reg} with ${driverName}; ${stops.length} stop(s) loading: ${stops.map((p) => p.order.orderNo).join(', ')}`, { tripId: t.id });
    log(t.loadCheckedAt!, SECURITY, null, 'TRIP_LOAD_CHECKED', `${t.tripNumber} on ${reg}: load check signed off, ${stops.length} order(s); ready for billing to release`, { tripId: t.id });
    log(t.releasedAt!, 'usr-anjali', null, 'TRIP_RELEASED', `${t.tripNumber} (${t.routeName}) on ${reg} with ${driverName}; ${stops.length} stop(s): ${stops.map((p) => p.order.invoiceNo).join(', ')}`, { tripId: t.id });
    log(t.startedAt!, t.driverId, null, 'TRIP_STARTED', `${t.tripNumber} left on ${reg} at ${t.startOdometer} km with ${stops.length} stop(s)`, { tripId: t.id });
    log(t.closedAt!, t.driverId, null, 'TRIP_CLOSED', `${t.tripNumber} closed; ${t.totalDistance} km`, { tripId: t.id });
    const cash = round2(
      tripPlans.get(i)!.flatMap((p) => receipts.filter((r) => r.orderId === p.order.id)).reduce((s, r) => s + r.components.filter((c) => c.mode === 'CASH').reduce((a, c) => a + c.amount, 0), 0),
    );
    if (cash <= 0) return;
    const at = addMin(new Date(t.closedAt!), int(10, 25));
    const receivedBy = chance(0.6) ? 'usr-divya' : 'usr-anjali';
    handovers.push({
      id: `hnd-h${String(handovers.length + 1).padStart(2, '0')}`, tripId: t.id, driverId: t.driverId, collectorId: null, expected: cash, amount: cash, note: null, receivedBy, at: at.toISOString(),
      billingAmount: cash, billingNote: null, billingReceivedBy: receivedBy, billingAt: at.toISOString(),
    });
    log(at, receivedBy, null, 'CASH_HANDOVER', `${driverName} handed over ${inr(cash)} for ${t.tripNumber}`, { tripId: t.id });
  });

  // --- Damage written off (already disposed, so not in today's quarantine) -----------------
  const written: [number, string, number, DamageAuditLog['category'], string][] = [
    [27, 'batch-mm-551', 3, 'LEAKING', 'Cartons leaking after freezer defrost'],
    [23, 'batch-ngt-102', 2, 'CARTON_CRUSHED', 'Crushed under pallet during unloading'],
    [19, 'batch-fm-110', 12, 'SEAL_BROKEN', 'Caps loose on one outer case'],
    [15, 'batch-ft-901', 4, 'LEAKING', 'Pouch seam split'],
    [11, 'batch-cs-442', 2, 'PEST_DAMAGE', 'Rodent marks on outer carton'],
    [6, 'batch-2m-772', 1, 'CARTON_CRUSHED', 'Dropped from top rack'],
    [4, 'batch-mc-882', 5, 'EXPIRED', 'Old return stock past date'],
  ];
  const damageLogs: DamageAuditLog[] = written.map(([d, batchId, quantity, category, remarks], i) => {
    let ago = d;
    while (!isOperating(ago)) ago--;
    const batch = db.batches.find((b) => b.id === batchId)!;
    const by = i % 3 === 2 ? 'usr-biju' : 'usr-manoj';
    const at = dayAt(ago, int(10, 16), int(0, 59));
    log(at, by, null, 'DAMAGE_LOGGED', `${quantity} quarantined from batch ${batch.batchNumber} (${category})`, { batchId });
    return { id: `dmg-h${i + 1}`, godownId: batch.godownId, batchId, quantity, category, remarks, loggedBy: by, loggedAt: at.toISOString() };
  });

  // --- Counter openings and closings: the change float is counted at opening and set aside at closing,
  //     outside the books (C2); expected and variance cover collected cash only. A few small variances.
  const openings: CounterOpening[] = [];
  const closings: CounterClosing[] = [];
  const pettyVouchers: PettyVoucher[] = [];
  const mdCashVouchers: MdCashVoucher[] = [];
  const officeCash: OfficeCashEntry[] = [];
  let officeBalance = DEMO_OFFICE_CASH;
  const changeFloat = db.settings.changeFloat;
  const floatCount = floatBreakdown(changeFloat);
  for (const d of operatingDays) {
    const date = localDate(dayAt(d, 12, 0));
    const cashOn = (ctx: Receipt['context']) =>
      round2(receipts.filter((r) => r.context === ctx && localDate(new Date(r.createdAt)) === date).reduce((s, r) => s + r.components.filter((c) => c.mode === 'CASH').reduce((a, c) => a + c.amount, 0), 0));
    const cashSales = cashOn('COUNTER');
    const cashCollections = cashOn('COLLECTION');
    const driverCash = round2(handovers.filter((h) => localDate(new Date(h.at)) === date).reduce((s, h) => s + h.amount, 0));
    // A4: petty expenses draw on office cash through vouchers, so they leave the day's takings alone.
    let room = cashSales + cashCollections + driverCash;
    const dayExpenses = Array.from({ length: int(0, 2) }, () => ({ note: pick(EXPENSES), amount: int(3, 12) * 50 })).filter((e) => (room -= e.amount) >= 0);
    const expectedCash = round2(cashSales + cashCollections + driverCash);
    const drawn = chance(0.2) ? pick([-300, -120, -50, 20, 100]) : 0;
    const variance = Math.max(drawn, -Math.floor(expectedCash)); // a shortage can't exceed what was collected
    const countedCash = round2(expectedCash + variance);
    // Break the count into notes the way a drawer fills up: bundles of ₹500, a spread of smaller notes, coins for the rest.
    const denominations: Record<string, number> = {};
    let left = Math.round(countedCash);
    for (const face of [500, 200, 100, 50, 20, 10, 5, 2, 1]) {
      const keepBack = face >= 100 ? Math.min(left, Math.floor((left * int(5, 20)) / 100)) : 0;
      const n = Math.floor((left - keepBack) / face);
      if (n > 0) denominations[String(face)] = n;
      left -= n * face;
    }
    // All the collected cash moves to office cash; the float stays in the drawer at the same amount every day.
    const cashToOffice = countedCash;
    const closedBy = chance(0.6) ? 'usr-divya' : 'usr-anjali';
    const closedAt = dayAt(d, 20, int(0, 30));
    const notes = variance < 0 ? 'Shortage checked against the day book; logged to staff account' : variance > 0 ? 'Excess kept aside pending customer claim' : null;
    const openedAt = dayAt(d, 9, 0);
    openings.push({ id: `opn-h${String(openings.length + 1).padStart(2, '0')}`, date, counterId: 'COUNTER-01', changeFloat, denominations: floatCount, openedBy: closedBy, openedAt: openedAt.toISOString() });
    log(openedAt, closedBy, null, 'COUNTER_OPENED', `${date}: change float ${inr(changeFloat)} counted; kept out of the books`, { openingId: openings[openings.length - 1].id });
    closings.push({
      id: `cls-h${String(closings.length + 1).padStart(2, '0')}`, date, counterId: 'COUNTER-01', closedBy, closedAt: closedAt.toISOString(), changeFloat, floatDenominations: floatCount,
      cashSales, cashCollections, driverCash, expenses: [], expectedCash, denominations, countedCash, variance, cashToOffice, notes,
    });
    const closingId = closings[closings.length - 1].id;
    log(closedAt, closedBy, null, 'COUNTER_CLOSED', `${date}: expected ${inr(expectedCash)}, counted ${inr(countedCash)}; ${inr(cashToOffice)} moved to office cash; change float ${inr(changeFloat)} set aside (not in the books)`, { closingId });
    if (variance) log(closedAt, closedBy, null, 'CASH_VARIANCE', `${variance < 0 ? 'Shortage' : 'Excess'} of ${inr(Math.abs(variance))} in collected cash at COUNTER-01 on ${date} — ${notes}`, { closingId });

    // --- A4: the office cash book. The day's petty vouchers are paid at midday, the closing comes in at night, and the MD takes
    //     cash on about 6 days in 10 (Tally: 10 times in 17 days), leaving the DEMO float of the office book.
    const fy = fiscalYear(closedAt);
    dayExpenses.forEach((e, i) => {
      const at = dayAt(d, 13, 10 + i * 7);
      const voucherNo = `PCV-H${String(pettyVouchers.length + 1).padStart(4, '0')}/${fy}`;
      const head = db.expenseHeads.find((h) => h.name === EXPENSE_HEAD[e.note])!;
      const id = `pcv-h${String(pettyVouchers.length + 1).padStart(4, '0')}`;
      const paidTo = e.note === 'Loading charges' ? 'Loading crew' : e.note === 'Courier' ? 'Courier office' : closedBy === 'usr-divya' ? 'Divya R' : 'Anjali M';
      pettyVouchers.push({ id, voucherNo, headId: head.id, paidTo, amount: e.amount, note: e.note, status: 'PAID', createdBy: closedBy, createdAt: at.toISOString(), decidedBy: null, decidedAt: null, decisionNote: null, paidAt: at.toISOString() });
      officeCash.push({ id: `ofc-${id}`, at: at.toISOString(), date, kind: 'PETTY_CASH', ref: voucherNo, cashIn: 0, cashOut: e.amount, narration: `${head.name}: ${paidTo}`, by: closedBy, voucherId: id });
      officeBalance = round2(officeBalance - e.amount);
      log(at, closedBy, null, 'PETTY_PAID', `${voucherNo}: ${inr(e.amount)} to ${paidTo} (${head.name}); office cash now ${inr(officeBalance)}`, { voucherId: id });
    });
    officeCash.push({ id: `ofc-${closingId}`, at: closedAt.toISOString(), date, kind: 'COUNTER_CLOSING', ref: date, cashIn: countedCash, cashOut: 0, narration: `Counter closing ${date}: counted collected cash`, by: closedBy, closingId });
    officeBalance = round2(officeBalance + countedCash);
    const last = d === operatingDays[operatingDays.length - 1];
    if (last || closings.length % 5 === 1 || closings.length % 5 === 3 || closings.length % 5 === 0) {
      // Whole hundreds on an ordinary day; the last day leaves exactly the DEMO balance the script starts from.
      const take = last ? round2(officeBalance - DEMO_OFFICE_CASH) : Math.floor(Math.max(0, officeBalance - DEMO_OFFICE_CASH) / 100) * 100;
      if (take > 0) {
        const at = new Date(closedAt.getTime() + 10 * 60_000);
        const id = `cmd-h${String(mdCashVouchers.length + 1).padStart(4, '0')}`;
        const voucherNo = `CMD-H${String(mdCashVouchers.length + 1).padStart(4, '0')}/${fy}`;
        mdCashVouchers.push({ id, voucherNo, amount: take, note: null, debitLedger: db.settings.mdCashLedger, creditLedger: db.settings.officeCashLedger, createdBy: closedBy, createdAt: at.toISOString() });
        officeCash.push({ id: `ofc-${id}`, at: at.toISOString(), date, kind: 'CASH_TO_MD', ref: voucherNo, cashIn: 0, cashOut: take, narration: 'Cash taken by the MD', by: closedBy, voucherId: id });
        officeBalance = round2(officeBalance - take);
        log(at, closedBy, null, 'CASH_TO_MD', `${voucherNo}: ${inr(take)} to the MD (Payment: ${db.settings.mdCashLedger}, from ${db.settings.officeCashLedger}); office cash now ${inr(officeBalance)}`, { voucherId: id });
      }
    }
  }

  // --- A4: the stock adjustment documents of the history's picking shortages (the racks were corrected at the time) ---------
  const shortageDocs: StockDoc[] = discrepancies
    .filter((x) => x.reason === 'SHORTAGE' && x.batchId && x.requestedQty > x.verifiedQty)
    .sort((a, b) => a.at.localeCompare(b.at))
    .map((x, i): StockDoc => {
      const change = round3(x.verifiedQty - x.requestedQty);
      const item = db.items.find((it) => it.id === x.itemId)!;
      const rate = item.lastPurchaseRate;
      const order = plans.find((p) => p.order.id === x.orderId)?.order;
      const id = `sd-h${String(i + 1).padStart(3, '0')}`;
      const docNo = `ADJ-H${String(i + 1).padStart(4, '0')}/${fiscalYear(new Date(x.at))}`;
      log(new Date(x.at), x.checkerId, x.orderId, 'STOCK_DOC_POSTED', `${docNo}: ${item.name} ${change} on the rack; short at picking on ${order?.orderNo ?? ''}`, { stockDocId: id, ...(x.batchId && { batchId: x.batchId }) });
      return {
        id, docNo, kind: 'ADJUSTMENT', source: 'PICK_SHORTAGE', status: 'POSTED', reason: 'PICK_SHORTAGE', note: `Short at picking on ${order?.orderNo ?? ''}`, godownId: x.godownId,
        lines: [{ id: `${id}-1`, batchId: x.batchId!, itemId: x.itemId, godownId: x.godownId, qty: change, physicalBefore: null, physicalAfter: null, quarantinedBefore: null, quarantinedAfter: null, costRate: rate, value: round2(change * rate), tallyStockItem: null }],
        orderId: x.orderId, countId: null, createdBy: x.checkerId, createdAt: x.at, decidedBy: null, decidedAt: null, decisionNote: null, postedAt: x.at,
      };
    });

  // --- e-Invoice and e-Way Bill numbers (DEMO series), minted in invoice order -----------------
  for (const o of plans.map((p) => p.order).sort((a, b) => a.invoicedAt!.localeCompare(b.invoicedAt!))) {
    const c = customer(o.customerId);
    const at = new Date(o.invoicedAt!);
    const by = o.deliveryRequired ? 'usr-anjali' : o.billingAgentId;
    const tripRef = o.deliveryTripId ? { tripId: o.deliveryTripId } : undefined;
    if (needsEInvoice(c)) {
      o.einvoice = issueEInvoice(db, o, c, at);
      log(at, by, o.id, 'EINVOICE_GENERATED', `${o.invoiceNo}: IRN ${shortIrn(o.einvoice.irn)}, Ack ${o.einvoice.ackNo} (DEMO)`, tripRef);
    }
    if (needsEwayBill(db, o)) {
      const trip = trips.find((t) => t.id === o.deliveryTripId)!;
      const reg = db.vehicles.find((v) => v.id === trip.vehicleId)!.regNumber;
      o.ewayBill = issueEwayBill(db, { docType: 'INV', docNo: o.invoiceNo!, fromGodownId: dispatchGodownFor(o), distanceKm: c.distanceKm, vehicleRegNumber: reg }, at);
      log(at, by, o.id, 'EWAY_BILL_GENERATED', `EWB ${o.ewayBill.ewbNo} for ${o.invoiceNo}; Part B ${o.ewayBill.vehicleNo} (DEMO)`, tripRef);
    }
  }

  db.orders.push(...plans.map((p) => p.order));
  db.receipts.push(...receipts);
  db.bills.push(...bills);
  db.trips.push(...trips);
  db.cashHandovers.push(...handovers);
  db.counterOpenings.push(...openings);
  db.counterClosings.push(...closings);
  db.pettyVouchers.push(...pettyVouchers);
  db.mdCashVouchers.push(...mdCashVouchers);
  db.officeCash.push(...officeCash);
  db.stockDocs.push(...shortageDocs);
  db.discrepancies.push(...discrepancies);
  db.damageLogs.push(...damageLogs);
  db.audit.push(...audit.sort((a, b) => a.at.localeCompare(b.at)));
  return db;
}

/**
 * The seed the app runs on: buildSeed() plus 30 days of DEMO history (sales, then E purchasing).
 * A1: the history belongs to the CTL book; the FS book starts without one.
 */
export const buildDemoSeed = (now: Date = new Date(), company: CompanyCode = 'CTL') =>
  company === 'FS' ? buildSeed(now, 'FS') : addPurchaseHistory(addDemoHistory(buildSeed(now), now), now);
