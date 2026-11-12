// A4: credit notes (Tally voucher type `Credit Note`, Item Invoice view: item lines to GST SALES, CGST / SGST, ROUNDED OFF).
//   Three kinds: goods returned against an invoice, a price correction against an invoice (value only, no stock), and an
//   on-account credit with no invoice (goods optional). A reason is always required.
//   Billing issues a note alone up to settings.creditNoteLimit; above it (and for every cash refund) the supervisor
//   approves or rejects. The number is minted when the note is issued, so a rejected note leaves no gap in the series.
// Money: the credit reduces the invoice's open bill (Agst Ref); anything left sits on the customer's account (New Ref) and
//   can later be set against bills. customer.currentOutstanding = Σ open bills − credit on account, so credit checks and
//   the ledger use it at once. Cash goes back only for a cash sale, from office cash, with the supervisor's approval.
// Goods: the customer's credit does not wait for the godown. A note with goods opens a return inspection on the godown's
//   phone; stock moves only at that sign-off (good back to the chosen batch, damaged to quarantine, not received flagged).
//   Tally posts returned goods to Main Location, Primary Batch with no good / damaged split: that split lives here.
// GST: a simulated IRN (document type CRN) for GST customers (26 of 30 sampled notes carry one). No e-Way Bill by default:
//   vehicle numbers appear on only about 11% of sampled notes, so returns normally have no real one.
// A sale to the sister company: an ordinary credit note in the seller's book, with no automatic link to the buyer's book.
import { lineAmounts, orderTotals, round2, round3 } from '../lib/calc';
import type { CreditNote, CreditNoteKind, CreditNoteLine, CreditNoteReason, Customer, Database, ItemBatch, ReturnInspection, SalesOrder, TallyOriginRef } from '../types';
import { irnFor, shortIrn } from './compliance';
import { getDb, nowIso, transact, uid } from './db';
import { badRequest, conflict, notFound } from './errors';
import { mintNo } from './numbering';
import { assertOfficeCash, officeCashBalance, postOfficeCash } from './officeCash';
import { audit, findCustomer, inr } from './orders';
import { DEMO_ACCESS, DEMO_BY_NAME } from '../data/demoAccess';
import { requireByName, requirePermission } from './roles';
import { creditNoteSchema, creditSetOffSchema, noteSchema, optionalNoteSchema, parse, returnInspectionSchema, type CreditNoteInput } from './schemas';
import { assertStockableAt, tallyNameAt } from './worldMarket';

export const CREDIT_NOTE_KIND_LABEL: Record<CreditNoteKind, string> = {
  GOODS_RETURN: 'Goods returned',
  PRICE_CORRECTION: 'Price correction',
  ON_ACCOUNT: 'On account',
};

export const CREDIT_NOTE_REASONS: CreditNoteReason[] = ['GOODS_RETURNED', 'DAMAGED_IN_TRANSIT', 'NEAR_EXPIRY', 'WRONG_ITEM', 'SHORT_SUPPLY', 'RATE_CORRECTION', 'SCHEME', 'OTHER'];
export const CREDIT_NOTE_REASON_LABEL: Record<CreditNoteReason, string> = {
  GOODS_RETURNED: 'Goods returned by the customer',
  DAMAGED_IN_TRANSIT: 'Damaged on the way or on arrival',
  NEAR_EXPIRY: 'Near expiry or expired',
  WRONG_ITEM: 'Wrong item supplied',
  SHORT_SUPPLY: 'Short supply',
  RATE_CORRECTION: 'Rate billed too high',
  SCHEME: 'Scheme or promotion',
  OTHER: 'Other (note required)',
};

const EPS = 0.004;
const firstName = (db: Readonly<Database>, id: string | null) => (id ? db.users.find((u) => u.id === id)?.fullName.split(' (')[0] ?? id : '');
const hasGoods = (n: Pick<CreditNote, 'lines'>) => n.lines.some((l) => l.qty != null);
/** Notes that count against an invoice: issued, or waiting for the supervisor (a rejected one frees its quantity). */
const live = (n: CreditNote) => n.status !== 'REJECTED';

/** An invoice can take a credit note once the customer has it: delivered, or a counter sale. */
export const canCredit = (o: Pick<SalesOrder, 'invoiceNo' | 'status'>) => !!o.invoiceNo && (o.status === 'DELIVERED' || o.status === 'COMPLETED_COUNTER');

/** Per invoice line: quantity returned on earlier notes and the taxable value already credited. */
function creditedOn(db: Readonly<Database>, orderId: string, exceptId?: string) {
  const out = new Map<string, { qty: number; value: number }>();
  for (const n of db.creditNotes) {
    if (n.orderId !== orderId || !live(n) || n.id === exceptId) continue;
    for (const l of n.lines) {
      if (!l.orderItemId) continue;
      const row = out.get(l.orderItemId) ?? { qty: 0, value: 0 };
      row.qty = round3(row.qty + (l.qty ?? 0));
      row.value = round2(row.value + l.taxableAmount);
      out.set(l.orderItemId, row);
    }
  }
  return out;
}

