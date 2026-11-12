// A4: the office cash book, one per company. Counter closing moves the counted collected cash in; cash to the MD,
// Contra (cash to and from the bank), petty cash vouchers and cash refunds on credit notes draw on it, and nothing
// may take it below zero. The change float stays outside the books, as it always has. Bank-to-bank Contra moves no
// office cash. Bank balances are not modelled: bank receipts and bank-paid expenses are out of scope.
//   Tally: cash to the MD is a Payment (Dr CASH TAKEN BY MD, Cr CASH IN HAND - OFFICE); a deposit is a Contra (Dr bank,
//   Cr cash, TRANSACTIONTYPE Cash); a withdrawal the reverse; a petty voucher is a Payment (Dr the expense ledger, Cr cash).
import { round2 } from '../lib/calc';
import type { BankAccount, ContraType, ContraVoucher, Database, ExpenseHead, MdCashVoucher, OfficeCashEntry, OfficeCashKind, PettyVoucher, PettyVoucherStatus } from '../types';
import { getDb, nowIso, transact, uid } from './db';
import { badRequest, conflict, notFound } from './errors';
import { mintNo } from './numbering';
import { audit, inr, localDate } from './orders';
import { DEMO_ACCESS, DEMO_BY_NAME } from '../data/demoAccess';
import { requireByName, requirePermission } from './roles';
import { bankAccountSchema, cashToMdSchema, contraSchema, expenseHeadSchema, noteSchema, optionalNoteSchema, parse, pettyVoucherSchema } from './schemas';

export const OFFICE_CASH_KIND_LABEL: Record<OfficeCashKind, string> = {
  OPENING: 'Opening balance',
  COUNTER_CLOSING: 'Counter closing',
  CASH_TO_MD: 'Cash to MD',
  BANK_DEPOSIT: 'Deposited to bank',
  BANK_WITHDRAWAL: 'Withdrawn from bank',
  PETTY_CASH: 'Petty cash',
  CREDIT_NOTE_REFUND: 'Credit note refund',
  FROM_TALLY: 'Entered in Tally',
};

export const CONTRA_TYPE_LABEL: Record<ContraType, string> = { DEPOSIT: 'Cash deposited to bank', WITHDRAWAL: 'Cash withdrawn from bank', BANK_TO_BANK: 'Bank to bank' };
export const PETTY_STATUS_LABEL: Record<PettyVoucherStatus, string> = { AWAITING_APPROVAL: 'Awaiting approval', PAID: 'Paid', REJECTED: 'Rejected' };

const firstName = (db: Readonly<Database>, id: string | null) => (id ? db.users.find((u) => u.id === id)?.fullName.split(' (')[0] ?? id : '');
const byTime = (a: { at: string }, b: { at: string }) => a.at.localeCompare(b.at);

/** What the office holds now. */
export const officeCashBalance = (db: Readonly<Database>) => round2(db.officeCash.reduce((s, e) => s + e.cashIn - e.cashOut, 0));

/** Refuses a payment the office cash cannot cover. */
export function assertOfficeCash(db: Readonly<Database>, amount: number, what: string) {
  const balance = officeCashBalance(db);
  if (round2(amount) > balance) throw conflict('OFFICE_CASH_SHORT', `Office cash holds ${inr(balance)}: it cannot pay ${inr(amount)} for ${what}.`);
}

/** Appends one line to the book (the balance is worked out on read). */
export function postOfficeCash(
  db: Database,
  entry: Pick<OfficeCashEntry, 'kind' | 'ref' | 'narration' | 'by'> & { cashIn?: number; cashOut?: number; date?: string; closingId?: string; voucherId?: string; creditNoteId?: string },
) {
  const row: OfficeCashEntry = {
    id: uid('ofc'),
    at: nowIso(),
    date: entry.date ?? localDate(),
    kind: entry.kind,
    ref: entry.ref,
    cashIn: round2(entry.cashIn ?? 0),
    cashOut: round2(entry.cashOut ?? 0),
    narration: entry.narration,
    by: entry.by,
    ...(entry.closingId && { closingId: entry.closingId }),
    ...(entry.voucherId && { voucherId: entry.voucherId }),
    ...(entry.creditNoteId && { creditNoteId: entry.creditNoteId }),
  };
  db.officeCash.push(row);
  return row;
}

