// The Tally sync on tally-sync-service (port 4011): the console (agent health, the queue, what needs a person,
// differences with Tally, the nightly check, names in Tally), one job whole, search, the XML, and the supervisor's actions.
// Shapes are the real answers (the staging traces and the service's DTOs). Paths come from ./endpoints.ts.
//
// Where the service differs from 07-CROSS-CUTTING-SERVICES.md (the service is the truth):
// - There is no GET /tally/status, no POST /tally/sync and no tally:sync_trigger. The console is GET /tally/console; the
//   agent on the Tally PC leases jobs by itself. A person can send the next job, pause, or start the nightly check.
// - The agent counts as connected only while its hello is under 2 minutes old (health.agent).
// - POST /tally/nightly answers 202 at once ({ runId, state }); the run finishes when the agent's exports arrive (the
//   console's nightly list shows it), or fails after 2 hours. No agent: the run is saved FAILED.
// - Bringing a Tally-only entry into the app is POST /tally/differences/:id/bring-in, no body: tally-sync calls the
//   owning service itself. A refused bring-in still answers 200, with `brought: false`.
// - A date range's XML is a raw XML file (fetched as a blob); one job's XML is JSON.
// - Validation refusals here are VALIDATION_FAILED; a note is required (1 to 500 characters) wherever the body has one.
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
  problem: z.object({ id: z.string(), kind: z.string(), name: z.string() }).nullish(),
  origin: z.string(),
  createdAt: z.string(),
  syncedAt: text,
  seq: n,
});
export type ApiTallyJobRow = z.infer<typeof JobRowSchema>;

const DifferenceSchema = z.object({
  id: z.string(),
  kind: z.enum(['EDITED', 'DELETED', 'DIRECT']),
  kindLabel: z.string(),
  /** OPEN and BRINGING_IN are open; RESENT, ACCEPTED, BROUGHT_IN and RESOLVED are settled. */
  state: z.string(),
  docNo: text,
  voucherType: text,
  number: text,
  date: text,
  party: text,
  foundBy: text,
  refusedReason: text,
  bringIn: z.object({ steps: z.array(z.string()), done: z.array(z.object({ step: z.string(), docNo: text })), failedStep: text }).nullish(),
  note: text,
  appEffect: text,
  settledByName: text,
  tallyTotal: n.nullish(),
  appTotal: n.nullish(),
  appLines: z.array(PlainSchema).nullish(),
  tallyLines: z.array(PlainSchema),
});
export type ApiTallyDifference = z.infer<typeof DifferenceSchema>;

