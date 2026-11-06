// A5: every document as the import XML Tally expects, per company. The shapes follow the client's own vouchers
// (research: voucher-anatomy.md, tally-mapping.md §3):
// - debit lines carry a negative AMOUNT, credit lines a positive one;
// - ISDEEMEDPOSITIVE belongs to the line's role in the voucher type, not to the amount's sign: on a sale every non-party line is
//   `No` (ROUNDED OFF stays `No` when negative); on a purchase and a credit note every non-party line is `Yes`;
// - the cash or bank line of a receipt, payment or contra has ISPARTYLEDGER `Yes`;
// - every inventory line has one batch allocation (Main Location, Primary Batch): batches, the good / damaged split and quarantine live in the app.
// Amounts are sent explicitly and checked against the app's own arithmetic first, so Tally never re-rounds what the customer saw.
//
// What gets no voucher (stock did not leave the books, or Tally cannot see it):
// - damage logged, and a release from quarantine: quarantined stock is still physical stock, in the app and in Tally;
// - a transfer between two godowns that post to the same Tally item (FS's single godown, or two Main Location godowns);
// - goods received (GRN) and a closing moving counted cash to office cash: Tally sees the supplier bill, and the receipts already hit CASH IN HAND - OFFICE;
// - opening balances, opening bills, a bill waiting for acceptance.
// Must stay free of the app's stateful services: db.ts reaches this through outbox.ts.
import { stateName } from '../../lib/gstStates';
import { lineAmounts, orderTotals, round2, round3 } from '../../lib/calc';
import type {
  ContraVoucher, CreditNote, Customer, Database, MdCashVoucher, PaymentComponent, PettyVoucher, PurchaseBill, Receipt, SalesOrder, StockDoc, StockItem, StockTransfer, Supplier, SupplierPayment, TallyAction, TallyErrorCode, TallyMapping, TallyProblemSubject, TenderMode,
} from '../../types';
import { istDate } from '../numbering';
import { bankLedger, customerLedger, headLedger, isWmGodown, stockItemAt, supplierLedger } from './mapping';
import { amt, esc, tag, tallyDate } from './xml';

type Db = Readonly<Database>;

/** Something a person must fix before this document can go to Tally. Never blocks saving the document. */
export class TallyProblem extends Error {
  constructor(public code: TallyErrorCode, message: string, public subject: TallyProblemSubject | null = null) {
    super(message);
  }
}

export interface BuiltVoucher {
  xml: string;
  voucherType: string | null;
  docNo: string;
  docDate: string;
  party: string | null;
  seriesKey: string | null;
  seriesNo: number | null;
  /** Masters this voucher posts to (`<kind>:<id>`). */
  masters: string[];
  /** Vouchers that must reach Tally first: a receipt waits for its invoice. */
  parents: string[];
}

const dateOf = (iso: string) => istDate(new Date(iso));
const yesNo = (b: boolean) => (b ? 'Yes' : 'No');
const near = (a: number, b: number) => Math.abs(a - b) < 0.005;

const OPENING_TAG = (action: TallyAction, type: string, view: string, ref: string, date: string, fields: string) =>
  `<VOUCHER REMOTEID="${esc(ref)}" VCHTYPE="${esc(type)}" ACTION="${action === 'ALTER' ? 'Alter' : action === 'CANCEL' ? 'Cancel' : 'Create'}" OBJVIEW="${view}">` +
  tag('DATE', tallyDate(date)) + tag('EFFECTIVEDATE', tallyDate(date)) + tag('VOUCHERTYPENAME', type) + fields + tag('PERSISTEDVIEW', view);

const INVOICE_VIEW = 'Invoice Voucher View';
const ACCOUNTING_VIEW = 'Accounting Voucher View';
const STOCK_VIEW = 'Consumption Voucher View';

const narration = (ref: string, text?: string | null) => tag('NARRATION', `${text ? `${text} · ` : ''}ERP ref ${ref}`);

interface Line { ledger: string; deemedPositive: boolean; party?: boolean; amount: number; inner?: string }
const ledgerLine = (list: 'LEDGERENTRIES.LIST' | 'ALLLEDGERENTRIES.LIST', l: Line) =>
  `<${list}>${tag('LEDGERNAME', l.ledger)}<ISDEEMEDPOSITIVE>${yesNo(l.deemedPositive)}</ISDEEMEDPOSITIVE><ISPARTYLEDGER>${yesNo(!!l.party)}</ISPARTYLEDGER><AMOUNT>${amt(l.amount)}</AMOUNT>${l.inner ?? ''}</${list}>`;

const bill = (name: string, type: 'New Ref' | 'Agst Ref', amount: number, creditDays?: number) =>
  `<BILLALLOCATIONS.LIST>${tag('NAME', name)}${creditDays ? tag('BILLCREDITPERIOD', `${creditDays} Days`) : ''}<BILLTYPE>${type}</BILLTYPE><AMOUNT>${amt(amount)}</AMOUNT></BILLALLOCATIONS.LIST>`;

interface InvLine { stockItem: string; godown: string; batch: string; actual: string | null; billed: string | null; rate: string; amount: number; deemedPositive: boolean; ledger?: string }
const inventoryLine = (list: string, l: InvLine) =>
  `<${list}>${tag('STOCKITEMNAME', l.stockItem)}<ISDEEMEDPOSITIVE>${yesNo(l.deemedPositive)}</ISDEEMEDPOSITIVE>${tag('RATE', l.rate)}<AMOUNT>${amt(l.amount)}</AMOUNT>${tag('ACTUALQTY', l.actual)}${tag('BILLEDQTY', l.billed)}` +
  `<BATCHALLOCATIONS.LIST>${tag('GODOWNNAME', l.godown)}${tag('BATCHNAME', l.batch)}<AMOUNT>${amt(l.amount)}</AMOUNT>${tag('ACTUALQTY', l.actual)}${tag('BILLEDQTY', l.billed)}</BATCHALLOCATIONS.LIST>` +
  (l.ledger ? `<ACCOUNTINGALLOCATIONS.LIST>${tag('LEDGERNAME', l.ledger)}<ISDEEMEDPOSITIVE>${yesNo(l.deemedPositive)}</ISDEEMEDPOSITIVE><ISPARTYLEDGER>No</ISPARTYLEDGER><AMOUNT>${amt(l.amount)}</AMOUNT></ACCOUNTINGALLOCATIONS.LIST>` : '') +
  `</${list}>`;

function need(name: string | null | undefined, what: string, subject: TallyProblemSubject | null = null): string {
  if (!name || !name.trim()) throw new TallyProblem('NO_TALLY_NAME', `${what} has no Tally name.`, subject);
  return name;
}

/** Quantity with the Tally unit's decimals: `12.500 Kg`, `3.00 Nos` (FS) or `3.000 Nos` (CTL). */
function qtyText(db: Db, q: number, unit: string) {
  const u = db.meta.units.find((x) => x.name === unit);
  if (!u) throw new TallyProblem('UNKNOWN_UNIT', `The unit "${unit}" is not a unit of this company's Tally.`);
  return `${q.toFixed(u.decimals)} ${unit}`;
}
const rateText = (r: number, unit: string) => `${r.toFixed(2)}/${unit}`;

