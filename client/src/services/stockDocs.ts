// A4: stock documents (Tally Stock Journal): numbered, with a reason.
//   ADJUSTMENT (ADJ-) moves physical stock. Automatic for a picking shortage and an approved stock count (they already
//   have their own checks, so they post at once); the godown can raise one by hand, which waits for the supervisor.
//   WRITE_OFF (WO-) clears quarantined stock, valued at cost: physical and quarantined both fall.
//   RELEASE (REL-) returns wrongly quarantined stock to sale: quarantined falls, physical stays.
// Manual documents, write-offs and releases wait for the supervisor, and every one shows on the MD dashboard (the MD stays
// view-only). Cost is fixed when a document posts and is read only by the supervisor, the MD and purchase: `forViewer`
// strips it, and no audit entry names it, because the godown and billing read those trails.
// Tally has no loss-ledger journal here: a write-off is a Stock Journal out (a Journal to a loss ledger is left for later).
import { round2, round3 } from '../lib/calc';
import type { Database, ItemBatch, StockDoc, StockDocKind, StockDocLine, StockDocReason, StockDocSource, StockDocStatus } from '../types';
import { getDb, nowIso, transact, uid } from './db';
import { badRequest, conflict, notFound } from './errors';
import { mintNo } from './numbering';
import { audit } from './orders';
import { canSeeCost, costOf } from './pricing';
import { DEMO_ACCESS, DEMO_BY_NAME } from '../data/demoAccess';
import { requireByName, requirePermission } from './roles';
import { noteSchema, optionalNoteSchema, parse, stockDocSchema } from './schemas';
import { availableQty } from './stock';
import { tallyNameAt } from './worldMarket';

export const STOCK_DOC_KIND_LABEL: Record<StockDocKind, string> = { ADJUSTMENT: 'Stock adjustment', WRITE_OFF: 'Write-off', RELEASE: 'Release from quarantine' };
export const STOCK_DOC_SOURCE_LABEL: Record<StockDocSource, string> = { PICK_SHORTAGE: 'Picking shortage', STOCK_COUNT: 'Stock count', MANUAL: 'Raised by the godown' };
export const STOCK_DOC_STATUS_LABEL: Record<StockDocStatus, string> = { AWAITING_APPROVAL: 'Awaiting approval', POSTED: 'Posted', REJECTED: 'Rejected' };
export const STOCK_DOC_REASON_LABEL: Record<StockDocReason, string> = {
  PICK_SHORTAGE: 'Short at picking',
  COUNT_VARIANCE: 'Stock count variance',
  SHORT_FOUND: 'Less on the rack than the books',
  EXCESS_FOUND: 'More on the rack than the books',
  BATCH_CORRECTION: 'Wrong batch entered',
  DAMAGED: 'Damaged beyond sale',
  EXPIRED: 'Expired',
  PEST: 'Pest damage',
  WRONGLY_QUARANTINED: 'Quarantined by mistake',
  REPACKED: 'Repacked, fit for sale',
  OTHER: 'Other (note required)',
};
export const REASONS_FOR: Record<StockDocKind, StockDocReason[]> = {
  ADJUSTMENT: ['SHORT_FOUND', 'EXCESS_FOUND', 'BATCH_CORRECTION', 'OTHER'],
  WRITE_OFF: ['DAMAGED', 'EXPIRED', 'PEST', 'OTHER'],
  RELEASE: ['WRONGLY_QUARANTINED', 'REPACKED', 'OTHER'],
};

const SERIES: Record<StockDocKind, 'ADJ' | 'WO' | 'REL'> = { ADJUSTMENT: 'ADJ', WRITE_OFF: 'WO', RELEASE: 'REL' };
const firstName = (db: Readonly<Database>, id: string | null) => (id ? db.users.find((u) => u.id === id)?.fullName.split(' (')[0] ?? id : '');

const newLine = (db: Readonly<Database>, b: ItemBatch, qty: number): StockDocLine => {
  const item = db.items.find((i) => i.id === b.itemId)!;
  return {
    id: uid('sdl'), batchId: b.id, itemId: b.itemId, godownId: b.godownId, qty: round3(qty), physicalBefore: null, physicalAfter: null, quarantinedBefore: null, quarantinedAfter: null, costRate: null, value: null,
    tallyStockItem: tallyNameAt(item, db.godowns.find((g) => g.id === b.godownId)),
  };
};

