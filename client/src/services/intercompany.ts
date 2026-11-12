// A1: sister-company goods. Each company has the other as a ledger (a customer and a supplier). A sale in the
// seller's book is an ordinary invoice (IRN + e-Way Bill as usual); once it commits, the buyer's Purchase desk
// gets an "Incoming from <sister>" entry pre-filled from that invoice. The buyer turns it into its own receiving
// note (godown inspection) and supplier bill (3-way check against the invoice). Nothing links the two books'
// stock or ledgers automatically, matching how Tally books it today (tally-mapping.md §2, last row).
import { lineAmounts, orderTotals, round2, round3 } from '../lib/calc';
import type { Database, GoodsReceipt, IncomingInvoice, PoLine, PurchaseOrder, StockItem } from '../types';
import { getDb, incomingFor, nowIso, onCommit, pushIncoming, transact, uid } from './db';
import { badRequest, conflict, notFound } from './errors';
import { mintNo, istDate } from './numbering';
import { audit, inr } from './orders';
import { enterBillInTx } from './payables';
import { DEMO_ACCESS, DEMO_BY_NAME } from '../data/demoAccess';
import { findGrn, requirePurchase } from './purchase';
import { heldByName } from './roles';
import { tallyNameAt, WM_PREFIX } from './worldMarket';

const companyName = (db: Readonly<Database>) => db.companies.find((c) => c.code === db.meta.company)?.name ?? db.meta.company;
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();

/** The invoice as the sister will see it, read from the committed order. Null when it is not a sister sale. */
export function incomingFromOrder(db: Readonly<Database>, orderId: string): IncomingInvoice | null {
  const o = db.orders.find((x) => x.id === orderId);
  const c = o && db.customers.find((x) => x.id === o.customerId);
  if (!o?.invoiceNo || !o.invoicedAt || !c?.sisterCompany || c.sisterCompany === db.meta.company) return null;
  const seller = db.companies.find((x) => x.code === db.meta.company) ?? db.companies[0];
  return {
    id: `inc-${db.meta.company}-${o.id}`,
    mode: db.meta.mode,
    fromCompany: db.meta.company,
    toCompany: c.sisterCompany,
    sellerName: seller.name,
    sellerGstin: seller.gstin,
    orderId: o.id,
    invoiceNo: o.invoiceNo,
    invoiceDate: istDate(new Date(o.invoicedAt)),
    invoicedAt: o.invoicedAt,
    isInterState: o.isInterState,
    lines: o.items.map((l, i) => {
      const it = db.items.find((x) => x.id === l.itemId)!;
      return {
        // A2: the Tally item the seller posts for that godown (WM-X when shipped from World Market).
        lineNo: i + 1, sku: it.sku, name: it.name, tallyName: tallyNameAt(it, db.godowns.find((g) => g.id === l.godownId)), hsnCode: it.hsnCode, uom: it.primaryUom, qty: l.requestedQty, rate: l.unitPrice, gstRate: l.gstRate,
        taxableAmount: l.taxableAmount, cgstAmount: l.cgstAmount, sgstAmount: l.sgstAmount, igstAmount: l.igstAmount, lineTotal: l.lineTotal,
      };
    }),
    subtotal: o.subtotal, cgstAmount: o.cgstAmount, sgstAmount: o.sgstAmount, igstAmount: o.igstAmount, extraCharges: o.extraCharges, discountAmount: o.discountAmount ?? 0, roundOff: o.roundOff, grandTotal: o.grandTotal,
    irn: o.einvoice?.irn ?? null,
    ewbNo: o.ewayBill?.ewbNo ?? null,
    vehicleNo: o.ewayBill?.vehicleNo ?? null,
    createdAt: nowIso(),
  };
}

/** Called where an invoice is minted: after the sale commits, a sister sale is sent to the sister's Purchase desk. */
export function queueSisterInvoice(orderId: string) {
  onCommit(() => {
    const inv = incomingFromOrder(getDb(), orderId);
    if (inv) pushIncoming(inv);
  });
}

/**
 * The buyer's product for a seller's line: same SKU, else the same (Tally) name. A2: a seller's WM- item (World
 * Market stock) matches the buyer's product of the plain name, or its own WM- item. Null = billing chooses.
 */
export function matchIncomingItem(items: readonly StockItem[], line: Pick<IncomingInvoice['lines'][number], 'sku' | 'name' | 'tallyName'>) {
  const tally = norm(line.tallyName ?? line.name);
  const plain = norm((line.tallyName ?? line.name).replace(WM_PREFIX, ''));
  return (
    items.find((i) => i.sku === line.sku) ??
    items.find((i) => norm(i.tallyName ?? i.name) === tally || norm(i.name) === norm(line.name)) ??
    items.find((i) => (i.wmTallyName && norm(i.wmTallyName) === tally) || norm(i.tallyName ?? i.name) === plain) ??
    null
  );
}

