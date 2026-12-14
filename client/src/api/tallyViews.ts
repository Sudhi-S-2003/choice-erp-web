// The Tally console's view shapes, built from tally-sync-service (api/tally.ts), so TallySync.tsx reads one shape.
// Typed without casts. Vouchers entered straight into Tally, a locked period and simulator controls are always null: the
// service sends none.
import { formatInstant } from '../lib/time';
import type { NightlyRun, TallyJobState } from '../types';
import type { ApiNightlyRun, ApiTallyConsole, ApiTallyDifference, ApiTallyJob, ApiTallyJobRow } from './tally';

/** One page of a list by cursor. */
export interface TallyRows<T> {
  rows: T[];
  nextCursor: string | null;
}

/** The job states (kept here, not in ./tally, so this file imports only types from it). */
export const TALLY_JOB_STATES = ['QUEUED', 'HELD', 'SENDING', 'SYNCED', 'VERIFIED', 'FAILED', 'DLQ', 'DRIFT', 'SUPERSEDED', 'RESOLVED', 'WITHDRAWN'] as const satisfies readonly TallyJobState[];

export interface PlainLine {
  label: string;
  detail: string | null;
  debit: number | null;
  credit: number | null;
}

export interface TallyJobRowView {
  id: string;
  docNo: string;
  kindLabel: string;
  action: string;
  party: string | null;
  state: TallyJobState;
  stateLabel: string;
  heldReason: string | null;
  errorText: string | null;
  howToFix: string | null;
  problem: { id: string; kind: string; name: string; tallyName?: string | null } | null;
  errorCode: string | null;
  syncedAt: string | null;
  /** The document's own date (a business date); masters have none. 18 Dec 2026: sent by the service, dropped here before. */
  docDate: string | null;
  /** Tally's voucher type it goes in as; masters have none. */
  voucherType: string | null;
  /** When the job was made: a waiting job has waited since then. */
  createdAt: string;
  /** How many times it was sent to Tally. */
  attempts: number;
  /** Confirmed, then Tally stopped, and not read again since. */
  notChecked: string | null;
  /** What Tally has been working on for a while. */
  working: string | null;
  /** A ledger or item Tally holds otherwise: each field, and both values. */
  masterFields: { label: string; app: string; tally: string }[];
}

export interface TallyJobDetailView extends TallyJobRowView {
  tallyId: number | null;
  plain: PlainLine[];
  /** `missing`: what it waits for has no job at all, so it never goes by itself. */
  dependsOn: { docNo: string; state: string | null; stateLabel: string; missing: boolean }[];
  /** It may be closed with a note from here: failed, or held for a missing parent or never built. */
  mayResolve: boolean;
  broughtIn: string | null;
  history: { at: string; text: string; byName: string | null }[];
  xml: string | null;
  honesty: string;
}

export interface TallyDifferenceView {
  id: string;
  kind: string;
  kindLabel: string;
  version: string | null;
  state: string;
  /** Open: waiting for the supervisor (a half-done bring-in counts). */
  open: boolean;
  docNo: string | null;
  number: string | null;
  voucherType: string | null;
  date: string | null;
  party: string | null;
  foundAt: string | null;
  foundBy: string | null;
  tallyReadAt: string | null;
  appAt: string | null;
  foreignReference: string | null;
  /** IRN or e-way bill numbers that differ: serious. */
  statutory: { label: string; app: string; tally: string }[];
  /** What both sides last agreed. */
  agreedLines: PlainLine[] | null;
  /** The app's change that waits until this is settled. */
  waiting: { action: string; total: number | null; lines: PlainLine[] } | null;
  choices: { choice: string; does: string }[];
  appLines: PlainLine[] | null;
  appTotal: number | null;
  tallyLines: PlainLine[];
  tallyTotal: number | null;
  refusedReason: string | null;
  note: string | null;
  settledByName: string | null;
  appEffect: string | null;
  /** Live: the steps a half-done bring-in already took, and where it stopped. */
  bringIn: { done: string[]; failedStep: string | null; undone: string[] } | null;
}

export interface NightlyRunView {
  id: string;
  /** Live: a run waits for the connector's exports from Tally, then is DONE or FAILED. */
  state: 'WAITING_FOR_TALLY' | 'DONE' | 'FAILED';
  at: string;
  finishedAt: string | null;
  clean: boolean;
  compared: { voucherBuckets: number | null; customers: number | null; suppliers: number | null; items: number | null; tallyVouchers: number | null };
  /** What Tally listed that could not be read, or was not asked for, when said in figures. */
  leftOut: string | null;
  verified: number;
  vouchers: NightlyRun['vouchers'];
  parties: { name: string; app: number; tally: number; cause: string }[];
  items: NightlyRun['items'];
  unsent: { docNo: string; note: string | null }[];
  failedReason: string | null;
}