/** The invoice's total less what earlier notes already credited (a note can never credit more than was billed). */
const invoiceRoom = (db: Readonly<Database>, o: SalesOrder, exceptId?: string) =>
  round2(o.grandTotal - db.creditNotes.filter((n) => n.orderId === o.id && live(n) && n.id !== exceptId).reduce((s, n) => s + n.total, 0));

const cashReceived = (db: Readonly<Database>, o: SalesOrder) =>
  round2(db.receipts.filter((r) => r.orderId === o.id).reduce((s, r) => s + r.components.filter((c) => c.mode === 'CASH').reduce((a, c) => a + c.amount, 0), 0));

/** Cash that can still go back on an invoice: cash sales only (nothing on account), less earlier refunds and refunds waiting. */
export const refundableCash = (db: Readonly<Database>, o: SalesOrder) => {
  if (o.creditAmount > 0) return 0;
  const taken = db.creditNotes.filter((n) => n.orderId === o.id && live(n) && n.refundCash).reduce((s, n) => s + n.total, 0);
  return round2(Math.max(0, cashReceived(db, o) - taken));
};

export interface BuiltNote {
  kind: CreditNoteKind;
  customer: Customer;
  order: SalesOrder | null;
  lines: CreditNoteLine[];
  totals: ReturnType<typeof orderTotals>;
  isInterState: boolean;
  placeOfSupply: string;
  refundCash: boolean;
  approvalReasons: string[];
}