/** Applies one document's lines to stock, refusing anything that would leave reserved or quarantined stock uncovered. */
function applyLines(db: Database, doc: StockDoc) {
  const changes: string[] = [];
  for (const l of doc.lines) {
    const b = db.batches.find((x) => x.id === l.batchId);
    const item = db.items.find((i) => i.id === l.itemId)!;
    if (!b) throw notFound(`Batch ${l.batchId}`);
    let physical = b.qtyPhysical;
    let quarantined = b.qtyQuarantinedDamaged;
    if (doc.kind === 'ADJUSTMENT') {
      physical = round3(physical + l.qty);
      const held = round3(b.qtyReservedInProgress + quarantined);
      if (physical < held) throw conflict('HELD_STOCK', `${item.name} batch ${b.batchNumber}: the adjustment would leave ${physical} on the shelf, below the ${held} reserved or quarantined.`);
    } else {
      if (l.qty > quarantined + 0.0001) throw conflict('NOT_QUARANTINED', `${item.name} batch ${b.batchNumber}: only ${quarantined} ${item.primaryUom} is in quarantine.`);
      quarantined = round3(quarantined - l.qty);
      if (doc.kind === 'WRITE_OFF') physical = round3(physical - l.qty);
    }
    const rate = costOf(db, l.itemId);
    Object.assign(l, { physicalBefore: b.qtyPhysical, physicalAfter: physical, quarantinedBefore: b.qtyQuarantinedDamaged, quarantinedAfter: quarantined, costRate: rate, value: round2(l.qty * rate) });
    b.qtyPhysical = physical;
    b.qtyQuarantinedDamaged = quarantined;
    changes.push(
      doc.kind === 'ADJUSTMENT'
        ? `${item.name} ${b.batchNumber} physical ${l.physicalBefore} → ${physical}`
        : `${item.name} ${b.batchNumber} ${l.qty} ${item.primaryUom} out of quarantine (${l.quarantinedBefore} → ${quarantined})${doc.kind === 'WRITE_OFF' ? `, physical ${l.physicalBefore} → ${physical}` : ''}`,
    );
  }
  doc.status = 'POSTED';
  doc.postedAt = nowIso();
  return changes;
}

/**
 * The automatic document for a picking shortage (the rack count has already been corrected: `before` / `after` record it).
 * Called from the godown's verify, which has its own check, so it posts at once and needs no approval.
 */
export function postShortageDoc(db: Database, actorId: string, orderId: string, orderNo: string, batch: ItemBatch, before: number, after: number) {
  const change = round3(after - before);
  if (change === 0) return null;
  const rate = costOf(db, batch.itemId);
  const at = nowIso();
  const doc: StockDoc = {
    id: uid('sd'), docNo: mintNo(db, 'ADJ'), kind: 'ADJUSTMENT', source: 'PICK_SHORTAGE', status: 'POSTED', reason: 'PICK_SHORTAGE', note: `Short at picking on ${orderNo}`, godownId: batch.godownId,
    lines: [{ ...newLine(db, batch, change), physicalBefore: before, physicalAfter: after, quarantinedBefore: batch.qtyQuarantinedDamaged, quarantinedAfter: batch.qtyQuarantinedDamaged, costRate: rate, value: round2(change * rate) }],
    orderId, countId: null, createdBy: actorId, createdAt: at, decidedBy: null, decidedAt: null, decisionNote: null, postedAt: at,
  };
  db.stockDocs.push(doc);
  const item = db.items.find((i) => i.id === batch.itemId)!;
  audit(db, actorId, orderId, 'STOCK_DOC_POSTED', `${doc.docNo}: ${item.name} batch ${batch.batchNumber} physical ${before} → ${after}; short at picking on ${orderNo}`, { stockDocId: doc.id, batchId: batch.id });
  return doc;
}

/** The automatic document for an approved stock count: the supervisor's approval is its check. Lines record what the count changed. */
export function postCountDoc(db: Database, actorId: string, countId: string, countNo: string, godownId: string, lines: { batch: ItemBatch; before: number; after: number }[], note: string | null) {
  if (!lines.length) return null;
  const at = nowIso();
  const doc: StockDoc = {
    id: uid('sd'), docNo: mintNo(db, 'ADJ'), kind: 'ADJUSTMENT', source: 'STOCK_COUNT', status: 'POSTED', reason: 'COUNT_VARIANCE', note: note ? `${countNo}: ${note}` : countNo, godownId,
    lines: lines.map(({ batch, before, after }) => {
      const rate = costOf(db, batch.itemId);
      const change = round3(after - before);
      return { ...newLine(db, batch, change), physicalBefore: before, physicalAfter: after, quarantinedBefore: batch.qtyQuarantinedDamaged, quarantinedAfter: batch.qtyQuarantinedDamaged, costRate: rate, value: round2(change * rate) };
    }),
    orderId: null, countId, createdBy: actorId, createdAt: at, decidedBy: actorId, decidedAt: at, decisionNote: null, postedAt: at,
  };
  db.stockDocs.push(doc);
  audit(db, actorId, null, 'STOCK_DOC_POSTED', `${doc.docNo}: stock adjustment from ${countNo}, ${lines.length} batch(es)`, { stockDocId: doc.id, countId });
  return doc;
}