const itemOf = (db: Db, id: string): StockItem => {
  const it = db.items.find((i) => i.id === id);
  if (!it) throw new TallyProblem('BUILD_FAILED', `Item ${id} is not in the book.`);
  return it;
};
const godownOf = (db: Db, id: string | null | undefined) => db.godowns.find((g) => g.id === id);
const customerOf = (db: Db, id: string): Customer => {
  const c = db.customers.find((x) => x.id === id);
  if (!c) throw new TallyProblem('BUILD_FAILED', `Customer ${id} is not in the book.`);
  return c;
};
const supplierOf = (db: Db, id: string): Supplier => {
  const s = db.suppliers.find((x) => x.id === id);
  if (!s) throw new TallyProblem('BUILD_FAILED', `Supplier ${id} is not in the book.`);
  return s;
};

/** `<kind>:<id>` of a stock master when this voucher needs one that may still be on its way to Tally. */
function stockMasters(db: Db, item: StockItem, godownId: string | null | undefined) {
  const out = [`STOCK_ITEM:${item.id}`];
  if (isWmGodown(godownOf(db, godownId)) && !item.wmTallyName) out.push(`WM_ITEM:${item.id}`);
  return out;
}

/** The number inside a series number: CW-05696/26-27 → 5696, CTL/CN-281/26-27 → 281. */
export function seriesNumber(no: string | null | undefined) {
  const m = /-H?(\d+)(?:\/|$)/.exec(no ?? '');
  return m ? Number(m[1]) : null;
}

// ---------------------------------------------------------------------------
// Sales (CW / FW, CR / FR, CLU / FLU)
// ---------------------------------------------------------------------------

export function salesVoucherType(db: Db, invoiceNo: string) {
  const v = db.tally.mapping.voucherTypes;
  const p = db.series.prefix;
  if (invoiceNo.startsWith(`${p.LULU}-`)) return v.salesLulu;
  if (invoiceNo.startsWith(`${p.RET}-`)) return v.salesRetail;
  if (invoiceNo.startsWith(`${p.INST}-`)) return v.salesInstitutional;
  throw new TallyProblem('BUILD_FAILED', `${invoiceNo} is not in a sales series of this company.`);
}

const levelLabel = (m: TallyMapping, level: SalesOrder['priceLevel'], channel: string | null | undefined) => {
  if (level === 'Lulu' || channel === 'LULU') return m.priceUdf.lulu;
  return level === 'MRP' || level === 'Retail' ? 'Cash & Carry' : level;
};
const udf = (m: TallyMapping, label: string) =>
  `<UDF:${m.priceUdf.tag}.LIST DESC="" ISLIST="YES" TYPE="String" INDEX="${m.priceUdf.index}"><UDF:${m.priceUdf.tag} DESC="">${esc(label)}</UDF:${m.priceUdf.tag}></UDF:${m.priceUdf.tag}.LIST>`;

export function salesVoucher(db: Db, o: SalesOrder, action: TallyAction = 'CREATE'): BuiltVoucher {
  if (!o.invoiceNo || !o.invoicedAt) throw new TallyProblem('BUILD_FAILED', `${o.orderNo} has no invoice yet.`);
  const c = customerOf(db, o.customerId);
  const m = db.tally.mapping;
  const party = need(customerLedger(c), `Customer ${c.name}`, { kind: 'CUSTOMER', id: c.id, name: c.name });
  const type = salesVoucherType(db, o.invoiceNo);
  const lines = o.items.map((i) => lineAmounts(i.requestedQty, i.unitPrice, i.gstRate, o.isInterState));
  const t = orderTotals(lines, o.extraCharges, o.discountAmount ?? 0);
  lines.forEach((l, k) => {
    const i = o.items[k];
    if (!near(l.taxableAmount, i.taxableAmount) || !near(l.cgstAmount, i.cgstAmount) || !near(l.sgstAmount, i.sgstAmount) || !near(l.igstAmount, i.igstAmount)) {
      throw new TallyProblem('AMOUNT_MISMATCH', `${o.invoiceNo}: line ${k + 1} does not match the app's arithmetic.`);
    }
  });
  for (const [k, stored] of [['subtotal', o.subtotal], ['cgstAmount', o.cgstAmount], ['sgstAmount', o.sgstAmount], ['igstAmount', o.igstAmount], ['roundOff', o.roundOff], ['grandTotal', o.grandTotal]] as const) {
    if (!near(t[k], stored)) throw new TallyProblem('AMOUNT_MISMATCH', `${o.invoiceNo}: ${k} ${stored} differs from the recomputed ${t[k]}.`);
  }
  const date = dateOf(o.invoicedAt);
  const creditDays = (o.creditAmount > 0 || o.deliveryRequired) && c.creditDays > 0 ? c.creditDays : undefined;
  const state = stateName(c.stateCode) ?? 'Kerala';
  const label = levelLabel(m, o.priceLevel, o.channel ?? c.channel);
  const header =
    tag('VOUCHERNUMBER', o.invoiceNo) + tag('REFERENCE', o.invoiceNo) + tag('REFERENCEDATE', tallyDate(date)) +
    tag('PARTYLEDGERNAME', party) + tag('PARTYNAME', party) + tag('BASICBUYERNAME', c.name) + tag('BASICBASEPARTYNAME', party) + tag('PARTYMAILINGNAME', c.name) + tag('PARTYGSTIN', c.gstin) +
    tag('GSTREGISTRATIONTYPE', c.gstin ? 'Regular' : 'Unregistered/Consumer') + tag('STATENAME', state) + tag('COUNTRYOFRESIDENCE', 'India') + tag('PLACEOFSUPPLY', state) + tag('PARTYPINCODE', c.pincode) +
    (creditDays ? tag('BASICDUEDATEOFPYMT', `${creditDays} Days`) : '') +
    (o.einvoice ? tag('IRN', o.einvoice.irn) + tag('IRNACKNO', o.einvoice.ackNo) + tag('IRNACKDATE', tallyDate(dateOf(o.einvoice.ackDate))) + tag('IRNQRCODE', o.einvoice.signedQr) : '') +
    tag('VCHENTRYMODE', 'Item Invoice') + '<ISINVOICE>Yes</ISINVOICE>' + narration(o.id) + udf(m, label);
  const ewb = o.ewayBill
    ? `<EWAYBILLDETAILS.LIST>${tag('BILLDATE', tallyDate(dateOf(o.ewayBill.generatedAt)))}${tag('BILLNUMBER', o.ewayBill.ewbNo)}${tag('SUBTYPE', 'Supply')}` +
      `<TRANSPORTDETAILS.LIST>${tag('TRANSPORTMODE', '1 - Road')}${tag('VEHICLENUMBER', o.ewayBill.vehicleNo)}${tag('VEHICLETYPE', 'R - Regular')}${tag('DISTANCE', o.ewayBill.distanceKm)}</TRANSPORTDETAILS.LIST></EWAYBILLDETAILS.LIST>`
    : '';
  const masters = [`LEDGER_CUSTOMER:${c.id}`];
  const items = o.items
    .map((i, k) => {
      const it = itemOf(db, i.itemId);
      masters.push(...stockMasters(db, it, i.godownId));
      const q = qtyText(db, i.requestedQty, it.primaryUom);
      return inventoryLine('ALLINVENTORYENTRIES.LIST', { stockItem: need(stockItemAt(db, it, godownOf(db, i.godownId)), `Item ${it.name}`, { kind: 'ITEM', id: it.id, name: it.name }), godown: m.godown, batch: m.batch, actual: q, billed: q, rate: rateText(i.unitPrice, it.primaryUom), amount: lines[k].taxableAmount, deemedPositive: false, ledger: m.ledgers.sales });
    })
    .join('');
  const partyLine = ledgerLine('LEDGERENTRIES.LIST', { ledger: party, deemedPositive: true, party: true, amount: -t.grandTotal, inner: bill(o.invoiceNo, 'New Ref', -t.grandTotal, creditDays) });
  const others = [
    t.cgstAmount ? ledgerLine('LEDGERENTRIES.LIST', { ledger: m.ledgers.cgst, deemedPositive: false, amount: t.cgstAmount }) : '',
    t.sgstAmount ? ledgerLine('LEDGERENTRIES.LIST', { ledger: m.ledgers.sgst, deemedPositive: false, amount: t.sgstAmount }) : '',
    t.igstAmount ? ledgerLine('LEDGERENTRIES.LIST', { ledger: m.ledgers.igst, deemedPositive: false, amount: t.igstAmount }) : '',
    t.extraCharges ? ledgerLine('LEDGERENTRIES.LIST', { ledger: need(db.settings.freightLedger, 'The freight ledger', { kind: 'LEDGER_SETTING', id: 'The freight ledger', name: 'The freight ledger' }), deemedPositive: false, amount: t.extraCharges }) : '',
    // A3: the discount is after tax, a separate negative line before the round-off (ISDEEMEDPOSITIVE stays No, as on every sale line).
    t.discountAmount ? ledgerLine('LEDGERENTRIES.LIST', { ledger: need(db.settings.discountLedger, 'The discount ledger', { kind: 'LEDGER_SETTING', id: 'The discount ledger', name: 'The discount ledger' }), deemedPositive: false, amount: -t.discountAmount }) : '',
    t.roundOff ? ledgerLine('LEDGERENTRIES.LIST', { ledger: m.ledgers.roundOff, deemedPositive: false, amount: t.roundOff }) : '',
  ].join('');
  return {
    xml: `${OPENING_TAG(action, type, INVOICE_VIEW, o.id, date, header)}${ewb}${items}${partyLine}${others}</VOUCHER>`,
    voucherType: type, docNo: o.invoiceNo, docDate: date, party, seriesKey: type, seriesNo: seriesNumber(o.invoiceNo), masters, parents: [],
  };
}

