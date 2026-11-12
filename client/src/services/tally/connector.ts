// A5: the simulated connector. It works through one company's queue one job at a time (sync design §7.1): check Tally is there,
// take the next job, send it, read the answer. All on the draft of a transaction, no I/O: the "send" is a call to simulator.ts.
//   Tally closed or the company not open: the job at the head retries with backoff (2^n seconds) up to 5 times, then FAILED; the
//   rest of the queue simply waits, so a long outage costs no retries. When Tally is back, the queue drains in order.
//   Rejected by Tally: straight to the needs-a-person list. A retry cannot fix an unknown ledger.
//   Reply lost: the voucher may or may not be in Tally, so before any re-send the ERP reference is looked up (§7.3).
import type { Database, TallyAttempt, TallyErrorCode, TallyJob } from '../../types';
import { isDone, nextJob, refreshHolds } from './outbox';
import { findByReference, simReceive } from './simulator';
import { parseVoucher, parseXml } from './xml';

export const MAX_ATTEMPTS = 5;
const DOWN_CODES = new Set<TallyErrorCode>(['TALLY_DOWN', 'COMPANY_NOT_OPEN', 'NO_REPLY']);

const log = (j: TallyJob, now: Date, entry: Omit<TallyAttempt, 'at'>) => j.history.push({ at: now.toISOString(), ...entry });

export function tallyHealth(db: Readonly<Database>) {
  const { closed, companyClosed, backup } = db.tally.sim;
  if (closed) return { reachable: false, companyOpen: false, backup, code: 'TALLY_DOWN' as const, text: 'Tally is not running on the server PC.' };
  if (companyClosed) return { reachable: true, companyOpen: false, backup, code: 'COMPANY_NOT_OPEN' as const, text: `${db.tally.mapping.company} is not open in Tally.` };
  return { reachable: true, companyOpen: true, backup, code: null, text: null };
}

function retryLater(j: TallyJob, code: TallyErrorCode, text: string, now: Date) {
  j.attempts += 1;
  j.errorCode = code;
  j.errorText = text;
  j.leasedAt = null;
  if (j.attempts >= MAX_ATTEMPTS) {
    j.state = 'FAILED';
    j.nextAttemptAt = null;
    log(j, now, { outcome: 'RETRY', code, text: `Attempt ${j.attempts} of ${MAX_ATTEMPTS}: ${text} Stopped: failed until Tally is back.`, by: null });
  } else {
    const wait = 2 ** j.attempts;
    j.state = 'QUEUED';
    j.nextAttemptAt = new Date(now.getTime() + wait * 1000).toISOString();
    log(j, now, { outcome: 'RETRY', code, text: `Attempt ${j.attempts} of ${MAX_ATTEMPTS}: ${text} Next try in ${wait} seconds.`, by: null });
  }
}

/** When Tally is reachable again, what failed only because it was away goes back in line, in its old place. */
export function requeueAfterOutage(db: Database, now: Date) {
  for (const j of db.tally.jobs) {
    if (j.state === 'FAILED' && j.errorCode && DOWN_CODES.has(j.errorCode)) {
      Object.assign(j, { state: 'QUEUED', attempts: 0, nextAttemptAt: null, errorCode: null, errorText: null });
      log(j, now, { outcome: 'RETRY', code: null, text: 'Tally is back: in line again.', by: null });
    }
  }
}

function markSynced(db: Database, j: TallyJob, ids: NonNullable<TallyJob['tallyIds']>, outcome: TallyAttempt['outcome'], text: string, now: Date) {
  Object.assign(j, { state: 'SYNCED', tallyIds: ids, syncedAt: now.toISOString(), errorCode: null, errorText: null, problem: null, nextAttemptAt: null, outcomeUnknown: false, leasedAt: null });
  log(j, now, { outcome, code: null, text, by: null });
  db.tally.lastSendAt = now.toISOString();
  // What this job's success means for the master it carried.
  if (j.kind === 'LEDGER_CUSTOMER') {
    const c = db.customers.find((x) => x.id === j.docId);
    if (c?.tallyGroupPending) {
      c.tallyGroup = c.tallyGroupPending;
      c.tallyGroupPending = null;
    }
  } else if (j.kind === 'WM_ITEM') {
    const it = db.items.find((x) => x.id === j.docId);
    if (it && !it.wmTallyName) Object.assign(it, { wmTallyName: j.docNo, wmLink: it.wmLink ?? 'EXACT' });
  } else if (j.kind === 'STOCK_ITEM') {
    const it = db.items.find((x) => x.id === j.docId);
    if (it && it.tallyName == null && it.wmLink !== 'WM_ONLY') it.tallyName = j.docNo;
  } else if (j.kind === 'LEDGER_SUPPLIER') {
    const s = db.suppliers.find((x) => x.id === j.docId);
    if (s && s.tallyName == null) s.tallyName = j.docNo;
  }
}

