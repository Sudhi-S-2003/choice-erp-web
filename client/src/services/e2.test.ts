// E round 2: reorder from low stock, the item movement history, and the in-app note dialog.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildDemoSeed } from '../data/demoHistory';
import { buildSeed } from '../data/seed';
import { askNote, useNoteDialog } from '../store/noteDialog';
import { getDb, resetDb } from './db';
import * as inventory from './inventory';
import { itemMovements } from './movements';
import { localDate } from './orders';
import * as purchase from './purchase';
import { lastSupplierFor, reorderFor, reorderList, suggestedQty } from './reorder';
import { setActingRole } from './roles';
import * as stocktake from './stocktake';
import { createTransfer, receiveTransfer } from './transfers';
import type { Database } from '../types';

const DIVYA = 'usr-divya';
const ARUN = 'usr-arun';
const MANOJ = 'usr-manoj';
const BIJU = 'usr-biju';
const BREAST = 'item-ctl1001';
const OIL = 'item-fort-sun';

const db = () => getDb() as Database;
const physical = (itemId: string, godownId?: string) =>
  db().batches.filter((b) => b.itemId === itemId && (!godownId || b.godownId === godownId)).reduce((s, b) => s + b.qtyPhysical, 0);

beforeEach(() => resetDb(buildSeed()));
afterEach(() => {
  setActingRole(null);
  vi.useRealTimers();
});

describe('reorder from low stock', () => {
  it('suggests enough to reach twice the reorder level after what is available and on order', () => {
    expect(suggestedQty(20, 17, 0, 0)).toBe(23);
    expect(suggestedQty(20, 17, 10, 0)).toBe(13);
    expect(suggestedQty(20, 17, 30, 0)).toBe(0); // covered by open POs
    expect(suggestedQty(20, 16.5, 0, 0)).toBe(24); // whole units round up
    expect(suggestedQty(10, 8.2505, 0, 3)).toBe(11.75); // kg to the gram, rounded up
    expect(suggestedQty(10, 19.9, 0, 3)).toBe(0.1); // no float noise (0.1 × 1000)
  });

  it('lists the low-stock items with the last purchase rate; no supplier until the item has been ordered', () => {
    expect(reorderList().map((r) => [r.sku, r.available, r.reorderLevel, r.onOrder, r.suggestedQty, r.supplierId, r.rate])).toEqual([
      ['EXP-TEST', 8, 10, 0, 12, null, 84],
      ['CTL1001', 17, 20, 0, 23, null, 512],
    ]);
  });

  it('takes the supplier from the latest PO that went out (not drafts) and counts what that PO has pending', () => {
    const draft = purchase.savePo({ supplierId: 'sup-003', godownId: 'gdn-chk', expectedDate: '2026-12-31', lines: [{ itemId: BREAST, qty: 5, rate: 500 }] }, DIVYA);
    expect(lastSupplierFor(db(), BREAST)).toBeNull(); // a draft never went to the supplier
    const po = purchase.savePo({ supplierId: 'sup-001', godownId: 'gdn-chk', expectedDate: '2026-12-31', lines: [{ itemId: BREAST, qty: 10, rate: 512 }] }, DIVYA);
    purchase.sendPo(po.id, DIVYA);
    const breast = reorderList().find((r) => r.itemId === BREAST)!;
    expect(breast).toMatchObject({ supplierId: 'sup-001', supplierName: 'Kerala Cold Chain Poultry (DEMO)', onOrder: 10, suggestedQty: 13, gstRate: 5 });
    purchase.cancelPo(draft.id, { note: 'Wrong supplier' }, DIVYA);
  });

  it('pre-fills any items asked for, low or not, in the order asked, skipping unknown ids', () => {
    const r = reorderFor([OIL, 'item-nope', BREAST]);
    expect(r.map((x) => x.itemId)).toEqual([OIL, BREAST]);
    const oil = db().items.find((i) => i.id === OIL)!;
    expect(r[0]).toMatchObject({ rate: oil.lastPurchaseRate, suggestedQty: Math.max(0, 2 * oil.reorderLevel - r[0].available) });
  });

  it('on the demo history the breast is covered by the partly received PO from Kerala Cold Chain', () => {
    resetDb(buildDemoSeed());
    expect(reorderList().find((r) => r.itemId === BREAST)).toMatchObject({ onOrder: 30, suggestedQty: 0, supplierId: 'sup-001' });
  });
});