// ---------------------------------------------------------------------------
// Money: tender → ledger
// ---------------------------------------------------------------------------

const TRANSACTION: Record<Exclude<TenderMode, 'CASH'>, string> = { UPI: 'UPI', BANK: 'Inter Bank Transfer', CARD: 'Card', CHEQUE: 'Cheque/DD' };

function tenderLedger(db: Db, mode: TenderMode) {
  if (mode === 'CASH') return need(db.settings.officeCashLedger, 'The office cash ledger', { kind: 'LEDGER_SETTING', id: 'The office cash ledger', name: 'The office cash ledger' });
  const bank = db.bankAccounts.find((b) => b.id === db.tally.mapping.tenderBanks[mode]);
  const name = bankLedger(db, bank);
  if (!name) throw new TallyProblem('NO_TALLY_NAME', `No Tally bank ledger is set for ${mode} payments in this company.`, { kind: 'TENDER', id: mode, name: mode });
  return name;
}

// ---------------------------------------------------------------------------
// Receipts
// ---------------------------------------------------------------------------

export function receiptVoucher(db: Db, r: Receipt, action: TallyAction = 'CREATE'): BuiltVoucher {
  const c = customerOf(db, r.customerId);
  const m = db.tally.mapping;
  const party = need(customerLedger(c), `Customer ${c.name}`, { kind: 'CUSTOMER', id: c.id, name: c.name });
  const date = dateOf(r.createdAt);
  const order = r.orderId ? db.orders.find((o) => o.id === r.orderId) ?? null : null;
  const bills = r.allocations.length ? r.allocations.map((a) => ({ ref: a.ref, amount: a.amount })) : order?.invoiceNo ? [{ ref: order.invoiceNo, amount: r.total }] : [];
  if (!bills.length) throw new TallyProblem('BUILD_FAILED', `${r.receiptNo} settles no bill.`);
  const total = round2(r.components.reduce((s, x) => s + x.amount, 0));
  if (!near(total, r.total) || !near(total, round2(bills.reduce((s, b) => s + b.amount, 0)))) throw new TallyProblem('AMOUNT_MISMATCH', `${r.receiptNo}: tenders, total and bills disagree.`);
  const partyLine = ledgerLine('ALLLEDGERENTRIES.LIST', { ledger: party, deemedPositive: false, party: true, amount: total, inner: bills.map((b) => bill(b.ref, 'Agst Ref', b.amount)).join('') });
  const byLedger = new Map<string, PaymentComponent[]>();
  for (const x of r.components) {
    const l = tenderLedger(db, x.mode);
    byLedger.set(l, [...(byLedger.get(l) ?? []), x]);
  }
  const money = [...byLedger.entries()]
    .map(([ledger, xs]) => {
      const banks = xs
        .filter((x) => x.mode !== 'CASH')
        .map((x) =>
          `<BANKALLOCATIONS.LIST>${tag('DATE', tallyDate(date))}${tag('INSTRUMENTDATE', tallyDate(x.cheque?.chequeDate ?? date))}${tag('TRANSACTIONTYPE', TRANSACTION[x.mode as Exclude<TenderMode, 'CASH'>])}${tag('PAYMENTFAVOURING', party)}` +
          `${tag('INSTRUMENTNUMBER', x.reference)}${tag('BANKNAME', x.cheque?.bankName)}${tag('PAYMENTMODE', 'Transacted')}${tag('BANKPARTYNAME', party)}<AMOUNT>${amt(-x.amount)}</AMOUNT></BANKALLOCATIONS.LIST>`)
        .join('');
      return ledgerLine('ALLLEDGERENTRIES.LIST', { ledger, deemedPositive: true, party: true, amount: -round2(xs.reduce((s, x) => s + x.amount, 0)), inner: banks });
    })
    .join('');
  // Receipts carry no REFERENCE and no number from the app: Tally numbers them, and the app's number goes in the narration.
  const header = tag('PARTYLEDGERNAME', party) + narration(r.id, r.receiptNo);
  const parents = new Set<string>();
  if (order) parents.add(`SALES:${order.id}`);
  for (const a of r.allocations) {
    const orderId = db.bills.find((b) => b.id === a.billId)?.orderId;
    if (orderId) parents.add(`SALES:${orderId}`);
  }
  return { xml: `${OPENING_TAG(action, m.voucherTypes.receipt, ACCOUNTING_VIEW, r.id, date, header)}${partyLine}${money}</VOUCHER>`, voucherType: m.voucherTypes.receipt, docNo: r.receiptNo, docDate: date, party, seriesKey: null, seriesNo: null, masters: [`LEDGER_CUSTOMER:${c.id}`], parents: [...parents] };
}