/** A1's opening import: the CASH rows become the book's OPENING lines (a re-import replaces them). */
export function syncOpeningCash(db: Database, actorId: string) {
  const others = db.officeCash.filter((e) => e.kind !== 'OPENING');
  const cash = db.opening.cashBank.filter((c) => c.kind === 'CASH');
  const drawn = round2(others.reduce((s, e) => s + e.cashIn - e.cashOut, 0));
  const total = round2(cash.reduce((s, c) => s + c.amount, 0));
  if (round2(total + drawn) < 0) throw conflict('OFFICE_CASH_SHORT', `The opening cash of ${inr(total)} is less than the ${inr(-drawn)} already paid out of office cash.`);
  db.officeCash = others;
  for (const c of cash) {
    db.officeCash.unshift({ id: uid('ofc'), at: `${c.asOf}T00:00:00.000Z`, date: c.asOf, kind: 'OPENING', ref: 'OPENING', cashIn: round2(c.amount), cashOut: 0, narration: `Opening balance: ${c.account}`, by: actorId });
  }
}

// ---------------------------------------------------------------------------
// Vouchers
// ---------------------------------------------------------------------------

/** POST /api/office-cash/cash-to-md — a Payment to CASH TAKEN BY MD: any time, any amount the office holds. */
export function cashToMd(input: unknown, actorId: string) {
  const body = parse(cashToMdSchema, input);
  return transact((db) => {
    requirePermission(db, actorId, DEMO_ACCESS.cashToMd, 'Only billing or the supervisor records cash to the MD.');
    const amount = round2(body.amount);
    assertOfficeCash(db, amount, 'cash to the MD');
    const voucher: MdCashVoucher = {
      id: uid('cmd'), voucherNo: mintNo(db, 'CMD'), amount, note: body.note?.trim() || null, debitLedger: db.settings.mdCashLedger, creditLedger: db.settings.officeCashLedger, createdBy: actorId, createdAt: nowIso(),
    };
    db.mdCashVouchers.push(voucher);
    postOfficeCash(db, { kind: 'CASH_TO_MD', ref: voucher.voucherNo, cashOut: amount, narration: voucher.note ?? 'Cash taken by the MD', by: actorId, voucherId: voucher.id });
    audit(db, actorId, null, 'CASH_TO_MD', `${voucher.voucherNo}: ${inr(amount)} to the MD (Payment: ${voucher.debitLedger}, from ${voucher.creditLedger}); office cash now ${inr(officeCashBalance(db))}`, { voucherId: voucher.id });
    return voucher;
  });
}

const findBank = (db: Readonly<Database>, id: string | null | undefined, label: string) => {
  const b = db.bankAccounts.find((x) => x.id === id);
  if (!b) throw badRequest('BANK_REQUIRED', `Choose the bank ${label}.`);
  if (!b.active) throw conflict('BANK_INACTIVE', `${b.name} is no longer in use.`);
  return b;
};

