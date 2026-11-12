// F (point 13): Scan & identify — one engine for both desks.
//   Billing scans a customer's order (handwritten, a chat screenshot, a typed list) → a DRAFT sales order.
//   Purchase scans a supplier's bill → the supplier bill, against its PO and inspected receiving notes.
// Reading (photo / PDF → fields) is behind the DocumentReader interface (services/reader.ts) and is
// SIMULATED in this build. Everything after reading is real: the matching engine (services/matching.ts),
// the analysis below, and the conversions, which go through the existing order and supplier-bill
// services with all their rules (stock and credit at submit, price levels, the 3-way check, duplicate
// bill numbers, supervisor acceptance).
//
// Nothing is saved without someone confirming it. Registering a scan only records the document and what
// was read (status Read or Needs review); the order or bill exists once a person confirms the review.
// Unmatched lines can be asked for as new products, which exist only after purchase or the supervisor
// approves them (never the person who asked).
import type { Permission } from '../auth/permissions.generated';
import { DEMO_ACCESS } from '../data/demoAccess';
import { round2 } from '../lib/calc';
import type { Customer, Database, ExtractedLine, PriceLevel, ProductRequest, ScanConversionLine, ScanKind, ScanStatus, ScannedDocument, StockItem, Supplier } from '../types';
import { getDb, nowIso, transact, uid } from './db';
import { badRequest, conflict, forbidden, notFound } from './errors';
import { AUTO_ACCEPT, canonUnit, docKey, matchItem, matchParty, normaliseQty, words, type Candidate, type PartyMatch } from './matching';
import { mintNo } from './numbering';
import { audit, findCustomer, inr, saveDraftInTx } from './orders';
import { applicablePrice, levelPrice } from './pricing';
import { billExpectation, enterBillInTx, type ExpectedLine } from './payables';
import { findSupplier } from './purchase';
import { requirePermission } from './roles';
import { noteSchema, parse, productApprovalSchema, productRequestSchema, PRODUCT_UOMS, scanRegisterSchema, scanToBillSchema, scanToOrderSchema } from './schemas';
import { suggestShortCode } from './shortcodes';
import { godownStock } from './stock';

export const SCAN_STATUS_LABEL: Record<ScanStatus, string> = { READ: 'Read', NEEDS_REVIEW: 'Needs review', CONVERTED: 'Converted', DISCARDED: 'Discarded' };
export const SCAN_KIND_LABEL: Record<ScanKind, string> = { CUSTOMER_ORDER: 'Customer order', SUPPLIER_BILL: 'Supplier bill' };

/** What a desk's scans need: a scanned order becomes a sales order, a scanned bill a supplier bill. The screens read it too. */
export const SCAN_DESK: Record<ScanKind, readonly Permission[]> = { CUSTOMER_ORDER: DEMO_ACCESS.scanCustomerOrders, SUPPLIER_BILL: DEMO_ACCESS.scanSupplierBills };
const DESK_WHO: Record<ScanKind, string> = { CUSTOMER_ORDER: 'billing staff or the supervisor', SUPPLIER_BILL: 'purchase or the supervisor' };
const requireDesk = (db: Database, actorId: string, kind: ScanKind, what: string) => requirePermission(db, actorId, SCAN_DESK[kind], `Only ${DESK_WHO[kind]} can ${what} scanned ${kind === 'CUSTOMER_ORDER' ? 'customer orders' : 'supplier bills'}.`);

const firstName = (db: Readonly<Database>, id: string | null) => (id ? db.users.find((u) => u.id === id)?.fullName.split(' (')[0] ?? id : null);

export function findScan(db: Readonly<Database>, id: string) {
  const s = db.scannedDocuments.find((x) => x.id === id);
  if (!s) throw notFound(`Scanned document ${id}`);
  return s;
}

const assertOpen = (s: ScannedDocument) => {
  if (s.status === 'CONVERTED') throw conflict('ALREADY_CONVERTED', `${s.scanNo} is already converted.`);
  if (s.status === 'DISCARDED') throw conflict('DISCARDED', `${s.scanNo} was discarded.`);
};

// ---------------------------------------------------------------------------
// Analysis: the engine's reading of a scan against today's masters (plus a person's choices)
// ---------------------------------------------------------------------------

export type LineState = 'MATCHED' | 'NEEDS_CHOICE' | 'UNMATCHED' | 'PENDING_PRODUCT' | 'QTY_PROBLEM' | 'NOT_ON_PO';

export const LINE_STATE_LABEL: Record<LineState, string> = {
  MATCHED: 'Matched',
  NEEDS_CHOICE: 'Choose the product',
  UNMATCHED: 'Not on the item master',
  PENDING_PRODUCT: 'New product waiting for approval',
  QTY_PROBLEM: 'Check the quantity',
  NOT_ON_PO: 'Not on the PO / receiving note',
};

export interface ProductSuggestion {
  name: string;
  primaryUom: keyof typeof PRODUCT_UOMS;
  gstRate: number | null;
  hsnCode: string;
  shortCode: string | null;
  group: string;
  purchaseRate: number | null;
  sellingPrice: number | null;
  /** Where the GST / HSN came from, so the person knows what to check. */
  taxFrom: string;
}

