// A5: bringing an entry made only in Tally into the app. It creates the normal app document, linked to that Tally voucher and
// marked as already there (`tallyOrigin`), so the outbox gives it a job already SYNCED: it is never queued back, never double-posted.
// It goes through the app's rules: a party or item the app does not know, stock that is not available, a bill that is not open,
// office cash that cannot cover it, a number already used: all refused with a clear reason. It never creates masters or
// negative stock. Every voucher type with an app document is covered: sale, receipt, supplier payment, supplier bill, credit
// note, petty cash, cash to the MD, Contra, Stock Journal. (A Payment to anyone else has no app document: a person resolves it.)
import { lineAmounts, orderTotals, round2, round3 } from '../../lib/calc';
import type { Customer, Database, ItemBatch, ParsedVoucher, PaymentComponent, SalesOrder, SimVoucher, StockDocLine, StockItem, TallyOriginRef } from '../../types';
import { issueCreditNoteFromTally } from '../creditNotes';
import { nowIso, uid } from '../db';
import { ApiError } from '../errors';
import { mintNo, type FyKey } from '../numbering';
import { assertOfficeCash, postOfficeCash } from '../officeCash';
import { addDays, chargeToAccount, inr, localDate } from '../orders';
import { costOf } from '../pricing';
import { availableQty } from '../stock';
import { bankLedger, customerLedger, headLedger, stockItemAt, supplierLedger } from './mapping';

/** The plain-words reason an entry cannot come in by itself. */
export class BringInRefused extends Error {}
const refuse = (reason: string): never => {
  throw new BringInRefused(reason);
};

function customerOf(db: Readonly<Database>, ledger: string | null): Customer {
  const c = db.customers.find((x) => customerLedger(x) === ledger);
  return c ?? refuse(`"${ledger ?? 'No party'}" is not a customer in the app. Add the customer first, or resolve this with a note: nothing was created.`);
}
function supplierOf(db: Readonly<Database>, ledger: string | null) {
  const s = db.suppliers.find((x) => supplierLedger(x) === ledger);
  return s ?? refuse(`"${ledger ?? 'No party'}" is not a supplier in the app. Add the supplier first, or resolve this with a note: nothing was created.`);
}

/** A Tally stock item is a product at a godown: the WM- item is its World Market stock. */
function itemAt(db: Readonly<Database>, stockItem: string): { item: StockItem; godownId: string } {
  for (const g of db.godowns) {
    if (!g.active) continue;
    const item = db.items.find((i) => stockItemAt(db, i, g) === stockItem);
    if (item) return { item, godownId: g.id };
  }
  return refuse(`"${stockItem}" is not a product in the app. Add the product first, or resolve this with a note: nothing was created.`);
}

/** Takes stock off the oldest batches, or refuses: never negative stock, never reserved or quarantined stock. */
function takeStock(db: Database, itemId: string, godownId: string, qty: number) {
  const batches = db.batches.filter((b) => b.itemId === itemId && b.godownId === godownId && availableQty(b) > 0).sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));
  const have = round3(batches.reduce((s, b) => s + availableQty(b), 0));
  if (have < qty) {
    const item = db.items.find((i) => i.id === itemId)!;
    const godown = db.godowns.find((g) => g.id === godownId);
    refuse(`${item.name}: Tally has ${qty} ${item.primaryUom}, but only ${have} ${item.primaryUom} is available at ${godown?.name ?? godownId}. Sort the stock out first (receive it, or count it), then bring this in.`);
  }
  const taken: { batch: ItemBatch; qty: number }[] = [];
  let left = round3(qty);
  for (const b of batches) {
    if (left <= 0) break;
    const take = round3(Math.min(availableQty(b), left));
    b.qtyPhysical = round3(b.qtyPhysical - take);
    left = round3(left - take);
    taken.push({ batch: b, qty: take });
  }
  return taken;
}

/** Stock coming in lands in the item's latest batch at the godown, or a batch named after the Tally voucher. */
function putStock(db: Database, item: StockItem, godownId: string, qty: number, masterId: number, today: string) {
  let batch = db.batches.filter((b) => b.itemId === item.id && b.godownId === godownId).sort((a, b) => b.expiryDate.localeCompare(a.expiryDate))[0];
  if (!batch) {
    batch = { id: uid('batch'), itemId: item.id, godownId, batchNumber: `TALLY-${masterId}`, expiryDate: addDays(today, 365), qtyPhysical: 0, qtyReservedInProgress: 0, qtyQuarantinedDamaged: 0 };
    db.batches.push(batch);
  }
  batch.qtyPhysical = round3(batch.qtyPhysical + qty);
  return batch;
}