/** Quantity already asked for out of quarantine on documents still waiting, per batch. */
const pendingFromQuarantine = (db: Readonly<Database>, batchId: string, exceptId?: string) =>
  round3(
    db.stockDocs
      .filter((d) => d.status === 'AWAITING_APPROVAL' && d.kind !== 'ADJUSTMENT' && d.id !== exceptId)
      .flatMap((d) => d.lines)
      .filter((l) => l.batchId === batchId)
      .reduce((s, l) => s + l.qty, 0),
  );

/** POST /api/stock-docs — the godown raises an adjustment, a write-off or a release; the supervisor approves it. */
export function raiseStockDoc(input: unknown, actorId: string) {
  const body = parse(stockDocSchema, input);
  return transact((db) => {
    requireByName(db, actorId, DEMO_BY_NAME.stockDocRaise, 'Only the godown raises stock adjustments, write-offs and releases.');
    if (!REASONS_FOR[body.kind].includes(body.reason)) throw badRequest('REASON', 'Choose a reason from the list.');
    if (body.reason === 'OTHER' && !body.note?.trim()) throw badRequest('NOTE_REQUIRED', 'Add a note explaining the reason.');
    if (new Set(body.lines.map((l) => l.batchId)).size !== body.lines.length) throw badRequest('BATCH_TWICE', 'Each batch can appear once on a document.');
    const batches = body.lines.map((l) => {
      const b = db.batches.find((x) => x.id === l.batchId);
      if (!b) throw notFound(`Batch ${l.batchId}`);
      const item = db.items.find((i) => i.id === b.itemId)!;
      if (body.kind === 'ADJUSTMENT') {
        if (!l.qty) throw badRequest('NO_QTY', `${item.name}: enter how much to add or take off.`);
        if (l.qty < 0 && -l.qty > availableQty(b)) throw conflict('HELD_STOCK', `${item.name} batch ${b.batchNumber}: only ${availableQty(b)} ${item.primaryUom} is free; the rest is reserved or quarantined.`);
      } else {
        if (l.qty <= 0) throw badRequest('NO_QTY', `${item.name}: enter the quantity.`);
        const free = round3(b.qtyQuarantinedDamaged - pendingFromQuarantine(db, b.id));
        if (l.qty > free + 0.0001) throw conflict('NOT_QUARANTINED', `${item.name} batch ${b.batchNumber}: only ${free} ${item.primaryUom} is in quarantine and not already on another document.`);
      }
      return b;
    });
    if (new Set(batches.map((b) => b.godownId)).size > 1) throw badRequest('ONE_GODOWN', 'A document covers one godown.');
    const doc: StockDoc = {
      id: uid('sd'), docNo: mintNo(db, SERIES[body.kind]), kind: body.kind, source: 'MANUAL', status: 'AWAITING_APPROVAL', reason: body.reason, note: body.note?.trim() || null, godownId: batches[0].godownId,
      lines: body.lines.map((l, i) => newLine(db, batches[i], l.qty)), orderId: null, countId: null, createdBy: actorId, createdAt: nowIso(), decidedBy: null, decidedAt: null, decisionNote: null, postedAt: null,
    };
    db.stockDocs.push(doc);
    const lines = doc.lines.map((l) => `${db.items.find((i) => i.id === l.itemId)!.name} ${db.batches.find((b) => b.id === l.batchId)!.batchNumber} ${doc.kind === 'ADJUSTMENT' && l.qty > 0 ? '+' : ''}${l.qty}`).join('; ');
    audit(db, actorId, null, 'STOCK_DOC_RAISED', `${doc.docNo} (${STOCK_DOC_KIND_LABEL[doc.kind].toLowerCase()}): ${lines}, ${STOCK_DOC_REASON_LABEL[doc.reason].toLowerCase()}${doc.note ? ` (${doc.note})` : ''}; waiting for the supervisor`, { stockDocId: doc.id, batchId: doc.lines[0].batchId });
    return doc;
  });
}

const findDoc = (db: Readonly<Database>, id: string) => {
  const d = db.stockDocs.find((x) => x.id === id);
  if (!d) throw notFound(`Stock document ${id}`);
  return d;
};

