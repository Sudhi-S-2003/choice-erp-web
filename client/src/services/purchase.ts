// E (point 18): suppliers, purchase orders with supervisor approval, and two-step receiving.
//   PO: DRAFT → (AWAITING_APPROVAL → APPROVED when the total is above settings.poApprovalLimit) → SENT
//       → PARTLY_RECEIVED → RECEIVED, or CLOSED (short-closed with a reason) / CANCELLED. No e-mail:
//       "Sent" is a status plus the printable PO.
//   Receiving: (1) arrival — purchase or the godown records the supplier's delivery note against a sent
//       PO and assigns it to a godown person (GRN); (2) inspection — that person checks every line:
//       quantity received, batch and expiry, condition, accepted vs not accepted with a reason.
//   Only the accepted quantity enters stock (a new or existing batch at the PO's godown) and sets the
//   item's lastPurchaseRate. Not-accepted goods never enter stock; they are recorded for the supplier
//   (purchase returns and debit notes are a later phase). Excess beyond the PO is flagged and never
//   accepted. Pending = ordered − accepted, so a PO stays Partly received until later notes complete it.
import type { Permission } from '../auth/permissions.generated';
import { DEMO_ACCESS, DEMO_BY_NAME } from '../data/demoAccess';
import { orderTotals, lineAmounts, round2, round3 } from '../lib/calc';
import { openingBill } from '../data/seed';
import type { Database, GoodsReceipt, GrnLine, ItemBatch, PoLine, PoStatus, PurchaseOrder, RejectReason, StockItem, Supplier, User } from '../types';
import { getDb, nowIso, transact, uid } from './db';
import { badRequest, conflict, forbidden, notFound } from './errors';
import { audit, inr, localDate } from './orders';
import { heldByName, requireByName, requirePermission } from './roles';
import { grnArrivalSchema, grnInspectSchema, noteSchema, optionalNoteSchema, parse, poSchema, supplierSchema } from './schemas';
import { mintNo } from './numbering';

/** Purchase work: purchase does it, and the supervisor can too. `need` is the action's set from data/demoAccess.ts. */
export const requirePurchase = (db: Database, actorId: string, need: readonly Permission[], what: string) => requirePermission(db, actorId, need, `Only purchase or the supervisor can ${what}.`);

export const PO_STATUS_LABEL: Record<PoStatus, string> = {
  DRAFT: 'Draft',
  AWAITING_APPROVAL: 'Awaiting approval',
  APPROVED: 'Approved',
  SENT: 'Sent',
  PARTLY_RECEIVED: 'Partly received',
  RECEIVED: 'Received',
  CLOSED: 'Short-closed',
  CANCELLED: 'Cancelled',
};

export const REJECT_REASON_LABEL: Record<RejectReason, string> = {
  DAMAGED: 'Damaged',
  WRONG_ITEM: 'Wrong item / brand',
  SHORT_EXPIRY: 'Short expiry',
  EXCESS: 'Excess over PO',
};

/** Statuses a PO can still be edited in; an edit always takes it back to DRAFT. */
export const EDITABLE_PO: PoStatus[] = ['DRAFT', 'AWAITING_APPROVAL', 'APPROVED'];
/** Goods can arrive against these. */
export const RECEIVABLE_PO: PoStatus[] = ['SENT', 'PARTLY_RECEIVED'];

const nextNo = (db: Database, key: 'PO' | 'GRN') => mintNo(db, key);
const firstName = (db: Readonly<Database>, id: string | null) => db.users.find((u) => u.id === id)?.fullName.split(' (')[0] ?? id ?? '';
const qtyText = (q: number, item: StockItem) => `${Number(q.toFixed(item.uomPrecision))} ${item.primaryUom}`;

export function findSupplier(db: Readonly<Database>, id: string) {
  const s = db.suppliers.find((x) => x.id === id);
  if (!s) throw notFound(`Supplier ${id}`);
  return s;
}

export function findPo(db: Readonly<Database>, id: string) {
  const p = db.purchaseOrders.find((x) => x.id === id);
  if (!p) throw notFound(`Purchase order ${id}`);
  return p;
}

export function findGrn(db: Readonly<Database>, id: string) {
  const g = db.goodsReceipts.find((x) => x.id === id);
  if (!g) throw notFound(`Receiving note ${id}`);
  return g;
}

const findItem = (db: Readonly<Database>, id: string) => {
  const i = db.items.find((x) => x.id === id);
  if (!i) throw notFound(`Item ${id}`);
  return i;
};

/** Inter-state supplier → input IGST, as for sales. */
export const isInterStateSupplier = (db: Readonly<Database>, s: Pick<Supplier, 'stateCode'>) => s.stateCode !== db.settings.companyStateCode;

// ---------------------------------------------------------------------------
// Suppliers
// ---------------------------------------------------------------------------