/** Bumps a series past a number Tally already used, so the app's next number follows it. */
function followSeries(db: Database, key: FyKey, number: string) {
  const n = /-(\d+)(?:\/|$)/.exec(number)?.[1];
  if (n && Number(n) >= db.series[key]) db.series[key] = Number(n) + 1;
}

const moneyLines = (p: ParsedVoucher, partyLedger: string | null) => p.ledgers.filter((l) => l.ledger !== partyLedger);
const atOf = (date: string) => (date === localDate() ? nowIso() : `${date}T06:30:00.000Z`);

function bringInSale(db: Database, v: SimVoucher, origin: TallyOriginRef, actorId: string) {
  const p = v.parsed;
  const number = p.number ?? refuse('This sale has no voucher number in Tally.');
  const clash = db.orders.find((o) => o.invoiceNo === number);
  if (clash) refuse(`The app already has invoice ${number} (${clash.orderNo}). Two documents cannot share a number: settle it in Tally, or resolve this with a note.`);
  const c = customerOf(db, p.party);
  const m = db.tally.mapping;
  const key: FyKey = p.voucherType === m.voucherTypes.salesRetail ? 'RET' : p.voucherType === m.voucherTypes.salesLulu ? 'LULU' : 'INST';
  const channel = key === 'RET' ? ('RETAIL' as const) : key === 'LULU' ? ('LULU' as const) : ('INSTITUTIONAL' as const);
  const isInterState = c.stateCode !== db.settings.companyStateCode;
  const id = uid('ord');
  const at = atOf(p.date);
  const lines = p.stock.map((s) => {
    const { item, godownId } = itemAt(db, s.item);
    const qty = Math.abs(s.qty);
    if (!qty) refuse(`${item.name}: this line of the Tally sale has no quantity.`);
    const taken = takeStock(db, item.id, godownId, qty);
    const unitPrice = round2(Math.abs(s.amount) / qty);
    const amounts = lineAmounts(qty, unitPrice, item.gstRate, isInterState);
    if (Math.abs(amounts.taxableAmount - Math.abs(s.amount)) > 0.005) refuse(`${item.name}: Tally's value ${inr(Math.abs(s.amount))} is not quantity × a rate the app can hold. Correct it in Tally first.`);
    return { id: uid('oi'), orderId: id, itemId: item.id, batchId: taken[0].batch.id, godownId, requestedQty: qty, verifiedQty: qty, unitPrice, gstRate: item.gstRate, ...amounts, isDiscrepancy: false, discrepancyReason: null, discrepancyNotes: null, reservedQty: 0, loaded: false, listPrice: null };
  });
  const partyLine = p.ledgers.find((l) => l.ledger === p.party);
  const total = Math.abs(partyLine?.amount ?? 0);
  const t = orderTotals(lines);
  if (Math.abs(t.grandTotal - total) > 0.005) refuse(`The app's arithmetic gives ${inr(t.grandTotal)} for these lines, Tally says ${inr(total)}: the tax or round-off was changed there. Correct it in Tally first.`);
  const order: SalesOrder = {
    id, orderNo: `ORD-${new Date().getFullYear()}-${String(db.series.orderNo++).padStart(4, '0')}`, invoiceNo: number, customerId: c.id, billingAgentId: actorId, inventoryCheckerId: null, priceLevel: c.defaultPriceLevel, status: 'COMPLETED_COUNTER', priority: 'STANDARD', wantedBy: p.date,
    deliveryRequired: false, deliveryTripId: null, tripStopPriority: null, placeOfSupply: c.stateCode, isInterState, ...t, paymentMode: 'CREDIT', paymentReference: null, amountReceived: 0, creditAmount: 0, receiptIds: [], creditStatus: 'APPROVED', creditReasons: [], creditRequestNote: null, creditOverrideApproved: false, creditOverrideBy: null, creditOverrideNote: null, creditApprovedAmount: null,
    invoicedAt: at, dueDate: null, podPhotoUrl: null, podReceiverName: null, podNotes: null, podGeo: null, deliveredByDriverId: null, deliveredAt: null, discrepancyNote: null, discrepancyFlaggedAt: null, recheckReason: null, recheckRequestedBy: null, recheckRequestedAt: null, billingOwnerId: null, pickerId: null, einvoice: null, ewayBill: null,
    channel, items: lines, createdAt: at, updatedAt: nowIso(), tallyOrigin: origin,
  };
  db.orders.push(order);
  chargeToAccount(db, order, t.grandTotal);
  followSeries(db, key, number);
  return { docNo: number, orderId: order.id };
}

