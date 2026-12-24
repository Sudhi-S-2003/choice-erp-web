// The Tally sync on tally-sync-service (port 4011): the console (connector health, the queue, what needs a person,
// differences with Tally, the nightly check, names in Tally), one job whole, search, the XML, and the supervisor's actions.
// Shapes are the real answers (the staging traces and the service's DTOs). Paths come from ./endpoints.ts.
//
// Where the service differs from 07-CROSS-CUTTING-SERVICES.md (the service is the truth):
// - There is no GET /tally/status, no POST /tally/sync and no tally:sync_trigger. The console is GET /tally/console; the
//   connector on the Tally PC leases jobs by itself. A person can send the next job, pause, or start the nightly check.
// - The connector counts as connected only while its hello is under 2 minutes old (health.connector).
// - POST /tally/nightly answers 202 at once ({ runId, state }); the run finishes when the connector's exports arrive (the
//   console's nightly list shows it); a person's run fails after 2 hours, the system's waits for Tally up to 7 days. No connector: FAILED.
// - Bringing a Tally-only entry into the app is POST /tally/differences/:id/bring-in, no body: tally-sync calls the
//   owning service itself. A refused bring-in still answers 200, with `brought: false`.
// - A date range's XML is a raw XML file (fetched as a blob); one job's XML is JSON.
// - Validation refusals here are VALIDATION_FAILED; a note is required (1 to 500 characters) wherever the body has one.
// - Jobs, differences, night checks and the search page by cursor (at most 100 a page, no total).
// - Settling a difference names the version it was shown (`seen`): 409 DIFFERENCE_CHANGED when Tally holds a newer one.
import { z } from 'zod';
import { download, request } from './client';
import { ENDPOINTS, pathOf } from './endpoints';
import { TALLY_JOB_STATES } from './tallyViews';

const text = z.string().nullish();
const n = z.number();

const StateSchema = z.enum(TALLY_JOB_STATES);
const PlainSchema = z.object({ label: z.string(), detail: text, debit: n.nullish(), credit: n.nullish() });

const JobRowSchema = z.object({
  id: z.string(),
  ref: z.string(),
  kind: z.string(),
  kindLabel: z.string(),
  action: z.string(),
  lane: z.string(),
  docNo: z.string(),
  docDate: text,
  party: text,
  voucherType: text,
  state: StateSchema,
  stateLabel: z.string(),
  heldReason: text,
  attempts: n,
  errorCode: text,
  errorText: text,
  /** The server's plain words for the error; null while Tally is only away. */
  howToFix: text,
  problem: z.object({ id: z.string(), kind: z.string(), name: z.string(), tallyName: text }).nullish(),
  origin: z.string(),
  /** Confirmed, then Tally stopped, and it could not be read again since. */
  notChecked: z.object({ since: z.string(), text: z.string() }).nullish(),
  /** A step Tally has been at for a minute or more. */
  working: z.object({ text: z.string() }).nullish(),
  /** A ledger or item that is not in Tally as it should be, field by field. */
  masterFields: z.array(z.object({ tag: z.string(), label: text, app: z.unknown(), agreed: z.unknown(), tally: z.unknown() })).nullish(),
  createdAt: z.string(),
  syncedAt: text,
  seq: n,
});
const JobPageSchema = z.object({ items: z.array(JobRowSchema), nextCursor: z.string().nullable() });
export type ApiTallyJobPage = z.infer<typeof JobPageSchema>;
export type ApiTallyJobRow = z.infer<typeof JobRowSchema>;

