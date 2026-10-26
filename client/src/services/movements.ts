// Item movement history for the Stock ledger: every change to an item's physical stock, read from the
// records that made it — goods accepted on a receiving note, sales invoices, pick shortages, transfers
// out and in, and approved stock-count adjustments. Damage moves stock into quarantine (physical stays,
// available drops), so it is listed in its own column. The opening balance is worked back from today's
// physical stock, so the running balance always closes at what is on the shelf now.
import { round3 } from '../lib/calc';
import type { Database } from '../types';
import { getDb } from './db';
import { notFound } from './errors';

export type MovementKind = 'RECEIVED' | 'SOLD' | 'SHORTAGE' | 'DAMAGED' | 'TRANSFER_OUT' | 'TRANSFER_IN' | 'COUNT_ADJUSTED';

export const MOVEMENT_LABEL: Record<MovementKind, string> = {
  RECEIVED: 'Received (purchase)',
  SOLD: 'Sold (invoice)',
  SHORTAGE: 'Short at picking',
  DAMAGED: 'Damaged, quarantined',
  TRANSFER_OUT: 'Transferred out',
  TRANSFER_IN: 'Transferred in',
  COUNT_ADJUSTED: 'Stock count adjustment',
};

export interface StockMovement {
  id: string;
  at: string;
  kind: MovementKind;
  docNo: string;
  godownId: string;
  batchNumber: string;
  /** Signed change to physical stock. */
  qty: number;
  /** Quantity moved into quarantine (physical unchanged). */
  quarantined: number;
  by: string | null;
  note: string | null;
}

export function itemMovements(itemId: string, godownId: string | null = null, db: Readonly<Database> = getDb()) {
  const item = db.items.find((i) => i.id === itemId);
  if (!item) throw notFound(`Item ${itemId}`);
  const batch = (id: string | null) => (id ? db.batches.find((b) => b.id === id) : undefined);
  const userName = (id: string | null | undefined) => (id ? db.users.find((u) => u.id === id)?.fullName.split(' (')[0] ?? null : null);
  const rows: StockMovement[] = [];
  const add = (m: Omit<StockMovement, 'id'>) => rows.push({ ...m, id: `${m.kind}:${rows.length}` });

  for (const g of db.goodsReceipts) {
    if (g.status !== 'INSPECTED') continue;
    const po = db.purchaseOrders.find((p) => p.id === g.poId);
    for (const l of g.lines) {
      const poLine = po?.lines.find((x) => x.id === l.poLineId);
      if (poLine?.itemId !== itemId || !l.acceptedQty) continue;
      add({ at: g.inspectedAt!, kind: 'RECEIVED', docNo: g.grnNo, godownId: g.godownId, batchNumber: l.batchNumber ?? '', qty: l.acceptedQty, quarantined: 0, by: userName(g.inspectedBy), note: po?.poNo ?? null });
    }
  }

  for (const o of db.orders) {
    if (!o.invoicedAt || o.status === 'CANCELLED') continue;
    for (const l of o.items) {
      if (l.itemId !== itemId || l.requestedQty <= 0) continue;
      add({ at: o.invoicedAt, kind: 'SOLD', docNo: o.invoiceNo ?? o.orderNo, godownId: l.godownId, batchNumber: batch(l.batchId)?.batchNumber ?? '', qty: -l.requestedQty, quarantined: 0, by: userName(o.billingAgentId), note: o.orderNo });
    }
  }

  for (const d of db.discrepancies) {
    if (d.itemId !== itemId) continue;
    const short = round3(d.requestedQty - d.verifiedQty);
    if (short <= 0 || !d.batchId) continue;
    const order = db.orders.find((o) => o.id === d.orderId);
    const base = { at: d.at, docNo: order?.orderNo ?? '', godownId: d.godownId, batchNumber: batch(d.batchId)?.batchNumber ?? '', by: userName(d.checkerId) };
    if (d.reason === 'SHORTAGE') add({ ...base, kind: 'SHORTAGE', qty: -short, quarantined: 0, note: 'Not found on the shelf' });
    else if (d.reason === 'DAMAGED' || d.reason === 'EXPIRED') add({ ...base, kind: 'DAMAGED', qty: 0, quarantined: short, note: d.reason === 'EXPIRED' ? 'Expired, found at picking' : 'Damaged, found at picking' });
  }

  for (const log of db.damageLogs) {
    const b = batch(log.batchId);
    if (b?.itemId !== itemId) continue;
    add({ at: log.loggedAt, kind: 'DAMAGED', docNo: 'Damage log', godownId: log.godownId, batchNumber: b.batchNumber, qty: 0, quarantined: log.quantity, by: userName(log.loggedBy), note: log.remarks });
  }

  for (const t of db.transfers) {
    for (const l of t.lines) {
      if (l.itemId !== itemId) continue;
      const batchNumber = batch(l.batchId)?.batchNumber ?? '';
      add({ at: t.createdAt, kind: 'TRANSFER_OUT', docNo: t.challanNo, godownId: t.fromGodownId, batchNumber, qty: -l.qty, quarantined: 0, by: userName(t.createdBy), note: null });
      if (t.status === 'RECEIVED' && t.receivedAt) add({ at: t.receivedAt, kind: 'TRANSFER_IN', docNo: t.challanNo, godownId: t.toGodownId, batchNumber, qty: l.qty, quarantined: 0, by: userName(t.receivedBy), note: null });
    }
  }

  for (const c of db.stockCounts) {
    if (c.status !== 'APPROVED' || !c.decidedAt) continue;
    for (const l of c.lines) {
      if (l.itemId !== itemId || !l.variance) continue;
      add({ at: c.decidedAt, kind: 'COUNT_ADJUSTED', docNo: c.countNo, godownId: c.godownId, batchNumber: batch(l.batchId)?.batchNumber ?? '', qty: l.variance, quarantined: 0, by: userName(c.decidedBy), note: `counted ${l.countedQty}, system ${l.systemQty}` });
    }
  }

  const shown = rows.filter((r) => !godownId || r.godownId === godownId).sort((a, b) => a.at.localeCompare(b.at));
  const closing = round3(db.batches.filter((b) => b.itemId === itemId && (!godownId || b.godownId === godownId)).reduce((s, b) => s + b.qtyPhysical, 0));
  const opening = round3(closing - shown.reduce((s, r) => s + r.qty, 0));
  let balance = opening;
  const movements = shown.map((r) => {
    balance = round3(balance + r.qty);
    return { ...r, balance, godownName: db.godowns.find((g) => g.id === r.godownId)?.name ?? '' };
  });
  return { item: { id: item.id, sku: item.sku, name: item.name, uom: item.primaryUom, precision: item.uomPrecision }, godownId, opening, closing, movements };
}
export type ItemMovements = ReturnType<typeof itemMovements>;