function buildNote(db: Readonly<Database>, body: CreditNoteInput): BuiltNote {
  if (body.reason === 'OTHER' && !body.note?.trim()) throw badRequest('NOTE_REQUIRED', 'Add a note explaining the reason.');
  const item = (id: string) => {
    const it = db.items.find((i) => i.id === id);
    if (!it) throw notFound(`Item ${id}`);
    return it;
  };
  const blank = (over: Partial<CreditNoteLine> & Pick<CreditNoteLine, 'itemId' | 'gstRate' | 'hsnCode'>): CreditNoteLine => ({
    id: uid('cnl'), orderItemId: null, qty: null, rate: null, taxableAmount: 0, cgstAmount: 0, sgstAmount: 0, igstAmount: 0, lineTotal: 0, godownId: null, batchId: null, goodQty: null, damagedQty: null, notReceivedQty: null, ...over,
  });
  /** Value-only line: the taxable value and its GST at the line's rate. */
  const valueLine = (value: number, gstRate: number, interState: boolean) => lineAmounts(1, round2(value), gstRate, interState);

  let customer: Customer;
  let order: SalesOrder | null = null;
  let lines: CreditNoteLine[];
  let isInterState: boolean;
  let placeOfSupply: string;
  let discount = 0;

  if (body.kind === 'ON_ACCOUNT') {
    if (!body.customerId) throw badRequest('CUSTOMER_REQUIRED', 'Choose the customer.');
    customer = db.customers.find((c) => c.id === body.customerId) ?? (() => { throw notFound(`Customer ${body.customerId}`); })();
    placeOfSupply = customer.stateCode;
    isInterState = customer.stateCode !== db.settings.companyStateCode;
    lines = body.lines.map((l) => {
      if (!l.itemId) throw badRequest('ITEM_REQUIRED', 'Choose an item on every line: Tally lists an item even on a value-only line.');
      const it = item(l.itemId);
      if (l.qty != null) {
        if (l.qty <= 0) throw badRequest('NO_QTY', `${it.name}: enter the quantity returned.`);
        if (l.rate == null || l.rate <= 0) throw badRequest('RATE_REQUIRED', `${it.name}: enter the rate for the goods returned.`);
        return blank({ itemId: it.id, gstRate: it.gstRate, hsnCode: it.hsnCode, qty: round3(l.qty), rate: round2(l.rate), ...lineAmounts(l.qty, l.rate, it.gstRate, isInterState) });
      }
      if (l.value == null || l.value <= 0) throw badRequest('VALUE_REQUIRED', `${it.name}: enter the value to credit, before GST.`);
      return blank({ itemId: it.id, gstRate: it.gstRate, hsnCode: it.hsnCode, ...valueLine(l.value, it.gstRate, isInterState) });
    });
  } else {
    if (!body.orderId) throw badRequest('INVOICE_REQUIRED', 'Choose the invoice.');
    order = db.orders.find((o) => o.id === body.orderId) ?? (() => { throw notFound(`Invoice ${body.orderId}`); })();
    if (!order.invoiceNo) throw conflict('NOT_INVOICED', `${order.orderNo} has no invoice yet.`);
    if (!canCredit(order)) throw conflict('NOT_DELIVERED', `${order.invoiceNo} has not reached the customer yet: only a delivered invoice or a counter sale can take a credit note.`);
    customer = db.customers.find((c) => c.id === order!.customerId)!;
    placeOfSupply = order.placeOfSupply;
    isInterState = order.isInterState;
    const credited = creditedOn(db, order.id);
    const seen = new Set<string>();
    lines = body.lines.map((l) => {
      const src = order!.items.find((x) => x.id === l.orderItemId);
      if (!src) throw badRequest('LINE_REQUIRED', `Choose lines from ${order!.invoiceNo}.`);
      if (seen.has(src.id)) throw badRequest('LINE_TWICE', 'Each invoice line can appear once on a credit note.');
      seen.add(src.id);
      const it = item(src.itemId);
      const earlier = credited.get(src.id) ?? { qty: 0, value: 0 };
      if (body.kind === 'GOODS_RETURN') {
        const left = round3(src.requestedQty - earlier.qty);
        if (l.qty == null || l.qty <= 0) throw badRequest('NO_QTY', `${it.name}: enter the quantity returned.`);
        if (l.qty > left + 0.0001) {
          throw conflict('OVER_RETURN', `${it.name}: ${l.qty} ${it.primaryUom} is more than the ${left} ${it.primaryUom} left on ${order!.invoiceNo} (invoiced ${src.requestedQty}, returned earlier ${earlier.qty}).`);
        }
        return blank({ itemId: it.id, orderItemId: src.id, gstRate: src.gstRate, hsnCode: it.hsnCode, qty: round3(l.qty), rate: src.unitPrice, godownId: src.godownId, batchId: src.batchId, ...lineAmounts(l.qty, src.unitPrice, src.gstRate, isInterState) });
      }
      const room = round2(src.taxableAmount - earlier.value);
      if (l.value == null || l.value <= 0) throw badRequest('VALUE_REQUIRED', `${it.name}: enter the value to credit, before GST.`);
      if (l.value > room + EPS) throw conflict('OVER_CREDIT', `${it.name}: ${inr(l.value)} is more than the ${inr(room)} of taxable value left on this line of ${order!.invoiceNo}.`);
      return blank({ itemId: it.id, orderItemId: src.id, gstRate: src.gstRate, hsnCode: it.hsnCode, ...valueLine(l.value, src.gstRate, isInterState) });
    });
    // The invoice's discount came after tax; a return gives back only its share, so a full return nets to the invoice.
    if (body.kind === 'GOODS_RETURN' && (order.discountAmount ?? 0) > 0 && order.subtotal > 0) {
      discount = round2((order.discountAmount * lines.reduce((s, l) => s + l.taxableAmount, 0)) / order.subtotal);
    }
  }

  const totals = orderTotals(lines, 0, discount);
  if (totals.grandTotal <= 0) throw badRequest('NOTHING_TO_CREDIT', 'The note must credit an amount above zero.');
  if (order) {
    const room = invoiceRoom(db, order);
    if (totals.grandTotal > room + 1) throw conflict('OVER_CREDIT', `${inr(totals.grandTotal)} is more than the ${inr(room)} left to credit on ${order.invoiceNo}.`);
  }

  const refundCash = !!body.refundCash;
  if (refundCash) {
    if (!order) throw badRequest('REFUND_INVOICE', 'Cash goes back only against a cash sale: choose the invoice.');
    const can = refundableCash(db, order);
    if (order.creditAmount > 0) throw conflict('NOT_CASH_SALE', `${order.invoiceNo} was billed on account: its credit reduces the bill, it does not go back in cash.`);
    if (totals.grandTotal > can + EPS) throw conflict('REFUND_ABOVE_CASH', `${inr(totals.grandTotal)} is more than the ${inr(can)} of cash received on ${order.invoiceNo}.`);
  }

  const approvalReasons: string[] = [];
  if (totals.grandTotal > db.settings.creditNoteLimit) approvalReasons.push(`Above billing's ${inr(db.settings.creditNoteLimit)} limit`);
  if (refundCash) approvalReasons.push('Cash goes back to the customer');
  return { kind: body.kind, customer, order, lines, totals, isInterState, placeOfSupply, refundCash, approvalReasons };
}

// ---------------------------------------------------------------------------
// Issuing: number, IRN, money, the godown's inspection
// ---------------------------------------------------------------------------