type TenderMode = 'UPI' | 'BANK' | 'CARD' | 'CHEQUE';

export interface TallyConsoleView {
  /** SIMULATED: the banner saying nothing reaches a real Tally. Null when paired with a real Tally. */
  banner: string | null;
  xmlHonesty: string;
  company: string;
  tallyCompany: string;
  mode: string;
  health: {
    /** The connector on the Tally PC said hello in the last 2 minutes. */
    connector: boolean;
    connectorLabel: string;
    connectorVersion: string | null;
    lastHelloAt: string | null;
    reachable: boolean;
    companyOpen: boolean;
    backup: boolean;
    paused: boolean;
    lastSendAt: string | null;
    lastReadAt: string | null;
    text: string | null;
    /** A locked period in Tally: always null, the service sends none. */
    locked: string | null;
  };
  syncStart: string | null;
  counts: Record<TallyJobState, number>;
  /** States whose count stopped at its cap. */
  countsAtLeast: readonly string[];
  lanes: { MASTER: number; VOUCHER: number };
  oldestAgeMs: number | null;
  averageDelayMs: number | null;
  /** The app's vouchers still waiting for Tally's number (0.2.0 step 3-3); null from an older service. */
  numbersWaiting: { count: number; atLeast: boolean; oldestAgeMs: number | null } | null;
  /** In Tally: sent (synced and verified); `direct` (entered straight into Tally) is always null. */
  inTally: { sent: number; direct: number | null };
  needsPerson: TallyJobRowView[];
  notChecked: TallyJobRowView[];
  queue: TallyJobRowView[];
  recent: TallyJobRowView[];
  differences: TallyDifferenceView[];
  nightly: NightlyRunView[];
  /** Which lists go on past what the console carries. */
  more: { needsPerson: boolean; notChecked: boolean; queue: boolean; recent: boolean };
  typeWarnings: { voucherType: string; why: string }[];
  /** Live: number series held waiting for an earlier number. */
  series: { seriesKey: string; fy: string; expectedNext: number; held: number }[];
  mapping: { voucherTypes: Record<string, string | null>; ledgers: Record<string, string | null>; tenderBanks: Partial<Record<TenderMode, string | null>> };
  systemLedgers: { discount: string | null; freight: string | null; officeCash: string | null; mdCash: string | null } | null;
  banks: { id: string; name: string; active: boolean }[];
  /** Simulator controls: always null, the service has none. */
  simulator: { armed: { renameNextLedger: boolean; duplicateNext: boolean; loseNextReply: boolean }; editable: { id: string; label: string }[] } | null;
}

const OPEN_DIFFERENCE = new Set(['OPEN', 'BRINGING_IN']);
const TENDER_MODES: readonly TenderMode[] = ['UPI', 'BANK', 'CARD', 'CHEQUE'];

// ---------------------------------------------------------------- live answers

export const toJobRow = (j: ApiTallyJobRow): TallyJobRowView => ({
  id: j.id,
  docNo: j.docNo,
  kindLabel: j.kindLabel,
  action: j.action,
  party: j.party ?? null,
  state: j.state,
  stateLabel: j.stateLabel,
  heldReason: j.heldReason ?? null,
  errorText: j.errorText ?? null,
  howToFix: j.howToFix ?? null,
  problem: j.problem ?? null,
  errorCode: j.errorCode ?? null,
  syncedAt: j.syncedAt ?? null,
  docDate: j.docDate ?? null,
  voucherType: j.voucherType ?? null,
  createdAt: j.createdAt,
  attempts: j.attempts,
  notChecked: j.notChecked?.text ?? null,
  working: j.working?.text ?? null,
  masterFields: (j.masterFields ?? []).map((f) => ({ label: f.label || f.tag, app: said(f.app), tally: said(f.tally) })),
});

/** A value as words: a list joined, nothing as a dash. */
function said(v: unknown): string {
  if (v == null || v === '') return '—';
  if (Array.isArray(v)) return v.map(said).join(', ');
  return typeof v === 'object' ? JSON.stringify(v) : String(v);
}

