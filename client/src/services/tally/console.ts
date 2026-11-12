// A5: the Tally sync console's service: read models and commands. The supervisor runs it, the MD views it read-only, and everyone
// else sees only the chip. Stock Journal values are at cost, so nothing here (and no audit entry) goes to anyone else: A3's rule
// that billing never sees cost holds. Every person's step is audited; chips carry no values.
// SIMULATED: nothing is sent to Tally. This whole folder is pure data handling: no network, no ports (a test guards it).
import { round2 } from '../../lib/calc';
import type { Database, ParsedVoucher, SimVoucher, TallyDifference, TallyDirectKind, TallyJob, TallyJobKind, TallyJobState, TallyLane, TallyMapping, TenderMode } from '../../types';
import { activeBook, getDb, peekBook, transact } from '../db';
import { badRequest, conflict, notFound } from '../errors';
import { audit, inr } from '../orders';
import { DEMO_ACCESS } from '../../data/demoAccess';
import { requirePermission } from '../roles';
import { noteSchema, parse } from '../schemas';
import { bringInto, reasonOf } from './bringIn';
import { connectorStep, requeueAfterOutage, tallyHealth } from './connector';
import { DirectEntryUnavailable, simEnterDirect } from './direct';
import { customerLedger, stockItemAt, supplierLedger } from './mapping';
import { applyBuild, buildFor, isDone, isPending, refreshHolds } from './outbox';
import { hasUnreadChanges, readFromTally, runNightly } from './reconcile';
import { simEditVoucher } from './simulator';
import { esc, importEnvelope, parseVoucher, plainLines, voucherTotal } from './xml';

export const SIMULATED_BANNER = 'Simulated: nothing is sent to Tally';
export const XML_HONESTY = 'This XML follows the client’s real vouchers, but whether Tally accepts it is unproven until the write test on a test copy.';

const requireConsole = (db: Readonly<Database>, actorId: string) => requirePermission(db as Database, actorId, DEMO_ACCESS.tallyView, 'Only the supervisor and the MD see the Tally sync.');
const requireRunner = (db: Database, actorId: string) => requirePermission(db, actorId, DEMO_ACCESS.tallyRun, 'Only the supervisor runs the Tally sync; the MD views it.');

const KIND_LABEL: Record<TallyJobKind, string> = {
  LEDGER_CUSTOMER: 'Customer ledger', LEDGER_SUPPLIER: 'Supplier ledger', STOCK_ITEM: 'Stock item', WM_ITEM: 'World Market item', SALES: 'Sales invoice', RECEIPT: 'Receipt', PURCHASE: 'Supplier bill', SUPPLIER_PAYMENT: 'Supplier payment',
  CREDIT_NOTE: 'Credit note', CN_REFUND: 'Refund on a credit note', STOCK_TRANSFER: 'Godown transfer', STOCK_DOC: 'Stock adjustment or write-off', PETTY_CASH: 'Petty cash', CASH_TO_MD: 'Cash to the MD', CONTRA: 'Contra',
};
export const STATE_LABEL: Record<TallyJobState, string> = { QUEUED: 'Queued', HELD: 'Held', SENDING: 'Sending', SYNCED: 'In Tally', VERIFIED: 'Verified', FAILED: 'Failed', DLQ: 'Needs a person', DRIFT: 'Differs', SUPERSEDED: 'Replaced', RESOLVED: 'Resolved with a note' };
const STATES: TallyJobState[] = ['QUEUED', 'HELD', 'SENDING', 'SYNCED', 'VERIFIED', 'FAILED', 'DLQ', 'DRIFT', 'SUPERSEDED', 'RESOLVED'];

/** What a person should do about each problem, in plain words. */
const HOW_TO_FIX: Partial<Record<NonNullable<TallyJob['errorCode']>, string>> = {
  UNKNOWN_LEDGER: 'The name in the app no longer matches Tally. Enter the name Tally holds (Fix mapping and retry).',
  UNKNOWN_ITEM: 'The name in the app no longer matches Tally. Enter the name Tally holds (Fix mapping and retry).',
  NO_TALLY_NAME: 'Set the Tally name, then this job goes (Fix mapping and retry).',
  UNKNOWN_UNIT: 'The unit is not in this company’s Tally. Correct the unit, or resolve this with a note.',
  DATE_LOCKED: 'Ask accounts to open the period in Tally, then Retry.',
  DUPLICATE_NUMBER: 'Someone used this number directly in Tally. Settle that entry under Differences, then Retry.',
  DUPLICATE_LEFT_OUT: 'That entry is already settled, so nothing is left to do under Differences. Accounts renumbers or deletes it in Tally, then Retry. Or resolve this job with a note.',
  AMOUNT_MISMATCH: 'The document’s stored figures do not match its own arithmetic, so it was not sent. Tell the developer.',
  BUILD_FAILED: 'The voucher could not be built. Tell the developer.',
  VOUCHER_MISSING: 'The voucher is gone from Tally. Re-send it from Differences, or resolve this with a note.',
};

// ---------------------------------------------------------------------------
// Chips: everyone sees these. No values, no names, only a word.
// ---------------------------------------------------------------------------

export interface TallyChipView {
  label: string;
  tone: 'slate' | 'emerald' | 'amber' | 'rose';
}

