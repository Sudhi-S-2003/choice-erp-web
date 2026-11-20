// The Tally console's view shapes, built from tally-sync-service (api/tally.ts), so TallySync.tsx reads one shape.
// Typed without casts. A few fields the service does not send (an edit note on a difference, vouchers entered straight
// into Tally, a locked period, simulator controls) are always null; the agent's hello and a nightly run still waiting
// for Tally are filled in from the service.
import type { NightlyRun, TallyJobState } from '../types';
import type { ApiNightlyRun, ApiTallyConsole, ApiTallyDifference, ApiTallyJob, ApiTallyJobRow } from './tally';

/** The job states (kept here, not in ./tally, so this file imports only types from it). */
export const TALLY_JOB_STATES = ['QUEUED', 'HELD', 'SENDING', 'SYNCED', 'VERIFIED', 'FAILED', 'DLQ', 'DRIFT', 'SUPERSEDED', 'RESOLVED'] as const satisfies readonly TallyJobState[];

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
  problem: { id: string; kind: string; name: string } | null;
}

export interface TallyJobDetailView extends TallyJobRowView {
  voucherType: string | null;
  docDate: string | null;
  tallyId: number | null;
  plain: PlainLine[];
  dependsOn: { docNo: string; stateLabel: string }[];
  history: { at: string; text: string; byName: string | null }[];
  xml: string | null;
  honesty: string;
}

export interface TallyDifferenceView {
  id: string;
  kind: 'EDITED' | 'DELETED' | 'DIRECT';
  kindLabel: string;
  state: string;
  /** Open: waiting for the supervisor (a half-done bring-in counts). */
  open: boolean;
  docNo: string | null;
  number: string | null;
  voucherType: string | null;
  date: string | null;
  party: string | null;
  /** What was changed in Tally: always null, the service sends no note. */
  editNote: string | null;
  appLines: PlainLine[] | null;
  appTotal: number | null;
  tallyLines: PlainLine[];
  tallyTotal: number | null;
  refusedReason: string | null;
  note: string | null;
  settledByName: string | null;
  appEffect: string | null;
  /** Live: the steps a half-done bring-in already took, and where it stopped. */
  bringIn: { done: string[]; failedStep: string | null } | null;
}

export interface NightlyRunView {
  id: string;
  /** Live: a run waits for the agent's exports from Tally, then is DONE or FAILED. */
  state: 'WAITING_FOR_TALLY' | 'DONE' | 'FAILED';
  at: string;
  clean: boolean;
  compared: { voucherBuckets: number | null; customers: number | null; suppliers: number | null; items: number | null };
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
    /** The agent on the Tally PC said hello in the last 2 minutes. */
    agent: boolean;
    agentLabel: string;
    agentVersion: string | null;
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
  lanes: { MASTER: number; VOUCHER: number };
  oldestAgeMs: number | null;
  averageDelayMs: number | null;
  /** In Tally: sent (synced and verified); `direct` (entered straight into Tally) is always null. */
  inTally: { sent: number; direct: number | null };
  needsPerson: TallyJobRowView[];
  queue: TallyJobRowView[];
  recent: TallyJobRowView[];
  differences: TallyDifferenceView[];
  nightly: NightlyRunView[];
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
});

const plain = (l: { label: string; detail?: string | null; debit?: number | null; credit?: number | null }): PlainLine => ({ label: l.label, detail: l.detail ?? null, debit: l.debit ?? null, credit: l.credit ?? null });

export const toJobDetail = (j: ApiTallyJob): TallyJobDetailView => ({
  ...toJobRow(j),
  voucherType: j.voucherType ?? null,
  docDate: j.docDate ?? null,
  tallyId: j.tallyIds?.masterId ?? null,
  plain: j.plain.map(plain),
  dependsOn: j.dependsOn.map((d) => ({ docNo: d.docNo, stateLabel: d.stateLabel })),
  history: j.history.map((h) => ({ at: h.at, text: h.text ?? h.outcome ?? h.code ?? '', byName: h.byName ?? null })),
  xml: j.xml || null,
  honesty: j.honesty,
});

export const toDifference = (d: ApiTallyDifference): TallyDifferenceView => ({
  id: d.id,
  kind: d.kind,
  kindLabel: d.kindLabel,
  state: d.state,
  open: OPEN_DIFFERENCE.has(d.state),
  docNo: d.docNo ?? null,
  number: d.number ?? null,
  voucherType: d.voucherType ?? null,
  date: d.date ?? null,
  party: d.party ?? null,
  editNote: null,
  appLines: d.appLines ? d.appLines.map(plain) : null,
  appTotal: d.appTotal ?? null,
  tallyLines: d.tallyLines.map(plain),
  tallyTotal: d.tallyTotal ?? null,
  refusedReason: d.refusedReason ?? null,
  note: d.note ?? null,
  settledByName: d.settledByName ?? null,
  appEffect: d.appEffect ?? null,
  bringIn: d.bringIn ? { done: d.bringIn.done.map((s) => (s.docNo ? `${s.step} (${s.docNo})` : s.step)), failedStep: d.bringIn.failedStep ?? null } : null,
});

const toNightly = (r: ApiNightlyRun): NightlyRunView => ({
  id: r.id,
  state: r.state,
  at: r.at,
  clean: r.clean,
  compared: { voucherBuckets: r.compared.voucherBuckets ?? null, customers: r.compared.customers ?? null, suppliers: r.compared.suppliers ?? null, items: r.compared.items ?? null },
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
      agent: c.health.agent,
      agentLabel: c.health.agent ? `Agent connected${c.health.agentVersion ? ` (v${c.health.agentVersion})` : ''}` : 'Agent not connected',
      agentVersion: c.health.agentVersion ?? null,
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
    lanes: c.lanes,
    oldestAgeMs: c.oldestAgeMs ?? null,
    averageDelayMs: c.averageDelayMs ?? null,
    inTally: { sent: counts.SYNCED + counts.VERIFIED, direct: null },
    needsPerson: c.needsPerson.map(toJobRow),
    queue: c.queue.map(toJobRow),
    recent: c.recent.map(toJobRow),
    differences: c.differences.map(toDifference),
    nightly: c.nightly.map(toNightly),
    series: c.series,
    mapping: { voucherTypes: c.mapping.voucherTypes, ledgers: c.mapping.ledgers, tenderBanks },
    systemLedgers: c.systemLedgers
      ? { discount: c.systemLedgers.discount ?? null, freight: c.systemLedgers.freight ?? null, officeCash: c.systemLedgers.officeCash ?? null, mdCash: c.systemLedgers.mdCash ?? null }
      : null,
    banks: c.banks,
    simulator: null,
  };
}