const DifferenceSchema = z.object({
  id: z.string(),
  kind: z.string(),
  kindLabel: z.string(),
  /** Which version of Tally's entry this shows: named back when it is settled. */
  version: text,
  /** OPEN and BRINGING_IN are open; RESENT, ACCEPTED, BROUGHT_IN and RESOLVED are settled. */
  state: z.string(),
  docNo: text,
  voucherType: text,
  number: text,
  date: text,
  party: text,
  foundAt: text,
  foundBy: text,
  /** STATUTORY: an IRN or e-way bill number differs. */
  cause: text,
  statutory: z.array(z.object({ field: z.string(), label: text, app: z.unknown(), tally: z.unknown(), carried: z.boolean().optional() })).nullish(),
  tallyReadAt: text,
  appAt: text,
  settledAt: text,
  foreignReference: text,
  agreedLines: z.array(PlainSchema).nullish(),
  /** The app's change that waits for this to be settled. */
  waiting: z.object({ action: z.string(), total: n.nullish(), lines: z.array(PlainSchema).nullish() }).nullish(),
  /** What may be done with it, each with what it does, in words. */
  choices: z.array(z.object({ choice: z.string(), does: z.string() })).nullish(),
  refusedReason: text,
  bringIn: z
    .object({ steps: z.array(z.string()), done: z.array(z.object({ step: z.string(), docNo: text })), failedStep: text, undone: z.array(z.string()).nullish() })
    .nullish(),
  note: text,
  appEffect: text,
  settledByName: text,
  tallyTotal: n.nullish(),
  appTotal: n.nullish(),
  appLines: z.array(PlainSchema).nullish(),
  tallyLines: z.array(PlainSchema),
});
export type ApiTallyDifference = z.infer<typeof DifferenceSchema>;
const DifferencePageSchema = z.object({ items: z.array(DifferenceSchema), nextCursor: z.string().nullable() });
export type ApiTallyDifferencePage = z.infer<typeof DifferencePageSchema>;

const NightlySchema = z.object({
  id: z.string(),
  state: z.enum(['WAITING_FOR_TALLY', 'DONE', 'FAILED']),
  /** When the run started (a person asked, or the system: the evening, or the pairing). */
  at: z.string(),
  /** When it finished or failed; null while it waits for Tally, which may be hours or days later (19 Dec 2026). */
  finishedAt: text,
  /** Empty while waiting or after a failure. */
  compared: z.object({
    voucherBuckets: n.nullish(),
    customers: n.nullish(),
    suppliers: n.nullish(),
    items: n.nullish(),
    tallyVouchers: n.nullish(),
    /** What Tally listed and could not be read, and what was not asked for: never counted as missing. */
    unreadable: z.unknown(),
    notRead: z.unknown(),
  }),
  vouchers: z.array(z.object({ voucherType: z.string(), date: z.string(), appCount: n, appTotal: n, tallyCount: n, tallyTotal: n, cause: z.string() })),
  parties: z.array(z.object({ kind: z.string(), name: z.string(), ledger: z.string(), app: n, tally: n, cause: z.string() })),
  items: z.array(z.object({ name: z.string(), stockItem: z.string(), app: n, tally: n, unit: z.string(), cause: z.string() })),
  verified: n,
  newDifferences: n,
  unsent: z.array(z.object({ docNo: z.string(), note: text })).nullish(),
  clean: z.boolean(),
  failedReason: text,
});
export type ApiNightlyRun = z.infer<typeof NightlySchema>;
const NightlyPageSchema = z.object({ items: z.array(NightlySchema), nextCursor: z.string().nullable() });
export type ApiNightlyPage = z.infer<typeof NightlyPageSchema>;

const ConsoleSchema = z.object({
  /** SIMULATED: "Simulated: nothing is sent to a real Tally". Null when paired with a real Tally. */
  banner: text,
  xmlHonesty: z.string(),
  company: z.string(),
  tallyCompany: z.string(),
  mode: z.string(),
  health: z.object({
    /** A hello from the connector in the last 2 minutes. */
    connector: z.boolean(),
    connectorVersion: text,
    lastHelloAt: text,
    reachable: z.boolean(),
    companyOpen: z.boolean(),
    backup: z.boolean(),
    paused: z.boolean(),
    lastSendAt: text,
    lastReadAt: text,
    text,
  }),
  syncStart: text,
  counts: z.record(z.string(), n),
  /** States counted up to a cap: the count reads "10,000+". */
  countsAtLeast: z.array(z.string()).nullish(),
  lanes: z.object({ MASTER: n, VOUCHER: n }),
  oldestAgeMs: n.nullish(),
  averageDelayMs: n.nullish(),
  /** 0.2.0 step 3-3: the app's vouchers still waiting for Tally's number; the list is GET /tally/jobs?view=numbers-waiting. */
  numbersWaiting: z.object({ count: n, atLeast: z.boolean().nullish(), oldestAt: text, oldestAgeMs: n.nullish() }).nullish(),
  needsPerson: z.array(JobRowSchema),
  notChecked: z.array(JobRowSchema).nullish(),
  queue: z.array(JobRowSchema),
  recent: z.array(JobRowSchema),
  differences: z.array(DifferenceSchema),
  nightly: z.array(NightlySchema),
  series: z.array(z.object({ seriesKey: z.string(), fy: z.string(), expectedNext: n, held: n })),
  /** Where each list goes on (null: it is whole). */
  cursors: z.record(z.string(), z.string().nullable()).nullish(),
  /** Voucher types of this company whose number series can renumber or repeat. */
  typeWarnings: z.array(z.object({ voucherType: z.string(), why: z.string() })).nullish(),
  mapping: z.object({
    voucherTypes: z.record(z.string(), z.string().nullable()),
    ledgers: z.record(z.string(), z.string().nullable()),
    tenderBanks: z.record(z.string(), z.string().nullable()),
  }),
  /** Null when the owner service could not be read. */
  systemLedgers: z.object({ discount: text, freight: text, officeCash: text, mdCash: text }).nullish(),
  /** Names arrive masked. */
  banks: z.array(z.object({ id: z.string(), name: z.string(), active: z.boolean() })),
});
export type ApiTallyConsole = z.infer<typeof ConsoleSchema>;