export type IncomingStage = 'NEW' | 'AWAITING_INSPECTION' | 'TO_BILL' | 'BILLED';

export const INCOMING_STAGE_LABEL: Record<IncomingStage, string> = {
  NEW: 'To receive',
  AWAITING_INSPECTION: 'Awaiting inspection',
  TO_BILL: 'Inspected · enter bill',
  BILLED: 'Billed',
};

/** GET /api/incoming — sister invoices addressed to this company, newest first, with where each stands here. */
export function listIncoming() {
  const db = getDb();
  return incomingFor(db.meta.company, db.meta.mode)
    .map((inv) => {
      const po = db.purchaseOrders.find((p) => p.incomingId === inv.id && p.status !== 'CANCELLED') ?? null;
      const grn = po ? (db.goodsReceipts.find((g) => g.poId === po.id) ?? null) : null;
      const stage: IncomingStage = !po || !grn ? 'NEW' : grn.billId ? 'BILLED' : grn.status === 'INSPECTED' ? 'TO_BILL' : 'AWAITING_INSPECTION';
      return {
        ...inv,
        stage,
        poNo: po?.poNo ?? null,
        grnId: grn?.id ?? null,
        grnNo: grn?.grnNo ?? null,
        billRef: grn?.billId ? (db.purchaseBills.find((b) => b.id === grn.billId)?.billRef ?? null) : null,
        matches: inv.lines.map((l) => matchIncomingItem(db.items, l)?.id ?? null),
      };
    })
    .sort((a, b) => b.invoicedAt.localeCompare(a.invoicedAt));
}

function findIncoming(db: Readonly<Database>, id: string) {
  const inv = incomingFor(db.meta.company, db.meta.mode).find((i) => i.id === id);
  if (!inv) throw notFound(`Incoming invoice ${id}`);
  return inv;
}

function sisterSupplier(db: Readonly<Database>, inv: IncomingInvoice) {
  const s = db.suppliers.find((x) => x.sisterCompany === inv.fromCompany);
  if (!s) throw conflict('NO_SISTER_LEDGER', `${inv.sellerName} is not on the supplier list: add it as the sister company first.`);
  return s;
}

export interface ReceiveIncomingInput {
  godownId: string;
  assignedTo: string;
  /** The buyer's product for each invoice line (by line number), where it was not matched by SKU or name. */
  items: { lineNo: number; itemId: string }[];
}

/**
 * POST /api/incoming/:id/receive — the buyer's purchase desk receives the sister's invoice: a purchase order
 * from the sister (already invoiced, so no approval) and the arrival of everything on it, for the godown to
 * inspect as any receiving note. Rates and GST are the invoice's.
 */
