// A5: the outbox. `syncOutbox` runs inside every `transact()`, on the draft, just before it commits: whatever a save did, each
// document that should reach Tally has its job in that same save (no document without its job, and no code path can forget
// one). It never throws: a problem with Tally must not stop the business, so a job that cannot be built goes to a person.
// Rules from the sync design §6: masters first; a job waits for its dependencies; each sales and credit-note series posts in
// number order; an older queued alteration is superseded by a newer one, a CREATE never is. Only documents created on or after
// the book's sync start are queued, so demo history and imported opening balances are not.
// Must stay free of the app's stateful services (db.ts imports this file).
import type { Database, ParsedVoucher, TallyAction, TallyJob, TallyJobKind, TallyOriginRef } from '../../types';
import { istDate } from '../numbering';
import * as V from './vouchers';
import { TallyProblem, type BuiltVoucher } from './vouchers';
import { parseVoucher } from './xml';

let idCounter = 0;
const jobId = () => `tj-${Date.now().toString(36)}${(idCounter++).toString(36)}`;

/** A job in one of these no longer blocks anything waiting for it. */
const DONE = new Set<TallyJob['state']>(['SYNCED', 'VERIFIED', 'DRIFT', 'RESOLVED', 'SUPERSEDED']);
export const isDone = (j: Pick<TallyJob, 'state'>) => DONE.has(j.state);
/** Waiting to reach Tally: what the "not yet in Tally" count shows. */
export const isPending = (j: Pick<TallyJob, 'state'>) => j.state === 'QUEUED' || j.state === 'HELD' || j.state === 'SENDING' || j.state === 'FAILED' || j.state === 'DLQ';

export interface JobSource {
  kind: TallyJobKind;
  docId: string;
  docNo: string;
  /** When the document came to exist for Tally: compared with the sync start. */
  at: string;
  /** What can still change on it: a new value queues an alteration. */
  key: string;
  origin?: TallyOriginRef | null;
  cancelled?: boolean;
  /** The first job for this document is an alteration: an owner change on a ledger that came with the book. */
  firstAction?: TallyAction;
}