function nextSupplierCode(db: Database) {
  const max = db.suppliers.reduce((m, s) => Math.max(m, Number(/^SUP-(\d+)$/.exec(s.code)?.[1] ?? 0)), 0);
  return `SUP-${String(max + 1).padStart(3, '0')}`;
}

/** POST /api/suppliers */
export function createSupplier(input: unknown, actorId: string) {
  const body = parse(supplierSchema, input);
  return transact((db) => {
    requirePurchase(db, actorId, DEMO_ACCESS.supplierManage, 'add suppliers');
    const dup = db.suppliers.find((s) => s.gstin === body.gstin);
    if (dup) throw conflict('DUPLICATE_GSTIN', `GSTIN ${body.gstin} is already on ${dup.code} ${dup.name}.`);
    const s: Supplier = {
      id: uid('sup'),
      code: nextSupplierCode(db),
      name: body.name,
      gstin: body.gstin,
      stateCode: body.gstin.slice(0, 2),
      address: body.address,
      city: body.city,
      phone: body.phone,
      email: body.email,
      paymentTermsDays: body.paymentTermsDays,
      openingBalance: round2(body.openingBalance),
      openingAsOf: body.openingAsOf ?? localDate(),
      createdBy: actorId,
      createdAt: nowIso(),
    };
    db.suppliers.push(s);
    if (s.openingBalance > 0) db.purchaseBills.push(openingBill(s));
    audit(
      db,
      actorId,
      null,
      'SUPPLIER_CREATED',
      `${s.code} ${s.name} (GSTIN ${s.gstin}${isInterStateSupplier(db, s) ? ', inter-state: input IGST' : ''}), ${s.paymentTermsDays}-day terms${s.openingBalance > 0 ? `, opening payable ${inr(s.openingBalance)}` : ''}`,
      { supplierId: s.id },
    );
    return s;
  });
}

const SUPPLIER_FIELD_LABEL: Record<string, string> = {
  name: 'name', gstin: 'GSTIN', address: 'address', city: 'city', phone: 'phone', email: 'e-mail', paymentTermsDays: 'payment terms', openingBalance: 'opening balance', openingAsOf: 'opening date',
};

/** PUT /api/suppliers/:id — the opening balance can change only while nothing has been paid against it. */
export function updateSupplier(id: string, input: unknown, actorId: string) {
  const body = parse(supplierSchema, input);
  return transact((db) => {
    requirePurchase(db, actorId, DEMO_ACCESS.supplierManage, 'edit suppliers');
    const s = findSupplier(db, id);
    const dup = db.suppliers.find((x) => x.gstin === body.gstin && x.id !== id);
    if (dup) throw conflict('DUPLICATE_GSTIN', `GSTIN ${body.gstin} is already on ${dup.code} ${dup.name}.`);
    const next = { ...body, openingBalance: round2(body.openingBalance), openingAsOf: body.openingAsOf ?? s.openingAsOf };
    const changed = (Object.keys(SUPPLIER_FIELD_LABEL) as (keyof typeof next)[]).filter((k) => next[k] !== s[k as keyof Supplier]);
    if (!changed.length) return s;
    const opening = db.purchaseBills.find((b) => b.supplierId === id && b.status === 'OPENING');
    if ((changed.includes('openingBalance') || changed.includes('openingAsOf')) && opening && opening.pending !== opening.total)
      throw conflict('OPENING_PAID', `${s.name}'s opening balance already has payments against it; it can no longer be changed.`);
    Object.assign(s, next, { stateCode: next.gstin.slice(0, 2) });
    // A5: a detail Tally holds changed, so its ledger needs an alteration (opening balances and terms in the app do not count).
    if (changed.some((k) => k !== 'openingBalance' && k !== 'openingAsOf')) s.masterEditedAt = nowIso();
    if (changed.includes('openingBalance') || changed.includes('openingAsOf') || changed.includes('paymentTermsDays')) {
      const fresh = openingBill(s);
      if (opening && opening.pending === opening.total) {
        if (s.openingBalance > 0) Object.assign(opening, { billDate: fresh.billDate, dueDate: fresh.dueDate, total: fresh.total, pending: fresh.pending });
        else Object.assign(opening, { status: 'CANCELLED', pending: 0 });
      } else if (!opening && s.openingBalance > 0) db.purchaseBills.push(fresh);
    }
    audit(db, actorId, null, 'SUPPLIER_UPDATED', `${s.code} ${s.name}: ${changed.map((k) => SUPPLIER_FIELD_LABEL[k]).join(', ')} updated`, { supplierId: s.id });
    return s;
  });
}

// ---------------------------------------------------------------------------
// Purchase orders
// ---------------------------------------------------------------------------

/** Above the limit → the supervisor approves before the PO can be sent. */
export const needsApproval = (db: Readonly<Database>, po: Pick<PurchaseOrder, 'grandTotal'>) => po.grandTotal > db.settings.poApprovalLimit;