const ddmmyyyy = (d: Date) => `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
const base64Url = (s: string) => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** Mints the simulated IRN (document type CRN), shaped like the invoice's, for a GST customer. */
function issueIrn(db: Database, n: CreditNote, customer: Customer, at: Date) {
  const company = db.companies.find((c) => c.code === (db.settings.invoicingCompanyCode ?? 'CTL')) ?? db.companies[0];
  const irn = irnFor(company.gstin, 'CRN', n.cnNo!, at);
  const yy = String(at.getFullYear() % 100).padStart(2, '0');
  const ackNo = `${yy}1${String(db.series.ACK++).padStart(12, '0')}`;
  const main = [...n.lines].sort((a, b) => b.taxableAmount - a.taxableAmount)[0];
  const payload = { SellerGstin: company.gstin, BuyerGstin: customer.gstin, DocNo: n.cnNo, DocTyp: 'CRN', DocDt: ddmmyyyy(at), TotInvVal: n.total, ItemCnt: n.lines.length, MainHsnCode: main?.hsnCode ?? '', Irn: irn, IrnDt: at.toISOString().slice(0, 19).replace('T', ' ') };
  return { irn, ackNo, ackDate: at.toISOString(), signedQr: `DEMO.${base64Url(JSON.stringify(payload))}.UNSIGNED` };
}

/** Takes `amount` off the bills, oldest first; returns what it took. */
function reduceBills(db: Database, billIds: string[], amount: number) {
  const out: CreditNote['allocations'] = [];
  let left = round2(amount);
  const targets = db.bills.filter((b) => billIds.includes(b.id) && b.pending > 0).sort((a, b) => a.billDate.localeCompare(b.billDate) || a.ref.localeCompare(b.ref));
  for (const b of targets) {
    if (left <= 0) break;
    const take = round2(Math.min(b.pending, left));
    b.pending = round2(b.pending - take);
    left = round2(left - take);
    out.push({ billId: b.id, ref: b.ref, amount: take });
  }
  return out;
}

function issue(db: Database, n: CreditNote, actorId: string, fromTally?: string) {
  const customer = findCustomer(db, n.customerId);
  const at = new Date();
  n.status = 'ISSUED';
  n.issuedAt = at.toISOString();
  // A5: a note entered directly in Tally keeps Tally's number, and any IRN is Tally's own business.
  n.cnNo = fromTally ?? mintNo(db, 'CN', at);
  if (customer.gstin && !fromTally) n.einvoice = issueIrn(db, n, customer, at);

  const before = customer.currentOutstanding;
  customer.currentOutstanding = round2(customer.currentOutstanding - n.total);
  let howSettled: string;
  if (n.refundCash) {
    assertOfficeCash(db, n.total, `the refund on ${n.cnNo}`);
    n.cashRefunded = n.total;
    customer.currentOutstanding = round2(customer.currentOutstanding + n.total);
    postOfficeCash(db, { kind: 'CREDIT_NOTE_REFUND', ref: n.cnNo, cashOut: n.total, narration: `Refund to ${customer.name} against ${n.invoiceNo}`, by: actorId, creditNoteId: n.id });
    howSettled = `${inr(n.total)} paid back in cash from office cash (now ${inr(officeCashBalance(db))})`;
  } else {
    const bills = n.orderId ? db.bills.filter((b) => b.orderId === n.orderId).map((b) => b.id) : [];
    n.allocations = reduceBills(db, bills, n.total);
    const used = round2(n.allocations.reduce((s, a) => s + a.amount, 0));
    n.onAccount = round2(n.total - used);
    howSettled = [used > 0 ? `${inr(used)} against ${n.allocations.map((a) => a.ref).join(', ')}` : '', n.onAccount > 0 ? `${inr(n.onAccount)} on account` : ''].filter(Boolean).join(', ');
  }

  const goods = n.lines.filter((l) => l.qty != null);
  if (goods.length) {
    const inspection: ReturnInspection = {
      id: uid('rin'),
      creditNoteId: n.id,
      cnNo: n.cnNo,
      customerId: n.customerId,
      status: 'AWAITING_INSPECTION',
      lines: goods.map((l) => {
        const item = db.items.find((i) => i.id === l.itemId)!;
        return {
          id: uid('ril'), creditNoteLineId: l.id, itemId: l.itemId, returnedQty: l.qty!, godownId: l.godownId, batchId: l.batchId, goodQty: null, damagedQty: null, notReceivedQty: null, note: null,
          tallyStockItem: l.godownId ? tallyNameAt(item, db.godowns.find((g) => g.id === l.godownId)) : null,
        };
      }),
      notReceivedQty: 0,
      createdAt: n.issuedAt,
      inspectedBy: null,
      inspectedAt: null,
      flagAckBy: null,
      flagAckAt: null,
      flagAckNote: null,
    };
    db.returnInspections.push(inspection);
    n.inspectionId = inspection.id;
  }

  const refs = { customerId: n.customerId, creditNoteId: n.id };
  audit(
    db,
    actorId,
    n.orderId,
    'CREDIT_NOTE_ISSUED',
    `${n.cnNo} (${CREDIT_NOTE_KIND_LABEL[n.kind].toLowerCase()}): ${inr(n.total)} to ${customer.name}${n.invoiceNo ? ` against ${n.invoiceNo}` : ''}; ${howSettled}; outstanding ${inr(before)} → ${inr(customer.currentOutstanding)}${
      goods.length ? '; stock moves when the godown signs off the return' : ''
    }${n.einvoice ? `; IRN ${shortIrn(n.einvoice.irn)} (DEMO)` : ''}`,
    refs,
  );
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

/** What a note would come to and whether it needs the supervisor (the form's live check; no writes). */
export function previewCreditNote(input: unknown) {
  const b = buildNote(getDb(), parse(creditNoteSchema, input));
  return { ...b.totals, lines: b.lines, approvalReasons: b.approvalReasons, isInterState: b.isInterState, customerName: b.customer.name, invoiceNo: b.order?.invoiceNo ?? null };
}

function newNote(b: BuiltNote, body: CreditNoteInput, actorId: string): CreditNote {
  return {
    id: uid('cn'),
    cnNo: null,
    kind: b.kind,
    status: 'AWAITING_APPROVAL',
    customerId: b.customer.id,
    orderId: b.order?.id ?? null,
    invoiceNo: b.order?.invoiceNo ?? null,
    reason: body.reason,
    note: body.note?.trim() || null,
    isInterState: b.isInterState,
    placeOfSupply: b.placeOfSupply,
    lines: b.lines,
    subtotal: b.totals.subtotal,
    cgstAmount: b.totals.cgstAmount,
    sgstAmount: b.totals.sgstAmount,
    igstAmount: b.totals.igstAmount,
    discountAmount: b.totals.discountAmount,
    roundOff: b.totals.roundOff,
    total: b.totals.grandTotal,
    allocations: [],
    onAccount: 0,
    refundCash: b.refundCash,
    cashRefunded: 0,
    approvalReasons: b.approvalReasons,
    inspectionId: null,
    einvoice: null,
    createdBy: actorId,
    createdAt: nowIso(),
    decidedBy: null,
    decidedAt: null,
    decisionNote: null,
    issuedAt: null,
  };
}

/**
 * A5: a credit note entered directly in Tally, brought into the app. It passes the same checks as any note (what is left on the
 * invoice, over-returns), keeps Tally's number, and its goods wait for the godown's inspection as usual. No approval: it exists already.
 */
export function issueCreditNoteFromTally(db: Database, input: unknown, number: string, tallyTotal: number, origin: TallyOriginRef, actorId: string) {
  const body = parse(creditNoteSchema, input);
  const b = buildNote(db, body);
  if (Math.abs(b.totals.grandTotal - tallyTotal) > EPS) throw conflict('TALLY_TOTAL_DIFFERS', `The app's arithmetic gives ${inr(b.totals.grandTotal)} for this note, Tally says ${inr(tallyTotal)}. Correct it in Tally first.`);
  const note = newNote(b, body, actorId);
  note.approvalReasons = [];
  note.tallyOrigin = origin;
  db.creditNotes.push(note);
  issue(db, note, actorId, number);
  return note;
}

