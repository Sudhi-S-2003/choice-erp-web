// A1: opening balances import (supervisor, per company) — what the real app needs at go-live. Four CSV files,
// each with a downloadable sample: opening stock per item and godown, customer bill-wise outstandings,
// supplier bill-wise payables, and cash and bank balances. Every row is validated (unknown items, godowns or
// parties are listed and the file is refused until fixed), previewed with totals, then posted as OPENING
// entries and audited. Stock replaces the real-data estimate. Re-importing a kind replaces its earlier opening
// entries, with a confirmation, until the supervisor marks go-live.
import { NO_EXPIRY } from '../data/realBook';
import { round2, round3 } from '../lib/calc';
import { parseCsv, toCsv } from '../lib/csv';
import type { CashBankOpening, Customer, Database, Godown, ItemBatch, OpeningKind, PurchaseBill, StockItem, Supplier } from '../types';
import { DEMO_ACCESS } from '../data/demoAccess';
import { requireAdmin } from './company';
import { getDb, nowIso, transact, uid } from './db';
import { badRequest, conflict } from './errors';
import { syncOpeningCash } from './officeCash';
import { addDays, audit, inr, localDate } from './orders';
import { isWmGodown } from './worldMarket';

export const OPENING_KIND_LABEL: Record<OpeningKind, string> = {
  STOCK: 'Opening stock',
  CUSTOMER_BILLS: 'Customer outstandings',
  SUPPLIER_BILLS: 'Supplier payables',
  CASH_BANK: 'Cash and bank balances',
};

const COLUMNS: Record<OpeningKind, string[]> = {
  STOCK: ['item', 'godown', 'qty', 'rate', 'batch', 'expiry'],
  CUSTOMER_BILLS: ['customer', 'bill_ref', 'bill_date', 'due_date', 'amount'],
  SUPPLIER_BILLS: ['supplier', 'bill_no', 'bill_date', 'due_date', 'amount'],
  CASH_BANK: ['account', 'kind', 'amount'],
};

export interface OpeningRow {
  line: number;
  ok: boolean;
  error: string | null;
  /** What the row will post, for the preview table. */
  cells: string[];
  amount: number;
}

export interface OpeningPreview {
  kind: OpeningKind;
  columns: string[];
  rows: OpeningRow[];
  valid: number;
  invalid: number;
  total: number;
  /** Earlier opening entries of this kind that posting replaces (a re-import). */
  replaces: number;
  /** Why posting is not possible at all (go-live passed, open orders hold estimated stock…). */
  blocked: string | null;
}

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();
const money = (s: string) => Number(s.replace(/[₹,\s]/g, ''));
const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(new Date(s).getTime());

/** A2: also by the WM- stock item name (World Market stock of the product); `wm` says the row named the WM- item. */
function findItem(db: Readonly<Database>, ref: string): { item: StockItem; wm: boolean } | null {
  const k = norm(ref);
  const plain = db.items.find((i) => norm(i.sku) === k) ?? db.items.find((i) => norm(i.tallyName ?? '') === k) ?? db.items.find((i) => norm(i.name) === k);
  if (plain) return { item: plain, wm: false };
  const wm = db.items.find((i) => i.wmTallyName && norm(i.wmTallyName) === k);
  return wm ? { item: wm, wm: true } : null;
}
function findGodown(db: Readonly<Database>, ref: string): Godown | null {
  const k = norm(ref);
  return db.godowns.find((g) => g.active !== false && (norm(g.code) === k || norm(g.name) === k || g.id === ref)) ?? null;
}
function findParty<T extends Customer | Supplier>(rows: readonly T[], ref: string): T | null {
  const k = norm(ref);
  return rows.find((p) => norm(p.code) === k) ?? rows.find((p) => norm(p.tallyName ?? '') === k) ?? rows.find((p) => norm(p.name) === k) ?? null;
}