// ---------------------------------------------------------------------------
// Supplier bills and payments
// ---------------------------------------------------------------------------

/** The bill's goods post to the godown its first receiving note was received into (the WM- item at World Market). */
export function billGodownId(db: Db, b: PurchaseBill) {
  return db.goodsReceipts.find((g) => b.grnIds.includes(g.id))?.godownId ?? db.godowns.find((g) => g.tallyPosting !== 'WM_ITEMS')?.id ?? db.godowns[0]?.id ?? null;
}

/**
 * Where a bill line's goods went, from its receiving notes. A bill can cover notes at both godowns, and the client's real bills
 * do mix main and WM- items. Billed less than accepted fills the earlier notes first; billed more puts the extra on the last.
 */
function billLineSplit(db: Db, b: PurchaseBill, l: PurchaseBill['lines'][number]) {
  const accepted = new Map<string, number>();
  for (const g of db.goodsReceipts) {
    if (!b.grnIds.includes(g.id)) continue;
    for (const r of g.lines) {
      if (r.poLineId === l.poLineId && (r.acceptedQty ?? 0) > 0) accepted.set(g.godownId, round3((accepted.get(g.godownId) ?? 0) + (r.acceptedQty ?? 0)));
    }
  }
  if (!accepted.size || l.qty <= 0) return [{ godownId: billGodownId(db, b), qty: l.qty }];
  const rows = [...accepted.entries()];
  let left = l.qty;
  return rows
    .map(([godownId, qty], i) => {
      const take = i === rows.length - 1 ? left : Math.min(left, qty);
      left = round3(left - take);
      return { godownId: godownId as string | null, qty: take };
    })
    .filter((r) => r.qty > 0);
}

export function purchaseVoucher(db: Db, b: PurchaseBill, action: TallyAction = 'CREATE'): BuiltVoucher {
  const s = supplierOf(db, b.supplierId);
  const m = db.tally.mapping;
  const party = need(supplierLedger(s), `Supplier ${s.name}`, { kind: 'SUPPLIER', id: s.id, name: s.name });
  const lines = b.lines.map((l) => lineAmounts(l.qty, l.rate, l.gstRate, b.isInterState));
  const t = orderTotals(lines);
  for (const [k, stored] of [['subtotal', b.subtotal], ['cgstAmount', b.cgstAmount], ['sgstAmount', b.sgstAmount], ['igstAmount', b.igstAmount]] as const) {
    if (!near(t[k], stored)) throw new TallyProblem('AMOUNT_MISMATCH', `${b.billRef}: ${k} ${stored} differs from the recomputed ${t[k]}.`);
  }
  // The supplier's total wins (payables.ts): round-off = total − (taxable + tax), whatever its size.
  const roundOff = round2(b.total - (t.subtotal + t.cgstAmount + t.sgstAmount + t.igstAmount));
  if (!near(roundOff, b.roundOff)) throw new TallyProblem('AMOUNT_MISMATCH', `${b.billRef}: round-off ${b.roundOff} differs from ${roundOff}.`);
  const state = stateName(s.stateCode) ?? 'Kerala';
  const header =
    tag('REFERENCE', b.supplierBillNo) + tag('REFERENCEDATE', tallyDate(b.billDate)) + tag('PARTYLEDGERNAME', party) + tag('PARTYNAME', party) + tag('PARTYGSTIN', s.gstin) +
    tag('GSTREGISTRATIONTYPE', s.gstin ? 'Regular' : 'Unregistered/Consumer') + tag('STATENAME', state) + tag('COUNTRYOFRESIDENCE', 'India') + tag('PLACEOFSUPPLY', stateName(db.settings.companyStateCode) ?? 'Kerala') +
    tag('VCHENTRYMODE', 'Item Invoice') + '<ISINVOICE>Yes</ISINVOICE>' + narration(b.id, b.billRef);
  const masters = [`LEDGER_SUPPLIER:${s.id}`];
  const ledger = b.isInterState ? m.ledgers.purchaseInterstate : m.ledgers.purchaseLocal;
  const items = b.lines
    .flatMap((l, k) => {
      const it = itemOf(db, l.itemId);
      const parts = billLineSplit(db, b, l);
      const taxable = lines[k].taxableAmount;
      let used = 0;
      return parts.map((part, i) => {
        // The last part takes what is left, so the rows always add up to the line to the paisa.
        const amount = i === parts.length - 1 ? round2(taxable - used) : round2((taxable * part.qty) / l.qty);
        used = round2(used + amount);
        masters.push(...stockMasters(db, it, part.godownId));
        const q = qtyText(db, part.qty, it.primaryUom);
        return inventoryLine('ALLINVENTORYENTRIES.LIST', { stockItem: need(stockItemAt(db, it, godownOf(db, part.godownId)), `Item ${it.name}`, { kind: 'ITEM', id: it.id, name: it.name }), godown: m.godown, batch: m.batch, actual: q, billed: q, rate: rateText(l.rate, it.primaryUom), amount: -amount, deemedPositive: true, ledger });
      });
    })
    .join('');
  const partyLine = ledgerLine('LEDGERENTRIES.LIST', { ledger: party, deemedPositive: false, party: true, amount: b.total, inner: bill(b.supplierBillNo, 'New Ref', b.total, s.paymentTermsDays || undefined) });
  const others = [
    t.cgstAmount ? ledgerLine('LEDGERENTRIES.LIST', { ledger: m.ledgers.cgst, deemedPositive: true, amount: -t.cgstAmount }) : '',
    t.sgstAmount ? ledgerLine('LEDGERENTRIES.LIST', { ledger: m.ledgers.sgst, deemedPositive: true, amount: -t.sgstAmount }) : '',
    t.igstAmount ? ledgerLine('LEDGERENTRIES.LIST', { ledger: m.ledgers.igst, deemedPositive: true, amount: -t.igstAmount }) : '',
    roundOff ? ledgerLine('LEDGERENTRIES.LIST', { ledger: m.ledgers.roundOff, deemedPositive: true, amount: -roundOff }) : '',
  ].join('');
  return { xml: `${OPENING_TAG(action, m.voucherTypes.purchase, INVOICE_VIEW, b.id, b.billDate, header)}${items}${partyLine}${others}</VOUCHER>`, voucherType: m.voucherTypes.purchase, docNo: b.billRef, docDate: b.billDate, party, seriesKey: null, seriesNo: null, masters, parents: [] };
}

