// The Tally sync beside its queue (release 0.1.0, tally-sync-service): how fresh Tally's side is, the paired connection (its stop, its
// release after a restored backup), what is read from Tally, the number series, the voucher types Tally holds, the names in
// Tally (the mapping) and the name fixes. Every list is by cursor, at most 100 a page. Refusals come as sentences; a note is
// 1 to 500 characters.
import { z } from 'zod';
import { request } from './client';
import { ENDPOINTS, pathOf } from './endpoints';

const text = z.string().nullish();
const n = z.number();
const page = <T extends z.ZodTypeAny>(item: T) => z.object({ items: z.array(item), nextCursor: z.string().nullable() });

export interface TallyPageQuery {
  cursor?: string;
  limit: number;
}
const pageQuery = (q: TallyPageQuery) => ({ cursor: q.cursor, limit: Math.min(100, Math.max(1, q.limit)) });
const noteOf = (note: string) => ({ note: note.trim() });
const byId = (id: string) => ({ id });

// ---------------------------------------------------------------- how fresh Tally's side is

const FreshnessSchema = z.object({
  company: z.string(),
  paired: z.boolean(),
  simulated: z.boolean().optional(),
  tallyAnswers: z.boolean(),
  countersAt: text,
  notAnsweringSince: text,
  /** What the agent says of a Tally that does not answer. */
  tallySays: text,
  changesNotRead: n,
  openDifferences: n,
  waitingPushes: n,
  /** Confirmed just before Tally stopped, and not read again since. */
  notChecked: n.nullish(),
  /** A count stopped at 1,000. */
  atLeast: z.boolean().optional(),
  readingStopped: z.boolean().optional(),
  held: text,
  paused: z.boolean().optional(),
  /** Why nothing is sent, in words; null when it is. */
  notSending: text,
  restoreToCompare: z.boolean().optional(),
  /** The dates the period open in Tally does not show: nothing dated then is sent. */
  notShown: z.object({ from: text, to: text, text: z.string() }).nullish(),
  /** Owners' documents that could not be read, so are not queued. */
  documentsNotRead: z.array(z.object({ what: z.string(), since: z.string(), rounds: n, documents: n.nullable() })).nullish(),
  /** How far what was deleted in Tally is known, and the lists the present night check still waits for. */
  deletions: z.object({ checkedTo: text, onlyFrom: text, onlyTo: text, listsLeft: n, waitingSince: text, text: z.string() }).nullish(),
  text: text,
});
export type ApiTallyFreshness = z.infer<typeof FreshnessSchema>;

/** GET /tally/freshness (anyone signed in): one cheap read, never of Tally itself. */
export const getTallyFreshness = (signal?: AbortSignal) => request(ENDPOINTS.tally.freshness, { signal, schema: FreshnessSchema });

// ---------------------------------------------------------------- connections

const ConnectionSchema = z.object({
  id: z.string(),
  clientId: text,
  tallyCompanyName: z.string(),
  tallyCompanyGuid: text,
  mode: z.enum(['SIMULATED', 'REAL']),
  status: z.string(),
  syncStart: text,
  paused: z.boolean(),
  createdAt: z.string(),
  lastHelloAt: text,
  agentVersion: text,
  agentProduct: text,
  /** Tally's version, or what the agent says while Tally does not answer. */
  tallyVersion: text,
  tallyReachable: z.boolean(),
  companyOpen: z.boolean(),
  backup: z.boolean(),
  disabledAt: text,
  countersAt: text,
  stops: z.array(z.string()),
  /** Stopped after Tally stopped twice in half an hour: nothing is sent or read until someone resumes it. */
  breakerAt: text,
  breakerReason: text,
  /** Held after a backup was restored in Tally: nothing is sent until someone releases it. */
  heldCode: text,
  heldAt: text,
  heldReason: text,
  /** Nothing is sent until Tally's history is checked (a stop, a restart, a silence). */
  historyCheckSince: text,
  restoreToCompare: z.boolean(),
  notShown: z.object({ from: text, to: text, since: text, again: text, text: z.string() }).nullish(),
});
export type ApiTallyConnection = z.infer<typeof ConnectionSchema>;
const ConnectionPageSchema = page(ConnectionSchema);

export const listTallyConnections = (q: TallyPageQuery, signal?: AbortSignal) => request(ENDPOINTS.tally.connections, { query: pageQuery(q), signal, schema: ConnectionPageSchema });
export interface ConnectionBody {
  clientId?: string | null;
  tallyCompanyName?: string;
  tallyCompanyGuid?: string | null;
  mode?: 'SIMULATED' | 'REAL';
  syncStart?: string;
}
export const createTallyConnection = (body: ConnectionBody) => request(ENDPOINTS.tally.connections, { body, schema: ConnectionSchema });
/** One Tally holds every company of its agent: whoever resumes it resumes each, and must have access to each (403 COMPANY_NOT_ALLOWED). */
export const resumeTallyConnection = (id: string, note: string) => request(pathOf(ENDPOINTS.tally.connectionResume, byId(id)), { body: noteOf(note), schema: ConnectionSchema });
export const releaseTallyConnection = (id: string, note: string) => request(pathOf(ENDPOINTS.tally.connectionRelease, byId(id)), { body: noteOf(note), schema: ConnectionSchema });
export const disableTallyConnection = (id: string, note: string) => request(pathOf(ENDPOINTS.tally.connectionDisable, byId(id)), { body: noteOf(note), schema: ConnectionSchema });
export const setTallyConnectionMode = (id: string, mode: 'SIMULATED' | 'REAL', syncStart: string) =>
  request(pathOf(ENDPOINTS.tally.connectionMode, byId(id)), { method: 'PUT', body: { mode, syncStart }, schema: ConnectionSchema });

