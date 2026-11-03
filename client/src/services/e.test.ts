// Batch E (post-MVP points 18 and 11): suppliers, purchase orders with supervisor approval, two-step
// receiving (arrival, godown inspection), supplier bills with the 3-way check, supplier payments, the
// supplier ledger and payables ageing, counter cash paid to suppliers, and stock-take blind counts.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildDemoSeed } from '../data/demoHistory';
import { buildSeed } from '../data/seed';
import { activityRows } from './activity';
import { inventoryAlerts } from './alerts';
import { closeCounter, counterDay, expectedCash } from './counter';
import { buildDashboard } from './dashboard';
import { getDb, resetDb } from './db';
import * as inventory from './inventory';
import * as orders from './orders';
import { fiscalYear, localDate } from './orders';
import * as payables from './payables';
import * as purchase from './purchase';
import { buildReport } from './reports';
import { setActingRole } from './roles';
import { highestUsed, numbering, updateNumbering, updateSettings } from './settings';
import * as stocktake from './stocktake';
import { openToday } from './testkit';
import type { AuditEvent, Database } from '../types';

const DIVYA = 'usr-divya'; // Billing + Purchase
const ANJALI = 'usr-anjali'; // Billing only
const ARUN = 'usr-arun'; // Supervisor
const MANOJ = 'usr-manoj'; // Godown
const BIJU = 'usr-biju'; // Godown + Security
const MD = 'usr-mohan';
const EXP = '2027-10-31';
const BREAST = 'item-ctl1001';
const NUGGETS = 'item-ctl1002';
const OIL = 'item-fort-sun';

const db = () => getDb() as Database;
const fy = () => fiscalYear();
const lastEvent = (action?: string): AuditEvent => [...db().audit].reverse().find((e) => !action || e.action === action)!;
const physical = (itemId: string) => db().batches.filter((b) => b.itemId === itemId).reduce((s, b) => s + b.qtyPhysical, 0);
const item = (id: string) => db().items.find((i) => i.id === id)!;

/** Kerala Cold Chain Poultry: 60 × Chicken Breast at ₹512 + 80 × Nuggets at ₹252, 5% GST = ₹53,424 (above ₹50,000). */
const bigPo = () =>
  purchase.savePo({ supplierId: 'sup-001', godownId: 'gdn-chk', expectedDate: '2026-12-31', lines: [{ itemId: BREAST, qty: 60, rate: 512 }, { itemId: NUGGETS, qty: 80, rate: 252 }] }, DIVYA);

/** Southern Edible Oils: FORTUNE oil, 100 at ₹151 + 5% = ₹15,855 (within the limit). */
const smallPo = (qty = 100, rate = 151) => purchase.savePo({ supplierId: 'sup-002', godownId: 'gdn-chk', expectedDate: '2026-12-31', lines: [{ itemId: OIL, qty, rate }] }, DIVYA);

const sentBigPo = () => {
  const po = bigPo();
  purchase.submitPoForApproval(po.id, DIVYA);
  purchase.approvePo(po.id, { note: 'Festive stock' }, ARUN);
  return purchase.sendPo(po.id, DIVYA);
};

const sentSmallPo = (qty?: number, rate?: number) => purchase.sendPo(smallPo(qty, rate).id, DIVYA);

const arrive = (poId: string, doc: string, lines: [string, number][], assignedTo = MANOJ) => {
  const po = purchase.getPo(poId);
  return purchase.recordArrival(
    { poId, supplierDocNo: doc, supplierDocDate: localDate(), assignedTo, lines: lines.map(([itemId, qty]) => ({ poLineId: po.lines.find((l) => l.itemId === itemId)!.id, qty })) },
    DIVYA,
  );
};

type Check = { received: number; accepted: number; batch?: string; expiry?: string; reason?: 'DAMAGED' | 'WRONG_ITEM' | 'SHORT_EXPIRY'; note?: string };
const inspectBody = (grnId: string, checks: Record<string, Check>) => ({
  lines: purchase.getGrn(grnId).lines.map((l) => {
    const c = checks[l.itemId];
    return {
      grnLineId: l.id,
      receivedQty: c.received,
      acceptedQty: c.accepted,
      batchNumber: c.batch ?? `LOT-${l.item.sku}`,
      expiryDate: c.expiry ?? EXP,
      condition: c.reason === 'DAMAGED' ? ('DAMAGED' as const) : ('GOOD' as const),
      reason: c.reason,
      note: c.note,
    };
  }),
});
const inspect = (grnId: string, checks: Record<string, Check>, by = MANOJ) => purchase.inspectGrn(grnId, inspectBody(grnId, checks), by);

/** Big PO received in two deliveries: 40 + 80 (6 nuggets damaged), then 20 + 6. */
function receiveBigPoInFull() {
  const po = sentBigPo();
  const g1 = arrive(po.id, 'DN-4471', [[BREAST, 40], [NUGGETS, 80]]);
  inspect(g1.id, { [BREAST]: { received: 40, accepted: 40, batch: 'KCC-B-2611' }, [NUGGETS]: { received: 80, accepted: 74, batch: 'KCC-N-2611', reason: 'DAMAGED', note: 'Packs torn' } });
  const g2 = arrive(po.id, 'DN-4502', [[BREAST, 20], [NUGGETS, 6]]);
  inspect(g2.id, { [BREAST]: { received: 20, accepted: 20, batch: 'KCC-B-2611' }, [NUGGETS]: { received: 6, accepted: 6, batch: 'KCC-N-2611' } });
  return { po, g1, g2 };
}

const billBody = (grnIds: string[], lines: { itemId: string; qty: number; rate: number; gstRate?: number }[], extra: object = {}) => {
  const exp = payables.expectedLines('sup-001', grnIds);
  return {
    supplierId: 'sup-001',
    supplierBillNo: 'KCC/26-27/0918',
    billDate: localDate(),
    grnIds,
    lines: lines.map((l) => ({ poLineId: exp.find((e) => e.itemId === l.itemId)!.poLineId, qty: l.qty, rate: l.rate, gstRate: l.gstRate ?? 5 })),
    ...extra,
  };
};

beforeEach(() => resetDb(buildSeed()));
afterEach(() => setActingRole(null));

