// In-memory stand-in for PostgreSQL. Every write goes through `transact`, which works on a
// copy and only commits if the callback returns — the same all-or-nothing guarantee the
// Prisma `$transaction` will give once the Express backend replaces this module.
//
// A1: two companies, each with its own book. One book is open at a time (the company and data mode
// chosen at sign-in or in the header's switcher); each is its own IndexedDB database
// (`choice-erp-book-<CTL|FS>-<demo|real>`), loaded before the first render. `transact` stays synchronous
// over the in-memory book and saves it afterwards (write-behind); other tabs on the same book reload it
// (BroadcastChannel). Users are shared by both companies and live in a shared store per mode
// (`choice-erp-shared-<mode>`), together with invoices one company issued to the other (Incoming).
import { buildDemoSeed } from '../data/demoHistory';
import { SCHEMA_VERSION, cashGuards, defaultBanks, defaultExpenseHeads, emptyOpening, priceGuards, sisterLedgers } from '../data/seed';
import type { CompanyCode, CounterClosing, DataMode, Database, GodownMove, IncomingInvoice, User } from '../types';
import { ApiError } from './errors';
import { idbGet, idbPut } from './idb';
import { newSeries } from './numbering';
import { resetGateRole } from './roles';
import { initialTally } from './tally/mapping';
import { syncOutbox } from './tally/outbox';
import { onOfflineChange } from '../store/network';

// v3: Phase A tables (collections, handovers, closings, discrepancies) + 30-day demo history.
// v4: Phase B audit refs (customer / trip / receipt / batch / closing) and trip-level audit events.
// v5: e-Invoice / e-Way Bill on orders, G2G transfers with delivery challans, distances, e-Way threshold 0.
// v6: real CTL company master (masked GSTIN / PAN / account, plus PAN and bank branch fields) and
//     FR numbering from 03009 (Tally already used FR-03008).
// v7: C1 — loading / load-checked / recheck statuses, security load ticks, trips released by billing,
//     driver cheques, the security user, and Cash & Carry as every customer's default price level.
// v8: C2 — several roles per person (`User.roles`), acting role on audit entries, trip collectors and
//     cash custody, the ₹4,000 change float kept out of the books (counter openings, float counts),
//     responsibility handovers with claimed picks / load checks, and 3-letter product shorthands.
// v9: E — the Purchase role (Divya: Billing + Purchase), suppliers with opening payables, purchase orders
//     with approval, two-step receiving (arrival, godown inspection), supplier bills with the 3-way check,
//     supplier payments, stock-take schedules and blind counts, product groups and the PO approval limit.
// v10: D — trip overrides on the road (added / removed / moved stops, RETURNED_TO_DEPOT orders that keep
//      their invoice and e-Way Bill), parking yards with each vehicle's current yard, taken-from /
//      parked-at yards on every trip and transfer, and the supervisor's yard corrections.
// v11: F — customer e-mail addresses, e-mail settings / templates / notices and the outbox; scanned
//      documents (customer orders, supplier bills) and new-product requests; the SCN / NPR / NTC series;
//      and DEMO receiving note GRN-H0006 (Kerala Cold Chain, unbilled) for the sample supplier invoice.
// v12 (schema 12): A1 — two companies, one IndexedDB book per company and mode instead of one localStorage
//      key; per-company, per-financial-year numbering (CW / CR / CLU, FW / FR / FLU); godowns per company
//      (CTL Main + World Market, FS Main); sister-company ledgers; company tags; opening balances.
//      A v11 localStorage demo is migrated into the CTL demo book once.
// v13 (schema 13): A2 — WM- twins merged into one product with Tally names per godown, brands, categories and
//      dormant items; customer channels (series + default price level) and collection owners. A book saved under
//      schema 12 is rebuilt (demo: the seed; real: the dataset, which must be rebuilt as version 2).
// v14 (schema 14): A3 — price lists per level with dated changes (Lulu added), customer prices and the price history;
//      rate reasons, the price hold (PRICE_HOLD), the invoice discount after tax and the price-guard settings. A book
//      saved under schema 13 is rebuilt (real: the dataset must be rebuilt as version 3).
// v15 (schema 15): A4 — credit notes and return inspections, stock documents (adjustments, write-offs, releases), the office
//      cash book with cash-to-MD, Contra and petty vouchers, banks and expense heads; a closing's `cashHandedToMd` became
//      `cashToOffice` and its free-text expenses became petty vouchers. A book saved under schema 14 is rebuilt (real: the
//      dataset must be rebuilt as version 4, which adds the banks and expense heads).
// v16 (schema 16): A5 — the Tally queue and the simulated Tally per book (`tally`), documents brought in from Tally
//      (`tallyOrigin`), the FROM_TALLY office cash line. A book saved under schema 15 is rebuilt (real: the dataset must be
//      rebuilt as version 5, which adds the checked voucher-type and system-ledger names).
const LEGACY_V11_KEY = 'choice-erp-mvp-db-v11';