/** POST /api/office-cash/contra — cash deposited to a bank, cash withdrawn from a bank, or bank to bank. */
export function recordContra(input: unknown, actorId: string) {
  const body = parse(contraSchema, input);
  return transact((db) => {
    requirePermission(db, actorId, DEMO_ACCESS.contra, 'Only billing or the supervisor records a contra.');
    const amount = round2(body.amount);
    const from = body.type === 'DEPOSIT' ? null : findBank(db, body.fromBankId, 'it comes from');
    const to = body.type === 'WITHDRAWAL' ? null : findBank(db, body.toBankId, 'it goes to');
    if (from && to && from.id === to.id) throw badRequest('SAME_BANK', 'Choose two different banks.');
    if (body.type === 'DEPOSIT') assertOfficeCash(db, amount, `a deposit to ${to!.name}`);
    const voucher: ContraVoucher = {
      id: uid('ctr'), voucherNo: mintNo(db, 'CTR'), type: body.type, fromBankId: from?.id ?? null, toBankId: to?.id ?? null, amount, reference: body.reference?.trim() || null, note: body.note?.trim() || null, createdBy: actorId, createdAt: nowIso(),
    };
    db.contraVouchers.push(voucher);
    if (body.type === 'DEPOSIT') postOfficeCash(db, { kind: 'BANK_DEPOSIT', ref: voucher.voucherNo, cashOut: amount, narration: `Deposited to ${to!.name}`, by: actorId, voucherId: voucher.id });
    if (body.type === 'WITHDRAWAL') postOfficeCash(db, { kind: 'BANK_WITHDRAWAL', ref: voucher.voucherNo, cashIn: amount, narration: `Withdrawn from ${from!.name}`, by: actorId, voucherId: voucher.id });
    const route = body.type === 'DEPOSIT' ? `office cash → ${to!.name}` : body.type === 'WITHDRAWAL' ? `${from!.name} → office cash` : `${from!.name} → ${to!.name}`;
    audit(db, actorId, null, 'CONTRA', `${voucher.voucherNo}: ${inr(amount)} ${route}${voucher.reference ? ` (${voucher.reference})` : ''}; office cash now ${inr(officeCashBalance(db))}`, { voucherId: voucher.id });
    return voucher;
  });
}

const findHead = (db: Readonly<Database>, id: string) => {
  const h = db.expenseHeads.find((x) => x.id === id);
  if (!h) throw notFound(`Expense head ${id}`);
  return h;
};

function payPetty(db: Database, v: PettyVoucher, actorId: string, detail: string) {
  const head = findHead(db, v.headId);
  assertOfficeCash(db, v.amount, `${v.voucherNo}`);
  v.status = 'PAID';
  v.paidAt = nowIso();
  postOfficeCash(db, { kind: 'PETTY_CASH', ref: v.voucherNo, cashOut: v.amount, narration: `${head.name}: ${v.paidTo}`, by: actorId, voucherId: v.id });
  audit(db, actorId, null, 'PETTY_PAID', `${v.voucherNo}: ${inr(v.amount)} to ${v.paidTo} (${head.name})${detail}; office cash now ${inr(officeCashBalance(db))}`, { voucherId: v.id });
}

/** POST /api/office-cash/petty — billing pays up to the limit; above it the voucher waits for the supervisor. */
export function raisePetty(input: unknown, actorId: string) {
  const body = parse(pettyVoucherSchema, input);
  return transact((db) => {
    requireByName(db, actorId, DEMO_BY_NAME.pettyRaise, 'Only billing raises petty cash vouchers.');
    const head = findHead(db, body.headId);
    if (!head.active) throw conflict('HEAD_INACTIVE', `${head.name} is no longer in use.`);
    const amount = round2(body.amount);
    const limit = db.settings.pettyCashLimit;
    assertOfficeCash(db, amount, `${head.name}`);
    const v: PettyVoucher = {
      id: uid('pcv'), voucherNo: mintNo(db, 'PCV'), headId: head.id, paidTo: body.paidTo.trim(), amount, note: body.note?.trim() || null, status: 'AWAITING_APPROVAL', createdBy: actorId, createdAt: nowIso(), decidedBy: null, decidedAt: null, decisionNote: null, paidAt: null,
    };
    db.pettyVouchers.push(v);
    if (amount > limit) audit(db, actorId, null, 'PETTY_RAISED', `${v.voucherNo}: ${inr(amount)} to ${v.paidTo} (${head.name}) is above billing's ${inr(limit)} limit; waiting for the supervisor`, { voucherId: v.id });
    else payPetty(db, v, actorId, '');
    return v;
  });
}

const findPetty = (db: Database, id: string) => {
  const v = db.pettyVouchers.find((x) => x.id === id);
  if (!v) throw notFound(`Petty cash voucher ${id}`);
  return v;
};