/** Earlier opening entries of a kind (what a re-import replaces). */
function existing(db: Readonly<Database>, kind: OpeningKind) {
  switch (kind) {
    case 'STOCK':
      return db.batches.filter((b) => b.source === 'OPENING' || b.source === 'ESTIMATE');
    case 'CUSTOMER_BILLS':
      return db.bills.filter((b) => b.opening);
    case 'SUPPLIER_BILLS':
      return db.purchaseBills.filter((b) => b.status === 'OPENING');
    case 'CASH_BANK':
      return db.opening.cashBank;
  }
}

/** What stops a kind from being (re-)posted, or null. */
function blockedReason(db: Readonly<Database>, kind: OpeningKind): string | null {
  if (db.opening.goLiveAt) return `Go-live was marked on ${db.opening.goLiveAt.slice(0, 10)}: opening balances can no longer be imported.`;
  if (kind === 'STOCK') {
    const held = db.batches.filter((b) => (b.source === 'OPENING' || b.source === 'ESTIMATE') && (b.qtyReservedInProgress > 0 || b.qtyQuarantinedDamaged > 0));
    if (held.length) return `${held.length} opening or estimated batch(es) are reserved by open orders or hold damaged stock: finish or cancel those orders first.`;
  }
  if (kind === 'CUSTOMER_BILLS') {
    const ids = new Set(db.bills.filter((b) => b.opening).map((b) => b.id));
    if (db.receipts.some((r) => r.allocations.some((a) => ids.has(a.billId))) || db.bills.some((b) => b.opening && b.pending !== b.amount))
      return 'Collections have already been taken against the opening outstandings: they can no longer be replaced.';
  }
  if (kind === 'SUPPLIER_BILLS') {
    const ids = new Set(db.purchaseBills.filter((b) => b.status === 'OPENING').map((b) => b.id));
    if (db.supplierPayments.some((p) => p.allocations.some((a) => ids.has(a.billId))) || db.purchaseBills.some((b) => b.status === 'OPENING' && b.pending !== b.total))
      return 'Payments have already been made against the opening payables: they can no longer be replaced.';
  }
  return null;
}

interface Parsed {
  preview: OpeningPreview;
  stock: { item: StockItem; godown: Godown; qty: number; rate: number; batch: string; expiry: string }[];
  customerBills: { customer: Customer; ref: string; billDate: string; dueDate: string; amount: number }[];
  supplierBills: { supplier: Supplier; billNo: string; billDate: string; dueDate: string; amount: number }[];
  cashBank: CashBankOpening[];
}