/** Every document that should be in Tally by now, new or old. The scan filters by the sync start. */
export function* jobSources(db: Readonly<Database>): Generator<JobSource> {
  for (const o of db.orders) {
    if (!o.invoiceNo || !o.invoicedAt) continue;
    yield { kind: 'SALES', docId: o.id, docNo: o.invoiceNo, at: o.invoicedAt, origin: o.tallyOrigin, key: `${o.ewayBill?.ewbNo ?? ''}|${o.ewayBill?.vehicleNo ?? ''}|${o.einvoice?.irn ?? ''}` };
  }
  for (const r of db.receipts) yield { kind: 'RECEIPT', docId: r.id, docNo: r.receiptNo, at: r.createdAt, origin: r.tallyOrigin, key: '' };
  for (const b of db.purchaseBills) {
    if (b.status === 'OPENING' || b.status === 'AWAITING_ACCEPTANCE') continue;
    yield { kind: 'PURCHASE', docId: b.id, docNo: b.billRef, at: b.createdAt, origin: b.tallyOrigin, key: b.status === 'CANCELLED' ? 'CANCELLED' : '', cancelled: b.status === 'CANCELLED' };
  }
  for (const p of db.supplierPayments) yield { kind: 'SUPPLIER_PAYMENT', docId: p.id, docNo: p.voucherNo, at: p.createdAt, origin: p.tallyOrigin, key: '' };
  for (const n of db.creditNotes) {
    if (n.status !== 'ISSUED' || !n.cnNo || !n.issuedAt) continue;
    const inspection = n.inspectionId ? db.returnInspections.find((r) => r.id === n.inspectionId) : null;
    yield { kind: 'CREDIT_NOTE', docId: n.id, docNo: n.cnNo, at: n.issuedAt, origin: n.tallyOrigin, key: `${inspection?.status ?? ''}|${n.onAccount}|${n.allocations.length}` };
    if (n.cashRefunded > 0) yield { kind: 'CN_REFUND', docId: n.id, docNo: `${n.cnNo} refund`, at: n.issuedAt, origin: n.tallyOrigin, key: '' };
  }
  for (const t of db.transfers) {
    if (t.status === 'RECEIVED' && t.receivedAt) yield { kind: 'STOCK_TRANSFER', docId: t.id, docNo: t.challanNo, at: t.receivedAt, key: '' };
  }
  for (const d of db.stockDocs) {
    if (d.status === 'POSTED' && d.kind !== 'RELEASE') yield { kind: 'STOCK_DOC', docId: d.id, docNo: d.docNo, at: d.postedAt ?? d.createdAt, origin: d.tallyOrigin, key: '' };
  }
  for (const v of db.pettyVouchers) {
    if (v.status === 'PAID') yield { kind: 'PETTY_CASH', docId: v.id, docNo: v.voucherNo, at: v.paidAt ?? v.createdAt, origin: v.tallyOrigin, key: '' };
  }
  for (const v of db.mdCashVouchers) yield { kind: 'CASH_TO_MD', docId: v.id, docNo: v.voucherNo, at: v.createdAt, origin: v.tallyOrigin, key: '' };
  for (const v of db.contraVouchers) yield { kind: 'CONTRA', docId: v.id, docNo: v.voucherNo, at: v.createdAt, origin: v.tallyOrigin, key: '' };
  // Masters: new ones, and the changes Tally must hear about.
  for (const c of db.customers) {
    if (c.createdAt && c.createdAt > db.tally.baselineAt) yield { kind: 'LEDGER_CUSTOMER', docId: c.id, docNo: c.tallyName ?? c.name, at: c.createdAt, key: c.tallyGroupPending ?? '' };
    else if (c.tallyGroupPending) yield { kind: 'LEDGER_CUSTOMER', docId: c.id, docNo: c.tallyName ?? c.name, at: new Date().toISOString(), key: c.tallyGroupPending, firstAction: 'ALTER' };
  }
  for (const s of db.suppliers) {
    const edited = s.masterEditedAt ?? '';
    if (s.createdAt > db.tally.baselineAt) yield { kind: 'LEDGER_SUPPLIER', docId: s.id, docNo: s.tallyName ?? s.name, at: s.createdAt, key: edited };
    else if (edited > db.tally.baselineAt) yield { kind: 'LEDGER_SUPPLIER', docId: s.id, docNo: s.tallyName ?? s.name, at: edited, key: edited, firstAction: 'ALTER' };
  }
  for (const r of db.productRequests) {
    if (r.status === 'APPROVED' && r.itemId && r.decidedAt && r.decidedAt > db.tally.baselineAt) yield { kind: 'STOCK_ITEM', docId: r.itemId, docNo: r.name, at: r.decidedAt, key: '' };
  }
}