const chipFor = (s: TallyJobState): TallyChipView | null => {
  switch (s) {
    case 'QUEUED': case 'HELD': case 'SENDING': return { label: 'Queued', tone: 'slate' };
    case 'SYNCED': case 'VERIFIED': return { label: 'In Tally', tone: 'emerald' };
    case 'FAILED': case 'DLQ': return { label: 'Failed: see supervisor', tone: 'rose' };
    case 'DRIFT': return { label: 'Differs from Tally: see supervisor', tone: 'amber' };
    case 'RESOLVED': return { label: 'Settled by supervisor', tone: 'slate' };
    case 'SUPERSEDED': return null;
  }
};

/** Document → chip. A document from before the sync start has no job, so no chip. */
export function tallyChips(): Record<string, TallyChipView> {
  const best = new Map<string, TallyJob>();
  for (const j of getDb().tally.jobs) {
    if (j.state === 'SUPERSEDED') continue;
    const cur = best.get(j.ref);
    if (!cur || j.seq > cur.seq) best.set(j.ref, j);
  }
  const out: Record<string, TallyChipView> = {};
  for (const [ref, j] of best) {
    const chip = chipFor(j.state);
    if (chip) out[ref] = chip;
  }
  return out;
}

/** The dashboard's small count for the supervisor and the MD. */
export function notYetInTally(actorId: string) {
  const db = getDb();
  requireConsole(db, actorId);
  const jobs = db.tally.jobs.filter(isPending);
  return { count: jobs.filter((j) => j.lane === 'VOUCHER').length, masters: jobs.filter((j) => j.lane === 'MASTER').length, needsPerson: db.tally.jobs.filter((j) => j.state === 'DLQ' || j.state === 'FAILED').length, differences: db.tally.differences.filter((d) => d.state === 'OPEN').length };
}

// ---------------------------------------------------------------------------
// Read models
// ---------------------------------------------------------------------------

const firstName = (db: Readonly<Database>, id: string | null) => (id ? db.users.find((u) => u.id === id)?.fullName.split(' (')[0] ?? id : '');

const jobRow = (j: TallyJob) => ({
  id: j.id, ref: j.ref, kind: j.kind, kindLabel: KIND_LABEL[j.kind], action: j.action, lane: j.lane, docNo: j.docNo, docDate: j.docDate, party: j.party, voucherType: j.payload.voucherType, state: j.state, stateLabel: STATE_LABEL[j.state], heldReason: j.heldReason,
  attempts: j.attempts, errorCode: j.errorCode, errorText: j.errorText, howToFix: j.errorCode ? HOW_TO_FIX[j.errorCode] ?? null : null, problem: j.problem, origin: j.origin, createdAt: j.createdAt, syncedAt: j.syncedAt, seq: j.seq,
});
export type TallyJobRow = ReturnType<typeof jobRow>;

function diffView(db: Readonly<Database>, d: TallyDifference) {
  const job = d.jobRef ? [...db.tally.jobs].filter((j) => j.ref === d.jobRef && j.lane === 'VOUCHER').sort((a, b) => b.seq - a.seq)[0] ?? null : null;
  const app = job ? parseVoucherSafe(job) : null;
  const v = db.tally.sim.vouchers.find((x) => x.id === d.voucherId) ?? null;
  const shown = d.state === 'OPEN' ? v?.parsed ?? d.tally : d.tally;
  return {
    ...d,
    settledByName: firstName(db, d.settledBy),
    kindLabel: d.kind === 'EDITED' ? 'Edited in Tally' : d.kind === 'DELETED' ? 'Missing from Tally' : 'Entered only in Tally',
    editNote: v?.editNote ?? null,
    tallyTotal: voucherTotal(shown),
    appTotal: app ? voucherTotal(app) : null,
    appLines: app ? plainLines(app) : null,
    tallyLines: plainLines(shown),
    jobId: job?.id ?? null,
  };
}
export type TallyDifferenceView = ReturnType<typeof diffView>;

const parseVoucherSafe = (j: TallyJob): ParsedVoucher | null => (j.payload.xml.startsWith('<VOUCHER') ? parseVoucher(j.payload.xml) : j.compareTo);

/** What to call a voucher in the simulated Tally: its number, else the app's number for it. Receipts and payments carry none in Tally. */
function voucherName(db: Readonly<Database>, v: SimVoucher) {
  if (v.parsed.number) return v.parsed.number;
  const job = [...db.tally.jobs].sort((a, b) => b.seq - a.seq).find((j) => j.lane === 'VOUCHER' && j.tallyIds?.masterId === v.masterId);
  return job?.docNo ?? 'Entered in Tally';
}

const average = (ns: number[]) => (ns.length ? ns.reduce((a, b) => a + b, 0) / ns.length : null);