export function receiveIncoming(id: string, input: ReceiveIncomingInput, actorId: string) {
  return transact((db) => {
    requirePurchase(db, actorId, DEMO_ACCESS.incomingReceive, 'receive goods from the sister company');
    const inv = findIncoming(db, id);
    if (db.purchaseOrders.some((p) => p.incomingId === inv.id && p.status !== 'CANCELLED')) throw conflict('ALREADY_RECEIVED', `${inv.invoiceNo} is already received.`);
    const supplier = sisterSupplier(db, inv);
    const godown = db.godowns.find((g) => g.id === input.godownId && g.active !== false);
    if (!godown) throw badRequest('GODOWN', 'Choose the godown the goods arrive at.');
    const assignee = db.users.find((u) => u.id === input.assignedTo);
    if (!assignee || !heldByName(assignee, DEMO_BY_NAME.goodsInspector)) throw badRequest('ASSIGNEE', 'Assign the inspection to someone who holds the Godown role.');
    const chosen = new Map(input.items.map((x) => [x.lineNo, x.itemId]));
    const merged = new Map<string, { item: StockItem; qty: number; rate: number; gstRate: number }>();
    for (const l of inv.lines) {
      const item = db.items.find((i) => i.id === chosen.get(l.lineNo)) ?? matchIncomingItem(db.items, l);
      if (!item) throw badRequest('UNMATCHED_LINE', `Line ${l.lineNo} (${l.name}) is not on this company's item master: choose the product it is.`);
      const key = `${item.id}|${l.rate}|${l.gstRate}`;
      const prev = merged.get(key);
      merged.set(key, { item, qty: round3((prev?.qty ?? 0) + l.qty), rate: l.rate, gstRate: l.gstRate });
    }
    if (new Set([...merged.values()].map((m) => m.item.id)).size !== merged.size) throw badRequest('DUPLICATE_ITEM', 'Two invoice lines at different rates map to the same product: receive them as separate products.');
    const now = nowIso();
    const lines: PoLine[] = [...merged.values()].map((m) => ({ id: uid('pol'), itemId: m.item.id, qty: m.qty, rate: round2(m.rate), gstRate: m.gstRate, ...lineAmounts(m.qty, round2(m.rate), m.gstRate, inv.isInterState) }));
    const t = orderTotals(lines);
    const po: PurchaseOrder = {
      id: uid('po'), poNo: mintNo(db, 'PO'), supplierId: supplier.id, godownId: godown.id, expectedDate: inv.invoiceDate, notes: `From ${inv.sellerName} invoice ${inv.invoiceNo} (Incoming)`,
      isInterState: inv.isInterState, lines, subtotal: t.subtotal, cgstAmount: t.cgstAmount, sgstAmount: t.sgstAmount, igstAmount: t.igstAmount, roundOff: t.roundOff, grandTotal: t.grandTotal,
      status: 'SENT', approvalBy: null, approvalAt: null, approvalNote: null, rejectedBy: null, rejectedAt: null, rejectedNote: null, sentBy: actorId, sentAt: now,
      closedReason: null, closedBy: null, closedAt: null, createdBy: actorId, createdAt: now, updatedAt: now, incomingId: inv.id,
    };
    db.purchaseOrders.push(po);
    const grn: GoodsReceipt = {
      id: uid('grn'), grnNo: mintNo(db, 'GRN'), poId: po.id, supplierId: supplier.id, godownId: godown.id, supplierDocNo: inv.invoiceNo, supplierDocDate: inv.invoiceDate,
      vehicleNo: inv.vehicleNo, notes: `Incoming from ${inv.sellerName}`, assignedTo: assignee.id, status: 'AWAITING_INSPECTION',
      lines: lines.map((l) => ({ id: uid('grl'), poLineId: l.id, itemId: l.itemId, deliveredQty: l.qty, receivedQty: null, batchNumber: null, expiryDate: null, condition: null, acceptedQty: null, notAccepted: [], batchId: null })),
      createdBy: actorId, createdAt: now, inspectedBy: null, inspectedAt: null, billId: null,
    };
    db.goodsReceipts.push(grn);
    audit(
      db,
      actorId,
      null,
      'INCOMING_RECEIVED',
      `Incoming from ${inv.sellerName}: invoice ${inv.invoiceNo} of ${inv.invoiceDate}, ${inr(inv.grandTotal)} — ${po.poNo} and ${grn.grnNo} into ${godown.name}; assigned to ${assignee.fullName.split(' (')[0]} for inspection`,
      { supplierId: supplier.id, poId: po.id, grnId: grn.id },
    );
    return { poId: po.id, grnId: grn.id, grnNo: grn.grnNo };
  });
}

/**
 * POST /api/incoming/:id/bill — once the godown has inspected the goods, the sister's invoice becomes the
 * supplier bill: its number, date, lines, rates, GST and printed total, through the ordinary bill service
 * (duplicate check, 3-way check against the PO and what the godown accepted, supervisor acceptance).
 */
export function billIncoming(id: string, input: { note?: string }, actorId: string) {
  return transact((db) => {
    const inv = findIncoming(db, id);
    const po = db.purchaseOrders.find((p) => p.incomingId === inv.id && p.status !== 'CANCELLED');
    const grn = po && db.goodsReceipts.find((g) => g.poId === po.id);
    if (!po || !grn) throw conflict('NOT_RECEIVED', `Receive ${inv.invoiceNo} first.`);
    if (grn.billId) throw conflict('ALREADY_BILLED', `${inv.invoiceNo} is already billed.`);
    if (findGrn(db, grn.id).status !== 'INSPECTED') throw conflict('NOT_INSPECTED', `${grn.grnNo} is waiting for the godown's inspection.`);
    // The PO lines are the invoice's lines (merged by product, rate and GST), so they are what was billed.
    const bill = enterBillInTx(
      db,
      {
        supplierId: po.supplierId,
        supplierBillNo: inv.invoiceNo,
        billDate: inv.invoiceDate,
        grnIds: [grn.id],
        lines: po.lines.map((l) => ({ poLineId: l.id, qty: l.qty, rate: l.rate, gstRate: l.gstRate })),
        supplierTotal: inv.grandTotal,
        note: input.note,
      },
      actorId,
    );
    audit(db, actorId, null, 'INCOMING_BILLED', `Incoming from ${inv.sellerName}: invoice ${inv.invoiceNo} entered as ${bill.billRef} (${companyName(db)})`, { supplierId: po.supplierId, billId: bill.id });
    return bill;
  });
}

/** How many sister invoices wait on this desk (the Purchase menu badge). */
export const incomingWaiting = () => listIncoming().filter((i) => i.stage === 'NEW' || i.stage === 'TO_BILL').length;