export interface LineAnalysis {
  line: ExtractedLine;
  itemId: string | null;
  /** AUTO = the engine; PERSON = chosen on the review screen; NEW_PRODUCT = an approved request. */
  how: 'AUTO' | 'PERSON' | 'NEW_PRODUCT';
  confidence: number;
  reason: string;
  candidates: Candidate[];
  /** In the item's unit. */
  qty: number | null;
  qtyNote: string | null;
  qtyProblem: string | null;
  /** The rate the order / bill will carry (price level for orders, as billed for supplier bills). */
  rate: number | null;
  rateNote: string | null;
  gstRate: number | null;
  /** Supplier bills: the PO line it is billed against. */
  poLineId: string | null;
  poNo: string | null;
  expectedQty: number | null;
  expectedRate: number | null;
  godownId: string | null;
  request: Pick<ProductRequest, 'id' | 'requestNo' | 'status' | 'decisionNote'> | null;
  suggestion: ProductSuggestion | null;
  state: LineState;
}

export interface ScanOverrides {
  partyId?: string | null;
  /** lineNo → the product a person chose (null = no product). */
  picks?: Record<number, string | null>;
  priceLevel?: PriceLevel;
  grnIds?: string[];
}

export interface ScanAnalysis {
  party: PartyMatch & { chosen: boolean };
  priceLevel: PriceLevel | null;
  lines: LineAnalysis[];
  /** Supplier bills: the receiving notes the bill is checked against. */
  grn: { ids: string[]; nos: string[]; poNos: string[]; reason: string; available: { id: string; grnNo: string; poNo: string; supplierDocNo: string; inspectedAt: string | null }[] } | null;
  /** A supplier bill with the same number is already entered. */
  duplicateOf: string | null;
  needsReview: boolean;
  threshold: number;
}

/** GST and HSN for a new product, guessed from words in its name (the person checks before asking). */
const TAX_HINTS: [RegExp, string, number, string][] = [
  [/chicken|drumstick|wing|breast|thigh|leg/i, '0207', 5, 'Frozen chicken'],
  [/nugget|sausage|salami|kebab/i, '1602', 5, 'Frozen chicken'],
  [/fries|peas|corn|vegetable|veg\b|potato/i, '0710', 5, 'Frozen fries & veg'],
  [/butter|ghee/i, '0405', 12, 'Dairy'],
  [/cheese|paneer/i, '0406', 12, 'Dairy'],
  [/cream|milk/i, '0401', 5, 'Dairy'],
  [/oil/i, '1512', 5, 'Oils'],
  [/sauce|ketchup|mayo|dressing/i, '2103', 12, 'Sauces & mayo'],
  [/choc|chips|compound|cocoa/i, '1806', 18, 'Bakery & confectionery'],
];

const titleCase = (s: string) => s.trim().replace(/\s+/g, ' ').replace(/\b([a-z])([a-z]*)/g, (_, a: string, b: string) => a.toUpperCase() + b);

function suggestProduct(db: Readonly<Database>, kind: ScanKind, line: ExtractedLine, candidates: Candidate[]): ProductSuggestion {
  const name = titleCase(line.description.replace(/[—–-]+\s*$/, ''));
  const u = canonUnit(line.unit);
  const primaryUom: ProductSuggestion['primaryUom'] = u === 'KG' || u === 'G' ? 'Kg' : u === 'L' || u === 'ML' ? 'Ltr' : u === 'PACK' ? 'Pack' : 'Nos';
  const closest = candidates[0] ? db.items.find((i) => i.id === candidates[0].itemId) : undefined;
  const hint = TAX_HINTS.find(([re]) => re.test(line.description));
  const taken = new Set(db.productRequests.filter((r) => r.status === 'PENDING' && r.shortCode).map((r) => r.shortCode));
  let shortCode = suggestShortCode(db, { id: '(new)', name });
  if (shortCode && taken.has(shortCode)) shortCode = null;
  const fromDoc = line.gstRate != null && !!line.hsn;
  return {
    name,
    primaryUom,
    gstRate: line.gstRate ?? hint?.[2] ?? closest?.gstRate ?? null,
    hsnCode: line.hsn ?? hint?.[1] ?? closest?.hsnCode ?? '',
    shortCode,
    group: hint?.[3] ?? closest?.group ?? '',
    purchaseRate: kind === 'SUPPLIER_BILL' ? line.rate : null,
    sellingPrice: kind === 'CUSTOMER_ORDER' ? line.rate : null,
    taxFrom: fromDoc ? 'as printed on the document' : hint ? 'suggested from the product name — check before asking' : closest ? `copied from ${closest.name} — check before asking` : 'not known — enter them',
  };
}

/** A3: the price in force on the list (MRP = the item's MRP); with a customer, their own price comes first. */
export function priceAt(db: Readonly<Database>, itemId: string, level: PriceLevel, customerId?: string | null): number | null {
  const item = db.items.find((i) => i.id === itemId);
  if (!item) return null;
  return customerId ? applicablePrice(db, customerId, item, level).price : levelPrice(db, item, level);
}