/** GET /api/tally/console */
export function tallyConsole(actorId: string, now: Date = new Date()) {
  const db = getDb();
  requireConsole(db, actorId);
  const t = db.tally;
  const counts = Object.fromEntries(STATES.map((s) => [s, 0])) as Record<TallyJobState, number>;
  const lanes: Record<TallyLane, number> = { MASTER: 0, VOUCHER: 0 };
  let oldest: string | null = null;
  for (const j of t.jobs) {
    counts[j.state] += 1;
    if (isPending(j)) {
      lanes[j.lane] += 1;
      if (!oldest || j.createdAt < oldest) oldest = j.createdAt;
    }
  }
  const delays = t.jobs.filter((j) => j.syncedAt && j.origin === 'APP').map((j) => new Date(j.syncedAt!).getTime() - new Date(j.createdAt).getTime());
  const health = tallyHealth(db);
  const needsPerson = t.jobs.filter((j) => j.state === 'DLQ' || j.state === 'FAILED').sort((a, b) => a.seq - b.seq).map(jobRow);
  return {
    banner: SIMULATED_BANNER,
    xmlHonesty: XML_HONESTY,
    company: db.meta.company,
    tallyCompany: t.mapping.company,
    mode: db.meta.mode,
    health: {
      connector: true,
      reachable: health.reachable,
      companyOpen: health.companyOpen,
      backup: health.backup,
      paused: t.paused,
      locked: t.sim.lockedUpTo,
      lastSendAt: t.lastSendAt,
      lastReadAt: t.lastReadAt,
      text: health.text,
    },
    armed: { renameNextLedger: t.sim.renameNextLedger, duplicateNext: t.sim.duplicateNext, loseNextReply: t.sim.loseNextReply },
    syncStart: t.syncStart,
    counts,
    lanes,
    oldestAgeMs: oldest ? now.getTime() - new Date(oldest).getTime() : null,
    averageDelayMs: average(delays),
    needsPerson,
    queue: t.jobs.filter((j) => !isDone(j) && j.state !== 'DLQ' && j.state !== 'FAILED').sort((a, b) => (a.lane === b.lane ? a.seq - b.seq : a.lane === 'MASTER' ? -1 : 1)).slice(0, 200).map(jobRow),
    recent: [...t.jobs].filter((j) => isDone(j)).sort((a, b) => b.seq - a.seq).slice(0, 50).map(jobRow),
    differences: [...t.differences].sort((a, b) => Number(b.state === 'OPEN') - Number(a.state === 'OPEN') || b.foundAt.localeCompare(a.foundAt)).slice(0, 100).map((d) => diffView(db, d)),
    nightly: t.nightly,
    tallyVouchers: t.sim.vouchers.filter((v) => !v.deleted && v.origin === 'IMPORT').length,
    tallyDirect: t.sim.vouchers.filter((v) => !v.deleted && v.origin === 'DIRECT').length,
    editable: [...t.sim.vouchers].filter((v) => !v.deleted && !v.cancelled).slice(-30).reverse().map((v) => ({ id: v.id, label: `${voucherName(db, v)} · ${v.parsed.voucherType} · ${inr(voucherTotal(v.parsed))}` })),
    mapping: t.mapping,
    systemLedgers: { discount: db.settings.discountLedger, freight: db.settings.freightLedger, officeCash: db.settings.officeCashLedger, mdCash: db.settings.mdCashLedger },
    banks: db.bankAccounts.map((b) => ({ id: b.id, name: b.name, active: b.active })),
    units: db.meta.units,
  };
}
export type TallyConsoleView = ReturnType<typeof tallyConsole>;

/** GET /api/tally/search?q=: by document number, party or ERP reference. */
export function tallySearch(q: string, actorId: string) {
  const db = getDb();
  requireConsole(db, actorId);
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return db.tally.jobs
    .filter((j) => words.every((w) => `${j.docNo} ${j.party ?? ''} ${j.docId} ${j.ref} ${KIND_LABEL[j.kind]}`.toLowerCase().includes(w)))
    .sort((a, b) => b.seq - a.seq)
    .slice(0, 50)
    .map(jobRow);
}

/** GET /api/tally/jobs/:id: the voucher as plain lines, the exact XML, and the document's whole history. */
export function tallyJob(id: string, actorId: string) {
  const db = getDb();
  requireConsole(db, actorId);
  const j = db.tally.jobs.find((x) => x.id === id);
  if (!j) throw notFound(`Tally job ${id}`);
  const parsed = j.payload.xml.startsWith('<VOUCHER') ? parseVoucher(j.payload.xml) : j.compareTo;
  const byId = new Map(db.tally.jobs.map((x) => [x.id, x]));
  return {
    ...jobRow(j),
    xml: j.payload.xml ? envelopeFor(db, j) : '',
    plain: parsed ? plainLines(parsed) : [],
    total: parsed ? voucherTotal(parsed) : null,
    tallyIds: j.tallyIds,
    dependsOn: j.dependsOn.map((d) => byId.get(d)).filter((x): x is TallyJob => !!x).map((x) => ({ id: x.id, docNo: x.docNo, state: x.state, stateLabel: STATE_LABEL[x.state] })),
    history: db.tally.jobs.filter((x) => x.ref === j.ref).sort((a, b) => a.seq - b.seq).flatMap((x) => x.history.map((h) => ({ ...h, action: x.action, byName: firstName(db, h.by) }))),
    honesty: XML_HONESTY,
  };
}
export type TallyJobView = ReturnType<typeof tallyJob>;

const envelopeFor = (db: Readonly<Database>, j: TallyJob) => importEnvelope(db.tally.mapping.company, j.lane === 'MASTER' ? 'All Masters' : 'Vouchers', j.payload.xml);