/** Builds the document's frozen payload. Null: it needs no voucher (Tally cannot see it). */
export function buildFor(db: Readonly<Database>, kind: TallyJobKind, docId: string, action: TallyAction): BuiltVoucher | null {
  const find = <T extends { id: string }>(rows: readonly T[]) => {
    const row = rows.find((r) => r.id === docId);
    if (!row) throw new TallyProblem('BUILD_FAILED', `Document ${docId} is not in the book.`);
    return row;
  };
  switch (kind) {
    case 'SALES': return V.salesVoucher(db, find(db.orders), action);
    case 'RECEIPT': return V.receiptVoucher(db, find(db.receipts), action);
    case 'PURCHASE': return V.purchaseVoucher(db, find(db.purchaseBills), action);
    case 'SUPPLIER_PAYMENT': return V.supplierPaymentVoucher(db, find(db.supplierPayments), action);
    case 'CREDIT_NOTE': return V.creditNoteVoucher(db, find(db.creditNotes), action);
    case 'CN_REFUND': return V.refundVoucher(db, find(db.creditNotes), action);
    case 'STOCK_TRANSFER': return V.transferVoucher(db, find(db.transfers), action);
    case 'STOCK_DOC': return V.stockDocVoucher(db, find(db.stockDocs), action);
    case 'PETTY_CASH': return V.pettyVoucher(db, find(db.pettyVouchers), action);
    case 'CASH_TO_MD': return V.cashToMdVoucher(db, find(db.mdCashVouchers), action);
    case 'CONTRA': return V.contraVoucher(db, find(db.contraVouchers), action);
    case 'LEDGER_CUSTOMER': return V.customerMaster(db, find(db.customers), action);
    case 'LEDGER_SUPPLIER': return V.supplierMaster(db, find(db.suppliers), action);
    case 'STOCK_ITEM': return V.itemMaster(db, find(db.items), action);
    case 'WM_ITEM': return V.wmItemMaster(db, find(db.items), action);
  }
}

const refOf = (kind: TallyJobKind, docId: string) => `${kind}:${docId}`;
const isMaster = (k: TallyJobKind) => k === 'LEDGER_CUSTOMER' || k === 'LEDGER_SUPPLIER' || k === 'STOCK_ITEM' || k === 'WM_ITEM';

/** Latest job per document. */
function latestByRef(db: Readonly<Database>) {
  const map = new Map<string, TallyJob>();
  for (const j of db.tally.jobs) {
    const cur = map.get(j.ref);
    if (!cur || j.seq > cur.seq) map.set(j.ref, j);
  }
  return map;
}

function newJob(db: Database, s: Pick<JobSource, 'kind' | 'docId' | 'docNo' | 'at'>, action: TallyAction, key: string, now: Date): TallyJob {
  return {
    id: jobId(),
    seq: db.tally.nextSeq++,
    ref: refOf(s.kind, s.docId),
    kind: s.kind,
    action,
    lane: isMaster(s.kind) ? 'MASTER' : 'VOUCHER',
    docId: s.docId,
    docNo: s.docNo,
    docDate: istDate(new Date(s.at)),
    party: null,
    seriesKey: null,
    seriesNo: null,
    dependsOn: [],
    payload: { voucherType: null, xml: '' },
    key,
    state: 'QUEUED',
    heldReason: null,
    attempts: 0,
    nextAttemptAt: null,
    outcomeUnknown: false,
    errorCode: null,
    errorText: null,
    problem: null,
    tallyIds: null,
    compareTo: null,
    origin: 'APP',
    createdAt: now.toISOString(),
    leasedAt: null,
    syncedAt: null,
    verifiedAt: null,
    history: [],
  };
}

/** Puts the build result (or the problem it hit) on the job. False: no voucher needed. */
export function applyBuild(db: Database, j: TallyJob, latest: Map<string, TallyJob>, now: Date): boolean {
  try {
    const b = buildFor(db, j.kind, j.docId, j.action);
    if (!b) return false;
    Object.assign(j, { payload: { voucherType: b.voucherType, xml: b.xml }, docNo: b.docNo, docDate: b.docDate, party: b.party, errorCode: null, errorText: null, problem: null });
    if (j.action === 'CREATE') Object.assign(j, { seriesKey: b.seriesKey, seriesNo: b.seriesNo });
    const deps = new Set(j.dependsOn);
    for (const m of b.masters) {
      if (m.startsWith('WM_ITEM:')) ensureWmJob(db, m.slice('WM_ITEM:'.length), latest, now);
      const dep = latest.get(m);
      if (dep) deps.add(dep.id);
    }
    for (const p of b.parents) {
      const dep = latest.get(p);
      if (dep) deps.add(dep.id);
    }
    j.dependsOn = [...deps].filter((d) => d !== j.id);
    return true;
  } catch (e) {
    const problem = e instanceof TallyProblem ? e : null;
    Object.assign(j, {
      state: 'DLQ',
      errorCode: problem?.code ?? 'BUILD_FAILED',
      errorText: e instanceof Error ? e.message : String(e),
      problem: problem?.subject ?? null,
    });
    j.history.push({ at: now.toISOString(), outcome: 'NOT_SENT', code: j.errorCode, text: `Pre-flight check: ${j.errorText}`, by: null });
    return true;
  }
}