function bringInReceipt(db: Database, v: SimVoucher, origin: TallyOriginRef, actorId: string) {
  const p = v.parsed;
  const c = customerOf(db, p.party);
  const line = p.ledgers.find((l) => l.ledger === p.party)!;
  const total = round2(line.amount);
  if (!line.bills.every((b) => b.type === 'Agst Ref')) refuse('The app has no receipt on account: this one in Tally carries a New Ref. Set it against bills in Tally, or resolve this with a note.');
  const allocations = line.bills.map((b) => {
    const bill = db.bills.find((x) => x.customerId === c.id && x.ref === b.name);
    if (!bill) return refuse(`Bill ${b.name} is not open for ${c.name} in the app.`);
    if (bill.pending + 0.004 < b.amount) refuse(`Bill ${b.name} has only ${inr(bill.pending)} open in the app, and Tally received ${inr(b.amount)} against it.`);
    bill.pending = round2(bill.pending - b.amount);
    return { billId: bill.id, ref: bill.ref, amount: round2(b.amount) };
  });
  c.currentOutstanding = round2(c.currentOutstanding - total);
  const cash = db.settings.officeCashLedger;
  const components: PaymentComponent[] = moneyLines(p, p.party).map((l) => ({ mode: l.ledger === cash ? 'CASH' : 'BANK', amount: round2(-l.amount), reference: l.ledger === cash ? null : `Tally ${v.masterId}` }));
  const no = mintNo(db, 'RCT');
  const id = uid('rct');
  db.receipts.push({ id, receiptNo: no, orderId: null, customerId: c.id, components, total, change: 0, context: 'COLLECTION', allocations, createdBy: actorId, createdAt: atOf(p.date), tallyOrigin: origin });
  const cashIn = round2(components.filter((x) => x.mode === 'CASH').reduce((s, x) => s + x.amount, 0));
  // Money Tally says is in the cash ledger is in office cash: it never passed through a driver or the counter drawer.
  if (cashIn > 0) postOfficeCash(db, { kind: 'FROM_TALLY', ref: no, cashIn, narration: `Receipt from ${c.name} entered in Tally`, by: actorId, voucherId: id });
  return { docNo: no, orderId: null };
}

function bringInSupplierPayment(db: Database, v: SimVoucher, origin: TallyOriginRef, actorId: string) {
  const p = v.parsed;
  const s = supplierOf(db, p.party);
  const line = p.ledgers.find((l) => l.ledger === p.party)!;
  const amount = round2(-line.amount);
  if (!line.bills.every((b) => b.type === 'Agst Ref')) refuse('Advance payments to suppliers are not supported yet: this one in Tally carries a New Ref. Resolve this with a note.');
  const allocations = line.bills.map((b) => {
    const bill = db.purchaseBills.find((x) => x.supplierId === s.id && (x.supplierBillNo === b.name || x.billRef === b.name) && x.status !== 'CANCELLED');
    if (!bill) return refuse(`${s.name}'s bill ${b.name} is not in the app.`);
    if (bill.status === 'AWAITING_ACCEPTANCE') refuse(`${bill.billRef} has differences waiting for the supervisor: it cannot be paid yet.`);
    const paid = round2(-b.amount);
    if (bill.pending + 0.004 < paid) refuse(`${bill.billRef} has only ${inr(bill.pending)} open in the app, and Tally paid ${inr(paid)} against it.`);
    bill.pending = round2(bill.pending - paid);
    return { billId: bill.id, ref: bill.billRef, amount: paid };
  });
  const money = moneyLines(p, p.party)[0];
  const cash = money?.ledger === db.settings.officeCashLedger;
  if (cash) assertOfficeCash(db, amount, `this payment to ${s.name}`);
  const no = mintNo(db, 'PAY');
  const id = uid('pay');
  db.supplierPayments.push({ id, voucherNo: no, supplierId: s.id, mode: cash ? 'CASH' : 'BANK', amount, reference: cash ? null : `Tally ${v.masterId}`, bankName: null, chequeDate: null, fromCounter: false, allocations, note: 'Brought in from Tally', createdBy: actorId, createdAt: atOf(p.date), tallyOrigin: origin });
  if (cash) postOfficeCash(db, { kind: 'FROM_TALLY', ref: no, cashOut: amount, narration: `Payment to ${s.name} entered in Tally`, by: actorId, voucherId: id });
  return { docNo: no, orderId: null };
}