/** The godown with the most free stock of the item (the draft's starting point; billing can change it). */
function bestGodown(db: Readonly<Database>, itemId: string) {
  const stock = godownStock(db as Database, itemId);
  return [...stock].sort((a, b) => b.available - a.available)[0]?.godownId ?? db.godowns[0]?.id ?? null;
}

const customerParties = (db: Readonly<Database>) => db.customers.map((c) => ({ id: c.id, name: c.name, phone: c.phone, gstin: c.gstin, place: c.area }));
const supplierParties = (db: Readonly<Database>) => db.suppliers.map((s) => ({ id: s.id, name: s.name, phone: s.phone, gstin: s.gstin, place: s.city }));

export function analyseScan(db: Readonly<Database>, scan: ScannedDocument, ov: ScanOverrides = {}): ScanAnalysis {
  const ex = scan.extraction;
  const isOrder = scan.kind === 'CUSTOMER_ORDER';
  const engineParty = matchParty(isOrder ? customerParties(db) : supplierParties(db), ex.party);
  const partyChosen = ov.partyId !== undefined;
  const partyId = partyChosen ? ov.partyId! : engineParty.partyId;
  const party = partyChosen
    ? { ...engineParty, partyId, confidence: partyId ? 1 : 0, reason: partyId ? 'Chosen on the review screen' : 'No customer chosen', needsChoice: !partyId, chosen: true }
    : { ...engineParty, chosen: false };
  const customer = isOrder && partyId ? db.customers.find((c) => c.id === partyId) : undefined;
  const supplier = !isOrder && partyId ? db.suppliers.find((s) => s.id === partyId) : undefined;
  const priceLevel = isOrder ? ov.priceLevel ?? customer?.defaultPriceLevel ?? 'Cash & Carry' : null;
  const requests = db.productRequests.filter((r) => r.source?.scanId === scan.id);

  // First pass: which product each line is.
  const firstPass = ex.lines.map((line) => {
    const request = requests.filter((r) => r.source!.lineNo === line.lineNo).sort((a, b) => b.requestedAt.localeCompare(a.requestedAt))[0] ?? null;
    const engine = matchItem(db.items, line);
    const pick = ov.picks && line.lineNo in ov.picks ? ov.picks[line.lineNo] : undefined;
    if (pick !== undefined) {
      if (pick && !db.items.some((i) => i.id === pick)) throw notFound(`Item ${pick}`);
      return { line, request, engine, itemId: pick, how: 'PERSON' as const, confidence: pick ? 1 : 0, reason: pick ? (pick === engine.itemId ? 'Confirmed on the review screen' : 'Chosen on the review screen') : 'No product chosen' };
    }
    if (request?.status === 'APPROVED' && request.itemId) {
      const item = db.items.find((i) => i.id === request.itemId);
      return { line, request, engine, itemId: request.itemId, how: 'NEW_PRODUCT' as const, confidence: 1, reason: `New product ${item?.sku ?? ''} from ${request.requestNo}, approved by ${firstName(db, request.decidedBy)}` };
    }
    return { line, request, engine, itemId: engine.itemId, how: 'AUTO' as const, confidence: engine.confidence, reason: engine.reason };
  });

  // Supplier bills: the inspected, unbilled receiving notes of this supplier the bill is checked against.
  let grn: ScanAnalysis['grn'] = null;
  let expected: (ExpectedLine & { used?: boolean })[] = [];
  let duplicateOf: string | null = null;
  if (supplier) {
    const open = db.goodsReceipts.filter((g) => g.supplierId === supplier.id && g.status === 'INSPECTED' && !g.billId);
    const poNo = (poId: string) => db.purchaseOrders.find((p) => p.id === poId)?.poNo ?? '';
    const available = open.map((g) => ({ id: g.id, grnNo: g.grnNo, poNo: poNo(g.poId), supplierDocNo: g.supplierDocNo, inspectedAt: g.inspectedAt }));
    const itemIds = new Set(firstPass.map((f) => f.itemId).filter(Boolean));
    let ids: string[];
    let reason: string;
    if (ov.grnIds) {
      ids = ov.grnIds.filter((id) => open.some((g) => g.id === id));
      reason = 'Chosen on the review screen';
    } else {
      const byDoc = open.filter((g) => ex.docNo && docKey(g.supplierDocNo) === docKey(ex.docNo));
      const byItems = open.filter((g) => g.lines.some((l) => itemIds.has(l.itemId) && (l.acceptedQty ?? 0) > 0));
      ids = (byDoc.length ? byDoc : byItems).map((g) => g.id);
      reason = byDoc.length
        ? `Delivery note / invoice ${ex.docNo} is on ${byDoc.map((g) => g.grnNo).join(', ')}`
        : byItems.length
          ? `Receiving notes with these items, not billed yet`
          : open.length
            ? 'No unbilled receiving note has these items'
            : `${supplier.name} has no inspected receiving note waiting for its bill`;
    }
    try {
      expected = ids.length ? billExpectation(db, supplier.id, ids) : [];
    } catch {
      expected = [];
    }
    const chosen = open.filter((g) => ids.includes(g.id));
    grn = { ids, nos: chosen.map((g) => g.grnNo), poNos: [...new Set(chosen.map((g) => poNo(g.poId)))], reason, available };
    const dup = ex.docNo ? db.purchaseBills.find((b) => b.supplierId === supplier.id && b.status !== 'CANCELLED' && docKey(b.supplierBillNo) === docKey(ex.docNo)) : undefined;
    duplicateOf = dup?.billRef ?? null;
  }

  const lines: LineAnalysis[] = firstPass.map(({ line, request, engine, itemId, how, confidence, reason }) => {
    const item = itemId ? db.items.find((i) => i.id === itemId) : undefined;
    const q = item ? normaliseQty(item, line.qty, line.unit) : { qty: line.qty, note: null, problem: null };
    let rate: number | null = null;
    let rateNote: string | null = null;
    let gstRate: number | null = item?.gstRate ?? line.gstRate;
    let poLineId: string | null = null;
    let poNo: string | null = null;
    let expectedQty: number | null = null;
    let expectedRate: number | null = null;
    if (isOrder && item && priceLevel) {
      const price = priceAt(db, item.id, priceLevel, customer?.id);
      rate = price ?? line.rate;
      if (price != null && line.rate != null && Math.abs(line.rate - price) > price * 0.005)
        rateNote = `Written ${inr(line.rate)}; ${priceLevel} price is ${inr(price)}. The order uses ${inr(price)} unless you change it.`;
      if (price == null) rateNote = `${item.name} has no ${priceLevel} price: enter the rate`;
    }
    if (!isOrder && item) {
      const exp = expected.filter((e) => e.itemId === item.id && !e.used).sort((a, b) => Math.abs(a.expectedQty - (q.qty ?? 0)) - Math.abs(b.expectedQty - (q.qty ?? 0)))[0];
      rate = line.rate ?? exp?.expectedRate ?? null;
      if (exp) {
        exp.used = true;
        poLineId = exp.poLineId;
        poNo = exp.poNo;
        expectedQty = exp.expectedQty;
        expectedRate = exp.expectedRate;
        gstRate = line.gstRate ?? exp.expectedGstRate;
        const notes: string[] = [];
        if (rate != null && Math.abs(rate - exp.expectedRate) > 0.005) notes.push(`Billed ${inr(rate)}; PO rate ${inr(exp.expectedRate)}`);
        if (q.qty != null && Math.abs(q.qty - exp.expectedQty) > 0.0005) notes.push(`billed ${q.qty}, accepted on the receiving note ${exp.expectedQty}`);
        if (line.gstRate != null && line.gstRate !== exp.expectedGstRate) notes.push(`GST ${line.gstRate}%, PO ${exp.expectedGstRate}%`);
        if (notes.length) rateNote = `${notes.join('; ')}: the 3-way check will flag it`;
      }
    }
    const state: LineState =
      request?.status === 'PENDING'
        ? 'PENDING_PRODUCT'
        : !itemId
          ? 'UNMATCHED'
          : how === 'AUTO' && engine.needsChoice
            ? 'NEEDS_CHOICE'
            : q.problem
              ? 'QTY_PROBLEM'
              : !isOrder && !poLineId
                ? 'NOT_ON_PO'
                : 'MATCHED';
    return {
      line,
      itemId: itemId ?? null,
      how,
      confidence,
      reason,
      candidates: engine.candidates,
      qty: q.qty,
      qtyNote: q.note,
      qtyProblem: q.problem,
      rate: rate != null ? round2(rate) : null,
      rateNote,
      gstRate,
      poLineId,
      poNo,
      expectedQty,
      expectedRate,
      godownId: isOrder && item ? bestGodown(db, item.id) : null,
      request: request && { id: request.id, requestNo: request.requestNo, status: request.status, decisionNote: request.decisionNote },
      suggestion: !itemId || state === 'UNMATCHED' ? suggestProduct(db, scan.kind, line, engine.candidates) : null,
      state,
    };
  });

  return {
    party,
    priceLevel,
    lines,
    grn,
    duplicateOf,
    needsReview: party.needsChoice || lines.some((l) => l.state !== 'MATCHED') || !!duplicateOf,
    threshold: AUTO_ACCEPT,
  };
}