/** POST /api/credit-notes — billing raises it: issued at once up to the limit, otherwise waiting for the supervisor. */
export function raiseCreditNote(input: unknown, actorId: string) {
  const body = parse(creditNoteSchema, input);
  return transact((db) => {
    requireByName(db, actorId, DEMO_BY_NAME.creditNoteRaise, 'Only billing raises credit notes.');
    const b = buildNote(db, body);
    const note = newNote(b, body, actorId);
    db.creditNotes.push(note);
    if (note.approvalReasons.length) {
      audit(db, actorId, note.orderId, 'CREDIT_NOTE_RAISED', `${inr(note.total)} credit note for ${b.customer.name}${note.invoiceNo ? ` against ${note.invoiceNo}` : ''} waits for the supervisor: ${note.approvalReasons.join('; ')}`, { customerId: note.customerId, creditNoteId: note.id });
    } else issue(db, note, actorId);
    return note;
  });
}

const findNote = (db: Readonly<Database>, id: string) => {
  const n = db.creditNotes.find((x) => x.id === id);
  if (!n) throw notFound(`Credit note ${id}`);
  return n;
};

/** POST /api/credit-notes/:id/approve (supervisor) — issues it: number, IRN, credit, cash refund, the godown's inspection. */
export function approveCreditNote(id: string, input: unknown, actorId: string) {
  const body = parse(optionalNoteSchema, input);
  return transact((db) => {
    requirePermission(db, actorId, DEMO_ACCESS.creditNoteDecide, 'Only the supervisor approves credit notes.');
    const n = findNote(db, id);
    if (n.status !== 'AWAITING_APPROVAL') throw conflict('INVALID_STATE', 'This credit note is not waiting for approval.');
    Object.assign(n, { decidedBy: actorId, decidedAt: nowIso(), decisionNote: body.note?.trim() || null });
    issue(db, n, actorId);
    audit(db, actorId, n.orderId, 'CREDIT_NOTE_APPROVED', `${n.cnNo} approved by ${firstName(db, actorId)} (${n.approvalReasons.join('; ')})${n.decisionNote ? `: ${n.decisionNote}` : ''}`, { customerId: n.customerId, creditNoteId: n.id });
    return n;
  });
}

/** POST /api/credit-notes/:id/reject (supervisor, with a note) — no number, no credit, no stock. */
export function rejectCreditNote(id: string, input: unknown, actorId: string) {
  const body = parse(noteSchema, input);
  return transact((db) => {
    requirePermission(db, actorId, DEMO_ACCESS.creditNoteDecide, 'Only the supervisor rejects credit notes.');
    const n = findNote(db, id);
    if (n.status !== 'AWAITING_APPROVAL') throw conflict('INVALID_STATE', 'This credit note is not waiting for approval.');
    Object.assign(n, { status: 'REJECTED', decidedBy: actorId, decidedAt: nowIso(), decisionNote: body.note.trim() });
    const c = db.customers.find((x) => x.id === n.customerId);
    audit(db, actorId, n.orderId, 'CREDIT_NOTE_REJECTED', `${inr(n.total)} credit note for ${c?.name ?? ''} rejected: ${n.decisionNote}`, { customerId: n.customerId, creditNoteId: n.id });
    return n;
  });
}