function assertPoStatus(po: PurchaseOrder, allowed: PoStatus[], action: string) {
  if (!allowed.includes(po.status)) throw conflict('INVALID_STATE', `${po.poNo} is ${PO_STATUS_LABEL[po.status].toLowerCase()}; cannot ${action}.`);
}

/** POST /api/purchase-orders — new draft, or an edit (which takes an awaiting / approved PO back to DRAFT). */
export function savePo(input: unknown, actorId: string) {
  const body = parse(poSchema, input);
  return transact((db) => {
    requirePurchase(db, actorId, DEMO_ACCESS.poWork, 'raise purchase orders');
    const supplier = findSupplier(db, body.supplierId);
    if (!db.godowns.some((g) => g.id === body.godownId)) throw notFound(`Godown ${body.godownId}`);
    if (new Set(body.lines.map((l) => l.itemId)).size !== body.lines.length) throw badRequest('DUPLICATE_ITEM', 'Each item goes on one PO line; change its quantity instead.');
    const now = nowIso();
    const inter = isInterStateSupplier(db, supplier);
    const lines: PoLine[] = body.lines.map((l) => {
      const item = findItem(db, l.itemId);
      const gstRate = l.gstRate ?? item.gstRate;
      return { id: uid('pol'), itemId: item.id, qty: round3(l.qty), rate: round2(l.rate), gstRate, ...lineAmounts(round3(l.qty), round2(l.rate), gstRate, inter) };
    });
    let po: PurchaseOrder;
    let before: PoStatus | null = null;
    if (body.poId) {
      po = findPo(db, body.poId);
      assertPoStatus(po, EDITABLE_PO, 'edit it');
      before = po.status;
    } else {
      po = {
        id: uid('po'), poNo: nextNo(db, 'PO'), supplierId: supplier.id, godownId: body.godownId, expectedDate: body.expectedDate, notes: null, isInterState: inter, lines: [],
        subtotal: 0, cgstAmount: 0, sgstAmount: 0, igstAmount: 0, roundOff: 0, grandTotal: 0, status: 'DRAFT',
        approvalBy: null, approvalAt: null, approvalNote: null, rejectedBy: null, rejectedAt: null, rejectedNote: null, sentBy: null, sentAt: null,
        closedReason: null, closedBy: null, closedAt: null, createdBy: actorId, createdAt: now, updatedAt: now,
      };
      db.purchaseOrders.push(po);
    }
    const t = orderTotals(lines);
    Object.assign(po, {
      supplierId: supplier.id, godownId: body.godownId, expectedDate: body.expectedDate, notes: body.notes?.trim() || null, isInterState: inter, lines,
      subtotal: t.subtotal, cgstAmount: t.cgstAmount, sgstAmount: t.sgstAmount, igstAmount: t.igstAmount, roundOff: t.roundOff, grandTotal: t.grandTotal,
      status: 'DRAFT', approvalBy: null, approvalAt: null, approvalNote: null, updatedAt: now,
    });
    audit(
      db,
      actorId,
      null,
      'PO_SAVED',
      `${po.poNo} for ${supplier.name}: ${lines.length} line(s), ${inr(po.grandTotal)}${needsApproval(db, po) ? ` — above the ${inr(db.settings.poApprovalLimit)} limit, needs supervisor approval` : ''}${
        before && before !== 'DRAFT' ? `; edited while ${PO_STATUS_LABEL[before].toLowerCase()}, back to draft` : ''
      }`,
      { supplierId: supplier.id, poId: po.id },
    );
    return po;
  });
}

/** POST /api/purchase-orders/:id/submit — a PO above the limit goes to the supervisor. */
export function submitPoForApproval(id: string, actorId: string) {
  return transact((db) => {
    requirePurchase(db, actorId, DEMO_ACCESS.poWork, 'submit purchase orders');
    const po = findPo(db, id);
    assertPoStatus(po, ['DRAFT'], 'submit it for approval');
    if (!needsApproval(db, po)) throw conflict('NO_APPROVAL_NEEDED', `${po.poNo} is ${inr(po.grandTotal)}, within the ${inr(db.settings.poApprovalLimit)} limit; mark it sent.`);
    po.status = 'AWAITING_APPROVAL';
    po.updatedAt = nowIso();
    audit(db, actorId, null, 'PO_SUBMITTED', `${po.poNo} (${inr(po.grandTotal)}) sent to the supervisor for approval — above the ${inr(db.settings.poApprovalLimit)} limit`, { supplierId: po.supplierId, poId: po.id });
    return po;
  });
}