/** Read / Needs review while open (from the live masters), else what happened to it. */
export const liveStatus = (db: Readonly<Database>, scan: ScannedDocument): ScanStatus =>
  scan.status === 'CONVERTED' || scan.status === 'DISCARDED' ? scan.status : analyseScan(db, scan).needsReview ? 'NEEDS_REVIEW' : 'READ';

// ---------------------------------------------------------------------------
// Register, convert, discard
// ---------------------------------------------------------------------------

/** POST /api/scans — records the document and what was read. Nothing else is created. */
export function registerScan(input: unknown, actorId: string) {
  const body = parse(scanRegisterSchema, input);
  return transact((db) => {
    const kind = body.extraction.kind;
    requireDesk(db, actorId, kind, 'scan');
    const scan: ScannedDocument = {
      id: uid('scn'),
      scanNo: mintNo(db, 'SCN'),
      kind,
      file: body.file,
      extraction: body.extraction,
      status: 'READ',
      createdOrderId: null,
      createdBillId: null,
      partyId: null,
      conversion: [],
      scannedBy: actorId,
      scannedAt: nowIso(),
      confirmedBy: null,
      confirmedAt: null,
      discardedBy: null,
      discardedAt: null,
      discardReason: null,
    };
    db.scannedDocuments.push(scan);
    const a = analyseScan(db, scan);
    scan.status = a.needsReview ? 'NEEDS_REVIEW' : 'READ';
    const matched = a.lines.filter((l) => l.state === 'MATCHED').length;
    const partyName = a.party.partyId ? (kind === 'CUSTOMER_ORDER' ? db.customers.find((c) => c.id === a.party.partyId)?.name : db.suppliers.find((s) => s.id === a.party.partyId)?.name) : null;
    audit(
      db,
      actorId,
      null,
      'SCAN_READ',
      `${scan.scanNo}: ${SCAN_KIND_LABEL[kind].toLowerCase()} read from ${body.file.name}${body.extraction.reader.simulated ? ' (simulated reading)' : ''}; ${body.extraction.lines.length} line(s), ${matched} matched, ${
        body.extraction.lines.length - matched
      } for a person to check; ${kind === 'CUSTOMER_ORDER' ? 'customer' : 'supplier'} ${partyName ? `${partyName} (${Math.round(a.party.confidence * 100)}%)` : 'not matched'}`,
      { scanId: scan.id },
    );
    return toScanRow(db, scan);
  });
}