describe('suppliers and the Purchase role (E 1)', () => {
  it('seeds five DEMO suppliers with valid GSTINs, one inter-state, and opening payables as open bills', () => {
    // A1: plus the sister company (Food Solutions) as a supplier ledger.
    expect(db().suppliers.filter((x) => x.sisterCompany).map((x) => [x.code, x.sisterCompany])).toEqual([['SIS-FS', 'FS']]);
    const s = db().suppliers.filter((x) => !x.sisterCompany);
    expect(s).toHaveLength(5);
    expect(s.filter((x) => x.stateCode !== '32').map((x) => x.code)).toEqual(['SUP-004']);
    expect(s.every((x) => x.name.includes('DEMO'))).toBe(true);
    expect(db().purchaseBills.filter((b) => b.status === 'OPENING').map((b) => [b.billRef, b.pending])).toEqual([
      ['OPENING/SUP-001', 48600],
      ['OPENING/SUP-002', 36250],
      ['OPENING/SUP-004', 22480],
      ['OPENING/SUP-005', 14900],
    ]);
  });

  it('validates the GSTIN check digit, refuses duplicates, derives the state, and is purchase / supervisor work', () => {
    const body = { name: 'Mysore Spices (DEMO)', gstin: '29AAKFM7706Q1ZF', address: 'Market Road', city: 'Mysuru', phone: '9845000111', email: 'a@spices.demo', paymentTermsDays: 10 };
    expect(() => purchase.createSupplier(body, DIVYA)).toThrow(/check digit/);
    expect(() => purchase.createSupplier({ ...body, gstin: '32AAKFK7701Q1ZY' }, DIVYA)).toThrow(/already on SUP-001/);
    expect(() => purchase.createSupplier({ ...body, gstin: '29AAKFM7706Q1ZE' }, ANJALI)).toThrow(/Only purchase or the supervisor/);
    expect(() => purchase.createSupplier({ ...body, gstin: '29AAKFM7706Q1ZE' }, MD)).toThrow(/Only purchase or the supervisor/);
    const s = purchase.createSupplier({ ...body, gstin: '29AAKFM7706Q1ZE', openingBalance: 5000 }, ARUN);
    expect(s).toMatchObject({ code: 'SUP-006', stateCode: '29' });
    expect(payables.supplierLedger(s.id).closingBalance).toBe(5000);
    expect(lastEvent()).toMatchObject({ action: 'SUPPLIER_CREATED', role: 'ADMIN', refs: { supplierId: s.id } });
    expect(lastEvent().detail).toMatch(/inter-state: input IGST/);
  });

  it('records the acting role: Divya acts as Purchase for purchase work', () => {
    setActingRole('BILLING');
    smallPo();
    expect(lastEvent('PO_SAVED').role).toBe('PURCHASE'); // the gate accepted her as Purchase
    setActingRole('PURCHASE');
    smallPo(10);
    expect(lastEvent('PO_SAVED').role).toBe('PURCHASE');
    expect(activityRows(db())[0]).toMatchObject({ area: 'PURCHASE', label: 'Purchase order saved', supplier: { id: 'sup-002' }, doc: { kind: 'PO', no: `PO-00002/${fy()}` } });
  });
});

describe('purchase orders and the approval threshold (E 2)', () => {
  it('totals like sales, numbers PO-00001 and needs approval above ₹50,000 before it can be sent', () => {
    const po = bigPo();
    expect(po).toMatchObject({ poNo: `PO-00001/${fy()}`, status: 'DRAFT', subtotal: 50880, cgstAmount: 1272, sgstAmount: 1272, igstAmount: 0, grandTotal: 53424 });
    expect(() => purchase.sendPo(po.id, DIVYA)).toThrow(/above the ₹50,000.00 limit: the supervisor must approve it/);
    purchase.submitPoForApproval(po.id, DIVYA);
    expect(purchase.getPo(po.id).status).toBe('AWAITING_APPROVAL');
    expect(() => purchase.approvePo(po.id, {}, DIVYA)).toThrow(/Only the supervisor/);
    expect(() => purchase.sendPo(po.id, DIVYA)).toThrow(/awaiting approval; cannot send it/);
    purchase.approvePo(po.id, { note: 'Festive stock' }, ARUN);
    expect(purchase.getPo(po.id)).toMatchObject({ status: 'APPROVED', approvalBy: ARUN, approvalNote: 'Festive stock' });
    expect(purchase.sendPo(po.id, DIVYA)).toMatchObject({ status: 'SENT', sentBy: DIVYA });
    expect(lastEvent().detail).toMatch(/PO-00001\/.* sent to Kerala Cold Chain Poultry \(DEMO\): ₹53,424.00, .*\(approved by Arun Varma\)/);
  });

  it('sends a PO at or under the limit straight away, and the limit is editable', () => {
    const small = smallPo();
    expect(small.grandTotal).toBe(15855);
    expect(() => purchase.submitPoForApproval(small.id, DIVYA)).toThrow(/within the ₹50,000.00 limit; mark it sent/);
    updateSettings({ ...db().settings, poApprovalLimit: 15855 }, ARUN);
    expect(purchase.getPo(small.id).needsApproval).toBe(false); // at the limit, not above it
    updateSettings({ ...db().settings, poApprovalLimit: 15000 }, ARUN);
    expect(lastEvent('SETTINGS_CHANGED').detail).toBe('poApprovalLimit: 15855 → 15000');
    expect(() => purchase.sendPo(small.id, DIVYA)).toThrow(/supervisor must approve/);
    updateSettings({ ...db().settings, poApprovalLimit: 50000 }, ARUN);
    expect(purchase.sendPo(small.id, DIVYA).status).toBe('SENT');
  });

  it('a rejection returns the PO to purchase as a draft; an edit clears an approval', () => {
    const po = bigPo();
    purchase.submitPoForApproval(po.id, DIVYA);
    expect(() => purchase.rejectPo(po.id, { note: ' ' }, ARUN)).toThrow(/Add a note/);
    purchase.rejectPo(po.id, { note: 'Split it across two weeks' }, ARUN);
    expect(purchase.getPo(po.id)).toMatchObject({ status: 'DRAFT', rejectedNote: 'Split it across two weeks' });
    purchase.submitPoForApproval(po.id, DIVYA);
    purchase.approvePo(po.id, {}, ARUN);
    purchase.savePo({ poId: po.id, supplierId: 'sup-001', godownId: 'gdn-chk', expectedDate: '2026-12-31', lines: [{ itemId: BREAST, qty: 70, rate: 512 }] }, DIVYA);
    expect(purchase.getPo(po.id)).toMatchObject({ status: 'DRAFT', approvalBy: null, grandTotal: 37632 });
    expect(lastEvent().detail).toMatch(/edited while approved, back to draft/);
    expect(() => purchase.savePo({ supplierId: 'sup-001', godownId: 'gdn-chk', expectedDate: '2026-12-31', lines: [{ itemId: BREAST, qty: 1, rate: 512 }, { itemId: BREAST, qty: 2, rate: 512 }] }, DIVYA)).toThrow(
      /one PO line/,
    );
    expect(() => smallPo()).not.toThrow();
    expect(() => purchase.savePo({ supplierId: 'sup-002', godownId: 'gdn-chk', expectedDate: '2026-12-31', lines: [{ itemId: OIL, qty: 1, rate: 151 }] }, ANJALI)).toThrow(/Only purchase/);
  });

  it('cancels before anything arrived; short-closes a partly received PO with a reason', () => {
    const a = sentSmallPo();
    purchase.cancelPo(a.id, { note: 'Supplier out of stock' }, DIVYA);
    expect(purchase.getPo(a.id)).toMatchObject({ status: 'CANCELLED', closedReason: 'Supplier out of stock' });
    const b = sentSmallPo();
    const g = arrive(b.id, 'SO-1', [[OIL, 60]]);
    expect(() => purchase.cancelPo(b.id, { note: 'x' }, DIVYA)).toThrow(/short-close it instead/);
    expect(() => purchase.shortClosePo(b.id, { note: 'x' }, DIVYA)).toThrow(/only a partly received PO/);
    inspect(g.id, { [OIL]: { received: 60, accepted: 60 } });
    purchase.shortClosePo(b.id, { note: 'Rest discontinued' }, DIVYA);
    const p = purchase.getPo(b.id);
    expect(p.status).toBe('CLOSED');
    expect(p.lines[0].progress).toMatchObject({ ordered: 100, accepted: 60, pending: 0, shortClosed: 40 });
    expect(lastEvent().detail).toMatch(/short-closed: Rest discontinued; not coming: 40 Nos FORTUNE/);
  });

  it('shows the PO-quantity still on order in the low-stock alerts', () => {
    expect(inventoryAlerts(db()).lowStock.find((l) => l.itemId === BREAST)).toMatchObject({ available: 17, onOrder: 0 });
    const po = sentBigPo();
    expect(inventoryAlerts(db()).lowStock.find((l) => l.itemId === BREAST)!.onOrder).toBe(60);
    const g = arrive(po.id, 'DN-1', [[BREAST, 3], [NUGGETS, 1]]);
    expect(buildDashboard(db()).lowStock.find((l) => l.id === BREAST)!.onOrder).toBe(60); // arrived but not inspected
    inspect(g.id, { [BREAST]: { received: 3, accepted: 3 }, [NUGGETS]: { received: 1, accepted: 1 } });
    expect(inventoryAlerts(db()).lowStock.find((l) => l.itemId === BREAST)).toMatchObject({ available: 20, onOrder: 57 });
  });
});