/** POST /api/purchase-orders/:id/approve (supervisor). */
export function approvePo(id: string, input: unknown, actorId: string) {
  const body = parse(optionalNoteSchema, input);
  return transact((db) => {
    requirePermission(db, actorId, DEMO_ACCESS.poDecide, 'Only the supervisor approves purchase orders above the limit.');
    const po = findPo(db, id);
    assertPoStatus(po, ['AWAITING_APPROVAL'], 'approve it');
    Object.assign(po, { status: 'APPROVED', approvalBy: actorId, approvalAt: nowIso(), approvalNote: body.note?.trim() || null, updatedAt: nowIso() });
    audit(db, actorId, null, 'PO_APPROVED', `${po.poNo} (${inr(po.grandTotal)}) approved${po.approvalNote ? `: ${po.approvalNote}` : ''}; purchase can send it`, { supplierId: po.supplierId, poId: po.id });
    return po;
  });
}

/** POST /api/purchase-orders/:id/reject (supervisor, with a note) — back to purchase as a draft. */
export function rejectPo(id: string, input: unknown, actorId: string) {
  const body = parse(noteSchema, input);
  return transact((db) => {
    requirePermission(db, actorId, DEMO_ACCESS.poDecide, 'Only the supervisor rejects purchase orders.');
    const po = findPo(db, id);
    assertPoStatus(po, ['AWAITING_APPROVAL'], 'reject it');
    Object.assign(po, { status: 'DRAFT', rejectedBy: actorId, rejectedAt: nowIso(), rejectedNote: body.note.trim(), updatedAt: nowIso() });
    audit(db, actorId, null, 'PO_REJECTED', `${po.poNo} (${inr(po.grandTotal)}) rejected: ${po.rejectedNote}; back to purchase as a draft`, { supplierId: po.supplierId, poId: po.id });
    return po;
  });
}

/** POST /api/purchase-orders/:id/send — a status (no e-mail); the PO PDF goes to the supplier. */
export function sendPo(id: string, actorId: string) {
  return transact((db) => {
    requirePurchase(db, actorId, DEMO_ACCESS.poWork, 'send purchase orders');
    const po = findPo(db, id);
    assertPoStatus(po, ['DRAFT', 'APPROVED'], 'send it');
    if (po.status === 'DRAFT' && needsApproval(db, po))
      throw conflict('NEEDS_APPROVAL', `${po.poNo} is ${inr(po.grandTotal)}, above the ${inr(db.settings.poApprovalLimit)} limit: the supervisor must approve it before it is sent.`);
    Object.assign(po, { status: 'SENT', sentBy: actorId, sentAt: nowIso(), updatedAt: nowIso() });
    const supplier = findSupplier(db, po.supplierId);
    audit(
      db,
      actorId,
      null,
      'PO_SENT',
      `${po.poNo} sent to ${supplier.name}: ${inr(po.grandTotal)}, expected ${po.expectedDate} at ${db.godowns.find((g) => g.id === po.godownId)?.name}${po.approvalBy ? ` (approved by ${firstName(db, po.approvalBy)})` : ''}`,
      { supplierId: po.supplierId, poId: po.id },
    );
    return po;
  });
}

/** POST /api/purchase-orders/:id/cancel — only before any goods arrived against it. */
export function cancelPo(id: string, input: unknown, actorId: string) {
  const body = parse(noteSchema, input);
  return transact((db) => {
    requirePurchase(db, actorId, DEMO_ACCESS.poWork, 'cancel purchase orders');
    const po = findPo(db, id);
    assertPoStatus(po, ['DRAFT', 'AWAITING_APPROVAL', 'APPROVED', 'SENT'], 'cancel it');
    if (db.goodsReceipts.some((g) => g.poId === po.id)) throw conflict('HAS_RECEIPTS', `Goods already arrived against ${po.poNo}; short-close it instead.`);
    Object.assign(po, { status: 'CANCELLED', closedReason: body.note.trim(), closedBy: actorId, closedAt: nowIso(), updatedAt: nowIso() });
    audit(db, actorId, null, 'PO_CANCELLED', `${po.poNo} cancelled: ${po.closedReason}`, { supplierId: po.supplierId, poId: po.id });
    return po;
  });
}

/** POST /api/purchase-orders/:id/short-close — the rest will not come; pending quantities drop to zero. */
export function shortClosePo(id: string, input: unknown, actorId: string) {
  const body = parse(noteSchema, input);
  return transact((db) => {
    requirePurchase(db, actorId, DEMO_ACCESS.poWork, 'short-close purchase orders');
    const po = findPo(db, id);
    assertPoStatus(po, ['PARTLY_RECEIVED'], 'short-close it (only a partly received PO can be)');
    const waiting = db.goodsReceipts.find((g) => g.poId === po.id && g.status === 'AWAITING_INSPECTION');
    if (waiting) throw conflict('INSPECTION_PENDING', `${waiting.grnNo} against ${po.poNo} is still waiting for inspection.`);
    const open = poProgress(db, po).filter((l) => l.pending > 0);
    Object.assign(po, { status: 'CLOSED', closedReason: body.note.trim(), closedBy: actorId, closedAt: nowIso(), updatedAt: nowIso() });
    audit(
      db,
      actorId,
      null,
      'PO_SHORT_CLOSED',
      `${po.poNo} short-closed: ${po.closedReason}; not coming: ${open.map((l) => `${qtyText(l.pending, findItem(db, l.itemId))} ${findItem(db, l.itemId).name}`).join(', ')}`,
      { supplierId: po.supplierId, poId: po.id },
    );
    return po;
  });
}