/** GET /api/tally/xml: one job, or every voucher of a date range, in one import file. */
export function tallyXml(input: { jobId?: string; from?: string; to?: string }, actorId: string) {
  const db = getDb();
  requireConsole(db, actorId);
  if (input.jobId) {
    const j = db.tally.jobs.find((x) => x.id === input.jobId);
    if (!j) throw notFound(`Tally job ${input.jobId}`);
    if (!j.payload.xml) throw conflict('NO_XML', 'This job has no XML: it failed the pre-flight check.');
    return { filename: `tally-${db.meta.company}-${j.docNo.replace(/[^A-Za-z0-9-]+/g, '_')}.xml`, xml: envelopeFor(db, j), count: 1 };
  }
  const { from, to } = input;
  if (!from || !to || from > to) throw badRequest('DATE_RANGE', 'Choose a from date and a to date.');
  const jobs = db.tally.jobs.filter((j) => j.lane === 'VOUCHER' && j.docDate >= from && j.docDate <= to && j.state !== 'SUPERSEDED' && j.payload.xml).sort((a, b) => a.seq - b.seq);
  if (!jobs.length) throw conflict('NOTHING', 'No voucher falls in those dates.');
  return { filename: `tally-${db.meta.company}-${from}-to-${to}.xml`, xml: importEnvelope(db.tally.mapping.company, 'Vouchers', jobs.map((j) => j.payload.xml).join('')), count: jobs.length };
}

/** The sister company's queue, read from its stored book. It only moves while that book is open. */
export async function tallySister(actorId: string) {
  requireConsole(getDb(), actorId);
  const open = activeBook();
  const other = await peekBook({ company: open.company === 'CTL' ? 'FS' : 'CTL', mode: open.mode });
  if (!other?.tally) return null;
  const h = tallyHealth(other);
  return {
    company: other.meta.company,
    tallyCompany: other.tally.mapping.company,
    reachable: h.reachable,
    companyOpen: h.companyOpen,
    backup: h.backup,
    paused: other.tally.paused,
    pending: other.tally.jobs.filter(isPending).length,
    needsPerson: other.tally.jobs.filter((j) => j.state === 'DLQ' || j.state === 'FAILED').length,
    lastSendAt: other.tally.lastSendAt,
    lastReadAt: other.tally.lastReadAt,
  };
}

// ---------------------------------------------------------------------------
// The connector: runs by itself, slowly; or a step at a time
// ---------------------------------------------------------------------------

/** One step of the worker (called on a timer by the app): nothing is written when there is nothing to do. */
export function tallyTick(now: Date = new Date()) {
  const d = getDb();
  if (!d.tally) return null;
  // Pause stops sending, not reading: what changed in Tally still shows up.
  if (d.tally.paused) {
    if (!hasUnreadChanges(d)) return null;
    return transact((db) => {
      readFromTally(db, now);
      return 'READ';
    });
  }
  const health = tallyHealth(d);
  const sending = d.tally.jobs.some((j) => j.state === 'SENDING');
  const failed = d.tally.jobs.some((j) => j.state === 'FAILED');
  // While Tally is away and a job has already failed, the queue just waits: no writes, no retries.
  const waiting = !health.backup && !(health.code && failed) && d.tally.jobs.some((j) => j.state === 'QUEUED' && (!j.nextAttemptAt || j.nextAttemptAt <= now.toISOString()));
  const backAgain = !health.code && failed && d.tally.jobs.some((j) => j.state === 'FAILED' && j.errorCode && ['TALLY_DOWN', 'COMPANY_NOT_OPEN', 'NO_REPLY'].includes(j.errorCode));
  if (!sending && !waiting && !backAgain && !hasUnreadChanges(d)) return null;
  return transact((db) => {
    const step = connectorStep(db, now);
    if (hasUnreadChanges(db)) readFromTally(db, now);
    return step.did;
  });
}

export function setPaused(paused: boolean, actorId: string) {
  return transact((db) => {
    requireRunner(db, actorId);
    db.tally.paused = paused;
    audit(db, actorId, null, 'TALLY_PAUSED', paused ? 'Tally sync paused: nothing goes until Resume or Send next.' : 'Tally sync resumed.');
    return paused;
  });
}

/** A person pressed Send next: one job, all the way, for following it step by step. */
export function sendNext(actorId: string, now: Date = new Date()) {
  return transact((db) => {
    requireRunner(db, actorId);
    const step = connectorStep(db, now, { finishNow: true });
    readFromTally(db, now);
    if (step.did === 'NOTHING' || step.did === 'WAITING') return { did: step.did, text: step.why };
    const j = step.job!;
    return { did: step.did, text: `${j.docNo}: ${STATE_LABEL[j.state]}${j.errorText ? `. ${j.errorText}` : ''}`, jobId: j.id };
  });
}

// ---------------------------------------------------------------------------
// The simulated Tally's buttons: each one creates a problem to watch
// ---------------------------------------------------------------------------

export type TallyFault = 'CLOSED' | 'COMPANY_CLOSED' | 'BACKUP' | 'LOCKED' | 'RENAME_LEDGER' | 'DUPLICATE' | 'LOSE_REPLY';

const FAULT_TEXT: Record<TallyFault, [string, string]> = {
  CLOSED: ['Tally closed on the server PC', 'Tally open again'],
  COMPANY_CLOSED: ['The company closed in Tally', 'The company open in Tally again'],
  BACKUP: ['Tally backup window started', 'Tally backup window ended'],
  LOCKED: ['Tally’s books locked up to today', 'Tally’s period opened again'],
  RENAME_LEDGER: ['The next voucher’s party will be renamed in Tally', 'Rename taken back'],
  DUPLICATE: ['The next numbered voucher’s number will be used directly in Tally first', 'Duplicate taken back'],
  LOSE_REPLY: ['The next reply from Tally will be lost', 'Lost reply taken back'],
};