/** POST /api/credit-notes/:id/set-off — sets credit on account against the customer's open bills (oldest first, or those named). */
export function setOffCredit(id: string, input: unknown, actorId: string) {
  const body = parse(creditSetOffSchema, input);
  return transact((db) => {
    requirePermission(db, actorId, DEMO_ACCESS.creditNoteSetOff, 'Only billing or the supervisor sets credit against bills.');
    const n = findNote(db, id);
    if (n.status !== 'ISSUED' || n.onAccount <= 0) throw conflict('NO_CREDIT', 'This credit note has no credit left on account.');
    const amount = round2(body.amount ?? n.onAccount);
    if (amount <= 0 || amount > n.onAccount + EPS) throw badRequest('OVER_SET_OFF', `Set off up to the ${inr(n.onAccount)} left on ${n.cnNo}.`);
    const open = db.bills.filter((b) => b.customerId === n.customerId && b.pending > 0 && (!body.billIds?.length || body.billIds.includes(b.id)));
    if (!open.length) throw conflict('NO_OPEN_BILLS', body.billIds?.length ? 'The selected bills are not open any more.' : 'This customer has no open bills.');
    const allocations = reduceBills(db, open.map((b) => b.id), amount);
    const used = round2(allocations.reduce((s, a) => s + a.amount, 0));
    n.allocations.push(...allocations);
    n.onAccount = round2(n.onAccount - used);
    const c = findCustomer(db, n.customerId);
    audit(db, actorId, null, 'CREDIT_NOTE_SET_OFF', `${n.cnNo}: ${inr(used)} of ${c.name}'s credit set against ${allocations.map((a) => `${a.ref} ${inr(a.amount)}`).join(', ')}; ${inr(n.onAccount)} left on account (outstanding unchanged at ${inr(c.currentOutstanding)})`, { customerId: c.id, creditNoteId: n.id });
    return n;
  });
}

// ---------------------------------------------------------------------------
// The godown's return inspection (phone)
// ---------------------------------------------------------------------------

const findInspection = (db: Readonly<Database>, id: string) => {
  const r = db.returnInspections.find((x) => x.id === id);
  if (!r) throw notFound(`Return inspection ${id}`);
  return r;
};

/**
 * POST /api/returns/:id/inspect — per line: good goes back to stock in the chosen batch, damaged goes to quarantine (inside
 * physical, as everywhere), not received is flagged to billing and the supervisor. The World Market twin rule holds: stock
 * returning to World Market posts to the WM- name (`tallyStockItem`), and a World Market-only product cannot go to Main.
 */
export function inspectReturn(id: string, input: unknown, actorId: string) {
  const body = parse(returnInspectionSchema, input);
  return transact((db) => {
    requireByName(db, actorId, DEMO_BY_NAME.returnInspect, 'Only the godown inspects returned goods.');
    const r = findInspection(db, id);
    if (r.status !== 'AWAITING_INSPECTION') throw conflict('INVALID_STATE', `The return on ${r.cnNo} was already signed off.`);
    const note = findNote(db, r.creditNoteId);
    const changes: string[] = [];
    let notReceived = 0;
    for (const line of r.lines) {
      const inp = body.lines.find((x) => x.lineId === line.id);
      const item = db.items.find((i) => i.id === line.itemId)!;
      if (!inp) throw badRequest('CHECK_EVERY_LINE', `Record what came back for ${item.name}.`);
      const [good, damaged, missing] = [round3(inp.goodQty), round3(inp.damagedQty), round3(inp.notReceivedQty)];
      if (round3(good + damaged + missing) !== line.returnedQty) {
        throw badRequest('QTY_MISMATCH', `${item.name}: good, damaged and not received must add up to the ${line.returnedQty} ${item.primaryUom} on the credit note.`);
      }
      let batch: ItemBatch | undefined;
      if (good + damaged > 0) {
        const godown = db.godowns.find((g) => g.id === inp.godownId);
        if (!godown) throw badRequest('GODOWN_REQUIRED', `${item.name}: choose the godown the goods went back to.`);
        assertStockableAt(item, godown);
        if (inp.batchId) {
          batch = db.batches.find((b) => b.id === inp.batchId);
          if (!batch || batch.itemId !== item.id || batch.godownId !== godown.id) throw badRequest('BATCH_MISMATCH', `${item.name}: that batch is not this item's at ${godown.name}.`);
        } else {
          const no = inp.batchNumber?.trim();
          if (!no || !inp.expiryDate) throw badRequest('BATCH_REQUIRED', `${item.name}: choose a batch, or enter a new batch number and expiry.`);
          batch = db.batches.find((b) => b.itemId === item.id && b.godownId === godown.id && b.batchNumber === no);
          if (!batch) {
            batch = { id: uid('batch'), itemId: item.id, godownId: godown.id, batchNumber: no, expiryDate: inp.expiryDate, qtyPhysical: 0, qtyReservedInProgress: 0, qtyQuarantinedDamaged: 0 };
            db.batches.push(batch);
          }
        }
        batch.qtyPhysical = round3(batch.qtyPhysical + good + damaged);
        batch.qtyQuarantinedDamaged = round3(batch.qtyQuarantinedDamaged + damaged);
        line.godownId = godown.id;
        line.batchId = batch.id;
        line.tallyStockItem = tallyNameAt(item, godown);
      }
      Object.assign(line, { goodQty: good, damagedQty: damaged, notReceivedQty: missing, note: inp.note?.trim() || null });
      const cnLine = note.lines.find((l) => l.id === line.creditNoteLineId);
      if (cnLine) Object.assign(cnLine, { goodQty: good, damagedQty: damaged, notReceivedQty: missing });
      notReceived = round3(notReceived + missing);
      const parts = [good > 0 ? `${good} good` : '', damaged > 0 ? `${damaged} damaged (quarantined)` : '', missing > 0 ? `${missing} not received` : ''].filter(Boolean).join(', ');
      changes.push(`${item.name}: ${parts}${batch ? ` → batch ${batch.batchNumber}` : ''}`);
    }
    Object.assign(r, { status: 'INSPECTED', notReceivedQty: notReceived, inspectedBy: actorId, inspectedAt: nowIso() });
    const refs = { customerId: r.customerId, creditNoteId: note.id, inspectionId: r.id };
    audit(db, actorId, note.orderId, 'RETURN_INSPECTED', `${r.cnNo}: ${changes.join('; ')}`, refs);
    if (notReceived > 0) audit(db, actorId, note.orderId, 'RETURN_NOT_RECEIVED', `${r.cnNo}: goods credited but not received (${changes.filter((c) => c.includes('not received')).join('; ')}); flagged to billing and the supervisor`, refs);
    return r;
  });
}