/** A product with World Market stock and no WM- item in Tally: its item goes first, with the main item's unit, HSN and GST rate. */
function ensureWmJob(db: Database, itemId: string, latest: Map<string, TallyJob>, now: Date) {
  const ref = refOf('WM_ITEM', itemId);
  if (latest.has(ref)) return;
  const item = db.items.find((i) => i.id === itemId);
  if (!item) return;
  const j = newJob(db, { kind: 'WM_ITEM', docId: itemId, docNo: `${db.tally.mapping.wmPrefix}${item.tallyName ?? item.name}`, at: now.toISOString() }, 'CREATE', '', now);
  applyBuild(db, j, latest, now);
  db.tally.jobs.push(j);
  latest.set(ref, j);
}

function createFor(db: Database, s: JobSource, action: TallyAction, latest: Map<string, TallyJob>, now: Date) {
  const prev = latest.get(refOf(s.kind, s.docId));
  // An older alteration still waiting is replaced by this one; a CREATE is never replaced, so this one waits behind it.
  if (prev && action !== 'CREATE') {
    for (const old of db.tally.jobs) {
      if (old.ref === prev.ref && old.action !== 'CREATE' && (old.state === 'QUEUED' || old.state === 'HELD' || old.state === 'FAILED' || old.state === 'DLQ')) {
        old.state = 'SUPERSEDED';
        old.history.push({ at: now.toISOString(), outcome: 'NOT_SENT', code: null, text: 'Replaced by a newer alteration before it was sent.', by: null });
      }
    }
  }
  const j = newJob(db, s, action, s.key, now);
  const anchor = prev ? db.tally.jobs.filter((o) => o.ref === prev.ref && o.state !== 'SUPERSEDED').sort((a, b) => b.seq - a.seq)[0] : null;
  if (anchor) j.dependsOn.push(anchor.id);
  if (!applyBuild(db, j, latest, now)) return;
  db.tally.jobs.push(j);
  latest.set(j.ref, j);
}

/** A brought-in document is already in Tally: it gets its job as SYNCED, linked to that voucher, and is never queued back. */
function linkBroughtIn(db: Database, s: JobSource, latest: Map<string, TallyJob>, now: Date) {
  const origin = s.origin!;
  const voucher = db.tally.sim.vouchers.find((v) => v.id === origin.voucherId);
  const j = newJob(db, s, 'CREATE', s.key, now);
  try {
    const b = buildFor(db, s.kind, s.docId, 'CREATE');
    if (b) Object.assign(j, { payload: { voucherType: b.voucherType, xml: b.xml }, docNo: b.docNo, docDate: b.docDate, party: b.party, seriesKey: b.seriesKey, seriesNo: b.seriesNo });
  } catch {
    j.payload = { voucherType: voucher?.parsed.voucherType ?? null, xml: '' };
  }
  Object.assign(j, {
    state: 'SYNCED',
    origin: 'BROUGHT_IN',
    syncedAt: now.toISOString(),
    compareTo: voucher?.parsed ?? null,
    tallyIds: voucher ? { masterId: voucher.masterId, alterId: voucher.alterId, guid: voucher.guid } : { masterId: origin.masterId, alterId: 0, guid: '' },
  });
  j.history.push({ at: now.toISOString(), outcome: 'BROUGHT_IN', code: null, text: `Brought in from Tally voucher ${origin.number ?? origin.masterId}: already in Tally, never sent.`, by: origin.by });
  db.tally.jobs.push(j);
  latest.set(j.ref, j);
}