export interface BookKey {
  company: CompanyCode;
  mode: DataMode;
}

export const bookName = (k: BookKey) => `choice-erp-book-${k.company}-${k.mode}`;
const sharedName = (mode: DataMode) => `choice-erp-shared-${mode}`;
const sameBook = (a: BookKey, b: BookKey) => a.company === b.company && a.mode === b.mode;

let book: BookKey = { company: 'CTL', mode: 'demo' };
let db: Database | null = null;
/** A book was opened (sign-in / switcher) or set (Reset demo, tests). Until then nothing is saved anywhere. */
let opened = false;
export const bookReady = () => opened;
const listeners = new Set<() => void>();

const notify = () => listeners.forEach((l) => l());

/** The open book. Built from the demo seed on first use when nothing was loaded (the tests). */
export const getDb = (): Readonly<Database> => (db ??= buildDemoSeed(new Date(), book.company));

/** A1: the company and data mode of the open book. */
export const activeBook = (): BookKey => ({ ...book });

// ---------------------------------------------------------------------------
// Shared across both companies (per mode): the users, and invoices issued to the sister company.
// ---------------------------------------------------------------------------

interface SharedState {
  users: User[] | null;
  incoming: IncomingInvoice[];
  /** Godowns handed from one company's book to the other's, until (and after) the receiving book adds them. */
  godownMoves?: GodownMove[];
}
const shared: Record<DataMode, SharedState> = { demo: { users: null, incoming: [] }, real: { users: null, incoming: [] } };

/** A1: godown moves addressed to a company that its book has not added yet. */
export const pendingGodownMoves = (company: CompanyCode = book.company, mode: DataMode = book.mode) =>
  (shared[mode].godownMoves ?? []).filter((m) => m.to === company && !m.applied);

export function pushGodownMove(move: GodownMove) {
  const s = shared[move.mode];
  s.godownMoves = [...(s.godownMoves ?? []).filter((m) => m.id !== move.id), move];
  saveShared(move.mode);
}

export function markGodownMoveApplied(id: string, mode: DataMode = book.mode) {
  const s = shared[mode];
  s.godownMoves = (s.godownMoves ?? []).map((m) => (m.id === id ? { ...m, applied: true } : m));
  saveShared(mode);
}

/** A1: sister-company invoices addressed to the open book's company. */
export const incomingFor = (company: CompanyCode = book.company, mode: DataMode = book.mode) =>
  shared[mode].incoming.filter((i) => i.toCompany === company);

function saveShared(mode: DataMode) {
  void idbPut(sharedName(mode), 'state', shared[mode]).then((ok) => ok && channel?.postMessage({ kind: 'shared', mode, from: TAB }));
}

// ---------------------------------------------------------------------------
// Saving (write-behind) and cross-tab sync
// ---------------------------------------------------------------------------

const TAB = Math.random().toString(36).slice(2);
const channel: BroadcastChannel | null = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('choice-erp-books') : null;

/** The latest version of each book this tab has seen, so switching back never reads a write still in flight. */
const cache = new Map<string, Database>();
let pending: { name: string; value: Database } | null = null;
let writing: Promise<void> | null = null;