export function supplierPaymentVoucher(db: Db, p: SupplierPayment, action: TallyAction = 'CREATE'): BuiltVoucher {
  const s = supplierOf(db, p.supplierId);
  const m = db.tally.mapping;
  const party = need(supplierLedger(s), `Supplier ${s.name}`, { kind: 'SUPPLIER', id: s.id, name: s.name });
  const date = dateOf(p.createdAt);
  if (!near(p.amount, round2(p.allocations.reduce((x, a) => x + a.amount, 0)))) throw new TallyProblem('AMOUNT_MISMATCH', `${p.voucherNo}: allocations do not add up to the amount.`);
  // Tally knows a bill by the supplier's own bill number, not the app's PB- reference (gap G6).
  const billName = (billId: string, ref: string) => db.purchaseBills.find((b) => b.id === billId)?.supplierBillNo ?? ref;
  const partyLine = ledgerLine('ALLLEDGERENTRIES.LIST', { ledger: party, deemedPositive: true, party: true, amount: -p.amount, inner: p.allocations.map((a) => bill(billName(a.billId, a.ref), 'Agst Ref', -a.amount)).join('') });
  const ledger = tenderLedger(db, p.mode);
  const bank =
    p.mode === 'CASH'
      ? ''
      : `<BANKALLOCATIONS.LIST>${tag('DATE', tallyDate(date))}${tag('INSTRUMENTDATE', tallyDate(p.chequeDate ?? date))}${tag('TRANSACTIONTYPE', p.mode === 'CHEQUE' ? 'Cheque' : 'Inter Bank Transfer')}${tag('PAYMENTFAVOURING', party)}` +
        `${tag('INSTRUMENTNUMBER', p.reference)}${tag('PAYMENTMODE', 'Transacted')}${tag('BANKPARTYNAME', party)}<AMOUNT>${amt(p.amount)}</AMOUNT></BANKALLOCATIONS.LIST>`;
  const money = ledgerLine('ALLLEDGERENTRIES.LIST', { ledger, deemedPositive: false, party: true, amount: p.amount, inner: bank });
  const header = tag('PARTYLEDGERNAME', party) + narration(p.id, p.voucherNo);
  const parents = p.allocations.filter((a) => db.purchaseBills.find((b) => b.id === a.billId)?.status !== 'OPENING').map((a) => `PURCHASE:${a.billId}`);
  return { xml: `${OPENING_TAG(action, m.voucherTypes.payment, ACCOUNTING_VIEW, p.id, date, header)}${partyLine}${money}</VOUCHER>`, voucherType: m.voucherTypes.payment, docNo: p.voucherNo, docDate: date, party, seriesKey: null, seriesNo: null, masters: [`LEDGER_SUPPLIER:${s.id}`], parents };
}

// ---------------------------------------------------------------------------
// Credit notes (Tally: Credit Note, Item Invoice view, in series CTL/CN-n or FS/CN-n)
// ---------------------------------------------------------------------------

/**
 * Item lines to GST SALES as on an invoice, mirrored: party credited, items and tax debited.
 * Bills: Agst Ref per invoice settled, New Ref (named after the note) for anything left on account.
 *
 * Returned goods: the customer's credit does not wait for the godown, but stock moves only at the inspection sign-off. So
 * the note goes when issued with its BILLEDQTY and an ACTUALQTY of zero (Tally moves stock on the actual quantity), and the
 * sign-off sends an alteration with what really came back, to the stock item it went back to (the WM- item at World Market).
 * Good and damaged both count: Tally has no quarantine, and the split lives in the app. Goods not received never enter stock.
 */
export function creditNoteVoucher(db: Db, n: CreditNote, action: TallyAction = 'CREATE'): BuiltVoucher {
  if (!n.cnNo || !n.issuedAt) throw new TallyProblem('BUILD_FAILED', 'The credit note has no number yet.');
  const c = customerOf(db, n.customerId);
  const m = db.tally.mapping;
  const party = need(customerLedger(c), `Customer ${c.name}`, { kind: 'CUSTOMER', id: c.id, name: c.name });
  const date = dateOf(n.issuedAt);
  const type = m.voucherTypes.creditNote;
  const order = n.orderId ? db.orders.find((o) => o.id === n.orderId) ?? null : null;
  const lines = n.lines.map((l) => (l.qty != null ? lineAmounts(l.qty, l.rate ?? 0, l.gstRate, n.isInterState) : { taxableAmount: l.taxableAmount, cgstAmount: l.cgstAmount, sgstAmount: l.sgstAmount, igstAmount: l.igstAmount, lineTotal: l.lineTotal }));
  const t = orderTotals(lines, 0, n.discountAmount ?? 0);
  if (!near(t.grandTotal, n.total) || !near(t.roundOff, n.roundOff)) throw new TallyProblem('AMOUNT_MISMATCH', `${n.cnNo}: the total does not match the app's arithmetic.`);
  const state = stateName(c.stateCode) ?? 'Kerala';
  const inspection = n.inspectionId ? db.returnInspections.find((r) => r.id === n.inspectionId) ?? null : null;
  const label = levelLabel(m, order?.priceLevel ?? c.defaultPriceLevel, order?.channel ?? c.channel);
  const header =
    tag('VOUCHERNUMBER', n.cnNo) + tag('REFERENCE', n.invoiceNo ?? n.cnNo) + tag('REFERENCEDATE', tallyDate(order?.invoicedAt ? dateOf(order.invoicedAt) : date)) +
    tag('PARTYLEDGERNAME', party) + tag('PARTYNAME', party) + tag('BASICBUYERNAME', c.name) + tag('BASICBASEPARTYNAME', party) + tag('PARTYMAILINGNAME', c.name) + tag('PARTYGSTIN', c.gstin) +
    tag('GSTREGISTRATIONTYPE', c.gstin ? 'Regular' : 'Unregistered/Consumer') + tag('STATENAME', state) + tag('COUNTRYOFRESIDENCE', 'India') + tag('PLACEOFSUPPLY', state) + tag('PARTYPINCODE', c.pincode) +
    (n.einvoice ? tag('IRN', n.einvoice.irn) + tag('IRNACKNO', n.einvoice.ackNo) + tag('IRNACKDATE', tallyDate(dateOf(n.einvoice.ackDate))) + tag('IRNQRCODE', n.einvoice.signedQr) : '') +
    tag('VCHENTRYMODE', 'Item Invoice') + '<ISINVOICE>Yes</ISINVOICE>' + narration(n.id, n.reason) + udf(m, label);
  const masters = [`LEDGER_CUSTOMER:${c.id}`];
  const items = n.lines
    .map((l, k) => {
      const it = itemOf(db, l.itemId);
      const insp = inspection?.lines.find((x) => x.creditNoteLineId === l.id) ?? null;
      const godownId = insp?.godownId ?? l.godownId;
      masters.push(...stockMasters(db, it, godownId));
      const fallback = it.wmLink === 'WM_ONLY' ? db.godowns.find(isWmGodown) : godownOf(db, godownId);
      const stockItem = need(insp?.tallyStockItem ?? stockItemAt(db, it, fallback), `Item ${it.name}`, { kind: 'ITEM', id: it.id, name: it.name });
      const amount = -lines[k].taxableAmount;
      if (l.qty == null) return inventoryLine('ALLINVENTORYENTRIES.LIST', { stockItem, godown: m.godown, batch: m.batch, actual: null, billed: null, rate: '', amount, deemedPositive: true, ledger: m.ledgers.sales });
      const received = inspection?.status === 'INSPECTED' && insp ? round2((insp.goodQty ?? 0) + (insp.damagedQty ?? 0)) : 0;
      return inventoryLine('ALLINVENTORYENTRIES.LIST', { stockItem, godown: m.godown, batch: m.batch, actual: qtyText(db, received, it.primaryUom), billed: qtyText(db, l.qty, it.primaryUom), rate: rateText(l.rate ?? 0, it.primaryUom), amount, deemedPositive: true, ledger: m.ledgers.sales });
    })
    .join('');
  const bills = [...n.allocations.map((a) => bill(a.ref, 'Agst Ref', a.amount))];
  const left = n.refundCash ? n.total : n.onAccount;
  if (left > 0) bills.push(bill(n.cnNo, 'New Ref', left));
  const partyLine = ledgerLine('LEDGERENTRIES.LIST', { ledger: party, deemedPositive: false, party: true, amount: n.total, inner: bills.join('') });
  const others = [
    t.cgstAmount ? ledgerLine('LEDGERENTRIES.LIST', { ledger: m.ledgers.cgst, deemedPositive: true, amount: -t.cgstAmount }) : '',
    t.sgstAmount ? ledgerLine('LEDGERENTRIES.LIST', { ledger: m.ledgers.sgst, deemedPositive: true, amount: -t.sgstAmount }) : '',
    t.igstAmount ? ledgerLine('LEDGERENTRIES.LIST', { ledger: m.ledgers.igst, deemedPositive: true, amount: -t.igstAmount }) : '',
    t.discountAmount ? ledgerLine('LEDGERENTRIES.LIST', { ledger: need(db.settings.discountLedger, 'The discount ledger', { kind: 'LEDGER_SETTING', id: 'The discount ledger', name: 'The discount ledger' }), deemedPositive: true, amount: t.discountAmount }) : '',
    t.roundOff ? ledgerLine('LEDGERENTRIES.LIST', { ledger: m.ledgers.roundOff, deemedPositive: true, amount: -t.roundOff }) : '',
  ].join('');
  const parents = new Set<string>();
  if (order) parents.add(`SALES:${order.id}`);
  for (const a of n.allocations) {
    const orderId = db.bills.find((b) => b.id === a.billId)?.orderId;
    if (orderId) parents.add(`SALES:${orderId}`);
  }
  return { xml: `${OPENING_TAG(action, type, INVOICE_VIEW, n.id, date, header)}${items}${partyLine}${others}</VOUCHER>`, voucherType: type, docNo: n.cnNo, docDate: date, party, seriesKey: type, seriesNo: seriesNumber(n.cnNo), masters, parents: [...parents] };
}