export interface PoLineProgress {
  poLineId: string;
  itemId: string;
  ordered: number;
  rate: number;
  /** On every receiving note (supplier's delivery notes). */
  delivered: number;
  /** Delivered on notes still waiting for inspection. */
  inspecting: number;
  received: number;
  accepted: number;
  notAccepted: number;
  excess: number;
  /** Ordered − accepted; 0 once the PO is short-closed or cancelled. */
  pending: number;
  /** What a short-close dropped. */
  shortClosed: number;
}

/** Ordered / delivered / received / accepted / not accepted / pending per PO line, from its receiving notes. */
export function poProgress(db: Readonly<Database>, po: PurchaseOrder): PoLineProgress[] {
  const grns = db.goodsReceipts.filter((g) => g.poId === po.id);
  return po.lines.map((l) => {
    const p = { poLineId: l.id, itemId: l.itemId, ordered: l.qty, rate: l.rate, delivered: 0, inspecting: 0, received: 0, accepted: 0, notAccepted: 0, excess: 0, pending: 0, shortClosed: 0 };
    for (const g of grns) {
      for (const gl of g.lines.filter((x) => x.poLineId === l.id)) {
        p.delivered = round3(p.delivered + gl.deliveredQty);
        if (g.status === 'AWAITING_INSPECTION') p.inspecting = round3(p.inspecting + gl.deliveredQty);
        else {
          p.received = round3(p.received + (gl.receivedQty ?? 0));
          p.accepted = round3(p.accepted + (gl.acceptedQty ?? 0));
          p.notAccepted = round3(p.notAccepted + gl.notAccepted.reduce((s, n) => s + n.qty, 0));
          p.excess = round3(p.excess + gl.notAccepted.filter((n) => n.reason === 'EXCESS').reduce((s, n) => s + n.qty, 0));
        }
      }
    }
    const open = round3(Math.max(0, l.qty - p.accepted));
    const ended = po.status === 'CLOSED' || po.status === 'CANCELLED';
    p.pending = ended ? 0 : open;
    p.shortClosed = po.status === 'CLOSED' ? open : 0;
    return p;
  });
}

/** Quantity on order per item: pending on sent / partly received POs ("on order" in low-stock alerts). */
export function onOrderByItem(db: Readonly<Database>) {
  const out = new Map<string, number>();
  for (const po of db.purchaseOrders.filter((p) => RECEIVABLE_PO.includes(p.status))) {
    for (const l of poProgress(db, po)) if (l.pending > 0) out.set(l.itemId, round3((out.get(l.itemId) ?? 0) + l.pending));
  }
  return out;
}

// ---------------------------------------------------------------------------
// Receiving, step 1: arrival
// ---------------------------------------------------------------------------