function parseFile(db: Readonly<Database>, kind: OpeningKind, text: string): Parsed {
  const out: Parsed = { preview: { kind, columns: COLUMNS[kind], rows: [], valid: 0, invalid: 0, total: 0, replaces: existing(db, kind).length, blocked: blockedReason(db, kind) }, stock: [], customerBills: [], supplierBills: [], cashBank: [] };
  const grid = parseCsv(text);
  if (!grid.length) throw badRequest('EMPTY_FILE', 'The file is empty: download the sample CSV, replace its rows with yours and upload it again.');
  const header = grid[0].map((h) => norm(h).replace(/[\s-]+/g, '_'));
  const missing = COLUMNS[kind].filter((c, i) => !(kind === 'STOCK' && i >= 4) && !(c === 'due_date') && !header.includes(c));
  if (missing.length) throw badRequest('BAD_HEADER', `${OPENING_KIND_LABEL[kind]}: the first row must name the columns ${COLUMNS[kind].join(', ')} (missing ${missing.join(', ')}).`);
  const col = (r: string[], name: string) => (header.indexOf(name) >= 0 ? (r[header.indexOf(name)] ?? '').trim() : '');
  const today = localDate();
  const seen = new Set<string>();

  grid.slice(1).forEach((r, i) => {
    const line = i + 2;
    const fail = (error: string, cells: string[]) => out.preview.rows.push({ line, ok: false, error, cells, amount: 0 });
    if (kind === 'STOCK') {
      const [itemRef, godownRef, qtyRaw, rateRaw, batchRaw, expiryRaw] = COLUMNS.STOCK.map((c) => col(r, c));
      const cells = [itemRef, godownRef, qtyRaw, rateRaw, batchRaw || 'OPENING', expiryRaw || '—'];
      const found = findItem(db, itemRef);
      const item = found?.item;
      const godown = findGodown(db, godownRef);
      const qty = money(qtyRaw);
      const rate = money(rateRaw || '0');
      if (!item) return fail(`Unknown item “${itemRef}” (use the SKU or the Tally name)`, cells);
      if (!godown) return fail(`Unknown godown “${godownRef}” (use ${db.godowns.filter((g) => g.active !== false).map((g) => g.code).join(' or ')})`, cells);
      // A2: a WM- item is World Market stock; a World Market-only product has no Main Location item.
      if ((found!.wm || item.wmLink === 'WM_ONLY') && !isWmGodown(godown)) return fail(`${item.wmTallyName} is World Market stock: use the World Market godown`, cells);
      if (!Number.isFinite(qty) || qty <= 0) return fail('Quantity must be above 0', cells);
      if (Number(qty.toFixed(item.uomPrecision)) !== qty) return fail(`${item.primaryUom} takes at most ${item.uomPrecision} decimal(s)`, cells);
      if (!Number.isFinite(rate) || rate < 0) return fail('Rate must be 0 or more', cells);
      if (expiryRaw && !isDate(expiryRaw)) return fail('Expiry is YYYY-MM-DD (or blank)', cells);
      const batch = (batchRaw || 'OPENING').toUpperCase();
      const key = `${item.id}|${godown.id}|${batch}`;
      if (seen.has(key)) return fail(`${item.name} batch ${batch} at ${godown.name} is on an earlier line`, cells);
      seen.add(key);
      out.stock.push({ item, godown, qty: round3(qty), rate: round2(rate), batch, expiry: expiryRaw || NO_EXPIRY });
      out.preview.rows.push({ line, ok: true, error: null, cells: [item.name, godown.name, String(qty), rate.toFixed(2), batch, expiryRaw || '—'], amount: round2(qty * rate) });
    } else if (kind === 'CUSTOMER_BILLS' || kind === 'SUPPLIER_BILLS') {
      const isCust = kind === 'CUSTOMER_BILLS';
      const [partyRef, ref, billDate, dueRaw, amountRaw] = COLUMNS[kind].map((c) => col(r, c));
      const cells = [partyRef, ref, billDate, dueRaw || '—', amountRaw];
      const party = isCust ? findParty(db.customers, partyRef) : findParty(db.suppliers, partyRef);
      const amount = money(amountRaw);
      if (!party) return fail(`Unknown ${isCust ? 'customer' : 'supplier'} “${partyRef}” (use the code or the Tally ledger name)`, cells);
      if (!ref) return fail(`Enter the ${isCust ? 'bill reference' : "supplier's bill number"}`, cells);
      if (!isDate(billDate) || billDate > today) return fail('Bill date is YYYY-MM-DD and not in the future', cells);
      if (dueRaw && (!isDate(dueRaw) || dueRaw < billDate)) return fail('Due date is YYYY-MM-DD, on or after the bill date (or blank)', cells);
      if (!Number.isFinite(amount) || amount <= 0) return fail('Amount must be above 0', cells);
      const key = `${party.id}|${norm(ref)}`;
      if (seen.has(key)) return fail(`${ref} for ${party.name} is on an earlier line`, cells);
      seen.add(key);
      if (isCust && db.bills.some((b) => !b.opening && b.customerId === party.id && norm(b.ref) === norm(ref))) return fail(`${ref} is already an invoice in this book`, cells);
      const days = isCust ? (party as Customer).creditDays : (party as Supplier).paymentTermsDays;
      const dueDate = dueRaw || addDays(billDate, days);
      if (isCust) out.customerBills.push({ customer: party as Customer, ref, billDate, dueDate, amount: round2(amount) });
      else out.supplierBills.push({ supplier: party as Supplier, billNo: ref, billDate, dueDate, amount: round2(amount) });
      out.preview.rows.push({ line, ok: true, error: null, cells: [party.name, ref, billDate, dueDate, round2(amount).toFixed(2)], amount: round2(amount) });
    } else {
      const [account, kindRaw, amountRaw] = COLUMNS.CASH_BANK.map((c) => col(r, c));
      const cells = [account, kindRaw, amountRaw];
      const k = kindRaw.toUpperCase();
      const amount = money(amountRaw);
      if (!account) return fail('Name the cash or bank account (as the Tally ledger)', cells);
      if (k !== 'CASH' && k !== 'BANK') return fail('Kind is CASH or BANK', cells);
      if (!Number.isFinite(amount)) return fail('Amount is a number (negative for an overdraft)', cells);
      if (seen.has(norm(account))) return fail(`${account} is on an earlier line`, cells);
      seen.add(norm(account));
      out.cashBank.push({ account, kind: k, amount: round2(amount), asOf: today });
      out.preview.rows.push({ line, ok: true, error: null, cells: [account, k, round2(amount).toFixed(2)], amount: round2(amount) });
    }
  });
  const p = out.preview;
  p.valid = p.rows.filter((x) => x.ok).length;
  p.invalid = p.rows.length - p.valid;
  p.total = round2(p.rows.reduce((s, x) => s + x.amount, 0));
  if (!p.rows.length) throw badRequest('EMPTY_FILE', 'The file has a header but no rows.');
  return out;
}