/** Cash paid back on a credit note: Payment, Dr the customer Agst Ref the note, Cr office cash. Its reference is the note's id + `-R`. */
export function refundVoucher(db: Db, n: CreditNote, action: TallyAction = 'CREATE'): BuiltVoucher {
  const c = customerOf(db, n.customerId);
  const m = db.tally.mapping;
  const party = need(customerLedger(c), `Customer ${c.name}`, { kind: 'CUSTOMER', id: c.id, name: c.name });
  const date = dateOf(n.issuedAt ?? n.createdAt);
  const cash = need(db.settings.officeCashLedger, 'The office cash ledger', { kind: 'LEDGER_SETTING', id: 'The office cash ledger', name: 'The office cash ledger' });
  const ref = `${n.id}-R`;
  const body =
    ledgerLine('ALLLEDGERENTRIES.LIST', { ledger: party, deemedPositive: true, party: true, amount: -n.cashRefunded, inner: bill(n.cnNo!, 'Agst Ref', -n.cashRefunded) }) +
    ledgerLine('ALLLEDGERENTRIES.LIST', { ledger: cash, deemedPositive: false, party: true, amount: n.cashRefunded });
  return { xml: `${OPENING_TAG(action, m.voucherTypes.payment, ACCOUNTING_VIEW, ref, date, tag('PARTYLEDGERNAME', party) + narration(ref, `Refund on ${n.cnNo}`))}${body}</VOUCHER>`, voucherType: m.voucherTypes.payment, docNo: `${n.cnNo} refund`, docDate: date, party, seriesKey: null, seriesNo: null, masters: [`LEDGER_CUSTOMER:${c.id}`], parents: [`CREDIT_NOTE:${n.id}`] };
}

// ---------------------------------------------------------------------------
// Office cash: cash to the MD, petty cash, Contra
// ---------------------------------------------------------------------------

/** A4 made this a voucher of its own, no longer tied to a closing: Payment, Dr CASH TAKEN BY MD, Cr CASH IN HAND - OFFICE. */
export function cashToMdVoucher(db: Db, v: MdCashVoucher, action: TallyAction = 'CREATE'): BuiltVoucher {
  const m = db.tally.mapping;
  const date = dateOf(v.createdAt);
  const cr = need(v.creditLedger, 'The office cash ledger', { kind: 'LEDGER_SETTING', id: 'The office cash ledger', name: 'The office cash ledger' });
  const dr = need(v.debitLedger, 'The cash-to-MD ledger', { kind: 'LEDGER_SETTING', id: 'The cash-to-MD ledger', name: 'The cash-to-MD ledger' });
  const body = ledgerLine('ALLLEDGERENTRIES.LIST', { ledger: dr, deemedPositive: true, amount: -v.amount }) + ledgerLine('ALLLEDGERENTRIES.LIST', { ledger: cr, deemedPositive: false, party: true, amount: v.amount });
  return { xml: `${OPENING_TAG(action, m.voucherTypes.payment, ACCOUNTING_VIEW, v.id, date, tag('PARTYLEDGERNAME', cr) + narration(v.id, v.voucherNo))}${body}</VOUCHER>`, voucherType: m.voucherTypes.payment, docNo: v.voucherNo, docDate: date, party: dr, seriesKey: null, seriesNo: null, masters: [], parents: [] };
}

export function pettyVoucher(db: Db, v: PettyVoucher, action: TallyAction = 'CREATE'): BuiltVoucher {
  const m = db.tally.mapping;
  const date = dateOf(v.paidAt ?? v.createdAt);
  const head = db.expenseHeads.find((h) => h.id === v.headId);
  const dr = need(headLedger(db, head), `Expense head ${head?.name ?? v.headId}`, { kind: 'HEAD', id: v.headId, name: head?.name ?? v.headId });
  const cr = need(db.settings.officeCashLedger, 'The office cash ledger', { kind: 'LEDGER_SETTING', id: 'The office cash ledger', name: 'The office cash ledger' });
  const body = ledgerLine('ALLLEDGERENTRIES.LIST', { ledger: dr, deemedPositive: true, amount: -v.amount }) + ledgerLine('ALLLEDGERENTRIES.LIST', { ledger: cr, deemedPositive: false, party: true, amount: v.amount });
  return { xml: `${OPENING_TAG(action, m.voucherTypes.payment, ACCOUNTING_VIEW, v.id, date, tag('PARTYLEDGERNAME', cr) + narration(v.id, `${v.voucherNo} ${v.paidTo}`))}${body}</VOUCHER>`, voucherType: m.voucherTypes.payment, docNo: v.voucherNo, docDate: date, party: dr, seriesKey: null, seriesNo: null, masters: [], parents: [] };
}