export function setFault(fault: TallyFault, on: boolean, actorId: string, now: Date = new Date()) {
  return transact((db) => {
    requireRunner(db, actorId);
    const s = db.tally.sim;
    switch (fault) {
      case 'CLOSED': s.closed = on; break;
      case 'COMPANY_CLOSED': s.companyClosed = on; break;
      case 'BACKUP': s.backup = on; break;
      case 'LOCKED': s.lockedUpTo = on ? now.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }) : null; break;
      case 'RENAME_LEDGER': s.renameNextLedger = on; break;
      case 'DUPLICATE': s.duplicateNext = on; break;
      case 'LOSE_REPLY': s.loseNextReply = on; break;
    }
    if (!s.closed && !s.companyClosed) requeueAfterOutage(db, now);
    refreshHolds(db);
    audit(db, actorId, null, 'TALLY_SIM_FAULT', `Simulated Tally: ${FAULT_TEXT[fault][on ? 0 : 1]}.`);
    return on;
  });
}

export function enterDirect(kind: TallyDirectKind, actorId: string, now: Date = new Date()) {
  return transact((db) => {
    requireRunner(db, actorId);
    try {
      const v = simEnterDirect(db, kind, now);
      audit(db, actorId, null, 'TALLY_SIM_FAULT', `Simulated Tally: ${v.parsed.voucherType} ${v.parsed.number ?? ''} entered directly in Tally.`);
      return { voucherType: v.parsed.voucherType, number: v.parsed.number };
    } catch (e) {
      if (e instanceof DirectEntryUnavailable) throw conflict('NO_DATA', e.message);
      throw e;
    }
  });
}

export function editInTally(voucherId: string | null, actorId: string, now: Date = new Date()) {
  return transact((db) => {
    requireRunner(db, actorId);
    const target = voucherId ?? [...db.tally.sim.vouchers].reverse().find((v) => !v.deleted && !v.cancelled && v.origin === 'IMPORT')?.id;
    if (!target) throw conflict('NO_VOUCHER', 'Nothing has reached the simulated Tally yet: send a voucher first.');
    const v = simEditVoucher(db.tally.sim, target, now);
    if (!v) throw conflict('NO_VOUCHER', 'That voucher cannot be edited.');
    audit(db, actorId, null, 'TALLY_SIM_FAULT', `Simulated Tally: ${voucherName(db, v)} edited directly in Tally.`);
    return { number: voucherName(db, v), note: v.editNote };
  });
}

export function deleteInTally(voucherId: string | null, actorId: string) {
  return transact((db) => {
    requireRunner(db, actorId);
    const target = voucherId ?? [...db.tally.sim.vouchers].reverse().find((v) => !v.deleted && !v.cancelled && v.origin === 'IMPORT')?.id;
    const v = db.tally.sim.vouchers.find((x) => x.id === target);
    if (!v) throw conflict('NO_VOUCHER', 'Nothing has reached the simulated Tally yet: send a voucher first.');
    v.deleted = true;
    audit(db, actorId, null, 'TALLY_SIM_FAULT', `Simulated Tally: ${voucherName(db, v)} deleted directly in Tally.`);
    return { number: voucherName(db, v) };
  });
}

// ---------------------------------------------------------------------------
// Needs a person: Retry, Fix mapping and retry, Resolve with a note
// ---------------------------------------------------------------------------

const findJob = (db: Database, id: string) => {
  const j = db.tally.jobs.find((x) => x.id === id);
  if (!j) throw notFound(`Tally job ${id}`);
  return j;
};

function requeue(j: TallyJob, actorId: string, text: string, now: Date) {
  Object.assign(j, { state: 'QUEUED', attempts: 0, nextAttemptAt: null, errorCode: null, errorText: null, problem: null, leasedAt: null });
  j.history.push({ at: now.toISOString(), outcome: 'PERSON', code: null, text, by: actorId });
}

/** Rebuilds a job's frozen payload from the document: only ever because a person fixed a name it needed. */
function rebuild(db: Database, j: TallyJob, now: Date) {
  const latest = new Map(db.tally.jobs.map((x) => [x.ref, x]));
  return applyBuild(db, j, latest, now);
}

export function retryJob(id: string, actorId: string, now: Date = new Date()) {
  return transact((db) => {
    requireRunner(db, actorId);
    const j = findJob(db, id);
    if (j.state !== 'DLQ' && j.state !== 'FAILED') throw conflict('INVALID_STATE', `${j.docNo} is not waiting for a person.`);
    const needsBuild = !j.payload.xml;
    requeue(j, actorId, 'Retried by a person.', now);
    if (needsBuild) rebuild(db, j, now);
    refreshHolds(db);
    audit(db, actorId, null, 'TALLY_RETRY', `${j.docNo}: retried.`);
    return jobRow(j);
  });
}