function persist() {
  if (!db || !opened) return;
  const name = bookName(book);
  cache.set(name, db);
  pending = { name, value: db };
  writing ??= flush();
}

async function flush() {
  while (pending) {
    const { name, value } = pending;
    pending = null;
    // Quota exceeded or storage blocked: state stays in memory for this tab.
    if (await idbPut(name, 'book', value)) channel?.postMessage({ kind: 'book', name, from: TAB });
  }
  writing = null;
}

/** Resolves once every save so far is stored (tests of the storage layer, switching books). */
/** A5: a read-only look at another company's stored book, for the console's health strip. Null when it was never opened. */
export const peekBook = async (k: BookKey): Promise<Database | null> => {
  const name = bookName(k);
  const b = cache.get(name) ?? (await idbGet<Database>(name, 'book'));
  return b && b.meta?.schema === SCHEMA_VERSION ? b : null;
};

export const flushed = async () => {
  while (writing) await writing;
};

// D (offline mode): while this tab has no connection the "server" is out of reach. Writes are refused
// as a failed request would be (the phone apps queue them in their outbox instead), and changes other
// tabs save are not picked up until the connection is back, as a phone off the network would not see
// them. Coming back online reloads the saved state first, so a replay never writes over newer data.
let offline = false;
let staleWhileOffline = false;

export const OFFLINE_MESSAGE = 'You are offline: nothing was saved. Try again once the connection is back.';

export function setOffline(next: boolean) {
  if (offline === next) return;
  offline = next;
  if (!offline && staleWhileOffline) {
    staleWhileOffline = false;
    void reloadFromStorage();
  }
}

export const isOffline = () => offline;

// The connection state comes from the network store (which no longer imports this module)
onOfflineChange(setOffline);

async function reloadFromStorage() {
  const name = bookName(book);
  const saved = await idbGet<Database>(name, 'book');
  if (saved && bookName(book) === name && saved.meta?.schema === SCHEMA_VERSION) {
    db = withSharedUsers(saved);
    cache.set(name, db);
    notify();
  }
}

channel?.addEventListener('message', (e: MessageEvent<{ kind: string; name?: string; mode?: DataMode; from: string }>) => {
  const msg = e.data;
  if (msg.from === TAB) return;
  if (msg.kind === 'book' && msg.name) {
    cache.delete(msg.name);
    if (msg.name !== bookName(book)) return;
    if (offline) {
      staleWhileOffline = true;
      return;
    }
    void reloadFromStorage();
  } else if (msg.kind === 'shared' && msg.mode) {
    const mode = msg.mode;
    void idbGet<SharedState>(sharedName(mode), 'state').then((s) => {
      if (!s) return;
      shared[mode] = s;
      if (mode === book.mode && db && s.users) db = { ...db, users: s.users };
      notify();
    });
  }
});

// ---------------------------------------------------------------------------
// Transactions
// ---------------------------------------------------------------------------

let afterCommit: (() => void)[] = [];

/** Runs `fn` once the current transaction commits (never if it throws). Outside a transaction: now. */
export function onCommit(fn: () => void) {
  if (inTx) afterCommit.push(fn);
  else fn();
}
let inTx = false;

/** Tables whose rows are documents of one company: each row is stamped with it when saved (gap G1). */
const COMPANY_TABLES = [
  'orders', 'receipts', 'trips', 'transfers', 'damageLogs', 'bills', 'purchaseOrders', 'goodsReceipts', 'purchaseBills',
  'supplierPayments', 'stockCounts', 'scannedDocuments', 'notices', 'emailOutbox', 'audit',
  'creditNotes', 'returnInspections', 'stockDocs', 'officeCash', 'mdCashVouchers', 'contraVouchers', 'pettyVouchers',
] as const satisfies readonly (keyof Database)[];

export function stampCompany(d: Database) {
  const company = d.meta.company;
  for (const t of COMPANY_TABLES) for (const row of d[t] as { companyCode?: CompanyCode }[]) row.companyCode ??= company;
}