/** GET /tally/console (tally:view): the open book's sync, whole. */
export const getTallyConsole = (signal?: AbortSignal) => request(ENDPOINTS.tally.console, { signal, schema: ConsoleSchema });

const SisterSchema = z
  .object({ company: z.string(), reachable: z.boolean(), companyOpen: z.boolean(), pending: n, needsPerson: n })
  .nullable();
/** GET /tally/sister (tally:view): the other book in brief, or null without access to it or a pairing. */
export const getTallySister = (signal?: AbortSignal) => request(ENDPOINTS.tally.sister, { signal, schema: SisterSchema });

/** `atLeast`: a count stopped at its cap, so it reads "1,000+". */
const NotYetSchema = z.object({ count: n, masters: n, needsPerson: n, differences: n, atLeast: z.boolean().optional() });
export type ApiNotYet = z.infer<typeof NotYetSchema>;
/** GET /tally/not-yet (tally:view): the small "not yet in Tally" count. */
export const getNotYetInTally = (signal?: AbortSignal) => request(ENDPOINTS.tally.notYet, { signal, schema: NotYetSchema });

export interface TallyPage {
  cursor?: string;
  limit: number;
}
const pageOf = (p: TallyPage) => ({ cursor: p.cursor, limit: Math.min(100, Math.max(1, p.limit)) });
/** A date range for the lists that take one: document dates for the jobs and the search (newest document first then), when a
 *  difference was found, the day of a nightly run. Business days, both included; an empty side is open. */
export interface TallyDates {
  from?: string;
  to?: string;
}
const datesOf = (d: TallyDates) => ({ from: d.from || undefined, to: d.to || undefined });

/** GET /tally/search (tally:view): the jobs matching every word (at most 100 characters), newest first, a page at a time. */
export const searchTally = (q: string, p: TallyPage, signal?: AbortSignal, d: TallyDates = {}) => request(ENDPOINTS.tally.search, { query: { q: q.trim().slice(0, 100), ...pageOf(p), ...datesOf(d) }, signal, schema: JobPageSchema });

/** GET /tally/jobs (tally:view): one of the console's lists, a page at a time. */
/** numbers-waiting (0.2.0 step 3-3): the app's vouchers still waiting for Tally's number, oldest first; it takes no document dates. */
export type TallyJobList = 'needs-person' | 'queue' | 'not-checked' | 'recent' | 'numbers-waiting';
export const listTallyJobs = (view: TallyJobList, p: TallyPage, signal?: AbortSignal, d: TallyDates = {}) => request(ENDPOINTS.tally.jobs, { query: { view, ...pageOf(p), ...datesOf(d) }, signal, schema: JobPageSchema });

/** GET /tally/differences (tally:view): newest first, a page at a time. */
export interface DifferenceFilters {
  state: readonly string[];
  kind?: string;
  foundBy?: string;
  statutory?: boolean;
}
export const listTallyDifferences = (f: DifferenceFilters, p: TallyPage, signal?: AbortSignal, d: TallyDates = {}) =>
  request(ENDPOINTS.tally.differences, {
    query: { state: f.state.join(','), kind: f.kind, foundBy: f.foundBy, cause: f.statutory ? 'STATUTORY' : undefined, ...pageOf(p), ...datesOf(d) },
    signal,
    schema: DifferencePageSchema,
  });