/** POST /api/stock-docs/:id/approve (supervisor) — applies it to stock. */
export function approveStockDoc(id: string, input: unknown, actorId: string) {
  const body = parse(optionalNoteSchema, input);
  return transact((db) => {
    requirePermission(db, actorId, DEMO_ACCESS.stockDocDecide, 'Only the supervisor approves stock documents.');
    const doc = findDoc(db, id);
    if (doc.status !== 'AWAITING_APPROVAL') throw conflict('INVALID_STATE', `${doc.docNo} is not waiting for approval.`);
    const changes = applyLines(db, doc);
    Object.assign(doc, { decidedBy: actorId, decidedAt: nowIso(), decisionNote: body.note?.trim() || null });
    audit(db, actorId, null, 'STOCK_DOC_APPROVED', `${doc.docNo} approved: ${changes.join('; ')}${doc.decisionNote ? ` — ${doc.decisionNote}` : ''}`, { stockDocId: doc.id, batchId: doc.lines[0].batchId });
    return doc;
  });
}

/** POST /api/stock-docs/:id/reject (supervisor, with a note) — stock unchanged. */
export function rejectStockDoc(id: string, input: unknown, actorId: string) {
  const body = parse(noteSchema, input);
  return transact((db) => {
    requirePermission(db, actorId, DEMO_ACCESS.stockDocDecide, 'Only the supervisor rejects stock documents.');
    const doc = findDoc(db, id);
    if (doc.status !== 'AWAITING_APPROVAL') throw conflict('INVALID_STATE', `${doc.docNo} is not waiting for approval.`);
    Object.assign(doc, { status: 'REJECTED', decidedBy: actorId, decidedAt: nowIso(), decisionNote: body.note.trim() });
    audit(db, actorId, null, 'STOCK_DOC_REJECTED', `${doc.docNo} rejected, stock unchanged: ${doc.decisionNote}`, { stockDocId: doc.id, batchId: doc.lines[0].batchId });
    return doc;
  });
}

// ---------------------------------------------------------------------------
// Read models
// ---------------------------------------------------------------------------

function toDocView(db: Readonly<Database>, d: StockDoc) {
  return {
    ...d,
    kindLabel: STOCK_DOC_KIND_LABEL[d.kind],
    sourceLabel: STOCK_DOC_SOURCE_LABEL[d.source],
    statusLabel: STOCK_DOC_STATUS_LABEL[d.status],
    reasonLabel: STOCK_DOC_REASON_LABEL[d.reason],
    godownName: db.godowns.find((g) => g.id === d.godownId)?.name ?? d.godownId,
    createdByName: firstName(db, d.createdBy),
    decidedByName: firstName(db, d.decidedBy),
    orderNo: d.orderId ? db.orders.find((o) => o.id === d.orderId)?.orderNo ?? null : null,
    countNo: d.countId ? db.stockCounts.find((c) => c.id === d.countId)?.countNo ?? null : null,
    totalValue: round2(d.lines.reduce((s, l) => s + (l.value ?? 0), 0)),
    lines: d.lines.map((l) => {
      const item = db.items.find((i) => i.id === l.itemId)!;
      const b = db.batches.find((x) => x.id === l.batchId);
      return { ...l, itemName: item.name, sku: item.sku, uom: item.primaryUom, precision: item.uomPrecision, batchNumber: b?.batchNumber ?? '', expiryDate: b?.expiryDate ?? '', quarantinedNow: b?.qtyQuarantinedDamaged ?? 0 };
    }),
  };
}

/** Waiting documents carry the cost they would post at, for the supervisor. Anyone who may not see cost gets none. */
function forViewer(db: Readonly<Database>, d: ReturnType<typeof toDocView>, actorId: string) {
  if (!canSeeCost(db, actorId)) return { ...d, totalValue: null, lines: d.lines.map((l) => ({ ...l, costRate: null, value: null })) };
  if (d.status !== 'AWAITING_APPROVAL') return d;
  const lines = d.lines.map((l) => {
    const rate = costOf(db, l.itemId);
    return { ...l, costRate: rate, value: round2(l.qty * rate) };
  });
  return { ...d, lines, totalValue: round2(lines.reduce((s, l) => s + (l.value ?? 0), 0)) };
}

/** GET /api/stock-docs — newest first; cost only for the supervisor, the MD and purchase. */
export function listStockDocs(actorId: string) {
  const db = getDb();
  return [...db.stockDocs].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.docNo.localeCompare(a.docNo)).map((d) => forViewer(db, toDocView(db, d), actorId));
}
export type StockDocView = ReturnType<typeof listStockDocs>[number];