/** POST /api/office-cash/petty/:id/approve (supervisor) — pays it from office cash. */
export function approvePetty(id: string, input: unknown, actorId: string) {
  const body = parse(optionalNoteSchema, input);
  return transact((db) => {
    requirePermission(db, actorId, DEMO_ACCESS.pettyDecide, 'Only the supervisor approves petty cash above the limit.');
    const v = findPetty(db, id);
    if (v.status !== 'AWAITING_APPROVAL') throw conflict('INVALID_STATE', `${v.voucherNo} is not waiting for approval.`);
    Object.assign(v, { decidedBy: actorId, decidedAt: nowIso(), decisionNote: body.note?.trim() || null });
    payPetty(db, v, actorId, `; approved by ${firstName(db, actorId)}${v.decisionNote ? `: ${v.decisionNote}` : ''}`);
    return v;
  });
}

/** POST /api/office-cash/petty/:id/reject (supervisor, with a note) — no cash moves. */
export function rejectPetty(id: string, input: unknown, actorId: string) {
  const body = parse(noteSchema, input);
  return transact((db) => {
    requirePermission(db, actorId, DEMO_ACCESS.pettyDecide, 'Only the supervisor rejects petty cash vouchers.');
    const v = findPetty(db, id);
    if (v.status !== 'AWAITING_APPROVAL') throw conflict('INVALID_STATE', `${v.voucherNo} is not waiting for approval.`);
    Object.assign(v, { status: 'REJECTED', decidedBy: actorId, decidedAt: nowIso(), decisionNote: body.note.trim() });
    audit(db, actorId, null, 'PETTY_REJECTED', `${v.voucherNo} rejected, no cash paid: ${v.decisionNote}`, { voucherId: v.id });
    return v;
  });
}

// ---------------------------------------------------------------------------
// Banks and expense heads (supervisor; the MD views)
// ---------------------------------------------------------------------------

export function saveBank(input: unknown, actorId: string) {
  const body = parse(bankAccountSchema, input);
  return transact((db) => {
    requirePermission(db, actorId, DEMO_ACCESS.cashLists, 'Only the supervisor changes the bank list.');
    const name = body.name.trim();
    if (db.bankAccounts.some((b) => b.id !== body.id && b.name.toUpperCase() === name.toUpperCase())) throw conflict('DUPLICATE', `${name} is already on the list.`);
    const existing = body.id ? db.bankAccounts.find((b) => b.id === body.id) : undefined;
    if (body.id && !existing) throw notFound(`Bank ${body.id}`);
    if (existing) {
      const before = `${existing.name}${existing.active ? '' : ' (not in use)'}`;
      Object.assign(existing, { name, active: body.active ?? existing.active });
      audit(db, actorId, null, 'BANK_LIST_CHANGED', `Bank ${before} → ${existing.name}${existing.active ? '' : ' (not in use)'}`);
      return existing;
    }
    const bank: BankAccount = { id: uid('bnk'), name, tallyName: null, active: true };
    db.bankAccounts.push(bank);
    audit(db, actorId, null, 'BANK_LIST_CHANGED', `Bank added: ${name}`);
    return bank;
  });
}

export function saveExpenseHead(input: unknown, actorId: string) {
  const body = parse(expenseHeadSchema, input);
  return transact((db) => {
    requirePermission(db, actorId, DEMO_ACCESS.cashLists, 'Only the supervisor changes the expense heads.');
    const name = body.name.trim();
    if (db.expenseHeads.some((h) => h.id !== body.id && h.name.toUpperCase() === name.toUpperCase())) throw conflict('DUPLICATE', `${name} is already on the list.`);
    const existing = body.id ? db.expenseHeads.find((h) => h.id === body.id) : undefined;
    if (body.id && !existing) throw notFound(`Expense head ${body.id}`);
    if (existing) {
      const before = `${existing.name}${existing.active ? '' : ' (not in use)'}`;
      Object.assign(existing, { name, active: body.active ?? existing.active });
      audit(db, actorId, null, 'EXPENSE_HEAD_CHANGED', `Expense head ${before} → ${existing.name}${existing.active ? '' : ' (not in use)'}`);
      return existing;
    }
    const head: ExpenseHead = { id: uid('exh'), name, tallyName: null, group: null, sampledCount: 0, active: true };
    db.expenseHeads.push(head);
    audit(db, actorId, null, 'EXPENSE_HEAD_CHANGED', `Expense head added: ${name}`);
    return head;
  });
}