/** POST /api/receiving — goods arrived against a sent PO; the note waits for the assigned godown person. */
export function recordArrival(input: unknown, actorId: string) {
  const body = parse(grnArrivalSchema, input);
  return transact((db) => {
    requirePermission(db, actorId, DEMO_ACCESS.grnArrival, 'Only purchase, the godown or the supervisor record goods arriving.');
    const po = findPo(db, body.poId);
    if (!RECEIVABLE_PO.includes(po.status)) throw conflict('INVALID_STATE', `${po.poNo} is ${PO_STATUS_LABEL[po.status].toLowerCase()}; goods can only arrive against a sent PO.`);
    const supplier = findSupplier(db, po.supplierId);
    const assignee = db.users.find((u) => u.id === body.assignedTo);
    if (!assignee || !heldByName(assignee, DEMO_BY_NAME.goodsInspector)) throw badRequest('ASSIGNEE', 'Assign the inspection to someone who holds the Godown role.');
    if (body.supplierDocDate > localDate()) throw badRequest('FUTURE_DATE', "The supplier's document cannot be dated in the future.");
    const docNo = body.supplierDocNo.trim();
    const same = db.goodsReceipts.find((g) => g.supplierId === supplier.id && g.supplierDocNo.toLowerCase() === docNo.toLowerCase());
    if (same) throw conflict('DUPLICATE_DOC', `${supplier.name}'s ${docNo} was already received on ${same.grnNo}.`);
    const arriving = body.lines.filter((l) => l.qty > 0);
    if (!arriving.length) throw badRequest('NOTHING_ARRIVED', 'Enter the quantity that arrived for at least one line.');
    if (new Set(arriving.map((l) => l.poLineId)).size !== arriving.length) throw badRequest('DUPLICATE_LINE', 'Enter each PO line once.');
    const progress = new Map(poProgress(db, po).map((p) => [p.poLineId, p]));
    const excess: string[] = [];
    const lines: GrnLine[] = arriving.map((a) => {
      const pl = po.lines.find((l) => l.id === a.poLineId);
      if (!pl) throw badRequest('NOT_ON_PO', `That line is not on ${po.poNo}.`);
      const p = progress.get(pl.id)!;
      const open = round3(Math.max(0, pl.qty - p.accepted - p.inspecting));
      const item = findItem(db, pl.itemId);
      if (a.qty > open) excess.push(`${item.name} ${qtyText(round3(a.qty - open), item)} over the ${qtyText(open, item)} still open`);
      return { id: uid('grl'), poLineId: pl.id, itemId: pl.itemId, deliveredQty: round3(a.qty), receivedQty: null, batchNumber: null, expiryDate: null, condition: null, acceptedQty: null, notAccepted: [], batchId: null };
    });
    const grn: GoodsReceipt = {
      id: uid('grn'), grnNo: nextNo(db, 'GRN'), poId: po.id, supplierId: supplier.id, godownId: po.godownId, supplierDocNo: docNo, supplierDocDate: body.supplierDocDate,
      vehicleNo: body.vehicleNo?.trim() || null, notes: body.notes?.trim() || null, assignedTo: assignee.id, status: 'AWAITING_INSPECTION', lines,
      createdBy: actorId, createdAt: nowIso(), inspectedBy: null, inspectedAt: null, billId: null,
    };
    db.goodsReceipts.push(grn);
    audit(
      db,
      actorId,
      null,
      'GRN_RECORDED',
      `${grn.grnNo}: ${supplier.name} ${docNo} against ${po.poNo} — ${lines.map((l) => `${qtyText(l.deliveredQty, findItem(db, l.itemId))} ${findItem(db, l.itemId).name}`).join(', ')}; assigned to ${firstName(db, assignee.id)} for inspection${
        excess.length ? `; excess flagged: ${excess.join('; ')}` : ''
      }`,
      { supplierId: supplier.id, poId: po.id, grnId: grn.id },
    );
    return grn;
  });
}

/** PUT /api/receiving/:id/assign — purchase or the supervisor hands the inspection to another godown person. */
export function reassignGrn(id: string, input: { assignedTo: string }, actorId: string) {
  return transact((db) => {
    requirePurchase(db, actorId, DEMO_ACCESS.grnReassign, 'reassign inspections');
    const grn = findGrn(db, id);
    if (grn.status !== 'AWAITING_INSPECTION') throw conflict('INVALID_STATE', `${grn.grnNo} is already inspected.`);
    const to = db.users.find((u) => u.id === input.assignedTo);
    if (!to || !heldByName(to, DEMO_BY_NAME.goodsInspector)) throw badRequest('ASSIGNEE', 'Assign the inspection to someone who holds the Godown role.');
    if (to.id === grn.assignedTo) return grn;
    const from = grn.assignedTo;
    grn.assignedTo = to.id;
    audit(db, actorId, null, 'GRN_REASSIGNED', `${grn.grnNo} inspection: ${firstName(db, from)} → ${firstName(db, to.id)}`, { supplierId: grn.supplierId, poId: grn.poId, grnId: grn.id });
    return grn;
  });
}

// ---------------------------------------------------------------------------
// Receiving, step 2: inspection (godown phone app)
// ---------------------------------------------------------------------------

/**
 * POST /api/receiving/:id/inspect — the assigned godown person checks every line. Accepted ≤ what the PO
 * still has open; anything received beyond that is EXCESS (not accepted, flagged). Other not-accepted
 * quantity needs a reason. Accepted stock lands in a batch at the PO's godown; the item's
 * lastPurchaseRate becomes the PO rate.
 */