export function transact<T>(fn: (draft: Database) => T): T {
  if (offline) throw new ApiError(503, 'OFFLINE', OFFLINE_MESSAGE);
  const draft = structuredClone(getDb()) as Database;
  resetGateRole();
  inTx = true;
  let result: T;
  try {
    result = fn(draft);
  } catch (e) {
    afterCommit = [];
    throw e;
  } finally {
    inTx = false;
  }
  // A5: every document that should reach Tally gets its job here, in this same save. This never throws.
  syncOutbox(draft);
  stampCompany(draft);
  const usersChanged = JSON.stringify(draft.users) !== JSON.stringify(db!.users);
  db = draft;
  persist();
  if (usersChanged) {
    shared[book.mode].users = draft.users;
    saveShared(book.mode);
  }
  const run = afterCommit;
  afterCommit = [];
  run.forEach((f) => f());
  notify();
  return result;
}

/** A1: records an invoice issued to the sister company for its Purchase desk (after the sale commits). */
export function pushIncoming(inv: IncomingInvoice) {
  const s = shared[inv.mode];
  s.incoming = [...s.incoming.filter((i) => i.id !== inv.id), inv];
  saveShared(inv.mode);
  notify();
}

/**
 * Replaces the open book (Reset demo, the tests). The book's company and mode come from its `meta`.
 * A1: also resets the shared users to the seed's, and drops invoices this company issued to the sister
 * (they no longer exist); invoices the sister issued to it stay.
 */
export function resetDb(seed: Database = buildDemoSeed(new Date(), book.company)) {
  book = { company: seed.meta.company, mode: seed.meta.mode };
  opened = true;
  stampCompany(seed);
  db = seed;
  const s = shared[book.mode];
  s.users = seed.users;
  s.incoming = s.incoming.filter((i) => i.fromCompany !== book.company);
  saveShared(book.mode);
  persist();
  notify();
}

export function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// ---------------------------------------------------------------------------
// Opening a book (sign-in, the company switcher)
// ---------------------------------------------------------------------------

const withSharedUsers = (d: Database): Database => {
  const users = shared[d.meta.mode].users;
  return users ? { ...d, users } : d;
};

/**
 * Loads a company's book before the screens use it: the cached / stored book, else (CTL demo) a v11
 * localStorage demo migrated once, else a fresh build — the demo seed, or (real mode) the local dataset.
 */
export async function openBook(next: BookKey, build?: () => Promise<Database>): Promise<Database> {
  await flushed();
  const name = bookName(next);
  const s = await idbGet<SharedState>(sharedName(next.mode), 'state');
  if (s) shared[next.mode] = s;

  let loaded = cache.get(name) ?? (await idbGet<Database>(name, 'book')) ?? null;
  if (loaded && loaded.meta?.schema !== SCHEMA_VERSION) loaded = null;
  let fresh = false;
  if (!loaded && next.company === 'CTL' && next.mode === 'demo') {
    loaded = migrateLegacyV11();
    fresh = !!loaded;
  }
  if (!loaded) {
    loaded = build ? await build() : buildDemoSeed(new Date(), next.company);
    fresh = true;
  }
  if (!shared[next.mode].users) {
    shared[next.mode].users = loaded.users;
    saveShared(next.mode);
  }
  book = { ...next };
  opened = true;
  db = withSharedUsers(loaded);
  if (fresh) {
    stampCompany(db);
    persist();
    await flushed();
    if (loaded.meta.source === 'MIGRATED_V11') removeLegacyV11();
  } else cache.set(name, db);
  notify();
  return db;
}

/** True when the open book is this one. */
export const isOpen = (k: BookKey) => sameBook(k, book);

// ---------------------------------------------------------------------------
// One-off migration: the v11 localStorage demo becomes the CTL demo book
// ---------------------------------------------------------------------------

const legacyStorage = (): Storage | null => {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
};

type A4Tables = 'creditNotes' | 'returnInspections' | 'stockDocs' | 'officeCash' | 'mdCashVouchers' | 'contraVouchers' | 'pettyVouchers' | 'bankAccounts' | 'expenseHeads';
type LegacyV11 = Omit<Database, 'meta' | 'opening' | 'series' | 'tally' | A4Tables> & { series: Record<string, number> };