/** Contra in all three directions. TRANSACTIONTYPE Cash when cash moves, Inter Bank Transfer between banks. */
export function contraVoucher(db: Db, v: ContraVoucher, action: TallyAction = 'CREATE'): BuiltVoucher {
  const m = db.tally.mapping;
  const date = dateOf(v.createdAt);
  const cash = need(db.settings.officeCashLedger, 'The office cash ledger', { kind: 'LEDGER_SETTING', id: 'The office cash ledger', name: 'The office cash ledger' });
  const bankName = (id: string | null) => {
    const b = db.bankAccounts.find((x) => x.id === id);
    return need(bankLedger(db, b), `Bank ${b?.name ?? id}`, { kind: 'BANK', id: id ?? '', name: b?.name ?? String(id) });
  };
  const dr = v.type === 'WITHDRAWAL' ? cash : bankName(v.toBankId);
  const cr = v.type === 'DEPOSIT' ? cash : bankName(v.fromBankId);
  const txn = v.type === 'BANK_TO_BANK' ? 'Inter Bank Transfer' : 'Cash';
  const alloc = (amount: number) =>
    `<BANKALLOCATIONS.LIST>${tag('DATE', tallyDate(date))}${tag('INSTRUMENTDATE', tallyDate(date))}${tag('TRANSACTIONTYPE', txn)}${tag('INSTRUMENTNUMBER', v.reference)}${tag('PAYMENTMODE', 'Transacted')}<AMOUNT>${amt(amount)}</AMOUNT></BANKALLOCATIONS.LIST>`;
  const body =
    ledgerLine('ALLLEDGERENTRIES.LIST', { ledger: dr, deemedPositive: true, party: true, amount: -v.amount, inner: v.type === 'WITHDRAWAL' ? '' : alloc(-v.amount) }) +
    ledgerLine('ALLLEDGERENTRIES.LIST', { ledger: cr, deemedPositive: false, party: true, amount: v.amount, inner: v.type === 'DEPOSIT' ? '' : alloc(v.amount) });
  return { xml: `${OPENING_TAG(action, m.voucherTypes.contra, ACCOUNTING_VIEW, v.id, date, tag('PARTYLEDGERNAME', cr) + narration(v.id, `${v.voucherNo}${v.reference ? ` ${v.reference}` : ''}`))}${body}</VOUCHER>`, voucherType: m.voucherTypes.contra, docNo: v.voucherNo, docDate: date, party: null, seriesKey: null, seriesNo: null, masters: [], parents: [] };
}

// ---------------------------------------------------------------------------
// Stock Journal: transfers, adjustments (picking shortages, stock counts, by hand), write-offs
// ---------------------------------------------------------------------------

interface StockMove { stockItem: string; unit: string; qty: number; value: number }

function stockJournal(db: Db, action: TallyAction, ref: string, date: string, text: string, outs: StockMove[], ins: StockMove[], destination: string | null) {
  const m = db.tally.mapping;
  const type = m.voucherTypes.stockJournal;
  const line = (list: string, x: StockMove, inward: boolean) => {
    const value = round2(x.value);
    const q = qtyText(db, x.qty, x.unit);
    return inventoryLine(list, { stockItem: x.stockItem, godown: m.godown, batch: m.batch, actual: q, billed: q, rate: rateText(x.qty ? value / x.qty : 0, x.unit), amount: inward ? -value : value, deemedPositive: inward });
  };
  const header = tag('VCHENTRYMODE', 'Use for Stock Journal') + tag('DESTINATIONGODOWN', destination) + narration(ref, text);
  return { type, xml: `${OPENING_TAG(action, type, STOCK_VIEW, ref, date, header)}${outs.map((x) => line('INVENTORYENTRIESOUT.LIST', x, false)).join('')}${ins.map((x) => line('INVENTORYENTRIESIN.LIST', x, true)).join('')}</VOUCHER>` };
}

/** Dated when the goods are received; the challan number in the narration, as the office writes it. Null: Tally cannot see the move. */
export function transferVoucher(db: Db, t: StockTransfer, action: TallyAction = 'CREATE'): BuiltVoucher | null {
  if (t.status !== 'RECEIVED' || !t.receivedAt) return null;
  const from = godownOf(db, t.fromGodownId);
  const to = godownOf(db, t.toGodownId);
  const masters: string[] = [];
  const outs: StockMove[] = [];
  const ins: StockMove[] = [];
  for (const l of t.lines) {
    const it = itemOf(db, l.itemId);
    const a = stockItemAt(db, it, from);
    const b = stockItemAt(db, it, to);
    if (a === b) continue;
    masters.push(...stockMasters(db, it, t.fromGodownId), ...stockMasters(db, it, t.toGodownId));
    outs.push({ stockItem: need(a, `Item ${it.name}`, { kind: 'ITEM', id: it.id, name: it.name }), unit: it.primaryUom, qty: l.qty, value: l.value });
    ins.push({ stockItem: need(b, `Item ${it.name}`, { kind: 'ITEM', id: it.id, name: it.name }), unit: it.primaryUom, qty: l.qty, value: l.value });
  }
  if (!outs.length) return null;
  const date = dateOf(t.receivedAt);
  const j = stockJournal(db, action, t.id, date, t.challanNo, outs, ins, db.tally.mapping.godown);
  return { xml: j.xml, voucherType: j.type, docNo: t.challanNo, docDate: date, party: null, seriesKey: null, seriesNo: null, masters, parents: [] };
}

/** An adjustment moves physical stock in or out; a write-off takes quarantined stock out. A release moves nothing in Tally: null. */
export function stockDocVoucher(db: Db, d: StockDoc, action: TallyAction = 'CREATE'): BuiltVoucher | null {
  if (d.status !== 'POSTED' || d.kind === 'RELEASE') return null;
  const masters: string[] = [];
  const outs: StockMove[] = [];
  const ins: StockMove[] = [];
  for (const l of d.lines) {
    const it = itemOf(db, l.itemId);
    const name = need(l.tallyStockItem ?? stockItemAt(db, it, godownOf(db, l.godownId)), `Item ${it.name}`, { kind: 'ITEM', id: it.id, name: it.name });
    masters.push(...stockMasters(db, it, l.godownId));
    const move = { stockItem: name, unit: it.primaryUom, qty: Math.abs(l.qty), value: Math.abs(l.value ?? 0) };
    if (d.kind === 'WRITE_OFF' || l.qty < 0) outs.push(move);
    else if (l.qty > 0) ins.push(move);
  }
  if (!outs.length && !ins.length) return null;
  const date = dateOf(d.postedAt ?? d.createdAt);
  const j = stockJournal(db, action, d.id, date, `${d.docNo} ${d.reason}`, outs, ins, null);
  return { xml: j.xml, voucherType: j.type, docNo: d.docNo, docDate: date, party: null, seriesKey: null, seriesNo: null, masters, parents: [] };
}