/** Every line on the document is either converted or left off with a reason — exactly once. */
function accountFor(scan: ScannedDocument, used: number[], skipped: { lineNo: number }[]) {
  const all = scan.extraction.lines.map((l) => l.lineNo);
  const seen = [...used, ...skipped.map((s) => s.lineNo)];
  const unknown = seen.find((n) => !all.includes(n));
  if (unknown != null) throw badRequest('UNKNOWN_LINE', `Line ${unknown} is not on ${scan.scanNo}.`);
  const twice = seen.find((n, i) => seen.indexOf(n) !== i);
  if (twice != null) throw badRequest('LINE_TWICE', `Line ${twice} is used twice.`);
  const missing = all.filter((n) => !seen.includes(n));
  if (missing.length) throw badRequest('LINES_LEFT', `Line ${missing.join(', ')} still need${missing.length === 1 ? 's' : ''} a product, or leave ${missing.length === 1 ? 'it' : 'them'} off with a reason.`);
}

function conversionLines(a: ScanAnalysis, used: { lineNo: number; itemId: string; qty: number; rate: number }[], skipped: { lineNo: number; reason: string }[]): ScanConversionLine[] {
  return a.lines.map(({ line, itemId, qty, rate, confidence, how, state }) => {
    const u = used.find((x) => x.lineNo === line.lineNo);
    if (!u) return { lineNo: line.lineNo, itemId: null, qty: null, rate: null, how: 'SKIPPED', confidence: null, note: skipped.find((s) => s.lineNo === line.lineNo)?.reason ?? null };
    // As read: the engine's confident match kept unchanged (a low-confidence guess a person confirmed counts as their choice).
    const asRead = how !== 'PERSON' && state === 'MATCHED' && itemId === u.itemId && qty === u.qty && rate != null && Math.abs(rate - u.rate) < 0.005;
    return { lineNo: line.lineNo, itemId: u.itemId, qty: u.qty, rate: u.rate, how: asRead ? 'AUTO' : 'PERSON', confidence: itemId === u.itemId ? confidence : null, note: null };
  });
}

const tally = (c: ScanConversionLine[]) => {
  const auto = c.filter((x) => x.how === 'AUTO').length;
  const person = c.filter((x) => x.how === 'PERSON').length;
  const skipped = c.filter((x) => x.how === 'SKIPPED');
  return `${auto} as read, ${person} chosen or changed on review${skipped.length ? `, ${skipped.length} left off (${skipped.map((s) => `line ${s.lineNo}: ${s.note}`).join('; ')})` : ''}`;
};

/**
 * POST /api/scans/:id/order — billing confirms the review: a DRAFT sales order through order entry's own
 * rules. Billing then reviews it in order entry and submits it to the godown, where stock and credit apply.
 */