function bringInBill(db: Database, v: SimVoucher, origin: TallyOriginRef, actorId: string) {
  const p = v.parsed;
  const s = supplierOf(db, p.party);
  const party = p.ledgers.find((l) => l.ledger === p.party)!;
  const billNo = party.bills.find((b) => b.type === 'New Ref')?.name ?? `Tally ${v.masterId}`;
  const dup = db.purchaseBills.find((b) => b.supplierId === s.id && b.status !== 'CANCELLED' && b.supplierBillNo.toLowerCase() === billNo.toLowerCase());
  if (dup) refuse(`${s.name}'s bill ${billNo} is already entered as ${dup.billRef}.`);
  const isInterState = s.stateCode !== db.settings.companyStateCode;
  const lines = p.stock.map((l) => {
    const { item, godownId } = itemAt(db, l.item);
    if (l.qty <= 0) refuse(`${item.name}: this line of the Tally purchase has no quantity.`);
    const rate = round2(Math.abs(l.amount) / l.qty);
    putStock(db, item, godownId, l.qty, v.masterId, p.date);
    return { poLineId: '', itemId: item.id, qty: l.qty, rate, gstRate: item.gstRate, ...lineAmounts(l.qty, rate, item.gstRate, isInterState), expectedQty: l.qty, expectedRate: rate, expectedGstRate: item.gstRate };
  });
  if (!lines.length) refuse('This purchase in Tally has no item lines, so the app has nothing to receive.');
  const t = orderTotals(lines);
  const total = round2(party.amount);
  const no = mintNo(db, 'PB');
  db.purchaseBills.push({
    id: uid('pb'), billRef: no, supplierId: s.id, supplierBillNo: billNo, billDate: p.date, dueDate: addDays(p.date, s.paymentTermsDays), grnIds: [], lines, isInterState, subtotal: t.subtotal, cgstAmount: t.cgstAmount, sgstAmount: t.sgstAmount, igstAmount: t.igstAmount,
    roundOff: round2(total - (t.subtotal + t.cgstAmount + t.sgstAmount + t.igstAmount)), total, supplierTotal: total, flags: [], status: 'NOTED', differenceNote: 'Brought in from Tally: no receiving note in the app. The goods were added to stock in the latest batch.', acceptedBy: null, acceptedAt: null, acceptedNote: null, pending: total, createdBy: actorId, createdAt: atOf(p.date), tallyOrigin: origin,
  });
  return { docNo: no, orderId: null };
}

function bringInCreditNote(db: Database, v: SimVoucher, origin: TallyOriginRef, actorId: string) {
  const p = v.parsed;
  const number = p.number ?? refuse('This credit note has no number in Tally.');
  const clash = db.creditNotes.find((n) => n.cnNo === number);
  if (clash) refuse(`The app already has credit note ${number}. Two documents cannot share a number: settle it in Tally, or resolve this with a note.`);
  const c = customerOf(db, p.party);
  const party = p.ledgers.find((l) => l.ledger === p.party)!;
  const agst = party.bills.find((b) => b.type === 'Agst Ref');
  const order = agst ? db.orders.find((o) => o.invoiceNo === agst.name && o.customerId === c.id) : undefined;
  if (agst && !order) refuse(`Tally sets this note against ${agst.name}, but the app has no such invoice for ${c.name}. The opening bills cannot take a note here: resolve this with a note.`);
  const body = order
    ? {
        kind: 'GOODS_RETURN' as const, orderId: order.id, reason: 'OTHER' as const, note: 'Entered directly in Tally',
        lines: p.stock.map((s) => {
          const { item } = itemAt(db, s.item);
          const line = order.items.find((l) => l.itemId === item.id) ?? refuse(`${item.name} is not on ${order.invoiceNo}.`);
          return { orderItemId: line.id, qty: s.qty };
        }),
      }
    : {
        kind: 'ON_ACCOUNT' as const, customerId: c.id, reason: 'OTHER' as const, note: 'Entered directly in Tally',
        lines: p.stock.map((s) => {
          const { item } = itemAt(db, s.item);
          return s.qty ? { itemId: item.id, qty: s.qty, rate: round2(Math.abs(s.amount) / s.qty) } : { itemId: item.id, value: Math.abs(s.amount) };
        }),
      };
  const note = issueCreditNoteFromTally(db, body, number, round2(party.amount), origin, actorId);
  followSeries(db, 'CN', number);
  return { docNo: number, orderId: note.orderId };
}