// ---------------------------------------------------------------------------
// Masters
// ---------------------------------------------------------------------------

const langName = (n: string) => `<LANGUAGENAME.LIST><NAME.LIST TYPE="String"><NAME>${esc(n)}</NAME></NAME.LIST></LANGUAGENAME.LIST>`;
const verb = (a: TallyAction) => (a === 'ALTER' ? 'Alter' : 'Create');

function ledgerMaster(name: string, parent: string, p: { gstin: string | null; state: string; pincode?: string; address?: string; creditDays?: number }, action: TallyAction) {
  const reg = p.gstin ? 'Regular' : 'Unregistered';
  return (
    `<LEDGER NAME="${esc(name)}" ACTION="${verb(action)}">${tag('PARENT', parent)}${tag('COUNTRYOFRESIDENCE', 'India')}${tag('TAXTYPE', 'Others')}${tag('GSTREGISTRATIONTYPE', reg)}${tag('PARTYGSTIN', p.gstin)}<ISBILLWISEON>Yes</ISBILLWISEON>` +
    (p.creditDays ? tag('BILLCREDITPERIOD', `${p.creditDays} Days`) : '') +
    `<LEDGSTREGDETAILS.LIST>${tag('APPLICABLEFROM', '20230401')}${tag('GSTREGISTRATIONTYPE', p.gstin ? 'Regular' : 'Unregistered/Consumer')}${tag('PLACEOFSUPPLY', p.state)}${tag('STATE', p.state)}${tag('GSTIN', p.gstin)}</LEDGSTREGDETAILS.LIST>` +
    `<LEDMAILINGDETAILS.LIST>${p.address ? `<ADDRESS.LIST TYPE="String">${tag('ADDRESS', p.address)}</ADDRESS.LIST>` : ''}${tag('APPLICABLEFROM', '20230401')}${tag('PINCODE', p.pincode)}${tag('MAILINGNAME', name)}${tag('STATE', p.state)}${tag('COUNTRY', 'India')}</LEDMAILINGDETAILS.LIST>` +
    `${langName(name)}</LEDGER>`
  );
}

export function customerMaster(db: Db, c: Customer, action: TallyAction = 'CREATE'): BuiltVoucher {
  const name = need(customerLedger(c), `Customer ${c.name}`, { kind: 'CUSTOMER', id: c.id, name: c.name });
  const parent = c.tallyGroupPending ?? c.tallyGroup ?? db.tally.mapping.debtorsGroup;
  return { xml: ledgerMaster(name, parent, { gstin: c.gstin, state: stateName(c.stateCode) ?? 'Kerala', pincode: c.pincode, address: c.address, creditDays: c.creditDays }, action), voucherType: null, docNo: name, docDate: istDate(), party: name, seriesKey: null, seriesNo: null, masters: [], parents: [] };
}

export function supplierMaster(db: Db, s: Supplier, action: TallyAction = 'CREATE'): BuiltVoucher {
  const name = need(supplierLedger(s), `Supplier ${s.name}`, { kind: 'SUPPLIER', id: s.id, name: s.name });
  return { xml: ledgerMaster(name, db.tally.mapping.creditorsGroup, { gstin: s.gstin, state: stateName(s.stateCode) ?? 'Kerala', address: s.address, creditDays: s.paymentTermsDays }, action), voucherType: null, docNo: name, docDate: istDate(), party: name, seriesKey: null, seriesNo: null, masters: [], parents: [] };
}

function stockItemMaster(db: Db, name: string, group: string, it: StockItem, action: TallyAction) {
  if (!db.meta.units.some((u) => u.name === it.primaryUom)) throw new TallyProblem('UNKNOWN_UNIT', `The unit "${it.primaryUom}" is not a unit of this company's Tally.`);
  const half = (it.gstRate / 2).toFixed(2).replace(/\.00$/, '');
  const rates = [['CGST', half], ['SGST/UTGST', half], ['IGST', String(it.gstRate)], ['Cess', '0'], ['State Cess', '0']]
    .map(([h, r]) => `<RATEDETAILS.LIST>${tag('GSTRATEDUTYHEAD', h)}${tag('GSTRATEVALUATIONTYPE', 'Based on Value')}${tag('GSTRATE', r)}</RATEDETAILS.LIST>`)
    .join('');
  return (
    `<STOCKITEM NAME="${esc(name)}" ACTION="${verb(action)}">${tag('PARENT', group)}${tag('CATEGORY', it.category && it.category !== 'Not Applicable' ? it.category : null)}${tag('GSTAPPLICABLE', 'Applicable')}${tag('GSTTYPEOFSUPPLY', 'Goods')}${tag('BASEUNITS', it.primaryUom)}${tag('COSTINGMETHOD', 'Avg. Cost')}` +
    `<GSTDETAILS.LIST>${tag('APPLICABLEFROM', '20250401')}${tag('SRCOFGSTDETAILS', 'Specify Details Here')}${tag('TAXABILITY', it.gstRate ? 'Taxable' : 'Nil Rated')}<STATEWISEDETAILS.LIST>${tag('STATENAME', 'Any')}${rates}</STATEWISEDETAILS.LIST></GSTDETAILS.LIST>` +
    `<HSNDETAILS.LIST>${tag('APPLICABLEFROM', '20250401')}${tag('SRCOFHSNDETAILS', 'Specify Details Here')}${tag('HSNCODE', it.hsnCode)}</HSNDETAILS.LIST>${langName(name)}</STOCKITEM>`
  );
}

export function itemMaster(db: Db, it: StockItem, action: TallyAction = 'CREATE'): BuiltVoucher {
  const name = need(it.wmLink === 'WM_ONLY' ? it.wmTallyName : it.tallyName ?? it.name, `Item ${it.name}`, { kind: 'ITEM', id: it.id, name: it.name });
  return { xml: stockItemMaster(db, name, it.brand ?? 'Primary', it, action), voucherType: null, docNo: name, docDate: istDate(), party: null, seriesKey: null, seriesNo: null, masters: [], parents: [] };
}

/** The World Market twin of a product: same unit, HSN and GST rate as the main item, in the WM stock group (spelled as in Tally). */
export function wmItemMaster(db: Db, it: StockItem, action: TallyAction = 'CREATE'): BuiltVoucher {
  const name = it.wmTallyName ?? `${db.tally.mapping.wmPrefix}${it.tallyName ?? it.name}`;
  return { xml: stockItemMaster(db, name, db.tally.mapping.wmStockGroup, it, action), voucherType: null, docNo: name, docDate: istDate(), party: null, seriesKey: null, seriesNo: null, masters: [], parents: [] };
}