describe('two-step receiving (E 3)', () => {
  it('arrival records the delivery note and assigns it; stock moves only at inspection, by the assignee', () => {
    const po = sentBigPo();
    const before = physical(BREAST);
    const g = arrive(po.id, 'DN-4471', [[BREAST, 40], [NUGGETS, 80]]);
    expect(g).toMatchObject({ grnNo: `GRN-00001/${fy()}`, status: 'AWAITING_INSPECTION', assignedTo: MANOJ, supplierDocNo: 'DN-4471' });
    expect(physical(BREAST)).toBe(before);
    expect(purchase.getPo(po.id).status).toBe('SENT');
    expect(lastEvent().detail).toMatch(/GRN-00001.*DN-4471 against PO-00001.*40 Pack Chicken Breast.*assigned to Manoj K for inspection/);
    expect(() => arrive(po.id, 'dn-4471', [[BREAST, 1]])).toThrow(/already received on GRN-00001/);
    expect(() => arrive(po.id, 'DN-9', [[BREAST, 1]], DIVYA)).toThrow(/holds the Godown role/);
    expect(() => inspect(g.id, { [BREAST]: { received: 40, accepted: 40 }, [NUGGETS]: { received: 80, accepted: 80 } }, BIJU)).toThrow(/assigned to Manoj K/);
    expect(() => inspect(g.id, { [BREAST]: { received: 40, accepted: 40 }, [NUGGETS]: { received: 80, accepted: 80 } }, ANJALI)).toThrow(/Only the godown/);
    expect(() => inspect(g.id, { [BREAST]: { received: 40, accepted: 40, batch: '' }, [NUGGETS]: { received: 80, accepted: 80 } })).toThrow(/batch number and expiry/);
    purchase.reassignGrn(g.id, { assignedTo: BIJU }, DIVYA);
    expect(lastEvent().detail).toMatch(/inspection: Manoj K → Biju Thomas/);
    inspect(g.id, { [BREAST]: { received: 40, accepted: 40 }, [NUGGETS]: { received: 80, accepted: 80 } }, BIJU);
    expect(physical(BREAST)).toBe(before + 40);
  });

  it('only the accepted quantity enters stock; not-accepted goods are recorded with a reason', () => {
    const po = sentBigPo();
    const g = arrive(po.id, 'DN-4471', [[BREAST, 40], [NUGGETS, 80]]);
    const nuggetsBefore = physical(NUGGETS);
    expect(() => inspect(g.id, { [BREAST]: { received: 40, accepted: 40 }, [NUGGETS]: { received: 80, accepted: 74 } })).toThrow(/say why 6 Pack was not accepted/);
    expect(() => inspect(g.id, { [BREAST]: { received: 40, accepted: 41 }, [NUGGETS]: { received: 80, accepted: 80 } })).toThrow(/more than the 40 Pack received/);
    inspect(g.id, { [BREAST]: { received: 40, accepted: 40, batch: 'kcc-b-2611' }, [NUGGETS]: { received: 80, accepted: 74, batch: 'KCC-N-2611', reason: 'DAMAGED', note: 'Packs torn' } });
    const nb = db().batches.find((b) => b.batchNumber === 'KCC-N-2611')!;
    expect(nb).toMatchObject({ itemId: NUGGETS, godownId: 'gdn-chk', expiryDate: EXP, qtyPhysical: 74, qtyReservedInProgress: 0, qtyQuarantinedDamaged: 0 });
    expect(db().batches.find((b) => b.batchNumber === 'KCC-B-2611')!.qtyPhysical).toBe(40); // batch numbers are stored upper case
    expect(physical(NUGGETS)).toBe(nuggetsBefore + 74);
    const grn = purchase.getGrn(g.id);
    expect(grn.lines.find((l) => l.itemId === NUGGETS)!.notAccepted).toEqual([{ reason: 'DAMAGED', qty: 6, note: 'Packs torn' }]);
    expect(lastEvent('GRN_INSPECTED').detail).toMatch(/accepted 40 Pack Chicken Breast Boneless 2kg, 74 Pack Chicken Nuggets 1kg; not accepted: 6 Pack Chicken Nuggets 1kg \(damaged: Packs torn\)/);
    expect(lastEvent('STOCK_RECEIVED').refs).toMatchObject({ batchId: nb.id, grnId: g.id });
    // The godown alerts and stock views read batches live: Nuggets are no longer low.
    expect(inventoryAlerts(db()).lowStock.some((l) => l.itemId === NUGGETS)).toBe(false);
  });

  it('part-deliveries keep the PO partly received with pending quantities until a later note completes it', () => {
    const po = sentBigPo();
    const g1 = arrive(po.id, 'DN-4471', [[BREAST, 40], [NUGGETS, 80]]);
    inspect(g1.id, { [BREAST]: { received: 40, accepted: 40 }, [NUGGETS]: { received: 80, accepted: 74, reason: 'DAMAGED' } });
    let p = purchase.getPo(po.id);
    expect(p.status).toBe('PARTLY_RECEIVED');
    expect(p.lines.map((l) => [l.progress.ordered, l.progress.received, l.progress.notAccepted, l.progress.accepted, l.progress.pending])).toEqual([
      [60, 40, 0, 40, 20],
      [80, 80, 6, 74, 6],
    ]);
    const g2 = arrive(po.id, 'DN-4502', [[BREAST, 20], [NUGGETS, 6]]);
    inspect(g2.id, { [BREAST]: { received: 20, accepted: 20 }, [NUGGETS]: { received: 6, accepted: 6 } });
    p = purchase.getPo(po.id);
    expect(p.status).toBe('RECEIVED');
    expect(p.pendingQty).toBe(0);
    expect(() => arrive(po.id, 'DN-5000', [[BREAST, 1]])).toThrow(/received; goods can only arrive against a sent PO/);
  });

  it('flags excess beyond the PO at arrival and never accepts it', () => {
    const po = sentSmallPo();
    const g = arrive(po.id, 'SO-7781', [[OIL, 110]]);
    expect(lastEvent().detail).toMatch(/excess flagged: FORTUNE FRYOLA SUN 1 LTR 10 Nos over the 100 Nos still open/);
    expect(() => inspect(g.id, { [OIL]: { received: 110, accepted: 110 } })).toThrow(/only 100 Nos is still open on PO-00001.*excess 10 Nos cannot be accepted/);
    const before = physical(OIL);
    inspect(g.id, { [OIL]: { received: 110, accepted: 100 } }); // no reason needed: the excess is flagged automatically
    expect(purchase.getGrn(g.id).lines[0].notAccepted).toEqual([{ reason: 'EXCESS', qty: 10, note: null }]);
    expect(physical(OIL)).toBe(before + 100);
    expect(purchase.getPo(po.id).lines[0].progress).toMatchObject({ received: 110, excess: 10, notAccepted: 10, accepted: 100, pending: 0 });
  });

  it('adds to an existing batch only with the same expiry, and refuses expired goods', () => {
    const po = sentSmallPo(30);
    const g = arrive(po.id, 'SO-1', [[OIL, 30]]);
    expect(() => inspect(g.id, { [OIL]: { received: 30, accepted: 30, batch: 'FT-901', expiry: '2027-08-31' } })).toThrow(/FT-901 at Main \(Chackai\) already expires on 2027-07-31/);
    expect(() => inspect(g.id, { [OIL]: { received: 30, accepted: 30, batch: 'OLD-1', expiry: '2025-01-31' } })).toThrow(/expired on 2025-01-31; it cannot be accepted/);
    inspect(g.id, { [OIL]: { received: 30, accepted: 30, batch: 'FT-901', expiry: '2027-07-31' } });
    expect(db().batches.find((b) => b.id === 'batch-ft-901')!.qtyPhysical).toBe(150);
  });

  it("updates the item's lastPurchaseRate to the PO rate when goods are accepted", () => {
    expect(item(OIL).lastPurchaseRate).toBe(151);
    const rejected = sentSmallPo(10, 160);
    inspect(arrive(rejected.id, 'SO-1', [[OIL, 10]]).id, { [OIL]: { received: 10, accepted: 0, reason: 'WRONG_ITEM' } });
    expect(item(OIL).lastPurchaseRate).toBe(151); // nothing accepted: the rate is unchanged
    const po = sentSmallPo(50, 158);
    inspect(arrive(po.id, 'SO-2', [[OIL, 50]]).id, { [OIL]: { received: 50, accepted: 50 } });
    expect(item(OIL).lastPurchaseRate).toBe(158);
    expect(lastEvent('STOCK_RECEIVED').detail).toMatch(/last purchase rate ₹151.00 → ₹158.00/);
  });
});