/** GET /tally/nightly (tally:view): the night checks, newest first, a page at a time. */
export const listNightly = (p: TallyPage, signal?: AbortSignal, d: TallyDates = {}) => request(ENDPOINTS.tally.nightly, { query: { ...pageOf(p), ...datesOf(d) }, signal, schema: NightlyPageSchema });

const JobDetailSchema = JobRowSchema.extend({
  xml: text,
  plain: z.array(PlainSchema),
  total: n.nullish(),
  tallyIds: z.object({ masterId: n, alterId: n.nullish(), guid: text }).nullish(),
  dependsOn: z.array(z.object({ id: text, docNo: z.string(), state: text, stateLabel: z.string() })),
  history: z.array(z.object({ at: z.string(), text: text, byName: text, outcome: text, code: text })),
  honesty: z.string(),
  broughtIn: z.object({ at: z.string(), byName: text }).nullish(),
});
export type ApiTallyJob = z.infer<typeof JobDetailSchema>;
/** GET /tally/jobs/:id (tally:view): the voucher as plain lines, the exact XML, and the document's history. */
export const getTallyJob = (id: string, signal?: AbortSignal) => request(pathOf(ENDPOINTS.tally.job, { id }), { signal, schema: JobDetailSchema });

/** GET /tally/xml?jobId= (tally:view): one job's import file. */
export const getTallyJobXml = (jobId: string) => request(ENDPOINTS.tally.xml, { query: { jobId }, schema: z.object({ filename: z.string(), xml: z.string(), count: n }) });

/** GET /tally/xml?from=&to= (tally:view): every voucher of the dates in one import file (a raw XML file, at most 366 days). */
export async function downloadTallyXml(from: string, to: string): Promise<{ blob: Blob; fileName: string; count: number | null }> {
  const { blob, fileName, headers } = await download(ENDPOINTS.tally.xml, { query: { from, to } });
  const count = Number(headers.get('X-Tally-Count'));
  return { blob, fileName: fileName ?? `tally-${from}-to-${to}.xml`, count: Number.isFinite(count) && headers.has('X-Tally-Count') ? count : null };
}

// ---------------------------------------------------------------- the chip on a document

export interface ApiTallyChip {
  label: string;
  tone: 'slate' | 'emerald' | 'rose' | 'amber';
  /** It does not go to Tally (made before the sync start, or resolved so): no number comes from there (0.3.0). */
  notSent?: boolean;
}
const ChipsSchema = z.record(z.string(), z.object({ label: z.string(), tone: z.enum(['slate', 'emerald', 'rose', 'amber']), notSent: z.boolean().optional() }));

// Every chip on a screen asks for its own document; the asks of one moment go together, 100 refs to a call.
let waiting = new Map<string, ((chip: ApiTallyChip | null) => void)[]>();
let timer: ReturnType<typeof setTimeout> | null = null;

async function flush() {
  timer = null;
  const batch = waiting;
  waiting = new Map();
  const refs = [...batch.keys()];
  for (let i = 0; i < refs.length; i += 100) {
    const part = refs.slice(i, i + 100);
    try {
      const chips = await request(ENDPOINTS.tally.chips, { query: { refs: part.join(',') }, schema: ChipsSchema });
      for (const ref of part) for (const done of batch.get(ref) ?? []) done(chips[ref] ?? null);
    } catch {
      // A chip is a hint: when it cannot be read, the document simply shows none
      for (const ref of part) for (const done of batch.get(ref) ?? []) done(null);
    }
  }
}

/** GET /tally/chips (anyone signed in): one document's chip; no chip for a document with no job (before the sync start). */
export function getTallyChip(ref: string): Promise<ApiTallyChip | null> {
  return new Promise((resolve) => {
    waiting.set(ref, [...(waiting.get(ref) ?? []), resolve]);
    if (!timer) timer = setTimeout(() => void flush(), 30);
  });
}

// ---------------------------------------------------------------- the supervisor's actions (tally:manage)

const noteBody = (note: string) => ({ note: note.trim() });

/** POST /tally/pause: stop or resume sending for this company (send-next and reading go on; the other company carries on). The reason is required and kept in the audit (0.2.0 step 3-5). */
export const pauseTally = (paused: boolean, note: string) => request(ENDPOINTS.tally.pause, { body: { paused, ...noteBody(note) }, schema: z.object({ paused: z.boolean() }) });

/** POST /tally/send-next: hands the next job to the connector (the result shows on the console later). */
export const sendNextToTally = () => request(ENDPOINTS.tally.sendNext, { method: 'POST', schema: z.object({ did: z.string(), text: z.string() }) });

