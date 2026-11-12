// Item movement history for the Stock ledger: every change to an item's physical stock, read from the
// records that made it — goods accepted on a receiving note, sales invoices, pick shortages, transfers
// out and in, and approved stock-count adjustments. Damage moves stock into quarantine (physical stays,
// available drops), so it is listed in its own column. A4 adds returns at the godown's sign-off and manual adjustments,
// write-offs and releases once the supervisor approves them. The opening balance is worked back from today's
// physical stock, so the running balance always closes at what is on the shelf now.
import { round3 } from '../lib/calc';
import type { Database } from '../types';
import { getDb } from './db';
import { notFound } from './errors';

export type MovementKind = 'RECEIVED' | 'SOLD' | 'SHORTAGE' | 'DAMAGED' | 'TRANSFER_OUT' | 'TRANSFER_IN' | 'COUNT_ADJUSTED' | 'RETURNED' | 'ADJUSTED' | 'WRITTEN_OFF' | 'RELEASED';

export const MOVEMENT_LABEL: Record<MovementKind, string> = {
  RECEIVED: 'Received (purchase)',
  SOLD: 'Sold (invoice)',
  SHORTAGE: 'Short at picking',
  DAMAGED: 'Damaged, quarantined',
  TRANSFER_OUT: 'Transferred out',
  TRANSFER_IN: 'Transferred in',
  COUNT_ADJUSTED: 'Stock count adjustment',
  RETURNED: 'Returned by the customer',
  ADJUSTED: 'Stock adjustment',
  WRITTEN_OFF: 'Written off from quarantine',
  RELEASED: 'Released from quarantine',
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
  /** Quantity moved into quarantine (negative = out of it). */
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
    if (d.reason === 'SHORTAGE') {
      const doc = db.stockDocs.find((x) => x.source === 'PICK_SHORTAGE' && x.orderId === d.orderId && x.lines.some((l) => l.batchId === d.batchId));
      add({ ...base, kind: 'SHORTAGE', qty: -short, quarantined: 0, note: doc ? `Not found on the shelf · ${doc.docNo}` : 'Not found on the shelf' });
    }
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

  for (const r of db.returnInspections) {
    if (r.status !== 'INSPECTED') continue;
    for (const l of r.lines) {
      const came = round3((l.goodQty ?? 0) + (l.damagedQty ?? 0));
      if (l.itemId !== itemId || came <= 0 || !l.godownId) continue;
      add({ at: r.inspectedAt!, kind: 'RETURNED', docNo: r.cnNo, godownId: l.godownId, batchNumber: batch(l.batchId)?.batchNumber ?? '', qty: came, quarantined: l.damagedQty ?? 0, by: userName(r.inspectedBy), note: l.note });
    }
  }

  // Automatic adjustments are already listed above (the shortage and the count that made them).
  for (const d of db.stockDocs) {
    if (d.status !== 'POSTED' || d.source !== 'MANUAL') continue;
    for (const l of d.lines) {
      if (l.itemId !== itemId) continue;
      const base = { at: d.postedAt!, docNo: d.docNo, godownId: d.godownId, batchNumber: batch(l.batchId)?.batchNumber ?? '', by: userName(d.decidedBy), note: d.note };
      if (d.kind === 'ADJUSTMENT') add({ ...base, kind: 'ADJUSTED', qty: l.qty, quarantined: 0 });
      else if (d.kind === 'WRITE_OFF') add({ ...base, kind: 'WRITTEN_OFF', qty: -l.qty, quarantined: -l.qty });
      else add({ ...base, kind: 'RELEASED', qty: 0, quarantined: -l.qty });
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