describe('supplier bills and the 3-way check (E 4)', () => {
  it('flags a rate difference with its value; it waits for the supervisor before it can be paid', () => {
    const { g1, g2 } = receiveBigPoInFull();
    const body = billBody([g1.id, g2.id], [{ itemId: BREAST, qty: 60, rate: 515 }, { itemId: NUGGETS, qty: 80, rate: 252 }]);
    const preview = payables.previewBill(body);
    expect(db().purchaseBills.filter((b) => b.status !== 'OPENING')).toHaveLength(0); // preview saves nothing
    expect(preview.flags).toEqual([{ kind: 'RATE', itemId: BREAST, expected: 512, billed: 515, amount: 189 }]);
    expect(preview).toMatchObject({ subtotal: 51060, cgstAmount: 1276.5, sgstAmount: 1276.5, total: 53613, expectedTotal: 53424 });
    const bill = payables.enterBill(body, DIVYA);
    expect(bill).toMatchObject({ billRef: `PB-00001/${fy()}`, status: 'AWAITING_ACCEPTANCE', total: 53613, pending: 53613 });
    expect(bill.dueDate).toBe(orders.addDays(localDate(), 15));
    expect(lastEvent().detail).toMatch(/Rate Chicken Breast Boneless 2kg: expected ₹512.00, billed ₹515.00 \(\+₹189.00\) — waiting for supervisor acceptance/);
    expect(() => payables.recordSupplierPayment({ supplierId: 'sup-001', mode: 'BANK', reference: 'UTR1', amount: 1000, allocation: 'SELECTED', billIds: [bill.id] }, DIVYA)).toThrow(/waiting for the supervisor/);
    // Oldest-first never touches it either.
    const p = payables.recordSupplierPayment({ supplierId: 'sup-001', mode: 'BANK', reference: 'UTR1', amount: 1000, allocation: 'OLDEST_FIRST' }, DIVYA);
    expect(p.allocations.map((a) => a.ref)).toEqual(['OPENING/SUP-001']);
    expect(() => payables.acceptBillDifference(bill.id, { note: 'ok' }, DIVYA)).toThrow(/Only the supervisor/);
    payables.acceptBillDifference(bill.id, { note: 'Price rise agreed on phone' }, ARUN);
    expect(payables.getBill(bill.id)).toMatchObject({ status: 'ACCEPTED', payable: true, acceptedBy: ARUN });
  });

  it('flags quantity, GST and total differences; a note from purchase makes the bill payable', () => {
    const po = sentBigPo();
    const g1 = arrive(po.id, 'DN-4471', [[BREAST, 40], [NUGGETS, 80]]);
    inspect(g1.id, { [BREAST]: { received: 40, accepted: 40 }, [NUGGETS]: { received: 80, accepted: 74, reason: 'DAMAGED' } });
    const check = payables.previewBill(billBody([g1.id], [{ itemId: BREAST, qty: 40, rate: 512, gstRate: 12 }, { itemId: NUGGETS, qty: 80, rate: 252 }], { supplierTotal: 45000 }));
    expect(check.flags.map((f) => [f.kind, f.expected, f.billed, f.amount])).toEqual([
      ['TAX', 5, 12, 1433.6],
      ['QTY', 74, 80, 1587.6],
      ['TOTAL', 44106, 45000, 894],
    ]);
    expect(check.total).toBe(45000);
    const bill = payables.enterBill(billBody([g1.id], [{ itemId: BREAST, qty: 40, rate: 512 }, { itemId: NUGGETS, qty: 80, rate: 252 }], { note: 'Debit note for 6 damaged packs to follow' }), DIVYA);
    expect(bill).toMatchObject({ status: 'NOTED', differenceNote: 'Debit note for 6 damaged packs to follow' });
    expect(payables.getBill(bill.id).payable).toBe(true);
  });

  it('matches cleanly, numbers PB-, bills each receiving note once and only after inspection', () => {
    const po = sentBigPo();
    const g1 = arrive(po.id, 'DN-4471', [[BREAST, 60], [NUGGETS, 80]]);
    expect(() => payables.expectedLines('sup-001', [g1.id])).toThrow(/not been inspected yet/);
    inspect(g1.id, { [BREAST]: { received: 60, accepted: 60 }, [NUGGETS]: { received: 80, accepted: 80 } });
    const body = billBody([g1.id], [{ itemId: BREAST, qty: 60, rate: 512 }, { itemId: NUGGETS, qty: 80, rate: 252 }]);
    const bill = payables.enterBill(body, DIVYA);
    expect(bill).toMatchObject({ status: 'MATCHED', flags: [], total: 53424 });
    expect(() => payables.enterBill(body, DIVYA)).toThrow(/already entered as PB-00001/);
    expect(() => payables.enterBill({ ...body, supplierBillNo: 'X-2' }, DIVYA)).toThrow(/GRN-00001.* is already on PB-00001/);
    payables.cancelBill(bill.id, { note: 'Entered against the wrong bill' }, DIVYA);
    expect(purchase.getGrn(g1.id).billId).toBeNull();
    expect(payables.unbilledGrns('sup-001').map((g) => g.grnNo)).toEqual([`GRN-00001/${fy()}`]);
  });

  it('charges input IGST on an inter-state supplier', () => {
    const po = purchase.sendPo(
      purchase.savePo({ supplierId: 'sup-004', godownId: 'gdn-wm', expectedDate: '2026-12-31', lines: [{ itemId: 'item-fruit-88', qty: 500, rate: 22.4 }] }, DIVYA).id,
      DIVYA,
    );
    expect(po).toMatchObject({ isInterState: true, subtotal: 11200, igstAmount: 1344, cgstAmount: 0, grandTotal: 12544 });
    const g = purchase.recordArrival({ poId: po.id, supplierDocNo: 'CBE/771', supplierDocDate: localDate(), assignedTo: MANOJ, lines: [{ poLineId: po.lines[0].id, qty: 500 }] }, DIVYA);
    inspect(g.id, { 'item-fruit-88': { received: 500, accepted: 500 } });
    const exp = payables.expectedLines('sup-004', [g.id]);
    const bill = payables.enterBill({ supplierId: 'sup-004', supplierBillNo: 'CBE/INV/9921', billDate: localDate(), grnIds: [g.id], lines: [{ poLineId: exp[0].poLineId, qty: 500, rate: 22.4, gstRate: 12 }] }, DIVYA);
    expect(bill).toMatchObject({ isInterState: true, igstAmount: 1344, total: 12544, status: 'MATCHED', dueDate: orders.addDays(localDate(), 30) });
  });
});