/** POST /tally/jobs/:id/retry: a failed job back in the queue. */
export const retryTallyJob = (id: string) => request(pathOf(ENDPOINTS.tally.retry, { id }), { method: 'POST', schema: JobRowSchema });

/** POST /tally/jobs/:id/fix: the name Tally uses (a bank id for a payment mode); frees every job waiting on the same name. */
export const fixTallyJob = (id: string, name: string) => request(pathOf(ENDPOINTS.tally.fix, { id }), { body: { name: name.trim() }, schema: z.object({ freed: z.array(z.string()) }) });

/** POST /tally/jobs/:id/resolve: the job will not go to Tally (a later one of its series can go). */
export const resolveTallyJob = (id: string, note: string) => request(pathOf(ENDPOINTS.tally.resolveJob, { id }), { body: noteBody(note), schema: JobRowSchema });

/** The version of the difference it was shown with, so a newer one is never settled unseen. */
const seenBody = (seen: string | null | undefined) => (seen ? { seen } : {});

/** POST /tally/differences/:id/resend: the app's version goes again (edited or missing in Tally). */
export const resendDifference = (id: string, seen?: string | null) => request(pathOf(ENDPOINTS.tally.resend, { id }), { body: seenBody(seen), schema: JobRowSchema });

/** POST /tally/differences/:id/accept: Tally's version is accepted, with a note. The document does not change. */
export const acceptDifference = (id: string, note: string, seen?: string | null) => request(pathOf(ENDPOINTS.tally.accept, { id }), { body: { ...noteBody(note), ...seenBody(seen) }, schema: DifferenceSchema });

/** POST /tally/differences/:id/resolve: settled with a note (a half-done bring-in first takes its stock back). */
export const resolveDifference = (id: string, note: string, seen?: string | null) =>
  request(pathOf(ENDPOINTS.tally.resolveDifference, { id }), { body: { ...noteBody(note), ...seenBody(seen) }, schema: DifferenceSchema });

/** POST /tally/differences/:id/removed: records that accounts deleted a Tally-only entry in Tally. Nothing is deleted here. */
export const removedInTally = (id: string, note: string, seen?: string | null) => request(pathOf(ENDPOINTS.tally.removed, { id }), { body: { ...noteBody(note), ...seenBody(seen) }, schema: DifferenceSchema });

/** POST /tally/differences/:id/bring-in: a Tally-only entry brought into the app as already in Tally. */
export const bringInDifference = (id: string, seen?: string | null) =>
  request(pathOf(ENDPOINTS.tally.bringIn, { id }), { body: seenBody(seen), method: 'POST', schema: z.object({ brought: z.boolean(), docNo: text, reason: text, state: z.string() }) });

/** POST /tally/nightly (202): starts the night check, or lets one that waits for the end of the office hours go on now. */
export const startNightly = () => request(ENDPOINTS.tally.nightly, { method: 'POST', schema: z.object({ runId: z.string(), state: z.string(), requests: n }) });

/** GET /tally/sync-start/preview: what moving the sync start to a date would queue, and the earliest date allowed (0.2.0 piece 12). Nothing changes. */
export const previewSyncStart = (date: string) =>
  request(ENDPOINTS.tally.syncStartPreview, { query: { date }, schema: z.object({ syncStart: z.string(), date: z.string(), back: z.boolean(), floor: z.string(), allowed: z.boolean(), noteRequired: z.boolean(), queued: n, uncounted: z.array(z.string()) }) });

/** PUT /tally/sync-start: only documents from this date (00:00 Indian time) are queued; moving it back queues the older, needs a note (kept in the audit) and stays at or after the floor. */
export const setSyncStart = (date: string, note?: string) =>
  request(ENDPOINTS.tally.syncStart, { method: 'PUT', body: { date, ...(note?.trim() ? noteBody(note) : {}) }, schema: z.object({ syncStart: z.string(), queuedOlder: n }) });

/** PUT /tally/tender-banks/:mode: which bank a payment mode posts to (null unsets it). */
export const setTenderBank = (mode: 'UPI' | 'BANK' | 'CARD' | 'CHEQUE', bankId: string | null) =>
  request(pathOf(ENDPOINTS.tally.tenderBank, { mode }), { method: 'PUT', body: { bankId }, schema: z.record(z.string(), z.string().nullable()) });