/** Everything in the book that goes by this Tally name, renamed to what Tally now holds. */
function renameEverywhere(db: Database, from: string, to: string) {
  const changed: string[] = [];
  for (const c of db.customers) {
    if (customerLedger(c) === from) {
      c.tallyName = to;
      changed.push(`customer ${c.name}`);
    }
  }
  for (const s of db.suppliers) {
    if (supplierLedger(s) === from) {
      s.tallyName = to;
      changed.push(`supplier ${s.name}`);
    }
  }
  const main = db.godowns.find((g) => g.tallyPosting !== 'WM_ITEMS');
  const wm = db.godowns.find((g) => g.tallyPosting === 'WM_ITEMS');
  for (const it of db.items) {
    if (main && stockItemAt(db, it, main) === from) {
      it.tallyName = to;
      changed.push(`item ${it.name}`);
    } else if (wm && stockItemAt(db, it, wm) === from) {
      it.wmTallyName = to;
      changed.push(`World Market item ${it.name}`);
    }
  }
  for (const b of db.bankAccounts) {
    if (b.tallyName === from) {
      b.tallyName = to;
      changed.push(`bank ${b.name}`);
    }
  }
  for (const h of db.expenseHeads) {
    if (h.tallyName === from) {
      h.tallyName = to;
      changed.push(`expense head ${h.name}`);
    }
  }
  const s = db.settings;
  if (s.officeCashLedger === from) s.officeCashLedger = to;
  if (s.mdCashLedger === from) s.mdCashLedger = to;
  if (s.discountLedger === from) s.discountLedger = to;
  if (s.freightLedger === from) s.freightLedger = to;
  const l = db.tally.mapping.ledgers;
  for (const k of Object.keys(l) as (keyof TallyMapping['ledgers'])[]) if (l[k] === from) l[k] = to;
  return changed;
}

/** POST …/jobs/:id/fix: what this job needed gets its name; waiting jobs with the same problem are rebuilt and go again. */
export function fixMappingAndRetry(id: string, input: { name: string }, actorId: string, now: Date = new Date()) {
  const name = input.name?.trim();
  if (!name) throw badRequest('NAME_REQUIRED', 'Enter the name Tally holds.');
  return transact((db) => {
    requireRunner(db, actorId);
    const j = findJob(db, id);
    if (j.state !== 'DLQ' && j.state !== 'FAILED') throw conflict('INVALID_STATE', `${j.docNo} is not waiting for a person.`);
    const p = j.problem;
    if (!p) throw conflict('NOTHING_TO_MAP', 'This problem is not a missing name: use Retry, or resolve it with a note.');
    let label = p.name;
    let from: string | null = null;
    switch (p.kind) {
      case 'RENAMED': {
        const expected = db.tally.sim.renamed[p.id];
        if (expected && expected !== name) throw conflict('NOT_IN_TALLY', `Tally has no "${name}". It holds "${expected}".`);
        from = p.id;
        renameEverywhere(db, p.id, name);
        delete db.tally.sim.renamed[p.id];
        db.tally.sim.renameHistory[p.id] = name;
        break;
      }
      case 'CUSTOMER': {
        const c = db.customers.find((x) => x.id === p.id);
        if (c) c.tallyName = name;
        break;
      }
      case 'SUPPLIER': {
        const s = db.suppliers.find((x) => x.id === p.id);
        if (s) s.tallyName = name;
        break;
      }
      case 'ITEM': {
        const it = db.items.find((x) => x.id === p.id);
        if (it) it.tallyName = name;
        break;
      }
      case 'BANK': {
        const b = db.bankAccounts.find((x) => x.id === p.id);
        if (b) b.tallyName = name;
        break;
      }
      case 'HEAD': {
        const h = db.expenseHeads.find((x) => x.id === p.id);
        if (h) h.tallyName = name;
        break;
      }
      case 'TENDER': {
        const b = db.bankAccounts.find((x) => x.id === name || x.name === name || x.tallyName === name);
        if (!b) throw conflict('NOT_A_BANK', `"${name}" is not on this company's bank list.`);
        db.tally.mapping.tenderBanks[p.id as Exclude<TenderMode, 'CASH'>] = b.id;
        label = `${p.id} payments → ${b.name}`;
        break;
      }
      case 'LEDGER_SETTING': {
        if (p.id === 'The office cash ledger') db.settings.officeCashLedger = name;
        else if (p.id === 'The cash-to-MD ledger') db.settings.mdCashLedger = name;
        else if (p.id === 'The freight ledger') db.settings.freightLedger = name;
        else if (p.id === 'The discount ledger') db.settings.discountLedger = name;
        break;
      }
    }
    // The fix may free other jobs: anything that failed on the same name, and anything frozen with the old one.
    const needle = from ? `>${esc(from)}<` : null;
    const freed: string[] = [];
    for (const other of db.tally.jobs) {
      const samePerson = (other.state === 'DLQ' || other.state === 'FAILED') && other.errorCode === j.errorCode && JSON.stringify(other.problem) === JSON.stringify(p);
      const frozenOld = needle && !isDone(other) && other.payload.xml.includes(needle);
      if (!samePerson && !frozenOld) continue;
      if (other.state === 'DLQ' || other.state === 'FAILED') requeue(other, actorId, `Mapping fixed by a person: ${label}.`, now);
      rebuild(db, other, now);
      freed.push(other.docNo);
    }
    refreshHolds(db);
    audit(db, actorId, null, 'TALLY_MAPPING_FIXED', `${p.name} → ${name === p.name ? label : name}; ${freed.join(', ')} back in the queue.`);
    return { freed };
  });
}

/** Resolve with a note: this job goes no further. A later job in its series can then go. */
export function resolveJob(id: string, input: unknown, actorId: string, now: Date = new Date()) {
  const body = parse(noteSchema, input);
  return transact((db) => {
    requireRunner(db, actorId);
    const j = findJob(db, id);
    if (j.state !== 'DLQ' && j.state !== 'FAILED') throw conflict('INVALID_STATE', `${j.docNo} is not waiting for a person.`);
    j.state = 'RESOLVED';
    j.history.push({ at: now.toISOString(), outcome: 'PERSON', code: j.errorCode, text: `Resolved with a note: ${body.note.trim()}`, by: actorId });
    refreshHolds(db);
    audit(db, actorId, null, 'TALLY_JOB_RESOLVED', `${j.docNo}: resolved with a note, not sent: ${body.note.trim()}`);
    return jobRow(j);
  });
}