/** POST /api/returns/:id/acknowledge — billing or the supervisor notes what they did about goods not received. */
export function acknowledgeReturnFlag(id: string, input: unknown, actorId: string) {
  const body = parse(noteSchema, input);
  return transact((db) => {
    requirePermission(db, actorId, DEMO_ACCESS.returnFlagAck, 'Only billing or the supervisor acknowledges a return flag.');
    const r = findInspection(db, id);
    if (r.notReceivedQty <= 0) throw conflict('NO_FLAG', `Everything on ${r.cnNo} came back.`);
    if (r.flagAckAt) throw conflict('ALREADY_DONE', `The flag on ${r.cnNo} was already acknowledged.`);
    Object.assign(r, { flagAckBy: actorId, flagAckAt: nowIso(), flagAckNote: body.note.trim() });
    audit(db, actorId, null, 'RETURN_FLAG_ACKNOWLEDGED', `${r.cnNo}: goods not received acknowledged by ${firstName(db, actorId)}: ${r.flagAckNote}`, { customerId: r.customerId, creditNoteId: r.creditNoteId, inspectionId: r.id });
    return r;
  });
}

// ---------------------------------------------------------------------------
// Read models (no cost anywhere: billing reads all of these)
// ---------------------------------------------------------------------------

export function toCreditNoteView(db: Readonly<Database>, n: CreditNote) {
  const inspection = n.inspectionId ? db.returnInspections.find((r) => r.id === n.inspectionId) ?? null : null;
  const company = db.companies.find((c) => c.code === (db.settings.invoicingCompanyCode ?? 'CTL')) ?? db.companies[0];
  return {
    ...n,
    company,
    customer: db.customers.find((c) => c.id === n.customerId)!,
    kindLabel: CREDIT_NOTE_KIND_LABEL[n.kind],
    reasonLabel: CREDIT_NOTE_REASON_LABEL[n.reason],
    createdByName: firstName(db, n.createdBy),
    decidedByName: firstName(db, n.decidedBy),
    hasGoods: hasGoods(n),
    /** Whether credit on account has any bill to go against. */
    customerHasOpenBills: db.bills.some((b) => b.customerId === n.customerId && b.pending > 0),
    inspection,
    inspectedByName: firstName(db, inspection?.inspectedBy ?? null),
    /** The stage of the goods, for the list: none, with the godown, signed off, or short. */
    goodsStage: !hasGoods(n) ? 'NONE' : !inspection ? 'NOT_YET' : inspection.status === 'AWAITING_INSPECTION' ? 'WITH_GODOWN' : inspection.notReceivedQty > 0 ? 'NOT_RECEIVED' : 'BACK',
    lines: n.lines.map((l) => {
      const item = db.items.find((i) => i.id === l.itemId)!;
      return { ...l, item: { id: item.id, sku: item.sku, name: item.name, primaryUom: item.primaryUom, uomPrecision: item.uomPrecision, hsnCode: item.hsnCode }, batchNumber: l.batchId ? db.batches.find((b) => b.id === l.batchId)?.batchNumber ?? null : null };
    }),
  };
}
export type CreditNoteView = ReturnType<typeof toCreditNoteView>;