export function convertToOrder(scanId: string, input: unknown, actorId: string) {
  const body = parse(scanToOrderSchema, input);
  return transact((db) => {
    const scan = findScan(db, scanId);
    if (scan.kind !== 'CUSTOMER_ORDER') throw badRequest('WRONG_KIND', `${scan.scanNo} is a supplier bill.`);
    requireDesk(db, actorId, scan.kind, 'convert');
    assertOpen(scan);
    accountFor(scan, body.lines.map((l) => l.lineNo), body.skipped);
    const customer = findCustomer(db, body.customerId);
    const a = analyseScan(db, scan, { priceLevel: body.priceLevel });
    const order = saveDraftInTx(
      db,
      {
        customerId: customer.id,
        priceLevel: body.priceLevel,
        deliveryRequired: body.deliveryRequired,
        paymentMode: body.paymentMode,
        priority: body.priority,
        wantedBy: body.wantedBy,
        submitToInventory: false,
        items: body.lines.map(({ lineNo: _n, ...l }) => l),
      },
      actorId,
      `Draft saved from scanned document ${scan.scanNo}`,
      { scanId: scan.id },
    );
    const now = nowIso();
    scan.conversion = conversionLines(a, body.lines.map((l) => ({ lineNo: l.lineNo, itemId: l.itemId, qty: l.quantity, rate: l.unitPrice })), body.skipped);
    Object.assign(scan, { status: 'CONVERTED', createdOrderId: order.id, partyId: customer.id, confirmedBy: actorId, confirmedAt: now });
    audit(db, actorId, order.id, 'SCAN_CONVERTED', `${scan.scanNo} confirmed as draft ${order.orderNo} for ${customer.name}, ${inr(order.grandTotal)}: ${tally(scan.conversion)}`, { scanId: scan.id, customerId: customer.id });
    return { orderId: order.id, orderNo: order.orderNo, scan: toScanRow(db, scan) };
  });
}

/**
 * POST /api/scans/:id/bill — purchase confirms the review: the supplier bill through the existing bill
 * service (duplicate refusal, 3-way check, supervisor acceptance), with the scan line ↔ PO line mapping.
 */
export function convertToBill(scanId: string, input: unknown, actorId: string) {
  const body = parse(scanToBillSchema, input);
  return transact((db) => {
    const scan = findScan(db, scanId);
    if (scan.kind !== 'SUPPLIER_BILL') throw badRequest('WRONG_KIND', `${scan.scanNo} is a customer order.`);
    requireDesk(db, actorId, scan.kind, 'convert');
    assertOpen(scan);
    accountFor(scan, body.lineMap.map((l) => l.lineNo), body.skipped);
    const mapped = body.lineMap.map((m) => {
      const billed = body.bill.lines.find((l) => l.poLineId === m.poLineId);
      if (!billed) throw badRequest('NOT_BILLED', `Line ${m.lineNo} is matched to a PO line that is not on the bill.`);
      return { ...m, billed };
    });
    const twice = mapped.find((m, i) => mapped.findIndex((x) => x.poLineId === m.poLineId) !== i);
    if (twice) throw badRequest('PO_LINE_TWICE', `Two scanned lines are matched to the same PO line (line ${twice.lineNo}).`);
    const supplier: Supplier = findSupplier(db, body.bill.supplierId);
    const a = analyseScan(db, scan, { partyId: supplier.id, grnIds: body.bill.grnIds });
    const bill = enterBillInTx(db, body.bill, actorId, scan.scanNo);
    const itemOfPoLine = (poLineId: string) => bill.lines.find((l) => l.poLineId === poLineId)!.itemId;
    scan.conversion = conversionLines(
      a,
      mapped.map((m) => ({ lineNo: m.lineNo, itemId: itemOfPoLine(m.poLineId), qty: m.billed.qty, rate: m.billed.rate })),
      body.skipped,
    );
    Object.assign(scan, { status: 'CONVERTED', createdBillId: bill.id, partyId: supplier.id, confirmedBy: actorId, confirmedAt: nowIso() });
    audit(db, actorId, null, 'SCAN_CONVERTED', `${scan.scanNo} confirmed as supplier bill ${bill.billRef} (${supplier.name} ${bill.supplierBillNo}, ${inr(bill.total)}): ${tally(scan.conversion)}`, {
      scanId: scan.id,
      supplierId: supplier.id,
      billId: bill.id,
    });
    return { billId: bill.id, billRef: bill.billRef, status: bill.status, scan: toScanRow(db, scan) };
  });
}

/** POST /api/scans/:id/discard — with a reason; nothing was created from it. */
export function discardScan(scanId: string, input: unknown, actorId: string) {
  const { note } = parse(noteSchema, input);
  return transact((db) => {
    const scan = findScan(db, scanId);
    requireDesk(db, actorId, scan.kind, 'discard');
    assertOpen(scan);
    Object.assign(scan, { status: 'DISCARDED', discardedBy: actorId, discardedAt: nowIso(), discardReason: note.trim() });
    audit(db, actorId, null, 'SCAN_DISCARDED', `${scan.scanNo} (${SCAN_KIND_LABEL[scan.kind].toLowerCase()}, ${scan.file.name}) discarded: ${note.trim()}`, { scanId: scan.id });
    return toScanRow(db, scan);
  });
}

// ---------------------------------------------------------------------------
// New products from unmatched lines
// ---------------------------------------------------------------------------

const nameKey = (s: string) => words(s).join(' ') || s.trim().toLowerCase();