describe('supplier payments, ledger and ageing (E 5)', () => {
  it('allocates oldest-first or to chosen bills; the ledger always closes at the open bills', () => {
    const { g1, g2 } = receiveBigPoInFull();
    const bill = payables.enterBill(billBody([g1.id, g2.id], [{ itemId: BREAST, qty: 60, rate: 512 }, { itemId: NUGGETS, qty: 80, rate: 252 }]), DIVYA);
    expect(() => payables.recordSupplierPayment({ supplierId: 'sup-001', mode: 'CHEQUE', reference: '45', amount: 100, allocation: 'OLDEST_FIRST' }, DIVYA)).toThrow(/6-digit cheque number/);
    expect(() => payables.recordSupplierPayment({ supplierId: 'sup-001', mode: 'BANK', amount: 100, allocation: 'OLDEST_FIRST' }, DIVYA)).toThrow(/UTR/);
    expect(() => payables.recordSupplierPayment({ supplierId: 'sup-001', mode: 'BANK', reference: 'U', amount: 200000, allocation: 'OLDEST_FIRST' }, DIVYA)).toThrow(
      /more than the ₹1,02,024.00 due on open bills. Advance payments to suppliers are not supported yet/,
    );
    expect(() => payables.recordSupplierPayment({ supplierId: 'sup-001', mode: 'BANK', reference: 'U', amount: 100, allocation: 'OLDEST_FIRST' }, ANJALI)).toThrow(/Only purchase/);
    const p1 = payables.recordSupplierPayment({ supplierId: 'sup-001', mode: 'CHEQUE', reference: '004512', bankName: 'South Indian Bank', amount: 60000, allocation: 'OLDEST_FIRST' }, DIVYA);
    expect(p1).toMatchObject({ voucherNo: `PAY-00001/${fy()}`, fromCounter: false, allocations: [{ ref: 'OPENING/SUP-001', amount: 48600 }, { ref: bill.billRef, amount: 11400 }] });
    const p2 = payables.recordSupplierPayment({ supplierId: 'sup-001', mode: 'BANK', reference: 'UTR88123', amount: 2024, allocation: 'SELECTED', billIds: [bill.id] }, DIVYA);
    expect(p2.allocations).toEqual([{ billId: bill.id, ref: bill.billRef, amount: 2024 }]);
    const ledger = payables.supplierLedger('sup-001');
    expect(ledger.entries.map((e) => [e.kind, e.credit, e.debit, e.balance])).toEqual([
      ['OPENING', 48600, 0, 48600],
      ['BILL', 53424, 0, 102024],
      ['PAYMENT', 0, 60000, 42024],
      ['PAYMENT', 0, 2024, 40000],
    ]);
    expect(ledger.closingBalance).toBe(40000);
    expect(ledger.closingBalance).toBe(ledger.openBills.reduce((s, b) => s + b.pending, 0));
    expect(ledger.supplier).toMatchObject({ outstanding: 40000, overdue: 0 });
    expect(lastEvent('SUPPLIER_PAYMENT').detail).toBe(`PAY-00002/${fy()}: ₹2,024.00 to Kerala Cold Chain Poultry (DEMO) by bank transfer UTR88123 against ${bill.billRef} ₹2,024.00`);
  });

  it('ages payables by days past due: not due / 0–7 / 8–15 / 16–30 / 30+', () => {
    const s = payables.payablesSummary(db());
    expect(s).toMatchObject({ total: 122230, overdue: 85980, overdueSuppliers: 3 });
    expect(s.buckets.map((b) => [b.key, b.amount])).toEqual([
      ['CURRENT', 36250],
      ['D0_7', 48600],
      ['D8_15', 0],
      ['D16_30', 22480],
      ['D30_PLUS', 14900],
    ]);
  });

  it('cash paid to a supplier from the counter lowers that day’s expected collected cash, labelled with the voucher', () => {
    orders.createCounterSale(
      { customerId: 'cust-006', priceLevel: 'Cash & Carry', deliveryRequired: false, paymentMode: 'CASH', submitToInventory: false, items: [{ itemId: OIL, godownId: 'gdn-chk', quantity: 2, unitPrice: 180 }] },
      { components: [{ mode: 'CASH', amount: 378 }] },
      ANJALI,
    );
    openToday();
    const pay = payables.recordSupplierPayment({ supplierId: 'sup-002', mode: 'CASH', amount: 300, allocation: 'OLDEST_FIRST', note: 'Delivery boy paid at the counter' }, DIVYA);
    expect(pay).toMatchObject({ fromCounter: true, reference: null });
    const day = counterDay();
    expect(day).toMatchObject({ cashSales: 378, supplierCash: 300, supplierPayments: [{ note: `Supplier payment ${pay.voucherNo} · Southern Edible Oils Agency (DEMO)`, amount: 300, paymentId: pay.id }] });
    expect(expectedCash(day, day.supplierCash)).toBe(78);
    const c = closeCounter({ floatDenominations: { 100: 20, 50: 20, 20: 25, 10: 50 }, denominations: { 50: 1, 20: 1, 5: 1, 2: 1, 1: 1 } }, ANJALI);
    expect(c).toMatchObject({ expectedCash: 78, countedCash: 78, variance: 0, changeFloat: 4000, expenses: [{ note: `Supplier payment ${pay.voucherNo} · Southern Edible Oils Agency (DEMO)`, amount: 300, paymentId: pay.id }] });
    expect(() => payables.recordSupplierPayment({ supplierId: 'sup-002', mode: 'CASH', amount: 100, allocation: 'OLDEST_FIRST' }, DIVYA)).toThrow(/counter is already closed/);
    expect(() => payables.recordSupplierPayment({ supplierId: 'sup-002', mode: 'BANK', reference: 'UTR-2', amount: 100, allocation: 'OLDEST_FIRST' }, DIVYA)).not.toThrow();
  });
});