const plain = (l: { label: string; detail?: string | null; debit?: number | null; credit?: number | null }): PlainLine => ({ label: l.label, detail: l.detail ?? null, debit: l.debit ?? null, credit: l.credit ?? null });

export const toJobDetail = (j: ApiTallyJob): TallyJobDetailView => ({
  ...toJobRow(j),
  voucherType: j.voucherType ?? null,
  docDate: j.docDate ?? null,
  tallyId: j.tallyIds?.masterId ?? null,
  plain: j.plain.map(plain),
  dependsOn: j.dependsOn.map((d) => ({ docNo: d.docNo, state: d.state ?? null, stateLabel: d.stateLabel, missing: d.id == null })),
  mayResolve: mayResolveJob(j),
  broughtIn: j.broughtIn ? `Brought in from Tally on ${formatInstant(j.broughtIn.at)}${j.broughtIn.byName ? ` by ${j.broughtIn.byName}` : ''}.` : null,
  history: j.history.map((h) => ({ at: h.at, text: h.text ?? h.outcome ?? h.code ?? '', byName: h.byName ?? null })),
  xml: j.xml || null,
  honesty: j.honesty,
});

/** POST /tally/jobs/:id/resolve takes a job that needs a person, and one held for a missing parent or that was never built. */
export const mayResolveJob = (j: { state: string; xml?: string | null; errorCode?: string | null; dependsOn: readonly { id?: string | null }[] }) =>
  j.state === 'FAILED' || j.state === 'DLQ' || (j.state === 'HELD' && (j.dependsOn.some((d) => d.id == null) || (!j.xml && !j.errorCode)));

export const toDifference = (d: ApiTallyDifference): TallyDifferenceView => ({
  id: d.id,
  kind: d.kind,
  kindLabel: d.kindLabel,
  version: d.version ?? null,
  state: d.state,
  open: OPEN_DIFFERENCE.has(d.state),
  docNo: d.docNo ?? null,
  number: d.number ?? null,
  voucherType: d.voucherType ?? null,
  date: d.date ?? null,
  party: d.party ?? null,
  foundAt: d.foundAt ?? null,
  foundBy: d.foundBy ?? null,
  tallyReadAt: d.tallyReadAt ?? null,
  appAt: d.appAt ?? null,
  foreignReference: d.foreignReference ?? null,
  statutory: (d.statutory ?? []).map((f) => ({ label: f.label || f.field, app: said(f.app), tally: f.carried === false ? 'not in Tally’s answer' : said(f.tally) })),
  agreedLines: d.agreedLines ? d.agreedLines.map(plain) : null,
  waiting: d.waiting ? { action: d.waiting.action, total: d.waiting.total ?? null, lines: (d.waiting.lines ?? []).map(plain) } : null,
  choices: d.choices ?? [],
  appLines: d.appLines ? d.appLines.map(plain) : null,
  appTotal: d.appTotal ?? null,
  tallyLines: d.tallyLines.map(plain),
  tallyTotal: d.tallyTotal ?? null,
  refusedReason: d.refusedReason ?? null,
  note: d.note ?? null,
  settledByName: d.settledByName ?? null,
  appEffect: d.appEffect ?? null,
  bringIn: d.bringIn ? { done: d.bringIn.done.map((s) => (s.docNo ? `${s.step} (${s.docNo})` : s.step)), failedStep: d.bringIn.failedStep ?? null, undone: d.bringIn.undone ?? [] } : null,
});

/** A count, or the length of a list, of what a night check left out. */
const countedOut = (v: unknown) => (typeof v === 'number' ? v : Array.isArray(v) ? v.length : 0);
const leftOutOf = (c: ApiNightlyRun['compared']) => {
  const parts = [countedOut(c.unreadable) > 0 && `${countedOut(c.unreadable)} in Tally could not be read`, countedOut(c.notRead) > 0 && `${countedOut(c.notRead)} not read`].filter(Boolean);
  return parts.length ? parts.join(', ') : null;
};

/**
 * When a finished night check's result is from: the time it finished (its figures are read then), not the time it started. A run
 * waits for Tally's lists, so one started by day may finish the next morning (started 18 Dec 11:54 am, finished 19 Dec 7:11 am, shown
 * as 18 Dec before: 19 Dec 2026). `startedAt` only when it started in another minute, so a quick run shows one time.
 */
export function nightlyWhen(run: Pick<NightlyRunView, 'at' | 'finishedAt'>): { at: string; startedAt: string | null } {
  if (!run.finishedAt) return { at: run.at, startedAt: null };
  const minute = (iso: string) => Math.floor(Date.parse(iso) / 60_000);
  return { at: run.finishedAt, startedAt: minute(run.finishedAt) === minute(run.at) ? null : run.at };
}