function assertNewProductFree(db: Readonly<Database>, name: string, shortCode: string | null, exceptRequestId?: string) {
  const key = nameKey(name);
  const item = db.items.find((i) => nameKey(i.name) === key);
  if (item) throw conflict('PRODUCT_EXISTS', `${item.name} (${item.sku}) is already on the item master: choose it instead.`);
  const pending = db.productRequests.find((r) => r.id !== exceptRequestId && r.status === 'PENDING' && nameKey(r.name) === key);
  if (pending) throw conflict('ALREADY_REQUESTED', `${pending.name} is already waiting for approval as ${pending.requestNo}.`);
  if (shortCode) {
    const clash = db.items.find((i) => i.shortCode === shortCode);
    if (clash) throw conflict('CODE_TAKEN', `${shortCode} is already the shorthand for ${clash.name}.`);
    const reqClash = db.productRequests.find((r) => r.id !== exceptRequestId && r.status === 'PENDING' && r.shortCode === shortCode);
    if (reqClash) throw conflict('CODE_TAKEN', `${shortCode} is already asked for ${reqClash.name} (${reqClash.requestNo}).`);
  }
}

/** POST /api/product-requests — an unmatched scanned line asked for as a new product (pending approval). */
export function requestProduct(input: unknown, actorId: string) {
  const body = parse(productRequestSchema, input);
  return transact((db) => {
    const scan = findScan(db, body.source.scanId);
    requireDesk(db, actorId, scan.kind, 'ask for new products from');
    assertOpen(scan);
    const line = scan.extraction.lines.find((l) => l.lineNo === body.source.lineNo);
    if (!line) throw badRequest('UNKNOWN_LINE', `Line ${body.source.lineNo} is not on ${scan.scanNo}.`);
    const open = db.productRequests.find((r) => r.source?.scanId === scan.id && r.source.lineNo === line.lineNo && r.status !== 'REJECTED');
    if (open) throw conflict('ALREADY_REQUESTED', `Line ${line.lineNo} is already ${open.status === 'PENDING' ? 'waiting for approval' : 'approved'} as ${open.requestNo}.`);
    assertNewProductFree(db, body.name, body.shortCode);
    const req: ProductRequest = {
      id: uid('npr'),
      requestNo: `NPR-${String(db.series.NPR++).padStart(4, '0')}`,
      status: 'PENDING',
      name: body.name,
      primaryUom: body.primaryUom,
      uomPrecision: PRODUCT_UOMS[body.primaryUom],
      gstRate: body.gstRate,
      hsnCode: body.hsnCode,
      shortCode: body.shortCode,
      group: body.group,
      purchaseRate: body.purchaseRate ?? null,
      sellingPrice: body.sellingPrice ?? null,
      mrp: body.mrp ?? null,
      source: { scanId: scan.id, lineNo: line.lineNo, raw: line.raw },
      requestedBy: actorId,
      requestedAt: nowIso(),
      decidedBy: null,
      decidedAt: null,
      decisionNote: null,
      itemId: null,
    };
    db.productRequests.push(req);
    audit(
      db,
      actorId,
      null,
      'PRODUCT_REQUESTED',
      `${req.requestNo}: new product “${req.name}” (${req.primaryUom}, GST ${req.gstRate}%, HSN ${req.hsnCode}${req.shortCode ? `, code ${req.shortCode}` : ''}) from ${scan.scanNo} line ${line.lineNo} “${line.raw}”; waiting for purchase or the supervisor`,
      { scanId: scan.id, productRequestId: req.id },
    );
    return req;
  });
}

const APPROVERS = DEMO_ACCESS.productDecide;

function nextSku(db: Readonly<Database>) {
  const max = db.items.reduce((m, i) => Math.max(m, Number(/^CTL(\d+)$/.exec(i.sku)?.[1] ?? 0)), 1000);
  return `CTL${max + 1}`;
}

/** POST /api/product-requests/:id/approve — purchase or the supervisor, never the person who asked. Creates the product. */
export function approveProduct(id: string, input: unknown, actorId: string) {
  const body = parse(productApprovalSchema, input);
  return transact((db) => {
    requirePermission(db, actorId, APPROVERS, 'Only purchase or the supervisor can approve new products.');
    const req = db.productRequests.find((r) => r.id === id);
    if (!req) throw notFound(`Product request ${id}`);
    if (req.status !== 'PENDING') throw conflict('INVALID_STATE', `${req.requestNo} is already ${req.status.toLowerCase()}.`);
    if (req.requestedBy === actorId) throw forbidden(`You asked for ${req.name}; someone else (purchase or the supervisor) must approve it.`);
    assertNewProductFree(db, req.name, req.shortCode, req.id);
    const sku = nextSku(db);
    const item: StockItem = {
      id: `item-${sku.toLowerCase()}`,
      sku,
      name: req.name,
      primaryUom: req.primaryUom,
      uomPrecision: req.uomPrecision,
      hsnCode: req.hsnCode,
      gstRate: req.gstRate,
      mrp: round2(body.mrp ?? body.sellingPrice),
      lastPurchaseRate: round2(body.purchaseRate),
      reorderLevel: 0,
      shortCode: req.shortCode,
      group: req.group,
    };
    db.items.push(item);
    // One selling price to start with, on every list (A3: Lulu too); purchase or the supervisor refine them in Price lists.
    for (const level of ['INSTITUTIONAL', 'Cash & Carry', 'Retail', 'Lulu'] as const) db.prices.push({ id: `${item.id}-${level}`, itemId: item.id, priceLevel: level, unitPrice: round2(body.sellingPrice), source: 'MANUAL' });
    Object.assign(req, { status: 'APPROVED', decidedBy: actorId, decidedAt: nowIso(), decisionNote: body.note?.trim() || null, itemId: item.id, purchaseRate: item.lastPurchaseRate, sellingPrice: round2(body.sellingPrice), mrp: item.mrp });
    audit(
      db,
      actorId,
      null,
      'PRODUCT_APPROVED',
      `${req.requestNo} approved: ${item.name} created as ${item.sku}${item.shortCode ? ` (${item.shortCode})` : ''}, ${item.primaryUom}, GST ${item.gstRate}%, HSN ${item.hsnCode}, cost ${inr(item.lastPurchaseRate)}, sells at ${inr(body.sellingPrice)}${req.decisionNote ? ` — ${req.decisionNote}` : ''}`,
      { productRequestId: req.id, ...(req.source && { scanId: req.source.scanId }) },
    );
    return { request: req, item };
  });
}