/** POST /api/opening/:kind/preview — validates every row; nothing is saved. */
export const previewOpening = (kind: OpeningKind, text: string) => parseFile(getDb(), kind, text).preview;

/**
 * GET /api/opening/:kind/sample — a CSV to copy: example rows from this book's masters, showing each way a row may
 * be written (a code or a name; optional cells filled or blank). Every row passes the import's checks; the
 * quantities and amounts are examples, to be replaced before uploading.
 */
export function openingSample(kind: OpeningKind) {
  const db = getDb();
  const today = localDate();
  const billDate = addDays(today, -30);
  const [year, month] = today.split('-').map(Number);
  const fyStart = month >= 4 ? year : year - 1;
  const fy = `${String(fyStart).slice(2)}-${String(fyStart + 1).slice(2)}`;

  const active = db.godowns.filter((g) => g.active !== false);
  const main = active.find((g) => !isWmGodown(g)) ?? active[0];
  const wmGodown = active.find((g) => isWmGodown(g));
  const plainItems = db.items.filter((i) => i.wmLink !== 'WM_ONLY');
  const [item1, item2 = item1] = plainItems;
  const wmItem = db.items.find((i) => i.wmTallyName);
  const customers = db.customers.filter((c) => !c.sisterCompany && c.customerType !== 'WALKIN');
  const [customer1 = db.customers[0], customer2 = customer1] = customers;
  const suppliers = db.suppliers.filter((s) => !s.sisterCompany);
  const [supplier1 = db.suppliers[0], supplier2 = supplier1] = suppliers;

  const rows: Record<OpeningKind, (string | number)[][]> = {
    STOCK: [
      [item1?.sku ?? '', main?.code ?? '', 10, item1?.lastPurchaseRate ?? 0, 'SAMPLE-01', addDays(today, 180)],
      [item2?.tallyName ?? item2?.name ?? '', main?.name ?? '', 25, item2?.lastPurchaseRate ?? 0, '', ''],
      ...(wmItem && wmGodown ? [[wmItem.wmTallyName!, wmGodown.code, 5, wmItem.lastPurchaseRate ?? 0, '', '']] : []),
    ],
    CUSTOMER_BILLS: [
      [customer1?.code ?? '', `${db.series.prefix.INST}-90001/${fy}`, billDate, addDays(billDate, 30), 12500],
      [customer2?.tallyName ?? customer2?.name ?? '', `${db.series.prefix.INST}-90002/${fy}`, billDate, '', 4800.5],
    ],
    SUPPLIER_BILLS: [
      [supplier1?.code ?? '', 'SUP-1001', billDate, addDays(billDate, 30), 25000],
      [supplier2?.tallyName ?? supplier2?.name ?? '', 'SUP-1002', billDate, '', 9750.75],
    ],
    CASH_BANK: [
      ['CASH IN HAND - OFFICE', 'CASH', 25000],
      ['Bank account (Tally ledger name)', 'BANK', 150000],
      ['Overdraft account (Tally ledger name)', 'BANK', -50000],
    ],
  };
  return toCsv(COLUMNS[kind], rows[kind], kind === 'STOCK' ? [null, null, null, 2, null, null] : []);
}