function bringInPayment(db: Database, v: SimVoucher, origin: TallyOriginRef, actorId: string) {
  const p = v.parsed;
  const cash = db.settings.officeCashLedger;
  const debit = p.ledgers.find((l) => l.amount < 0);
  const credit = p.ledgers.find((l) => l.amount > 0);
  if (!debit || !credit) return refuse('This Payment in Tally does not have one debit and one credit line.');
  const amount = round2(credit.amount);
  // A Payment is one of three app documents, told apart by who is debited.
  if (db.suppliers.some((s) => supplierLedger(s) === debit.ledger)) return bringInSupplierPayment(db, { ...v, parsed: { ...p, party: debit.ledger } }, origin, actorId);
  const isCash = credit.ledger === cash;
  if (debit.ledger === db.settings.mdCashLedger) {
    if (!isCash) refuse(`Cash to the MD comes from ${cash} in the app; this one in Tally comes from ${credit.ledger}.`);
    assertOfficeCash(db, amount, 'cash to the MD');
    const no = mintNo(db, 'CMD');
    const id = uid('cmd');
    db.mdCashVouchers.push({ id, voucherNo: no, amount, note: 'Brought in from Tally', debitLedger: debit.ledger, creditLedger: credit.ledger, createdBy: actorId, createdAt: atOf(p.date), tallyOrigin: origin });
    postOfficeCash(db, { kind: 'CASH_TO_MD', ref: no, cashOut: amount, narration: 'Cash taken by the MD, entered in Tally', by: actorId, voucherId: id });
    return { docNo: no, orderId: null };
  }
  const head = db.expenseHeads.find((h) => headLedger(db, h) === debit.ledger);
  if (head) {
    if (!isCash) refuse(`Petty cash is paid from ${cash} in the app, and bank-paid expenses are not supported yet; this one in Tally comes from ${credit.ledger}.`);
    assertOfficeCash(db, amount, head.name);
    const no = mintNo(db, 'PCV');
    const id = uid('pcv');
    db.pettyVouchers.push({ id, voucherNo: no, headId: head.id, paidTo: 'Entered in Tally', amount, note: 'Brought in from Tally', status: 'PAID', createdBy: actorId, createdAt: atOf(p.date), decidedBy: null, decidedAt: null, decisionNote: null, paidAt: atOf(p.date), tallyOrigin: origin });
    postOfficeCash(db, { kind: 'PETTY_CASH', ref: no, cashOut: amount, narration: `${head.name}: entered in Tally`, by: actorId, voucherId: id });
    return { docNo: no, orderId: null };
  }
  return refuse(`The app has no document for a Payment to "${debit.ledger}": it is not a supplier, an expense head or the MD's ledger. Resolve this with a note.`);
}

function bringInContra(db: Database, v: SimVoucher, origin: TallyOriginRef, actorId: string) {
  const p = v.parsed;
  const cash = db.settings.officeCashLedger;
  const debit = p.ledgers.find((l) => l.amount < 0);
  const credit = p.ledgers.find((l) => l.amount > 0);
  if (!debit || !credit) return refuse('This Contra in Tally does not have one debit and one credit line.');
  const amount = round2(credit.amount);
  const bank = (ledger: string) => db.bankAccounts.find((b) => bankLedger(db, b) === ledger) ?? refuse(`"${ledger}" is not a bank on this company's list. Add it first, or resolve this with a note.`);
  const type = credit.ledger === cash ? ('DEPOSIT' as const) : debit.ledger === cash ? ('WITHDRAWAL' as const) : ('BANK_TO_BANK' as const);
  const from = type === 'DEPOSIT' ? null : bank(credit.ledger);
  const to = type === 'WITHDRAWAL' ? null : bank(debit.ledger);
  if (type === 'DEPOSIT') assertOfficeCash(db, amount, `a deposit to ${to!.name}`);
  const no = mintNo(db, 'CTR');
  const id = uid('ctr');
  db.contraVouchers.push({ id, voucherNo: no, type, fromBankId: from?.id ?? null, toBankId: to?.id ?? null, amount, reference: null, note: 'Brought in from Tally', createdBy: actorId, createdAt: atOf(p.date), tallyOrigin: origin });
  if (type === 'DEPOSIT') postOfficeCash(db, { kind: 'BANK_DEPOSIT', ref: no, cashOut: amount, narration: `Deposited to ${to!.name}, entered in Tally`, by: actorId, voucherId: id });
  if (type === 'WITHDRAWAL') postOfficeCash(db, { kind: 'BANK_WITHDRAWAL', ref: no, cashIn: amount, narration: `Withdrawn from ${from!.name}, entered in Tally`, by: actorId, voucherId: id });
  return { docNo: no, orderId: null };
}