export function inspectGrn(id: string, input: unknown, actorId: string) {
  const body = parse(grnInspectSchema, input);
  return transact((db) => {
    requireByName(db, actorId, DEMO_BY_NAME.goodsInspector, 'Only the godown inspects received goods.');
    const grn = findGrn(db, id);
    if (grn.status !== 'AWAITING_INSPECTION') throw conflict('INVALID_STATE', `${grn.grnNo} was already inspected.`);
    if (grn.assignedTo !== actorId) throw forbidden(`${grn.grnNo} is assigned to ${firstName(db, grn.assignedTo)}; ask purchase to reassign it to you.`);
    const ids = new Set(body.lines.map((l) => l.grnLineId));
    if (ids.size !== body.lines.length || grn.lines.some((l) => !ids.has(l.id)) || body.lines.some((l) => !grn.lines.some((g) => g.id === l.grnLineId)))
      throw badRequest('CHECK_EVERY_LINE', `Check every line on ${grn.grnNo}.`);
    const po = findPo(db, grn.poId);
    const progress = new Map(poProgress(db, po).map((p) => [p.poLineId, p]));
    const today = localDate();
    const godown = db.godowns.find((g) => g.id === grn.godownId)!;
    const stockNotes: { line: GrnLine; batch: ItemBatch; rateBefore: number; created: boolean }[] = [];

    for (const gl of grn.lines) {
      const inp = body.lines.find((l) => l.grnLineId === gl.id)!;
      const item = findItem(db, gl.itemId);
      const pl = po.lines.find((l) => l.id === gl.poLineId)!;
      const received = round3(inp.receivedQty);
      const accepted = round3(inp.acceptedQty);
      const batchNumber = inp.batchNumber.trim().toUpperCase();
      if (received > 0 && (!batchNumber || !/^\d{4}-\d{2}-\d{2}$/.test(inp.expiryDate))) throw badRequest('BATCH_REQUIRED', `${item.name}: enter the batch number and expiry date from the label.`);
      if (accepted > received) throw badRequest('ACCEPTED_OVER_RECEIVED', `${item.name}: accepted ${qtyText(accepted, item)} is more than the ${qtyText(received, item)} received.`);
      const open = round3(Math.max(0, pl.qty - progress.get(pl.id)!.accepted));
      if (accepted > open)
        throw badRequest('EXCESS_NOT_ACCEPTED', `${item.name}: only ${qtyText(open, item)} is still open on ${po.poNo}; the excess ${qtyText(round3(accepted - open), item)} cannot be accepted.`);
      if (accepted > 0 && inp.expiryDate < today) throw badRequest('EXPIRED', `${item.name} batch ${batchNumber} expired on ${inp.expiryDate}; it cannot be accepted.`);
      const excess = round3(Math.max(0, received - open));
      const other = round3(received - accepted - excess);
      if (other > 0 && !inp.reason) throw badRequest('REASON_REQUIRED', `${item.name}: say why ${qtyText(other, item)} was not accepted.`);
      const notAccepted: GrnLine['notAccepted'] = [];
      if (excess > 0) notAccepted.push({ reason: 'EXCESS', qty: excess, note: null });
      if (other > 0) notAccepted.push({ reason: inp.reason!, qty: other, note: inp.note?.trim() || null });

      let batchId: string | null = null;
      if (accepted > 0) {
        let batch = db.batches.find((b) => b.itemId === item.id && b.godownId === grn.godownId && b.batchNumber.toUpperCase() === batchNumber);
        const created = !batch;
        if (batch && batch.expiryDate !== inp.expiryDate)
          throw badRequest('BATCH_EXPIRY', `${item.name} batch ${batchNumber} at ${godown.name} already expires on ${batch.expiryDate}, not ${inp.expiryDate}; check the label.`);
        if (!batch) {
          batch = { id: uid('batch'), itemId: item.id, godownId: grn.godownId, batchNumber, expiryDate: inp.expiryDate, qtyPhysical: 0, qtyReservedInProgress: 0, qtyQuarantinedDamaged: 0 };
          db.batches.push(batch);
        }
        batch.qtyPhysical = round3(batch.qtyPhysical + accepted);
        batchId = batch.id;
        stockNotes.push({ line: gl, batch, rateBefore: item.lastPurchaseRate, created });
        item.lastPurchaseRate = pl.rate;
      }
      Object.assign(gl, { receivedQty: received, batchNumber: batchNumber || null, expiryDate: inp.expiryDate || null, condition: inp.condition, acceptedQty: accepted, notAccepted, batchId });
    }

    grn.status = 'INSPECTED';
    grn.inspectedBy = actorId;
    grn.inspectedAt = nowIso();
    const after = poProgress(db, po);
    po.status = after.every((l) => l.pending <= 0) ? 'RECEIVED' : 'PARTLY_RECEIVED';
    po.updatedAt = nowIso();

    const refs = { supplierId: grn.supplierId, poId: po.id, grnId: grn.id };
    for (const s of stockNotes) {
      const item = findItem(db, s.line.itemId);
      audit(
        db,
        actorId,
        null,
        'STOCK_RECEIVED',
        `${grn.grnNo}: +${qtyText(s.line.acceptedQty!, item)} ${item.name} into ${s.created ? 'new ' : ''}batch ${s.batch.batchNumber} (exp ${s.batch.expiryDate}) at ${godown.name}${
          s.rateBefore !== item.lastPurchaseRate ? `; last purchase rate ${inr(s.rateBefore)} → ${inr(item.lastPurchaseRate)}` : ''
        }`,
        { ...refs, batchId: s.batch.id },
      );
    }
    const rejected = grn.lines.flatMap((l) => l.notAccepted.map((n) => `${qtyText(n.qty, findItem(db, l.itemId))} ${findItem(db, l.itemId).name} (${REJECT_REASON_LABEL[n.reason].toLowerCase()}${n.note ? `: ${n.note}` : ''})`));
    const short = grn.lines.filter((l) => (l.receivedQty ?? 0) < l.deliveredQty).map((l) => `${findItem(db, l.itemId).name} ${qtyText(round3(l.deliveredQty - l.receivedQty!), findItem(db, l.itemId))} short of the note`);
    audit(
      db,
      actorId,
      null,
      'GRN_INSPECTED',
      `${grn.grnNo} inspected: accepted ${grn.lines.filter((l) => l.acceptedQty! > 0).map((l) => `${qtyText(l.acceptedQty!, findItem(db, l.itemId))} ${findItem(db, l.itemId).name}`).join(', ') || 'nothing'}${
        rejected.length ? `; not accepted: ${rejected.join(', ')}` : ''
      }${short.length ? `; ${short.join(', ')}` : ''}; ${po.poNo} ${PO_STATUS_LABEL[po.status].toLowerCase()}`,
      refs,
    );
    return grn;
  });
}