/**
 * POST /api/opening/:kind — posts the file as OPENING entries. A file with any refused row is not posted. A
 * re-import (earlier opening entries of the kind exist) needs `replace: true`.
 */
export function postOpening(kind: OpeningKind, text: string, input: { replace?: boolean }, actorId: string) {
  return transact((db) => {
    requireAdmin(db, actorId, DEMO_ACCESS.openingBalances, 'opening balances');
    const parsed = parseFile(db, kind, text);
    const p = parsed.preview;
    if (p.blocked) throw conflict('OPENING_BLOCKED', p.blocked);
    if (p.invalid) throw badRequest('INVALID_ROWS', `${p.invalid} row(s) are refused: fix them and upload the file again.`);
    if (p.replaces && !input.replace) throw conflict('CONFIRM_REPLACE', `This replaces ${p.replaces} earlier opening entr${p.replaces === 1 ? 'y' : 'ies'} of ${OPENING_KIND_LABEL[kind].toLowerCase()}: confirm to go ahead.`);
    const at = nowIso();
    let detail = '';
    if (kind === 'STOCK') {
      db.batches = db.batches.filter((b) => b.source !== 'OPENING' && b.source !== 'ESTIMATE');
      for (const s of parsed.stock) {
        const b: ItemBatch = {
          id: uid('batch'), itemId: s.item.id, godownId: s.godown.id, batchNumber: s.batch, expiryDate: s.expiry, qtyPhysical: s.qty, qtyReservedInProgress: 0, qtyQuarantinedDamaged: 0, source: 'OPENING',
        };
        db.batches.push(b);
        const item = db.items.find((i) => i.id === s.item.id)!;
        if (s.rate > 0 && !item.lastPurchaseRate) item.lastPurchaseRate = s.rate;
      }
      db.opening.stockEstimated = false;
      detail = `${parsed.stock.length} line(s), value ${inr(p.total)}${p.replaces ? ' — replaced the estimated / earlier opening stock' : ''}`;
    } else if (kind === 'CUSTOMER_BILLS') {
      for (const b of db.bills.filter((x) => x.opening)) {
        const c = db.customers.find((x) => x.id === b.customerId);
        if (c) c.currentOutstanding = round2(c.currentOutstanding - b.pending);
      }
      db.bills = db.bills.filter((b) => !b.opening);
      for (const r of parsed.customerBills) {
        db.bills.push({ id: uid('bill'), customerId: r.customer.id, ref: r.ref, billDate: r.billDate, dueDate: r.dueDate, amount: r.amount, pending: r.amount, orderId: null, opening: true });
        const c = db.customers.find((x) => x.id === r.customer.id)!;
        c.currentOutstanding = round2(c.currentOutstanding + r.amount);
      }
      detail = `${parsed.customerBills.length} bill(s) for ${new Set(parsed.customerBills.map((r) => r.customer.id)).size} customer(s), ${inr(p.total)}`;
    } else if (kind === 'SUPPLIER_BILLS') {
      db.purchaseBills = db.purchaseBills.filter((b) => b.status !== 'OPENING');
      for (const s of db.suppliers) s.openingBalance = 0;
      for (const r of parsed.supplierBills) {
        const bill: PurchaseBill = {
          id: uid('pb'), billRef: `OPENING/${r.supplier.code}/${r.billNo}`, supplierId: r.supplier.id, supplierBillNo: r.billNo, billDate: r.billDate, dueDate: r.dueDate, grnIds: [], lines: [],
          isInterState: false, subtotal: 0, cgstAmount: 0, sgstAmount: 0, igstAmount: 0, roundOff: 0, total: r.amount, supplierTotal: null, flags: [], status: 'OPENING',
          differenceNote: null, acceptedBy: null, acceptedAt: null, acceptedNote: null, pending: r.amount, createdBy: actorId, createdAt: at,
        };
        db.purchaseBills.push(bill);
        const s = db.suppliers.find((x) => x.id === r.supplier.id)!;
        s.openingBalance = round2(s.openingBalance + r.amount);
        if (!s.openingAsOf || r.billDate < s.openingAsOf || s.openingBalance === r.amount) s.openingAsOf = r.billDate;
      }
      detail = `${parsed.supplierBills.length} bill(s) for ${new Set(parsed.supplierBills.map((r) => r.supplier.id)).size} supplier(s), ${inr(p.total)}`;
    } else {
      db.opening.cashBank = parsed.cashBank;
      syncOpeningCash(db, actorId); // A4: the CASH rows are the office cash book's opening lines
      detail = parsed.cashBank.map((c) => `${c.account} ${inr(c.amount)}`).join(', ');
    }
    db.opening.imports.unshift({ id: uid('opn'), kind, rows: p.valid, total: p.total, replaced: p.replaces > 0, at, by: actorId });
    audit(db, actorId, null, 'OPENING_IMPORTED', `${OPENING_KIND_LABEL[kind]} imported as OPENING entries: ${detail}`);
    return p;
  });
}