/**
 * Keeps everything in the v11 demo. Its second godown (Pettah) becomes World Market, so every stock,
 * order and transfer reference holds; invoices continue on CW / CR from the old FW / FR counters; the
 * sister company FS is added as a customer and a supplier. Older keys (v10 and before) were never migrated.
 */
export function migrateV11(old: LegacyV11, now: Date = new Date()): Database {
  const { FW, FR, ...rest } = old.series;
  const fs = old.companies.find((c) => c.code === 'FS');
  const ctl = old.companies.find((c) => c.code === 'CTL') ?? old.companies[0];
  const at = `${new Date(now.getTime() - 30 * 86_400_000).toLocaleDateString('en-CA')}T04:30:00.000Z`;
  const sister = fs ? sisterLedgers({ ...fs, code: 'FS' }, at) : null;
  const migrated: Database = {
    ...old,
    companies: [{ ...ctl, tallyName: 'CHOICE TRADE LINKS' }],
    godowns: old.godowns.map((g) =>
      g.id === 'gdn-ptt'
        ? { ...g, companyId: ctl.id, name: 'World Market', code: 'GDN-WM', active: true, tallyPosting: 'WM_ITEMS' }
        : { ...g, companyId: ctl.id, name: g.id === 'gdn-chk' ? 'Main (Chackai)' : g.name, active: true, tallyPosting: 'MAIN_LOCATION' },
    ),
    customers: sister && !old.customers.some((c) => c.sisterCompany) ? [...old.customers, sister.customer] : old.customers,
    owners: old.owners ?? [],
    suppliers: sister && !old.suppliers.some((x) => x.sisterCompany) ? [...old.suppliers, sister.supplier] : old.suppliers,
    bills: old.bills.map((b) => (b.orderId ? b : { ...b, opening: true })),
    customerPrices: old.customerPrices ?? [],
    priceChanges: old.priceChanges ?? [],
    orders: old.orders.map((o) => ({ ...o, discountAmount: o.discountAmount ?? 0 })),
    // A4: a v11 closing's cash went to the MD, so it is not in the office cash book, which starts empty.
    counterClosings: (old.counterClosings as (CounterClosing & { cashHandedToMd?: number })[]).map(({ cashHandedToMd, ...c }) => ({ ...c, cashToOffice: c.cashToOffice ?? cashHandedToMd ?? c.countedCash })),
    creditNotes: [],
    returnInspections: [],
    stockDocs: [],
    officeCash: [],
    mdCashVouchers: [],
    contraVouchers: [],
    pettyVouchers: [],
    bankAccounts: defaultBanks('CTL'),
    expenseHeads: defaultExpenseHeads(),
    tally: initialTally('CTL', now, { firstBankId: defaultBanks('CTL')[0]?.id }),
    settings: { ...priceGuards('CTL'), ...cashGuards(), ...old.settings, invoicingCompanyCode: 'CTL' },
    series: newSeries('CTL', { ...rest, INST: FW ?? 1, RET: FR ?? 1 }, now),
    meta: { company: 'CTL', mode: 'demo', schema: SCHEMA_VERSION, source: 'MIGRATED_V11', builtAt: null, units: [{ name: 'Kg', decimals: 3 }, { name: 'Nos', decimals: 0 }, { name: 'Pack', decimals: 0 }] },
    opening: emptyOpening(),
  };
  stampCompany(migrated);
  return migrated;
}

function migrateLegacyV11(): Database | null {
  try {
    const raw = legacyStorage()?.getItem(LEGACY_V11_KEY);
    return raw ? migrateV11(JSON.parse(raw) as LegacyV11) : null;
  } catch {
    return null;
  }
}

function removeLegacyV11() {
  try {
    legacyStorage()?.removeItem(LEGACY_V11_KEY);
  } catch {
    // storage blocked: the migrated book is already saved, and a stored book always wins over the old key
  }
}

let counter = 0;
export const uid = (prefix: string) => `${prefix}-${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;
export const nowIso = () => new Date().toISOString();