function finish(db: Database, j: TallyJob, now: Date) {
  const health = tallyHealth(db);
  if (health.code) {
    retryLater(j, health.code, health.text!, now);
    return;
  }
  // Never post twice: an unknown outcome is looked up by the ERP reference before anything is re-sent.
  if (j.outcomeUnknown && j.payload.xml.startsWith('<VOUCHER')) {
    const remoteId = parseXml(j.payload.xml).attrs.REMOTEID ?? j.docId;
    const found = findByReference(db.tally.sim, remoteId, parseVoucher(j.payload.xml));
    if (found) {
      markSynced(db, j, { masterId: found.masterId, alterId: found.alterId, guid: found.guid }, 'FOUND_ALREADY', `Already in Tally (found by ERP reference): not posted again.`, now);
      return;
    }
    j.outcomeUnknown = false;
  }
  const reply = simReceive(db, j, now);
  if (reply.kind === 'NO_REPLY') {
    j.outcomeUnknown = true;
    retryLater(j, 'NO_REPLY', reply.text, now);
  } else if (reply.kind === 'REJECTED') {
    Object.assign(j, { state: 'DLQ', errorCode: reply.code, errorText: reply.text, problem: reply.name ? { kind: 'RENAMED', id: reply.name, name: reply.name } : null, leasedAt: null, attempts: j.attempts + 1 });
    log(j, now, { outcome: 'REJECTED', code: reply.code, text: reply.text, by: null });
    db.tally.lastSendAt = now.toISOString();
  } else {
    j.attempts += 1;
    markSynced(db, j, reply.ids, reply.outcome, `Tally ${reply.outcome.toLowerCase()} it (id ${reply.ids.masterId}).`, now);
  }
}

export type StepResult = { did: 'NOTHING' | 'WAITING'; why: string; job?: TallyJob } | { did: 'LEASED' | 'SENT' | 'RETRY'; job: TallyJob };

/**
 * One step of the connector on `db`. `finishNow`: a person pressed Send next, so the job goes all the way (and ignores any
 * backoff wait). Otherwise a job first shows as SENDING, and the next step reads the answer.
 */
export function connectorStep(db: Database, now: Date, opts: { finishNow?: boolean } = {}): StepResult {
  const inFlight = db.tally.jobs.find((j) => j.state === 'SENDING');
  if (inFlight) {
    finish(db, inFlight, now);
    refreshHolds(db);
    return { did: 'SENT', job: inFlight };
  }
  const health = tallyHealth(db);
  if (!health.code) requeueAfterOutage(db, now);
  refreshHolds(db);
  if (health.backup) return { did: 'NOTHING', why: 'Tally backup window: nothing is sent until it ends.' };

  if (health.code) {
    // A long outage uses no retries: once one job has failed, the rest of the queue just waits.
    if (db.tally.jobs.some((j) => j.state === 'FAILED' && j.errorCode && DOWN_CODES.has(j.errorCode))) return { did: 'WAITING', why: `${health.text} The queue waits.` };
    const head = nextJob(db, now, true);
    if (!head) return { did: 'NOTHING', why: 'Nothing to send.' };
    if (!opts.finishNow && head.nextAttemptAt && head.nextAttemptAt > now.toISOString()) return { did: 'WAITING', why: `${health.text} Next try in a moment.`, job: head };
    retryLater(head, health.code, health.text!, now);
    refreshHolds(db);
    return { did: 'RETRY', job: head };
  }

  const job = nextJob(db, now, !!opts.finishNow);
  if (!job) {
    const stuck = db.tally.jobs.find((j) => !isDone(j));
    return { did: 'NOTHING', why: stuck ? 'Nothing can go yet: see what is held or on the needs-a-person list.' : 'Nothing to send: the queue is empty.' };
  }
  job.state = 'SENDING';
  job.leasedAt = now.toISOString();
  if (opts.finishNow) {
    finish(db, job, now);
    refreshHolds(db);
    return { did: 'SENT', job };
  }
  return { did: 'LEASED', job };
}