describe('document numbering (E 8)', () => {
  it('adds PO / GRN / PB / PAY to the editable series with the guard against reusing numbers', () => {
    expect(numbering().filter((n) => ['PO', 'GRN', 'PB', 'PAY'].includes(n.key)).map((n) => [n.key, n.preview, n.lastUsed])).toEqual([
      ['PO', `PO-00001/${fy()}`, null],
      ['GRN', `GRN-00001/${fy()}`, null],
      ['PB', `PB-00001/${fy()}`, null],
      ['PAY', `PAY-00001/${fy()}`, null],
    ]);
    const { g1, g2 } = receiveBigPoInFull();
    payables.enterBill(billBody([g1.id, g2.id], [{ itemId: BREAST, qty: 60, rate: 512 }, { itemId: NUGGETS, qty: 80, rate: 252 }]), DIVYA);
    payables.recordSupplierPayment({ supplierId: 'sup-001', mode: 'BANK', reference: 'U1', amount: 100, allocation: 'OLDEST_FIRST' }, DIVYA);
    expect(highestUsed(db(), 'GRN')).toBe(2);
    expect(() => updateNumbering({ PO: 1 }, ARUN)).toThrow(`PO must start above PO-00001/${fy()}, which is already used — the lowest allowed next number is 2`);
    expect(() => updateNumbering({ GRN: 2 }, ARUN)).toThrow(/GRN must start above GRN-00002/);
    expect(() => updateNumbering({ PB: 1 }, ARUN)).toThrow(/PB must start above PB-00001/);
    expect(() => updateNumbering({ PAY: 1 }, ARUN)).toThrow(/PAY must start above PAY-00001/);
    expect(() => updateNumbering({ PO: 500 }, DIVYA)).toThrow(/Only the supervisor/);
    updateNumbering({ PO: 500, PAY: 40 }, ARUN);
    expect(lastEvent().detail).toBe('PO next 2 → 500, PAY next 2 → 40');
    expect(smallPo().poNo).toBe(`PO-00500/${fy()}`);
  });
});