// ---------------------------------------------------------------------------
// Differences: nothing overwrites either side by itself
// ---------------------------------------------------------------------------

const findDiff = (db: Database, id: string) => {
  const d = db.tally.differences.find((x) => x.id === id);
  if (!d) throw notFound(`Difference ${id}`);
  return d;
};
const openOnly = (d: TallyDifference) => {
  if (d.state !== 'OPEN') throw conflict('ALREADY_SETTLED', 'This difference was already settled.');
};
const latestJob = (db: Database, ref: string | null) => (ref ? db.tally.jobs.filter((j) => j.ref === ref && j.lane === 'VOUCHER').sort((a, b) => b.seq - a.seq)[0] ?? null : null);

function settle(d: TallyDifference, state: TallyDifference['state'], actorId: string, note: string | null, now: Date) {
  Object.assign(d, { state, note, settledBy: actorId, settledAt: now.toISOString() });
}

/** Re-send the app's version: an alteration of the edited voucher, or a fresh post of a deleted one (looked up first, so it can't double). */
export function resendAppVersion(id: string, actorId: string, now: Date = new Date()) {
  return transact((db) => {
    requireRunner(db, actorId);
    const d = findDiff(db, id);
    openOnly(d);
    if (d.kind === 'DIRECT') throw conflict('INVALID_STATE', 'An entry made only in Tally has no app version to re-send.');
    const prev = latestJob(db, d.jobRef);
    if (!prev) throw conflict('NO_DOCUMENT', 'The app has no document for this voucher.');
    const action = d.kind === 'DELETED' ? ('CREATE' as const) : ('ALTER' as const);
    const fresh: TallyJob = { ...structuredClone(prev), id: `${prev.id}-r${db.tally.nextSeq}`, seq: db.tally.nextSeq++, action, state: 'QUEUED', dependsOn: [], attempts: 0, nextAttemptAt: null, leasedAt: null, syncedAt: null, verifiedAt: null, errorCode: null, errorText: null, problem: null, compareTo: null, outcomeUnknown: d.kind === 'DELETED', tallyIds: d.kind === 'DELETED' ? null : prev.tallyIds, origin: 'APP', history: [], createdAt: now.toISOString(), seriesKey: null, seriesNo: null };
    const built = buildFor(db, prev.kind, prev.docId, action);
    if (built) fresh.payload = { voucherType: built.voucherType, xml: built.xml };
    fresh.history.push({ at: now.toISOString(), outcome: 'PERSON', code: null, text: `Re-send of the app's version asked for (${d.kind === 'DELETED' ? 'missing from Tally' : 'edited in Tally'}).`, by: actorId });
    db.tally.jobs.push(fresh);
    prev.state = prev.state === 'DRIFT' ? 'SYNCED' : prev.state;
    settle(d, 'RESENT', actorId, null, now);
    refreshHolds(db);
    audit(db, actorId, null, 'TALLY_RESEND', `${d.docNo ?? d.number}: the app's version goes to Tally again.`);
    return jobRow(fresh);
  });
}

/** What accepting Tally's version would still need in the app. An issued document is never changed quietly. */
function appEffectOf(d: TallyDifference, job: TallyJob | null) {
  const app = job ? parseVoucherSafe(job) : null;
  if (!app) return null;
  const gap = round2(voucherTotal(app) - voucherTotal(d.tally));
  if (!gap) return 'No change is needed in the app: the totals agree.';
  if (job?.kind === 'SALES') {
    return gap > 0
      ? `Tally's total is ${inr(gap)} lower than the invoice the customer has. The invoice stays as issued. To bring the app in line, raise a credit note for ${inr(gap)} against ${job.docNo}.`
      : `Tally's total is ${inr(-gap)} higher than the invoice the customer has. The invoice stays as issued, and the app has no debit note yet: this stays a recorded difference.`;
  }
  return `Tally's figure differs from ${job?.docNo} by ${inr(Math.abs(gap))}. The document stays as it is; correct it through the normal document if the app should change.`;
}

/** Accept Tally's version, with a note: recorded against the document, and nothing in the app changes by itself. */
export function acceptTally(id: string, input: unknown, actorId: string, now: Date = new Date()) {
  const body = parse(noteSchema, input);
  return transact((db) => {
    requireRunner(db, actorId);
    const d = findDiff(db, id);
    openOnly(d);
    if (d.kind === 'DIRECT') throw conflict('INVALID_STATE', 'An entry made only in Tally is brought in or resolved, not accepted.');
    const job = latestJob(db, d.jobRef);
    const v = db.tally.sim.vouchers.find((x) => x.id === d.voucherId);
    settle(d, 'ACCEPTED', actorId, body.note.trim(), now);
    d.appEffect = appEffectOf(d, job);
    if (job && v) {
      job.compareTo = v.parsed;
      if (job.state === 'DRIFT') job.state = 'SYNCED';
      job.history.push({ at: now.toISOString(), outcome: 'PERSON', code: null, text: `Tally's version accepted: ${body.note.trim()}`, by: actorId });
    }
    audit(db, actorId, null, 'TALLY_DIFFERENCE_ACCEPTED', `${d.docNo ?? d.number}: Tally's version accepted: ${body.note.trim()}. ${d.appEffect ?? ''}`.trim());
    return diffView(db, d);
  });
}