// ---------------------------------------------------------------- what is read from Tally

const PullSchema = z.object({
  id: z.string(),
  stream: z.string(),
  tile: text,
  state: z.string(),
  rows: n,
  unread: n,
  lastAt: text,
  attempts: n,
  errorCode: text,
  parkedAt: text,
});
export type ApiTallyPull = z.infer<typeof PullSchema>;
const PullPageSchema = page(PullSchema);
export const listTallyPull = (q: TallyPageQuery, signal?: AbortSignal) => request(ENDPOINTS.tally.pull, { query: pageQuery(q), signal, schema: PullPageSchema });
export const resumeTallyPull = (id: string) => request(pathOf(ENDPOINTS.tally.pullResume, byId(id)), { method: 'POST', schema: PullSchema });

// ---------------------------------------------------------------- number series and voucher types

const SeriesSchema = z.object({ seriesKey: z.string(), fy: z.string(), expectedNext: n, held: n });
export type ApiTallySeries = z.infer<typeof SeriesSchema>;
const SeriesPageSchema = page(SeriesSchema);
export const listTallySeries = (q: TallyPageQuery, signal?: AbortSignal) => request(ENDPOINTS.tally.series, { query: pageQuery(q), signal, schema: SeriesPageSchema });
/** PUT /tally/series-expected: the next number expected, which can only go up (the numbers between are not waited for). */
export const raiseTallySeries = (body: { seriesKey: string; fy: string; next: number; note: string }) =>
  request(ENDPOINTS.tally.seriesExpected, { method: 'PUT', body: { ...body, note: body.note.trim() }, schema: z.unknown() });

const VoucherTypeSchema = z.object({ name: z.string(), parent: text, unsafe: text, seenAt: text });
export type ApiTallyVoucherType = z.infer<typeof VoucherTypeSchema>;
const VoucherTypePageSchema = page(VoucherTypeSchema);
export const listTallyVoucherTypes = (q: TallyPageQuery, signal?: AbortSignal) => request(ENDPOINTS.tally.voucherTypes, { query: pageQuery(q), signal, schema: VoucherTypePageSchema });

// ---------------------------------------------------------------- names in Tally

export const TALLY_VOUCHER_KEYS = ['salesInstitutional', 'salesRetail', 'salesLulu', 'creditNote', 'purchase', 'receipt', 'payment', 'contra', 'stockJournal'] as const;
export const TALLY_LEDGER_KEYS = ['sales', 'purchaseLocal', 'purchaseInterstate', 'cgst', 'sgst', 'igst', 'roundOff'] as const;
const UnitSchema = z.object({ name: z.string(), decimals: n, erp: text, auto: z.boolean().optional() });
const MappingSchema = z.object({
  tallyCompany: z.string(),
  voucherTypes: z.record(z.string(), z.string().nullable()),
  ledgers: z.record(z.string(), z.string().nullable()),
  batch: z.string(),
  godown: z.string(),
  wmPrefix: z.string(),
  wmStockGroup: z.string(),
  priceUdf: z.object({ tag: z.string(), index: n }),
  debtorsGroup: z.string(),
  creditorsGroup: z.string(),
  units: z.array(UnitSchema),
  backupWindows: z.array(z.object({ from: z.string(), to: z.string() })),
  sendSalesCancel: z.boolean(),
  typeCheck: z.enum(['OFF', 'WARN', 'HOLD']),
  updatedAt: text,
});
export type ApiTallyMapping = z.infer<typeof MappingSchema>;
export const getTallyMapping = (signal?: AbortSignal) => request(ENDPOINTS.tally.mapping, { signal, schema: MappingSchema });

/** The fields a person changed, alone; a changed company name is repeated in confirmTallyCompany. A person's units replace their earlier ones. */
export type MappingEdit = Partial<Omit<ApiTallyMapping, 'updatedAt' | 'voucherTypes' | 'ledgers' | 'units'>> & {
  voucherTypes?: Record<string, string>;
  ledgers?: Record<string, string>;
  units?: { name: string; decimals: number; erp?: string | null }[];
  confirmTallyCompany?: string;
};
export const editTallyMapping = (body: MappingEdit) => request(ENDPOINTS.tally.mapping, { method: 'PUT', body, schema: z.unknown() });

export const NAME_FIX_KINDS = ['CUSTOMER', 'SUPPLIER', 'ITEM', 'WM_ITEM', 'BANK', 'HEAD', 'LEDGER_SETTING', 'LEDGER_NAME', 'ITEM_NAME'] as const;
export type NameFixKind = (typeof NAME_FIX_KINDS)[number];
const NameFixSchema = z.object({ id: z.string(), subjectKind: z.string(), subjectId: z.string(), label: z.string(), tallyName: z.string(), automatic: z.boolean(), createdAt: text });
export type ApiNameFix = z.infer<typeof NameFixSchema>;
const NameFixPageSchema = page(NameFixSchema);
export const listNameFixes = (q: TallyPageQuery & { kind?: NameFixKind; automatic?: boolean; search?: string }, signal?: AbortSignal) =>
  request(ENDPOINTS.tally.nameFixes, { query: { ...pageQuery(q), kind: q.kind, automatic: q.automatic, search: q.search?.trim().slice(0, 100) || undefined }, signal, schema: NameFixPageSchema });
export const changeNameFix = (id: string, tallyName: string) => request(pathOf(ENDPOINTS.tally.nameFix, byId(id)), { method: 'PUT', body: { tallyName: tallyName.trim() }, schema: z.unknown() });
export const removeNameFix = (id: string) => request(pathOf(ENDPOINTS.tally.nameFix, byId(id)), { method: 'DELETE', schema: z.unknown() });