// ---------------------------------------------------------------------------
// Read models
// ---------------------------------------------------------------------------

const userOf = (db: Readonly<Database>, id: string | null): User | null => (id ? db.users.find((u) => u.id === id) ?? null : null);
const companyOf = (db: Readonly<Database>) => db.companies.find((c) => c.code === db.settings.invoicingCompanyCode)!;

export function toPoView(db: Readonly<Database>, po: PurchaseOrder) {
  const progress = poProgress(db, po);
  return {
    ...po,
    supplier: findSupplier(db, po.supplierId),
    godown: db.godowns.find((g) => g.id === po.godownId)!,
    company: companyOf(db),
    createdByUser: userOf(db, po.createdBy),
    approvedByUser: userOf(db, po.approvalBy),
    rejectedByUser: userOf(db, po.rejectedBy),
    sentByUser: userOf(db, po.sentBy),
    lines: po.lines.map((l, i) => ({ ...l, item: findItem(db, l.itemId), progress: progress[i] })),
    needsApproval: needsApproval(db, po),
    approvalLimit: db.settings.poApprovalLimit,
    grns: db.goodsReceipts.filter((g) => g.poId === po.id).map((g) => ({ id: g.id, grnNo: g.grnNo, status: g.status, supplierDocNo: g.supplierDocNo, createdAt: g.createdAt, billId: g.billId })),
    pendingQty: round3(progress.reduce((s, p) => s + p.pending, 0)),
  };
}
export type PoView = ReturnType<typeof toPoView>;

export function toGrnView(db: Readonly<Database>, grn: GoodsReceipt) {
  const po = findPo(db, grn.poId);
  const progress = new Map(poProgress(db, po).map((p) => [p.poLineId, p]));
  return {
    ...grn,
    supplier: findSupplier(db, grn.supplierId),
    po: { id: po.id, poNo: po.poNo, status: po.status, expectedDate: po.expectedDate },
    godown: db.godowns.find((g) => g.id === grn.godownId)!,
    assignee: userOf(db, grn.assignedTo),
    createdByUser: userOf(db, grn.createdBy),
    inspectedByUser: userOf(db, grn.inspectedBy),
    lines: grn.lines.map((l) => {
      const pl = po.lines.find((x) => x.id === l.poLineId)!;
      const p = progress.get(pl.id)!;
      return {
        ...l,
        item: findItem(db, l.itemId),
        ordered: pl.qty,
        rate: pl.rate,
        gstRate: pl.gstRate,
        /** Still open on the PO for this line before this note's inspection (accepted can't exceed it). */
        open: grn.status === 'AWAITING_INSPECTION' ? round3(Math.max(0, pl.qty - p.accepted)) : null,
        batch: l.batchId ? db.batches.find((b) => b.id === l.batchId) ?? null : null,
        existingBatches: db.batches.filter((b) => b.itemId === l.itemId && b.godownId === grn.godownId).map((b) => ({ batchNumber: b.batchNumber, expiryDate: b.expiryDate })),
      };
    }),
  };
}
export type GrnView = ReturnType<typeof toGrnView>;

const byNewest = <T extends { createdAt: string }>(a: T, b: T) => b.createdAt.localeCompare(a.createdAt);

export const listSuppliers = () => getDb().suppliers;
export const listPos = (statuses?: PoStatus[]) => {
  const db = getDb();
  return db.purchaseOrders.filter((p) => !statuses || statuses.includes(p.status)).sort(byNewest).map((p) => toPoView(db, p));
};
export const getPo = (id: string) => toPoView(getDb(), findPo(getDb(), id));
export const listGrns = () => {
  const db = getDb();
  return [...db.goodsReceipts].sort(byNewest).map((g) => toGrnView(db, g));
};
export const getGrn = (id: string) => toGrnView(getDb(), findGrn(getDb(), id));
/** Godown app: receiving notes waiting for inspection (each person sees all, works only their own). */
export const inspectionQueue = () => {
  const db = getDb();
  return db.goodsReceipts.filter((g) => g.status === 'AWAITING_INSPECTION').sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map((g) => toGrnView(db, g));
};