export const toNightly = (r: ApiNightlyRun): NightlyRunView => ({
  id: r.id,
  state: r.state,
  at: r.at,
  finishedAt: r.finishedAt ?? null,
  clean: r.clean,
  compared: { voucherBuckets: r.compared.voucherBuckets ?? null, customers: r.compared.customers ?? null, suppliers: r.compared.suppliers ?? null, items: r.compared.items ?? null, tallyVouchers: r.compared.tallyVouchers ?? null },
  leftOut: leftOutOf(r.compared),
  verified: r.verified,
  vouchers: r.vouchers,
  parties: r.parties.map((p) => ({ name: p.name, app: p.app, tally: p.tally, cause: p.cause })),
  items: r.items,
  unsent: (r.unsent ?? []).map((u) => ({ docNo: u.docNo, note: u.note ?? null })),
  failedReason: r.failedReason ?? null,
});

export function toConsoleView(c: ApiTallyConsole): TallyConsoleView {
  const k = (s: TallyJobState) => c.counts[s] ?? 0;
  const counts: Record<TallyJobState, number> = {
    QUEUED: k('QUEUED'),
    HELD: k('HELD'),
    SENDING: k('SENDING'),
    SYNCED: k('SYNCED'),
    VERIFIED: k('VERIFIED'),
    FAILED: k('FAILED'),
    DLQ: k('DLQ'),
    DRIFT: k('DRIFT'),
    SUPERSEDED: k('SUPERSEDED'),
    RESOLVED: k('RESOLVED'),
    WITHDRAWN: k('WITHDRAWN'),
  };
  const tenderBanks: Partial<Record<TenderMode, string | null>> = {};
  for (const m of TENDER_MODES) if (m in c.mapping.tenderBanks) tenderBanks[m] = c.mapping.tenderBanks[m] ?? null;
  return {
    banner: c.banner ?? null,
    xmlHonesty: c.xmlHonesty,
    company: c.company,
    tallyCompany: c.tallyCompany,
    mode: c.mode,
    health: {
      connector: c.health.connector,
      connectorLabel: c.health.connector ? `Connector connected${c.health.connectorVersion ? ` (v${c.health.connectorVersion})` : ''}` : 'Connector not connected',
      connectorVersion: c.health.connectorVersion ?? null,
      lastHelloAt: c.health.lastHelloAt ?? null,
      reachable: c.health.reachable,
      companyOpen: c.health.companyOpen,
      backup: c.health.backup,
      paused: c.health.paused,
      lastSendAt: c.health.lastSendAt ?? null,
      lastReadAt: c.health.lastReadAt ?? null,
      text: c.health.text ?? null,
      locked: null,
    },
    syncStart: c.syncStart ?? null,
    counts,
    countsAtLeast: c.countsAtLeast ?? [],
    lanes: c.lanes,
    oldestAgeMs: c.oldestAgeMs ?? null,
    averageDelayMs: c.averageDelayMs ?? null,
    numbersWaiting: c.numbersWaiting ? { count: c.numbersWaiting.count, atLeast: !!c.numbersWaiting.atLeast, oldestAgeMs: c.numbersWaiting.oldestAgeMs ?? null } : null,
    inTally: { sent: counts.SYNCED + counts.VERIFIED, direct: null },
    needsPerson: c.needsPerson.map(toJobRow),
    notChecked: (c.notChecked ?? []).map(toJobRow),
    queue: c.queue.map(toJobRow),
    recent: c.recent.map(toJobRow),
    differences: c.differences.map(toDifference),
    nightly: c.nightly.map(toNightly),
    more: { needsPerson: !!c.cursors?.needsPerson, notChecked: !!c.cursors?.notChecked, queue: !!c.cursors?.queue, recent: !!c.cursors?.recent },
    typeWarnings: c.typeWarnings ?? [],
    series: c.series,
    mapping: { voucherTypes: c.mapping.voucherTypes, ledgers: c.mapping.ledgers, tenderBanks },
    systemLedgers: c.systemLedgers
      ? { discount: c.systemLedgers.discount ?? null, freight: c.systemLedgers.freight ?? null, officeCash: c.systemLedgers.officeCash ?? null, mdCash: c.systemLedgers.mdCash ?? null }
      : null,
    banks: c.banks,
    simulator: null,
  };
}