/** POST /api/opening/go-live — the supervisor locks the opening balances (no more imports). */
export function markGoLive(actorId: string) {
  return transact((db) => {
    requireAdmin(db, actorId, DEMO_ACCESS.openingBalances, 'opening balances');
    if (db.opening.goLiveAt) throw conflict('ALREADY_LIVE', `Go-live was marked on ${db.opening.goLiveAt.slice(0, 10)}.`);
    db.opening.goLiveAt = nowIso();
    db.opening.goLiveBy = actorId;
    audit(db, actorId, null, 'GO_LIVE_MARKED', `Go-live marked: opening balances locked${db.opening.stockEstimated ? ' (stock is still the estimate: no opening stock was imported)' : ''}`);
    return db.opening;
  });
}

/** GET /api/opening — what is in the book now, per kind. */
export function openingStatus() {
  const db = getDb();
  const counts: Record<OpeningKind, { entries: number; total: number }> = {
    STOCK: {
      entries: db.batches.filter((b) => b.source === 'OPENING').length,
      total: round2(db.batches.filter((b) => b.source === 'OPENING').reduce((s, b) => s + b.qtyPhysical * (db.items.find((i) => i.id === b.itemId)?.lastPurchaseRate ?? 0), 0)),
    },
    CUSTOMER_BILLS: { entries: db.bills.filter((b) => b.opening).length, total: round2(db.bills.filter((b) => b.opening).reduce((s, b) => s + b.amount, 0)) },
    SUPPLIER_BILLS: { entries: db.purchaseBills.filter((b) => b.status === 'OPENING').length, total: round2(db.purchaseBills.filter((b) => b.status === 'OPENING').reduce((s, b) => s + b.total, 0)) },
    CASH_BANK: { entries: db.opening.cashBank.length, total: round2(db.opening.cashBank.reduce((s, c) => s + c.amount, 0)) },
  };
  return {
    goLiveAt: db.opening.goLiveAt,
    goLiveBy: db.users.find((u) => u.id === db.opening.goLiveBy)?.fullName ?? null,
    stockEstimated: db.opening.stockEstimated,
    estimatedBatches: db.batches.filter((b) => b.source === 'ESTIMATE').length,
    mode: db.meta.mode,
    counts,
    cashBank: db.opening.cashBank,
    imports: db.opening.imports.map((i) => ({ ...i, byName: db.users.find((u) => u.id === i.by)?.fullName ?? i.by, label: OPENING_KIND_LABEL[i.kind] })),
  };
}