/** GET /api/credit-notes */
export function listCreditNotes(db: Readonly<Database> = getDb()) {
  return [...db.creditNotes].sort((a, b) => (b.issuedAt ?? b.createdAt).localeCompare(a.issuedAt ?? a.createdAt)).map((n) => toCreditNoteView(db, n));
}
export const creditNotes = () => listCreditNotes();
export const getCreditNote = (id: string) => toCreditNoteView(getDb(), findNote(getDb(), id));

/** GET /api/credit-notes/invoices?search= — invoices that can take a note, latest first, with what is left on each line. */
export function creditableInvoices(search = '', limit = 30) {
  const db = getDb();
  const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return db.orders
    .filter((o) => canCredit(o) && (!words.length || words.every((w) => `${o.invoiceNo} ${o.orderNo} ${db.customers.find((c) => c.id === o.customerId)?.name ?? ''}`.toLowerCase().includes(w))))
    .sort((a, b) => (b.invoicedAt ?? '').localeCompare(a.invoicedAt ?? ''))
    .slice(0, limit)
    .map((o) => invoiceForCredit(db, o));
}

function invoiceForCredit(db: Readonly<Database>, o: SalesOrder) {
  const credited = creditedOn(db, o.id);
  const customer = db.customers.find((c) => c.id === o.customerId)!;
  return {
    id: o.id,
    invoiceNo: o.invoiceNo!,
    orderNo: o.orderNo,
    invoicedAt: o.invoicedAt!,
    grandTotal: o.grandTotal,
    roomLeft: invoiceRoom(db, o),
    customer: { id: customer.id, name: customer.name, gstin: customer.gstin, sisterCompany: customer.sisterCompany ?? null },
    isCashSale: o.creditAmount <= 0 && cashReceived(db, o) > 0,
    refundable: refundableCash(db, o),
    openOnBill: round2(db.bills.filter((b) => b.orderId === o.id).reduce((s, b) => s + b.pending, 0)),
    discountAmount: o.discountAmount ?? 0,
    lines: o.items.map((l) => {
      const item = db.items.find((i) => i.id === l.itemId)!;
      const earlier = credited.get(l.id) ?? { qty: 0, value: 0 };
      return {
        id: l.id, itemId: l.itemId, name: item.name, uom: item.primaryUom, precision: item.uomPrecision, qty: l.requestedQty, rate: l.unitPrice, gstRate: l.gstRate, taxable: l.taxableAmount,
        qtyLeft: round3(l.requestedQty - earlier.qty), valueLeft: round2(l.taxableAmount - earlier.value),
      };
    }),
  };
}
export type InvoiceForCredit = ReturnType<typeof invoiceForCredit>;

export const invoiceFor = (orderId: string) => {
  const o = getDb().orders.find((x) => x.id === orderId);
  if (!o) throw notFound(`Invoice ${orderId}`);
  return invoiceForCredit(getDb(), o);
};

/** Credit still on a customer's account, note by note (Customers & dues, the ledger, the ageing). */
export const creditsOnAccount = (db: Readonly<Database>, customerId: string) =>
  db.creditNotes.filter((n) => n.customerId === customerId && n.status === 'ISSUED' && n.onAccount > 0).sort((a, b) => (a.issuedAt ?? '').localeCompare(b.issuedAt ?? ''));
export const creditOnAccount = (db: Readonly<Database>, customerId: string) => round2(creditsOnAccount(db, customerId).reduce((s, n) => s + n.onAccount, 0));

export function toReturnView(db: Readonly<Database>, r: ReturnInspection) {
  const note = findNote(db, r.creditNoteId);
  return {
    ...r,
    customer: db.customers.find((c) => c.id === r.customerId)!,
    invoiceNo: note.invoiceNo,
    reasonLabel: CREDIT_NOTE_REASON_LABEL[note.reason],
    noteText: note.note,
    inspectedByName: firstName(db, r.inspectedBy),
    flagAckByName: firstName(db, r.flagAckBy),
    lines: r.lines.map((l) => {
      const item = db.items.find((i) => i.id === l.itemId)!;
      return {
        ...l,
        item: { id: item.id, sku: item.sku, name: item.name, primaryUom: item.primaryUom, uomPrecision: item.uomPrecision, wmLink: item.wmLink ?? null },
        batchNumber: l.batchId ? db.batches.find((b) => b.id === l.batchId)?.batchNumber ?? null : null,
        batches: db.batches.filter((b) => b.itemId === l.itemId).sort((a, b) => a.expiryDate.localeCompare(b.expiryDate)).map((b) => ({ id: b.id, godownId: b.godownId, batchNumber: b.batchNumber, expiryDate: b.expiryDate })),
      };
    }),
  };
}
export type ReturnView = ReturnType<typeof toReturnView>;

/** GET /api/returns — waiting first, then the latest signed off. */
export function listReturns() {
  const db = getDb();
  return [...db.returnInspections]
    .sort((a, b) => Number(b.status === 'AWAITING_INSPECTION') - Number(a.status === 'AWAITING_INSPECTION') || (b.inspectedAt ?? b.createdAt).localeCompare(a.inspectedAt ?? a.createdAt))
    .map((r) => toReturnView(db, r));
}
export const getReturn = (id: string) => toReturnView(getDb(), findInspection(getDb(), id));