/** A Stock Journal is a stock adjustment in the app, one line per batch touched. */
function bringInStockJournal(db: Database, v: SimVoucher, origin: TallyOriginRef, actorId: string) {
  const p = v.parsed;
  if (!p.stock.length) refuse('This Stock Journal in Tally has no stock lines.');
  const today = localDate();
  const lines: StockDocLine[] = [];
  const row = (batch: ItemBatch, item: StockItem, qty: number, before: number, name: string): StockDocLine => ({
    id: uid('sdl'), batchId: batch.id, itemId: item.id, godownId: batch.godownId, qty, physicalBefore: before, physicalAfter: batch.qtyPhysical, quarantinedBefore: batch.qtyQuarantinedDamaged, quarantinedAfter: batch.qtyQuarantinedDamaged, costRate: costOf(db, item.id), value: round2(Math.abs(qty) * costOf(db, item.id)), tallyStockItem: name,
  });
  for (const s of p.stock) {
    const { item, godownId } = itemAt(db, s.item);
    if (s.qty < 0) {
      for (const t of takeStock(db, item.id, godownId, -s.qty)) lines.push(row(t.batch, item, -t.qty, round3(t.batch.qtyPhysical + t.qty), s.item));
    } else if (s.qty > 0) {
      const batch = putStock(db, item, godownId, s.qty, v.masterId, today);
      lines.push(row(batch, item, s.qty, round3(batch.qtyPhysical - s.qty), s.item));
    }
  }
  const no = mintNo(db, 'ADJ');
  const at = atOf(p.date);
  db.stockDocs.push({ id: uid('sd'), docNo: no, kind: 'ADJUSTMENT', source: 'MANUAL', status: 'POSTED', reason: 'OTHER', note: 'Brought in from a Stock Journal entered in Tally', godownId: lines[0].godownId, lines, orderId: null, countId: null, createdBy: actorId, createdAt: at, decidedBy: actorId, decidedAt: at, decisionNote: null, postedAt: at, tallyOrigin: origin });
  return { docNo: no, orderId: null };
}

/** Creates the app document for a Tally voucher, on `db`. Throws BringInRefused (or the app's own ApiError) with the reason. */
export function bringInto(db: Database, v: SimVoucher, actorId: string, now: Date = new Date()) {
  const origin: TallyOriginRef = { voucherId: v.id, masterId: v.masterId, number: v.parsed.number, at: now.toISOString(), by: actorId };
  const t = db.tally.mapping.voucherTypes;
  const type = v.parsed.voucherType;
  if (type === t.salesInstitutional || type === t.salesRetail || type === t.salesLulu) return bringInSale(db, v, origin, actorId);
  if (type === t.receipt) return bringInReceipt(db, v, origin, actorId);
  if (type === t.purchase) return bringInBill(db, v, origin, actorId);
  if (type === t.creditNote) return bringInCreditNote(db, v, origin, actorId);
  if (type === t.payment) return bringInPayment(db, v, origin, actorId);
  if (type === t.contra) return bringInContra(db, v, origin, actorId);
  if (type === t.stockJournal) return bringInStockJournal(db, v, origin, actorId);
  return refuse(`The app has no document for a "${type}" voucher. Resolve this with a note.`);
}

/** The app's own refusal, or ours, as plain words. */
export const reasonOf = (e: unknown) => (e instanceof BringInRefused || e instanceof ApiError ? e.message : `It could not be brought in: ${e instanceof Error ? e.message : String(e)}`);