describe('stock-take reminders and blind counts (E 7)', () => {
  const schedule = (over: object = {}) =>
    stocktake.createSchedule({ name: 'Oils weekly', godownId: 'gdn-chk', scope: 'GROUP', group: 'Oils', frequency: 'WEEKLY', startDate: localDate(), assignedTo: MANOJ, ...over }, ARUN);

  it('schedules by items, group or godown; the godown sees counts due with a badge', () => {
    expect(() => schedule({ assignedTo: DIVYA })).toThrow(/Choose a godown person/);
    expect(() => stocktake.createSchedule({ name: 'x', godownId: 'gdn-chk', scope: 'GODOWN', frequency: 'WEEKLY', startDate: localDate(), assignedTo: MANOJ }, DIVYA)).toThrow(/Only the supervisor/);
    schedule();
    stocktake.createSchedule({ name: 'Cream & mayo', godownId: 'gdn-wm', scope: 'ITEMS', itemIds: ['item-milk-uht', 'item-cuis-mayo'], frequency: 'BIWEEKLY', startDate: localDate(), assignedTo: BIJU }, ARUN);
    stocktake.createSchedule({ name: 'World Market full', godownId: 'gdn-wm', scope: 'GODOWN', frequency: 'FOURWEEKLY', startDate: orders.addDays(localDate(), 3), assignedTo: BIJU }, ARUN);
    const ov = stocktake.stockTakeOverview();
    expect(ov.schedules.map((s) => [s.name, s.batches])).toEqual([
      ['Oils weekly', 1],
      ['Cream & mayo', 2],
      ['World Market full', 9], // A2: + the World Market-only green peas batch (GPW-301)
    ]);
    const g = stocktake.godownCounts();
    expect(g.count).toBe(2); // the full World Market count is not due for 3 days
    expect(g.due.map((d) => d.name)).toEqual(['Oils weekly', 'Cream & mayo']);
    expect(lastEvent('COUNT_SCHEDULED').detail).toMatch(/World Market full: All stock at World Market, every 4 weeks from .*; counted by Biju Thomas/);
  });

  it('is blind: the counter’s read model never carries the system quantity', () => {
    const s = schedule();
    expect(() => stocktake.startCount(s.id, BIJU)).toThrow(/counted by Manoj K/);
    const c = stocktake.startCount(s.id, MANOJ);
    expect(c.countNo).toBe(`SC-00001/${fy()}`);
    const sheet = stocktake.countSheet(c.id);
    expect(Object.keys(sheet.lines[0]).sort()).toEqual(['batchNumber', 'countedQty', 'expiryDate', 'id', 'itemName', 'precision', 'sku', 'uom']);
    const json = JSON.stringify(sheet);
    for (const k of ['systemQty', 'variance', 'qtyPhysical', 'qtyReserved', 'qtyQuarantined', 'available']) expect(json).not.toContain(k);
    expect(sheet.lines[0]).toMatchObject({ batchNumber: 'FT-901', itemName: 'FORTUNE FRYOLA SUN 1 LTR', countedQty: null });
    expect(stocktake.godownCounts()).toMatchObject({ due: [], open: [{ countId: c.id, lines: 1, counted: 0 }], count: 1 });
  });

  it('changes physical stock only after supervisor approval, never reserved or quarantined stock, and rolls the schedule forward', () => {
    const s = schedule();
    inventory.logDamage({ godownId: 'gdn-chk', batchId: 'batch-ft-901', quantity: 2, category: 'LEAKING' }, MANOJ);
    const c = stocktake.startCount(s.id, MANOJ);
    expect(() => stocktake.submitCount(c.id, { lines: [] }, MANOJ)).toThrow();
    stocktake.submitCount(c.id, { lines: [{ lineId: c.lines[0].id, countedQty: 117 }] }, MANOJ);
    const ft = () => db().batches.find((b) => b.id === 'batch-ft-901')!;
    expect(ft()).toMatchObject({ qtyPhysical: 120, qtyQuarantinedDamaged: 2 }); // nothing changes yet
    const view = stocktake.getCount(c.id);
    expect(view).toMatchObject({ status: 'AWAITING_APPROVAL', varianceValue: -453 });
    expect(view.lines[0]).toMatchObject({ systemQty: 120, countedQty: 117, variance: -3 });
    expect(db().countSchedules[0].nextDue).toBe(orders.addDays(localDate(), 7));
    expect(lastEvent().detail).toMatch(/1 variance\(s\), −₹453.00 at cost — waiting for supervisor approval; Oils weekly next due/);
    expect(() => stocktake.approveCount(c.id, {}, MANOJ)).toThrow(/Only the supervisor/);
    stocktake.approveCount(c.id, { note: 'Leaking bottles thrown out' }, ARUN);
    expect(ft()).toMatchObject({ qtyPhysical: 117, qtyQuarantinedDamaged: 2, qtyReservedInProgress: 0 });
    expect(lastEvent('STOCK_ADJUSTED')).toMatchObject({ refs: { batchId: 'batch-ft-901', countId: c.id } });
    expect(lastEvent('STOCK_ADJUSTED').detail).toMatch(/physical 120 → 117 \(-3 counted\)/);
    expect(activityRows(db())[0]).toMatchObject({ area: 'STOCKTAKE', label: 'Stock adjustment approved', doc: { kind: 'COUNT', no: c.countNo } });
  });

  it('a rejected count leaves stock unchanged; a count with no variance needs no approval', () => {
    const s = schedule();
    const c = stocktake.startCount(s.id, MANOJ);
    stocktake.submitCount(c.id, { lines: [{ lineId: c.lines[0].id, countedQty: 125 }] }, MANOJ);
    expect(() => stocktake.rejectCount(c.id, { note: '' }, ARUN)).toThrow(/Add a note/);
    stocktake.rejectCount(c.id, { note: 'Recount next week — a pallet was in transit' }, ARUN);
    expect(db().batches.find((b) => b.id === 'batch-ft-901')!.qtyPhysical).toBe(120);
    const s2 = stocktake.createSchedule({ name: 'Cream', godownId: 'gdn-chk', scope: 'ITEMS', itemIds: ['item-milk-uht'], frequency: 'WEEKLY', startDate: localDate(), assignedTo: MANOJ }, ARUN);
    const c2 = stocktake.startCount(s2.id, MANOJ);
    expect(stocktake.submitCount(c2.id, { lines: [{ lineId: c2.lines[0].id, countedQty: 80 }] }, MANOJ).status).toBe('MATCHED');
  });

  it('never adjusts below reserved + quarantined stock', () => {
    const s = schedule();
    orders.createOrder(
      { customerId: 'cust-003', priceLevel: 'Cash & Carry', deliveryRequired: true, paymentMode: 'CASH', submitToInventory: true, items: [{ itemId: OIL, godownId: 'gdn-chk', quantity: 110, unitPrice: 180 }] },
      ANJALI,
    );
    const c = stocktake.startCount(s.id, MANOJ);
    stocktake.submitCount(c.id, { lines: [{ lineId: c.lines[0].id, countedQty: 100 }] }, MANOJ);
    expect(() => stocktake.approveCount(c.id, {}, ARUN)).toThrow(/would leave 100 on the shelf, below the 110 reserved or quarantined/);
  });
});

describe('reports and the dashboard reconcile with the ledgers (E 6)', () => {
  it('PO ledger, purchase register, payables ageing, payments and stock variance agree with the records and the MD dashboard', () => {
    const { g1, g2 } = receiveBigPoInFull();
    const bill = payables.enterBill(billBody([g1.id, g2.id], [{ itemId: BREAST, qty: 60, rate: 515 }, { itemId: NUGGETS, qty: 80, rate: 252 }]), DIVYA);
    payables.acceptBillDifference(bill.id, { note: 'Agreed' }, ARUN);
    payables.recordSupplierPayment({ supplierId: 'sup-001', mode: 'CHEQUE', reference: '004512', amount: 30000, allocation: 'SELECTED', billIds: [bill.id] }, DIVYA);
    payables.recordSupplierPayment({ supplierId: 'sup-005', mode: 'BANK', reference: 'UTR-77', amount: 4900, allocation: 'OLDEST_FIRST' }, DIVYA);
    const awaiting = bigPo();
    purchase.submitPoForApproval(awaiting.id, DIVYA);
    const s = stocktake.createSchedule({ name: 'Oils', godownId: 'gdn-chk', scope: 'GROUP', group: 'Oils', frequency: 'WEEKLY', startDate: localDate(), assignedTo: MANOJ }, ARUN);
    const c = stocktake.startCount(s.id, MANOJ);
    stocktake.submitCount(c.id, { lines: [{ lineId: c.lines[0].id, countedQty: 118 }] }, MANOJ);
    const sent = sentSmallPo();
    arrive(sent.id, 'SO-1', [[OIL, 10]]);

    const today = localDate();
    const run = (report: Parameters<typeof buildReport>[1]['report']) => buildReport(db(), { report, from: today, to: today });
    const ledger = run('PO_LEDGER');
    expect(ledger.rows).toHaveLength(3);
    expect(ledger.totals).toMatchObject({ orderedValue: 50880 + 15100, acceptedValue: 50880, pendingValue: 15100 });

    const register = run('PURCHASES');
    expect(register.rows.map((r) => r.billRef)).toEqual([bill.billRef]);
    expect(register.totals).toMatchObject({ taxable: 51060, cgst: 1276.5, sgst: 1276.5, igst: 0, total: 53613 });

    const ageing = run('PAYABLES');
    const ledgers = db().suppliers.reduce((sum, x) => sum + payables.supplierLedger(x.id).closingBalance, 0);
    const dash = buildDashboard(db(), 'TODAY');
    expect(ageing.totals.outstanding).toBe(ledgers);
    expect(ageing.totals.outstanding).toBe(122230 + 53613 - 30000 - 4900);
    expect(dash.purchase).toMatchObject({ payables: ageing.totals.outstanding, payablesOverdue: ageing.totals.overdue, posAwaitingApproval: 1, grnsAwaitingInspection: 1, countsAwaitingApproval: 1 });

    const pays = run('SUPPLIER_PAYMENTS');
    expect(pays.totals).toMatchObject({ total: 34900, cheque: 30000, bank: 4900, cash: 0 });

    const variance = run('STOCK_VARIANCE');
    expect(variance.rows).toMatchObject([{ countNo: c.countNo, system: 120, counted: 118, variance: -2, value: -302, status: 'Awaiting approval' }]);
    expect(buildReport(db(), { report: 'STOCK', from: today, to: today }).rows.find((r) => r.batchId === 'batch-ft-901')).toMatchObject({ physical: 120 });
  });
});