const NightlySchema = z.object({
  id: z.string(),
  state: z.enum(['WAITING_FOR_TALLY', 'DONE', 'FAILED']),
  at: z.string(),
  /** Empty while waiting or after a failure. */
  compared: z.object({ voucherBuckets: n.nullish(), customers: n.nullish(), suppliers: n.nullish(), items: n.nullish() }),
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

const ConsoleSchema = z.object({
  /** SIMULATED: "Simulated: nothing is sent to a real Tally". Null when paired with a real Tally. */
  banner: text,
  xmlHonesty: z.string(),
  company: z.string(),
  tallyCompany: z.string(),
  mode: z.string(),
  health: z.object({
    /** A hello from the agent in the last 2 minutes. */
    agent: z.boolean(),
    agentVersion: text,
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
  lanes: z.object({ MASTER: n, VOUCHER: n }),
  oldestAgeMs: n.nullish(),
  averageDelayMs: n.nullish(),
  needsPerson: z.array(JobRowSchema),
  queue: z.array(JobRowSchema),
  recent: z.array(JobRowSchema),
  differences: z.array(DifferenceSchema),
  nightly: z.array(NightlySchema),
  series: z.array(z.object({ seriesKey: z.string(), fy: z.string(), expectedNext: n, held: n })),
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

const NotYetSchema = z.object({ count: n, masters: n, needsPerson: n, differences: n });
/** GET /tally/not-yet (tally:view): the small "not yet in Tally" count. */
export const getNotYetInTally = (signal?: AbortSignal) => request(ENDPOINTS.tally.notYet, { signal, schema: NotYetSchema });

/** GET /tally/search (tally:view): the latest 50 jobs matching every word (at most 100 characters). */
export const searchTally = (q: string, signal?: AbortSignal) => request(ENDPOINTS.tally.search, { query: { q: q.trim().slice(0, 100) }, signal, schema: z.array(JobRowSchema) });

const JobDetailSchema = JobRowSchema.extend({
  xml: text,
  plain: z.array(PlainSchema),
  total: n.nullish(),
  tallyIds: z.object({ masterId: n, alterId: n.nullish(), guid: text }).nullish(),
  dependsOn: z.array(z.object({ id: text, docNo: z.string(), state: text, stateLabel: z.string() })),
  history: z.array(z.object({ at: z.string(), text: text, byName: text, outcome: text, code: text })),
  honesty: z.string(),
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
}
const ChipsSchema = z.record(z.string(), z.object({ label: z.string(), tone: z.enum(['slate', 'emerald', 'rose', 'amber']) }));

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

/** POST /tally/pause: stop or resume sending (send-next and reading go on). */
export const pauseTally = (paused: boolean) => request(ENDPOINTS.tally.pause, { body: { paused }, schema: z.object({ paused: z.boolean() }) });

/** POST /tally/send-next: hands the next job to the agent (the result shows on the console later). */
export const sendNextToTally = () => request(ENDPOINTS.tally.sendNext, { method: 'POST', schema: z.object({ did: z.string(), text: z.string() }) });

/** POST /tally/jobs/:id/retry: a failed job back in the queue. */
export const retryTallyJob = (id: string) => request(pathOf(ENDPOINTS.tally.retry, { id }), { method: 'POST', schema: JobRowSchema });

/** POST /tally/jobs/:id/fix: the name Tally uses (a bank id for a payment mode); frees every job waiting on the same name. */
export const fixTallyJob = (id: string, name: string) => request(pathOf(ENDPOINTS.tally.fix, { id }), { body: { name: name.trim() }, schema: z.object({ freed: z.array(z.string()) }) });

/** POST /tally/jobs/:id/resolve: the job will not go to Tally (a later one of its series can go). */
export const resolveTallyJob = (id: string, note: string) => request(pathOf(ENDPOINTS.tally.resolveJob, { id }), { body: noteBody(note), schema: JobRowSchema });

/** POST /tally/differences/:id/resend: the app's version goes again (edited or missing in Tally). */
export const resendDifference = (id: string) => request(pathOf(ENDPOINTS.tally.resend, { id }), { method: 'POST', schema: JobRowSchema });

/** POST /tally/differences/:id/accept: Tally's version is accepted, with a note. The document does not change. */
export const acceptDifference = (id: string, note: string) => request(pathOf(ENDPOINTS.tally.accept, { id }), { body: noteBody(note), schema: DifferenceSchema });

/** POST /tally/differences/:id/resolve: settled with a note (a half-done bring-in first takes its stock back). */
export const resolveDifference = (id: string, note: string) => request(pathOf(ENDPOINTS.tally.resolveDifference, { id }), { body: noteBody(note), schema: DifferenceSchema });

/** POST /tally/differences/:id/removed: records that accounts deleted a Tally-only entry in Tally. Nothing is deleted here. */
export const removedInTally = (id: string, note: string) => request(pathOf(ENDPOINTS.tally.removed, { id }), { body: noteBody(note), schema: DifferenceSchema });

/** POST /tally/differences/:id/bring-in: a Tally-only entry brought into the app as already in Tally. */
export const bringInDifference = (id: string) =>
  request(pathOf(ENDPOINTS.tally.bringIn, { id }), { method: 'POST', schema: z.object({ brought: z.boolean(), docNo: text, reason: text, state: z.string() }) });

/** POST /tally/nightly (202): starts the nightly comparison; it finishes when the agent's exports arrive. */
export const startNightly = () => request(ENDPOINTS.tally.nightly, { method: 'POST', schema: z.object({ runId: z.string(), state: z.string(), requests: n }) });

/** PUT /tally/sync-start: only documents from this date (00:00 Indian time) are queued; moving it back queues the older. */
export const setSyncStart = (date: string) => request(ENDPOINTS.tally.syncStart, { method: 'PUT', body: { date }, schema: z.object({ syncStart: z.string(), queuedOlder: n }) });

/** PUT /tally/tender-banks/:mode: which bank a payment mode posts to (null unsets it). */
export const setTenderBank = (mode: 'UPI' | 'BANK' | 'CARD' | 'CHEQUE', bankId: string | null) =>
  request(pathOf(ENDPOINTS.tally.tenderBank, { mode }), { method: 'PUT', body: { bankId }, schema: z.record(z.string(), z.string().nullable()) });