/** POST /api/product-requests/:id/reject — with a reason; the scanned line stays to be matched or left off. */
export function rejectProduct(id: string, input: unknown, actorId: string) {
  const { note } = parse(noteSchema, input);
  return transact((db) => {
    requirePermission(db, actorId, APPROVERS, 'Only purchase or the supervisor can reject new products.');
    const req = db.productRequests.find((r) => r.id === id);
    if (!req) throw notFound(`Product request ${id}`);
    if (req.status !== 'PENDING') throw conflict('INVALID_STATE', `${req.requestNo} is already ${req.status.toLowerCase()}.`);
    Object.assign(req, { status: 'REJECTED', decidedBy: actorId, decidedAt: nowIso(), decisionNote: note.trim() });
    audit(db, actorId, null, 'PRODUCT_REJECTED', `${req.requestNo} “${req.name}” rejected: ${note.trim()}`, { productRequestId: req.id, ...(req.source && { scanId: req.source.scanId }) });
    return req;
  });
}

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

function toScanRow(db: Readonly<Database>, s: ScannedDocument) {
  const status = liveStatus(db, s);
  const party: Customer | Supplier | undefined = s.partyId
    ? s.kind === 'CUSTOMER_ORDER'
      ? db.customers.find((c) => c.id === s.partyId)
      : db.suppliers.find((x) => x.id === s.partyId)
    : undefined;
  const order = s.createdOrderId ? db.orders.find((o) => o.id === s.createdOrderId) : undefined;
  const bill = s.createdBillId ? db.purchaseBills.find((b) => b.id === s.createdBillId) : undefined;
  return {
    id: s.id,
    scanNo: s.scanNo,
    kind: s.kind,
    fileName: s.file.name,
    sample: !!s.file.sampleId,
    simulated: s.extraction.reader.simulated,
    status,
    partyName: party?.name ?? s.extraction.party.name,
    docNo: s.extraction.docNo,
    lines: s.extraction.lines.length,
    created: order ? { kind: 'ORDER' as const, id: order.id, no: order.orderNo, status: order.status } : bill ? { kind: 'BILL' as const, id: bill.id, no: bill.billRef, status: bill.status } : null,
    scannedBy: firstName(db, s.scannedBy),
    scannedAt: s.scannedAt,
    confirmedBy: firstName(db, s.confirmedBy),
    confirmedAt: s.confirmedAt,
    discardedBy: firstName(db, s.discardedBy),
    discardReason: s.discardReason,
  };
}
export type ScanRow = ReturnType<typeof toScanRow>;

/** GET /api/scans?kind= — the desk's scanned documents, newest first. */
export const listScans = (kind: ScanKind) => {
  const db = getDb();
  return db.scannedDocuments
    .filter((s) => s.kind === kind)
    .map((s) => toScanRow(db, s))
    .reverse();
};

/** GET /api/scans/:id — the document, what was read, and the analysis (with a person's choices). */
export function getScan(id: string, overrides: ScanOverrides = {}) {
  const db = getDb();
  const scan = findScan(db, id);
  return { ...toScanRow(db, scan), file: scan.file, extraction: scan.extraction, conversion: scan.conversion, analysis: analyseScan(db, scan, overrides) };
}
export type ScanDetail = ReturnType<typeof getScan>;

/** GET /api/product-requests */
export function listProductRequests() {
  const db = getDb();
  return [...db.productRequests].reverse().map((r) => ({
    ...r,
    requestedByName: firstName(db, r.requestedBy),
    decidedByName: firstName(db, r.decidedBy),
    scanNo: r.source ? db.scannedDocuments.find((s) => s.id === r.source!.scanId)?.scanNo ?? null : null,
    scanKind: r.source ? db.scannedDocuments.find((s) => s.id === r.source!.scanId)?.kind ?? null : null,
    sku: r.itemId ? db.items.find((i) => i.id === r.itemId)?.sku ?? null : null,
  }));
}

/** Product groups on the item master (the new-product form offers them). */
export const productGroups = () => [...new Set(getDb().items.map((i) => i.group))].sort();