/** Bring an entry made only in Tally into the app. Refused with a clear reason when the app's rules say no: never silently. */
export function bringIntoApp(id: string, actorId: string, now: Date = new Date()) {
  return transact((db) => {
    requireRunner(db, actorId);
    const d = findDiff(db, id);
    openOnly(d);
    if (d.kind !== 'DIRECT') throw conflict('INVALID_STATE', 'Only an entry made in Tally alone is brought into the app.');
    const v = db.tally.sim.vouchers.find((x) => x.id === d.voucherId && !x.deleted);
    if (!v) throw conflict('NO_VOUCHER', 'That entry is no longer in Tally.');
    // Tried on a copy first: a refusal must leave nothing half done, yet the reason itself has to be saved.
    const scratch = structuredClone(db) as Database;
    try {
      bringInto(scratch, v, actorId, now);
    } catch (e) {
      d.refusedReason = reasonOf(e);
      audit(db, actorId, null, 'TALLY_BRING_IN_REFUSED', `${d.number ?? d.voucherType}: not brought in: ${d.refusedReason}`);
      return { brought: false as const, reason: d.refusedReason };
    }
    const made = bringInto(db, v, actorId, now);
    settle(d, 'BROUGHT_IN', actorId, null, now);
    d.docNo = made.docNo;
    d.refusedReason = null;
    audit(db, actorId, made.orderId, 'TALLY_BROUGHT_IN', `${made.docNo} brought in from Tally voucher ${v.parsed.number ?? v.masterId} (${v.parsed.voucherType}): already in Tally, never queued back.`);
    return { brought: true as const, docNo: made.docNo };
  });
}

/** Resolve with a note: the entry stays in Tally and out of the app. */
export function resolveDifference(id: string, input: unknown, actorId: string, now: Date = new Date()) {
  const body = parse(noteSchema, input);
  return transact((db) => {
    requireRunner(db, actorId);
    const d = findDiff(db, id);
    openOnly(d);
    settle(d, 'RESOLVED', actorId, body.note.trim(), now);
    const job = latestJob(db, d.jobRef);
    if (job?.state === 'DRIFT') {
      job.state = 'SYNCED';
      const v = db.tally.sim.vouchers.find((x) => x.id === d.voucherId);
      if (v) job.compareTo = v.parsed;
    }
    audit(db, actorId, null, 'TALLY_DIFFERENCE_RESOLVED', `${d.docNo ?? d.number ?? d.voucherType}: resolved with a note: ${body.note.trim()}`);
    return diffView(db, d);
  });
}

/** Someone removes the entry in Tally (Tally's side of settling a duplicate number). */
export function removeFromTally(id: string, input: unknown, actorId: string, now: Date = new Date()) {
  const body = parse(noteSchema, input);
  return transact((db) => {
    requireRunner(db, actorId);
    const d = findDiff(db, id);
    openOnly(d);
    const v = db.tally.sim.vouchers.find((x) => x.id === d.voucherId);
    if (!v || v.origin !== 'DIRECT') throw conflict('INVALID_STATE', 'Only an entry made in Tally alone is removed this way.');
    v.deleted = true;
    settle(d, 'RESOLVED', actorId, `Removed in Tally: ${body.note.trim()}`, now);
    audit(db, actorId, null, 'TALLY_DIFFERENCE_RESOLVED', `${d.number ?? d.voucherType}: removed in Tally: ${body.note.trim()}`);
    return diffView(db, d);
  });
}

// ---------------------------------------------------------------------------
// The nightly check, the sync start, the mapping table
// ---------------------------------------------------------------------------

export function nightlyCheck(actorId: string, now: Date = new Date()) {
  return transact((db) => {
    requireRunner(db, actorId);
    const run = runNightly(db, actorId, now);
    const n = run.vouchers.length + run.parties.length + run.items.length;
    audit(db, actorId, null, 'TALLY_NIGHTLY', `Nightly check: ${run.clean ? 'clean' : `${n} difference${n === 1 ? '' : 's'}`}, ${run.verified} verified.`);
    return run;
  });
}

/** The sync start date (Indian business date). Moving it back queues the older documents too, and the reply says how many. */
export function setSyncStart(date: string, actorId: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw badRequest('DATE', 'Choose a date.');
  return transact((db) => {
    requireRunner(db, actorId);
    db.tally.syncStart = new Date(`${date}T00:00:00+05:30`).toISOString();
    audit(db, actorId, null, 'TALLY_SYNC_START', `Tally sync start set to ${date}.`);
    return db.tally.syncStart;
  });
}

export function setTenderBank(mode: Exclude<TenderMode, 'CASH'>, bankId: string | null, actorId: string) {
  return transact((db) => {
    requireRunner(db, actorId);
    if (bankId && !db.bankAccounts.some((b) => b.id === bankId)) throw notFound(`Bank ${bankId}`);
    db.tally.mapping.tenderBanks[mode] = bankId;
    audit(db, actorId, null, 'TALLY_MAPPING_FIXED', `${mode} payments now go to ${db.bankAccounts.find((b) => b.id === bankId)?.name ?? 'no bank (a job needing one waits for a person)'}.`);
    return db.tally.mapping.tenderBanks;
  });
}