describe('demo history (E housekeeping)', () => {
  it('adds historical POs, receiving notes, bills and payments without changing stock, rates or any existing figure', () => {
    const now = new Date();
    const plain = buildSeed(now);
    const demo = buildDemoSeed(now);
    // Stock "now" and the cost estimates are exactly the seed's: history receipts are already in stock.
    expect(demo.batches).toEqual(plain.batches);
    expect(demo.items).toEqual(plain.items);
    expect(demo.purchaseOrders.length).toBeGreaterThanOrEqual(4);
    expect(demo.goodsReceipts.length).toBeGreaterThanOrEqual(4);
    expect(demo.supplierPayments.length).toBeGreaterThanOrEqual(2);
    expect(demo.purchaseOrders.every((p) => /^PO-H\d{4}\//.test(p.poNo))).toBe(true);
    expect(demo.series).toMatchObject({ PO: 1, GRN: 1, PB: 1, PAY: 1 });
    // History cash never left the counter, so past closings are untouched.
    expect(demo.supplierPayments.every((p) => !p.fromCounter)).toBe(true);
    // Every existing dashboard figure is the same with or without the purchase history.
    const withoutPurchases: Database = { ...demo, purchaseOrders: [], goodsReceipts: [], purchaseBills: plain.purchaseBills, supplierPayments: [], audit: demo.audit.filter((e) => !e.refs?.supplierId) };
    const { purchase: p1, lowStock: l1, ...rest1 } = buildDashboard(demo, 'MTD', now);
    const { purchase: p2, lowStock: l2, ...rest2 } = buildDashboard(withoutPurchases, 'MTD', now);
    expect(rest1).toEqual(rest2);
    expect(l1.map(({ onOrder: _o, ...x }) => x)).toEqual(l2.map(({ onOrder: _o, ...x }) => x));
    // Ledgers and ageing are not empty, and still close at the open bills; the dashboard's payables are their total.
    resetDb(demo);
    expect(p1.payables).toBe(demo.suppliers.reduce((x, s) => x + payables.supplierLedger(s.id).closingBalance, 0));
    expect(p2.payables).toBeGreaterThan(0);
    for (const s of demo.suppliers) {
      const l = payables.supplierLedger(s.id);
      expect(l.closingBalance).toBe(l.openBills.reduce((x, b) => x + b.pending, 0));
    }
    expect(payables.supplierLedger('sup-003').entries.length).toBeGreaterThan(0);
  });
});

describe('Scenario 16 (testing-and-demo-script.md §15b) on the demo seed', () => {
  it('replays the purchase and stock-take scenario with the numbers it quotes', () => {
    resetDb(buildDemoSeed());
    expect(payables.payablesSummary(db())).toMatchObject({ total: 256063, overdue: 70464 });
    // PO above ₹50,000 → approval → sent
    const po = sentBigPo();
    expect(po).toMatchObject({ poNo: `PO-00001/${fy()}`, grandTotal: 53424, status: 'SENT' });
    // Delivery 1: 40 breast + 80 nuggets; 6 nuggets damaged
    const g1 = arrive(po.id, 'DN-4471', [[BREAST, 40], [NUGGETS, 80]]);
    expect(g1.grnNo).toBe(`GRN-00001/${fy()}`);
    inspect(g1.id, { [BREAST]: { received: 40, accepted: 40, batch: 'KCC-B-2611' }, [NUGGETS]: { received: 80, accepted: 74, batch: 'KCC-N-2611', reason: 'DAMAGED', note: 'Packs torn' } });
    expect([physical(BREAST), physical(NUGGETS)]).toEqual([57, 114]);
    expect(inventoryAlerts(db()).lowStock.some((l) => l.itemId === BREAST)).toBe(false);
    expect(purchase.getPo(po.id).status).toBe('PARTLY_RECEIVED');
    // Delivery 2 completes it
    const g2 = arrive(po.id, 'DN-4502', [[BREAST, 20], [NUGGETS, 6]]);
    inspect(g2.id, { [BREAST]: { received: 20, accepted: 20, batch: 'KCC-B-2611', expiry: EXP }, [NUGGETS]: { received: 6, accepted: 6, batch: 'KCC-N-2611' } });
    expect([physical(BREAST), physical(NUGGETS), purchase.getPo(po.id).status]).toEqual([77, 120, 'RECEIVED']);
    // Bill with a rate difference → supervisor accepts → part payment by cheque
    const bill = payables.enterBill(billBody([g1.id, g2.id], [{ itemId: BREAST, qty: 60, rate: 515 }, { itemId: NUGGETS, qty: 80, rate: 252 }]), DIVYA);
    expect(bill).toMatchObject({ billRef: `PB-00001/${fy()}`, total: 53613, status: 'AWAITING_ACCEPTANCE' });
    payables.acceptBillDifference(bill.id, { note: 'Price rise agreed on phone' }, ARUN);
    const pay = payables.recordSupplierPayment({ supplierId: 'sup-001', mode: 'CHEQUE', reference: '004512', bankName: 'South Indian Bank', amount: 30000, allocation: 'SELECTED', billIds: [bill.id] }, DIVYA);
    expect(pay.voucherNo).toBe(`PAY-00001/${fy()}`);
    const ledger = payables.supplierLedger('sup-001');
    expect(ledger).toMatchObject({ closingBalance: 78841, supplier: { overdue: 28600 } });
    expect(payables.payablesSummary(db())).toMatchObject({ total: 279676, overdue: 70464 });
    // Stock-take: schedule → blind count → variance → approval
    const s = stocktake.createSchedule({ name: 'Oils weekly', godownId: 'gdn-chk', scope: 'GROUP', group: 'Oils', frequency: 'WEEKLY', startDate: localDate(), assignedTo: MANOJ }, ARUN);
    const c = stocktake.startCount(s.id, MANOJ);
    expect(c.countNo).toBe(`SC-00001/${fy()}`);
    stocktake.submitCount(c.id, { lines: [{ lineId: c.lines[0].id, countedQty: 117 }] }, MANOJ);
    expect(stocktake.getCount(c.id).varianceValue).toBe(-453);
    stocktake.approveCount(c.id, { note: 'Leaking bottles thrown out' }, ARUN);
    expect(db().batches.find((b) => b.id === 'batch-ft-901')!.qtyPhysical).toBe(117);
  });
});