describe('item movement history', () => {
  it('lists receipts, transfers, damage and count adjustments with documents and people, closing at physical stock', () => {
    // A minute between steps, so the history's order is the order things happened in.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`${localDate()}T09:00:00`));
    const tick = () => vi.setSystemTime(Date.now() + 60_000);
    const start = { all: physical(OIL), chk: physical(OIL, 'gdn-chk') };
    // Received: 100 ordered, 96 accepted into FT-901, 4 damaged (never in stock).
    const po = purchase.sendPo(purchase.savePo({ supplierId: 'sup-002', godownId: 'gdn-chk', expectedDate: '2026-12-31', lines: [{ itemId: OIL, qty: 100, rate: 151 }] }, DIVYA).id, DIVYA);
    const grn = purchase.recordArrival({ poId: po.id, supplierDocNo: 'SEO/1', supplierDocDate: localDate(), assignedTo: MANOJ, lines: [{ poLineId: po.lines[0].id, qty: 100 }] }, DIVYA);
    const line = purchase.getGrn(grn.id).lines[0];
    purchase.inspectGrn(grn.id, { lines: [{ grnLineId: line.id, receivedQty: 100, acceptedQty: 96, batchNumber: 'FT-901', expiryDate: '2027-07-31', condition: 'DAMAGED', reason: 'DAMAGED', note: 'Leaking' }] }, MANOJ);
    // Transferred 20 to Pattom and received there; 2 damaged on the shelf.
    tick();
    const t = createTransfer({ fromGodownId: 'gdn-chk', toGodownId: 'gdn-wm', vehicleId: 'veh-dost', takenFromYardId: 'yard-3', distanceKm: 4, lines: [{ batchId: 'batch-ft-901', qty: 20 }] }, MANOJ);
    tick();
    receiveTransfer(t.id, { parkedAtYardId: 'yard-3' }, BIJU);
    tick();
    inventory.logDamage({ godownId: 'gdn-chk', batchId: 'batch-ft-901', quantity: 2, category: 'LEAKING' }, MANOJ);
    // Counted 6 short at Chackai; the supervisor approves.
    const s = stocktake.createSchedule({ name: 'Oils weekly', godownId: 'gdn-chk', scope: 'GROUP', group: 'Oils', frequency: 'WEEKLY', startDate: localDate(), assignedTo: MANOJ }, ARUN);
    const c = stocktake.startCount(s.id, MANOJ);
    const counted = c.lines.map((l) => {
      const b = db().batches.find((x) => x.id === l.batchId)!;
      return { lineId: l.id, countedQty: l.batchId === 'batch-ft-901' ? b.qtyPhysical - 6 : b.qtyPhysical };
    });
    stocktake.submitCount(c.id, { lines: counted }, MANOJ);
    tick();
    stocktake.approveCount(c.id, {}, ARUN);
    vi.useRealTimers();

    const chk = itemMovements(OIL, 'gdn-chk');
    expect(chk.movements.map((m) => [m.kind, m.docNo, m.qty, m.quarantined, m.by])).toEqual([
      ['RECEIVED', grn.grnNo, 96, 0, 'Manoj K'],
      ['TRANSFER_OUT', t.challanNo, -20, 0, 'Manoj K'],
      ['DAMAGED', 'Damage log', 0, 2, 'Manoj K'],
      ['COUNT_ADJUSTED', c.countNo, -6, 0, 'Arun Varma'],
    ]);
    expect(chk.movements[0]).toMatchObject({ batchNumber: 'FT-901', note: po.poNo });
    expect(chk).toMatchObject({ opening: start.chk, closing: physical(OIL, 'gdn-chk') });
    expect(chk.movements.map((m) => m.balance)).toEqual([start.chk + 96, start.chk + 76, start.chk + 76, start.chk + 70]);

    const all = itemMovements(OIL);
    expect(all.movements.map((m) => m.kind)).toEqual(['RECEIVED', 'TRANSFER_OUT', 'TRANSFER_IN', 'DAMAGED', 'COUNT_ADJUSTED']);
    expect(all).toMatchObject({ opening: start.all, closing: physical(OIL) });
    expect(itemMovements(OIL, 'gdn-wm').movements.map((m) => [m.kind, m.qty, m.by])).toEqual([['TRANSFER_IN', 20, 'Biju Thomas']]);
  });

  it('on the demo history every item reconciles and no running balance goes below zero', () => {
    resetDb(buildDemoSeed());
    const kinds = new Set<string>();
    for (const item of db().items) {
      for (const g of [null, ...db().godowns.map((x) => x.id)]) {
        const m = itemMovements(item.id, g);
        expect(m.closing).toBeCloseTo(physical(item.id, g ?? undefined), 3);
        expect(Math.min(m.opening, ...m.movements.map((r) => r.balance))).toBeGreaterThanOrEqual(0);
        m.movements.forEach((r) => kinds.add(r.kind));
      }
    }
    expect([...kinds].sort()).toEqual(expect.arrayContaining(['DAMAGED', 'RECEIVED', 'SOLD']));
    const fruit = itemMovements('item-fruit-88', 'gdn-wm');
    expect(fruit.movements[0]).toMatchObject({ kind: 'RECEIVED', docNo: expect.stringMatching(/^GRN-H0004\//), qty: 600 });
    // A2: Lulu's history invoices are on the Lulu series (CLU-H…), the rest CW / CR.
    expect(fruit.movements.filter((m) => m.kind === 'SOLD').every((m) => m.qty < 0 && /^(CW|CR|CLU)-/.test(m.docNo))).toBe(true);
  });
});

describe('note dialog', () => {
  afterEach(() => useNoteDialog.setState({ request: null }));

  it('resolves to the trimmed note, or null when cancelled; a new question cancels an open one', async () => {
    const first = askNote({ title: 'Reject PO-00001?' });
    expect(useNoteDialog.getState().request).toMatchObject({ title: 'Reject PO-00001?', required: true });
    const second = askNote({ title: 'Approve PO-00001?', required: false });
    await expect(first).resolves.toBeNull();
    useNoteDialog.getState().close('  Festive stock  '.trim());
    await expect(second).resolves.toBe('Festive stock');
    expect(useNoteDialog.getState().request).toBeNull();
  });
});