/** Runs inside `transact`, on the draft. Cheap: documents before the sync start drop out on one string comparison. */
export function syncOutbox(db: Database, now: Date = new Date()) {
  if (!db.tally) return;
  const latest = latestByRef(db);
  const start = db.tally.syncStart;
  for (const s of jobSources(db)) {
    if (s.at < start && !s.origin) continue;
    const prev = latest.get(refOf(s.kind, s.docId));
    if (!prev) {
      if (s.origin) linkBroughtIn(db, s, latest, now);
      else if (!s.cancelled) createFor(db, s, s.firstAction ?? 'CREATE', latest, now);
    } else if (s.cancelled && prev.action !== 'CANCEL') createFor(db, s, 'CANCEL', latest, now);
    else if (prev.key !== s.key && !s.cancelled) createFor(db, s, 'ALTER', latest, now);
  }
  // A pending group move that was taken back before it reached Tally.
  for (const j of db.tally.jobs) {
    if (j.kind === 'LEDGER_CUSTOMER' && j.action === 'ALTER' && (j.state === 'QUEUED' || j.state === 'HELD')) {
      const c = db.customers.find((x) => x.id === j.docId);
      if (c && !c.tallyGroupPending) {
        j.state = 'SUPERSEDED';
        j.history.push({ at: now.toISOString(), outcome: 'NOT_SENT', code: null, text: 'The owner change was taken back before it was sent.', by: null });
      }
    }
  }
  refreshHolds(db);
}

/** Works out which waiting jobs are held, and why. */
export function refreshHolds(db: Database) {
  const t = db.tally;
  const byId = new Map(t.jobs.map((j) => [j.id, j]));
  const lowest = new Map<string, { no: number; docNo: string }>();
  for (const j of t.jobs) {
    if (j.seriesKey == null || j.seriesNo == null || j.action !== 'CREATE' || isDone(j)) continue;
    const cur = lowest.get(j.seriesKey);
    if (!cur || j.seriesNo < cur.no) lowest.set(j.seriesKey, { no: j.seriesNo, docNo: j.docNo });
  }
  for (const j of t.jobs) {
    if (j.state !== 'QUEUED' && j.state !== 'HELD') continue;
    let reason: string | null = null;
    for (const id of j.dependsOn) {
      const dep = byId.get(id);
      if (dep && !isDone(dep)) {
        reason = `Waits for ${dep.docNo}`;
        break;
      }
    }
    if (!reason && j.seriesKey != null && j.seriesNo != null && j.action === 'CREATE') {
      const low = lowest.get(j.seriesKey);
      if (low && low.no < j.seriesNo) reason = `Waits for ${low.docNo}: this series posts in number order`;
    }
    if (!reason && t.sim.backup) reason = 'Tally backup window: nothing is sent until it ends';
    j.state = reason ? 'HELD' : 'QUEUED';
    j.heldReason = reason;
  }
}

/** The job to send next: masters first, then oldest. `ignoreBackoff`: a person pressed Send next. */
export function nextJob(db: Readonly<Database>, now: Date, ignoreBackoff = false): TallyJob | null {
  let best: TallyJob | null = null;
  for (const j of db.tally.jobs) {
    if (j.state !== 'QUEUED') continue;
    if (!ignoreBackoff && j.nextAttemptAt && j.nextAttemptAt > now.toISOString()) continue;
    if (!best || (j.lane === 'MASTER' && best.lane !== 'MASTER') || (j.lane === best.lane && j.seq < best.seq)) best = j;
  }
  return best;
}

export const parsedOf = (j: TallyJob): ParsedVoucher | null => {
  if (j.compareTo) return j.compareTo;
  if (!j.payload.xml.startsWith('<VOUCHER')) return null;
  return parseVoucher(j.payload.xml);
};