// ---------------------------------------------------------------------------
// Read models
// ---------------------------------------------------------------------------

/** Every line of the book, oldest first, with the running balance. */
export function officeCashRows(db: Readonly<Database>) {
  let balance = 0;
  return [...db.officeCash].sort(byTime).map((e) => {
    balance = round2(balance + e.cashIn - e.cashOut);
    return { ...e, balance, kindLabel: OFFICE_CASH_KIND_LABEL[e.kind], byName: firstName(db, e.by) };
  });
}
export type OfficeCashRow = ReturnType<typeof officeCashRows>[number];

export const pettyView = (db: Readonly<Database>, v: PettyVoucher) => ({
  ...v,
  head: findHead(db, v.headId),
  createdByName: firstName(db, v.createdBy),
  decidedByName: firstName(db, v.decidedBy),
  statusLabel: PETTY_STATUS_LABEL[v.status],
});
export type PettyView = ReturnType<typeof pettyView>;

const bankName = (db: Readonly<Database>, id: string | null) => (id ? db.bankAccounts.find((b) => b.id === id)?.name ?? id : 'Office cash');

export const contraView = (db: Readonly<Database>, v: ContraVoucher) => ({
  ...v,
  fromName: bankName(db, v.fromBankId),
  toName: bankName(db, v.toBankId),
  typeLabel: CONTRA_TYPE_LABEL[v.type],
  createdByName: firstName(db, v.createdBy),
});
export type ContraView = ReturnType<typeof contraView>;

export const mdCashView = (db: Readonly<Database>, v: MdCashVoucher) => ({ ...v, createdByName: firstName(db, v.createdBy) });
export type MdCashView = ReturnType<typeof mdCashView>;

/** Heads in list order: most-used in the samples first, then by name. */
export const headsInOrder = (db: Readonly<Database>) => [...db.expenseHeads].sort((a, b) => b.sampledCount - a.sampledCount || a.name.localeCompare(b.name));

/** GET /api/office-cash — the balance, the latest lines of the book, the day's movements and the vouchers. */
export function officeCashOverview(db: Readonly<Database> = getDb(), now = new Date()) {
  const rows = officeCashRows(db);
  const today = localDate(now);
  const todays = rows.filter((r) => r.date === today);
  return {
    balance: officeCashBalance(db),
    today,
    inToday: round2(todays.reduce((s, r) => s + r.cashIn, 0)),
    outToday: round2(todays.reduce((s, r) => s + r.cashOut, 0)),
    pettyLimit: db.settings.pettyCashLimit,
    ledgers: { office: db.settings.officeCashLedger, md: db.settings.mdCashLedger },
    rows: rows.reverse().slice(0, 200),
    entries: rows.length,
    petty: [...db.pettyVouchers].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 100).map((v) => pettyView(db, v)),
    pettyWaiting: db.pettyVouchers.filter((v) => v.status === 'AWAITING_APPROVAL').map((v) => pettyView(db, v)),
    mdVouchers: [...db.mdCashVouchers].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 100).map((v) => mdCashView(db, v)),
    contras: [...db.contraVouchers].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 100).map((v) => contraView(db, v)),
    banks: db.bankAccounts,
    heads: headsInOrder(db),
  };
}
export type OfficeCashOverview = ReturnType<typeof officeCashOverview>;

export const listOfficeCash = () => officeCashOverview();
export const listCashLists = () => {
  const db = getDb();
  return { banks: db.bankAccounts, heads: headsInOrder(db) };
};
