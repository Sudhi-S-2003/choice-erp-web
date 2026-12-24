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
  /** What the connector says of a Tally that does not answer. */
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

const UpdateSchema = z.object({ state: z.enum(['REQUIRED', 'AVAILABLE', 'CURRENT']), version: text, minimum: z.string(), latest: z.string(), text: z.string() });
export type ApiConnectorUpdate = z.infer<typeof UpdateSchema>;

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
  connectorVersion: text,
  /** 0.2.0 step 3-4: REQUIRED (no jobs until updated), AVAILABLE or CURRENT against MIN_CONNECTOR_VERSION and the latest the ERP release knows of. */
  connectorUpdate: UpdateSchema.nullish(),
  connectorProduct: text,
  /** Tally's version as the connector last read it. */
  tallyVersion: text,
  /** 0.2.0 3-2: why Tally does not answer as it should, and the connector's words for it; null when it does. */
  tallyTrouble: z.enum(['NOT_RUNNING', 'NOT_ANSWERING', 'SLOW']).nullish(),
  tallyTroubleText: text.optional(),
  /** 0.2.0 3-2: a result the connector could not report after 10 tries (the RESULT_NOT_REPORTED alert's words); null when none. */
  resultNotReported: z.object({ jobId: z.string(), step: z.string(), tries: n, text: z.string() }).nullish(),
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
  /** 0.2.0 piece 12: the paired company loaded in Tally with another GUID than the one learned (nothing sent or read), with why */
  guidRefused: z.object({ since: text, text: z.string() }).nullish(),
  /** The last second copy of the connector the service refused, and where it ran */
  secondCopy: z.object({ at: text, machine: text }).nullish(),
  connectorMachine: text.optional(),
  /** The earliest the sync start may move back to: the one the connection was paired (or switched mode) with */
  syncStartFloor: text.optional(),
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
/** One Tally holds every company of its connector: whoever resumes it resumes each, and must have access to each (403 COMPANY_NOT_ALLOWED). */
export const resumeTallyConnection = (id: string, note: string) => request(pathOf(ENDPOINTS.tally.connectionResume, byId(id)), { body: noteOf(note), schema: ConnectionSchema });
export const releaseTallyConnection = (id: string, note: string) => request(pathOf(ENDPOINTS.tally.connectionRelease, byId(id)), { body: noteOf(note), schema: ConnectionSchema });
export const disableTallyConnection = (id: string, note: string) => request(pathOf(ENDPOINTS.tally.connectionDisable, byId(id)), { body: noteOf(note), schema: ConnectionSchema });
export const setTallyConnectionMode = (id: string, mode: 'SIMULATED' | 'REAL', syncStart: string) =>
  request(pathOf(ENDPOINTS.tally.connectionMode, byId(id)), { method: 'PUT', body: { mode, syncStart }, schema: ConnectionSchema });

// ---------------------------------------------------------------- the guided setup (0.2.0 step 3-4)

export const SETUP_STEPS = ['APP', 'ENROL', 'PAIR', 'HELLO', 'CHECKS'] as const;
export type SetupStepKey = (typeof SETUP_STEPS)[number];
const SetupCheckSchema = z.object({
  area: z.enum(['APP', 'COMPANY', 'VOUCHER_TYPE', 'LEDGER', 'GROUP']),
  key: z.string(),
  name: text,
  state: z.enum(['OK', 'MISSING', 'NOT_READ']),
  text: z.string(),
});
export type ApiSetupCheck = z.infer<typeof SetupCheckSchema>;
const ListReadSchema = z.object({ readAt: text, reading: z.boolean(), parked: z.boolean(), askedAt: text, error: text });
const SetupSchema = z.object({
  companyId: z.string(),
  connection: ConnectionSchema.nullable(),
  app: z
    .object({
      clientId: z.string(),
      read: z.boolean(),
      found: z.boolean(),
      type: z.string().optional(),
      status: z.string().optional(),
      companies: z.array(z.string()).optional(),
      activeKeys: n.optional(),
      enrolled: z.boolean().optional(),
      mayUseCompany: z.boolean().optional(),
    })
    .nullable(),
  connector: z.object({ heard: z.boolean(), lastHelloAt: text, waitingSince: text, version: text, update: UpdateSchema.nullish() }),
  lists: z.object({ masters: ListReadSchema, types: ListReadSchema }),
  ownersRead: z.boolean(),
  checks: z.array(SetupCheckSchema),
  summary: z.object({ ok: n, missing: n, notRead: n }),
  steps: z.array(z.object({ key: z.enum(SETUP_STEPS), done: z.boolean(), skipped: z.boolean() })),
  at: z.string(),
});
export type ApiTallySetup = z.infer<typeof SetupSchema>;

/** GET /tally/setup (tally:manage): where this book's setup of a Tally PC stands. Before pairing, the app chosen is watched for its enrolment. */
export const getTallySetup = (clientId: string | null, signal?: AbortSignal) => request(ENDPOINTS.tally.setup, { query: clientId ? { clientId } : {}, signal, schema: SetupSchema });
// ---------------------------------------------------------------- the connector's version and its history (0.2.0 part 5-8c)

const ConnectorReleaseSchema = z.object({
  version: z.string(),
  /** The day it was published (YYYY-MM-DD), or null while it is not released yet. */
  released: text,
  /** What changed, 2 to 5 plain lines. */
  changes: z.array(z.string()),
  /** True: from erpVersion on, an older connector gets no job until it is updated. */
  required: z.boolean(),
  /** The lowest Choice ERP release it works with. */
  erpVersion: z.string(),
  /** Newer than the connector this book's PC runs: "what changed since your version". */
  newerThanYours: z.boolean(),
});
export type ApiConnectorRelease = z.infer<typeof ConnectorReleaseSchema>;
const ConnectorVersionsSchema = z.object({
  companyId: z.string(),
  paired: z.boolean(),
  heardAt: text,
  /** The version this book's paired connector said last; null before its first hello. */
  yours: text,
  latest: z.string(),
  minimum: z.string(),
  /** The same notice as the connection card and the setup (REQUIRED, AVAILABLE, CURRENT); null when nothing was heard. */
  update: UpdateSchema.nullish(),
  newer: n,
  /** One page of them, newest first. */
  versions: z.array(ConnectorReleaseSchema),
  nextCursor: z.string().nullish().transform((c) => c ?? null),
});
export type ApiConnectorVersions = z.infer<typeof ConnectorVersionsSchema>;
export const VERSION_FILTERS = ['NEWER', 'REQUIRED'] as const;
export interface ConnectorVersionsQuery extends TallyPageQuery {
  search?: string;
  show?: (typeof VERSION_FILTERS)[number];
}
/** GET /tally/connector/versions (tally:manage): your connector, the latest, the required minimum and a page of the releases, newest first. */
export const getConnectorVersions = (q: ConnectorVersionsQuery, signal?: AbortSignal) =>
  request(ENDPOINTS.tally.connectorVersions, { query: { ...pageQuery(q), search: q.search?.trim().slice(0, 100) || undefined, show: q.show }, signal, schema: ConnectorVersionsSchema });

/** POST /tally/setup/check (tally:manage): Tally's voucher types and master names read again (read only), at most one of each waiting. */
export const checkTallySetup = () =>
  request(ENDPOINTS.tally.setupCheck, { method: 'POST', schema: z.object({ asked: z.object({ types: z.boolean(), masters: z.boolean() }), setup: SetupSchema }) });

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
/** POST /tally/pull/:id/resume: a stopped read goes on from where it stood. The reason is required and kept in the audit (0.2.0 step 3-5). */
export const resumeTallyPull = (id: string, note: string) => request(pathOf(ENDPOINTS.tally.pullResume, byId(id)), { body: noteOf(note), schema: PullSchema });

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
/** Ledgers that may stay unset (0.2.0 D2-52): a credit note without reference goes to the discount ledger until one is named. */
export const TALLY_OPTIONAL_LEDGER_KEYS = ['creditNoteWithoutRef'] as const;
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
const NameFixSchema = z.object({ id: z.string(), subjectKind: z.string(), subjectId: z.string(), label: z.string(), tallyName: z.string(), /** Renamed in Tally since: the name it holds now. */ nowInTally: text, automatic: z.boolean(), createdAt: text });
export type ApiNameFix = z.infer<typeof NameFixSchema>;
// 0.2.0 step 5-17: searched, the answer is `{ items, pagination: { limit, totalItems: null }, nextCursor }` (no total: Next by the
// cursor alone), and a search too broad to look through is 400 SEARCH_TOO_BROAD (api/errors.ts LIST_WORDS). A missing cursor is the end
const NameFixPageSchema = z.object({ items: z.array(NameFixSchema), nextCursor: z.string().nullish().transform((c) => c ?? null) });
export const listNameFixes = (q: TallyPageQuery & { kind?: NameFixKind; automatic?: boolean; search?: string }, signal?: AbortSignal) =>
  request(ENDPOINTS.tally.nameFixes, { query: { ...pageQuery(q), kind: q.kind, automatic: q.automatic, search: q.search?.trim().slice(0, 100) || undefined }, signal, schema: NameFixPageSchema });
export const changeNameFix = (id: string, tallyName: string) => request(pathOf(ENDPOINTS.tally.nameFix, byId(id)), { method: 'PUT', body: { tallyName: tallyName.trim() }, schema: z.unknown() });
export const removeNameFix = (id: string) => request(pathOf(ENDPOINTS.tally.nameFix, byId(id)), { method: 'DELETE', schema: z.unknown() });

/** The customers and suppliers Tally has no ledger for (0.3.0 part E). `read` is false until Tally's whole ledger list was read. */
export const PARTY_KINDS = ['CUSTOMER', 'SUPPLIER'] as const;
export type PartyKind = (typeof PARTY_KINDS)[number];
const MissingLedgerSchema = z.object({
  kind: z.enum(PARTY_KINDS),
  id: z.string(),
  name: z.string(),
  code: text,
  /** The ledger its bills would name. */
  ledger: z.string(),
  /** The ERP sent this ledger once: gone from Tally since, so it is never made again, only named. */
  madeBefore: z.boolean(),
  nowInTally: text,
});
export type ApiMissingLedger = z.infer<typeof MissingLedgerSchema>;
const MissingLedgerPageSchema = z.object({ read: z.boolean(), items: z.array(MissingLedgerSchema), nextCursor: z.string().nullish().transform((c) => c ?? null) });
export type ApiMissingLedgerPage = z.infer<typeof MissingLedgerPageSchema>;
export const listMissingLedgers = (kind: PartyKind, q: TallyPageQuery, signal?: AbortSignal) => request(ENDPOINTS.tally.missingLedgers, { query: { ...pageQuery(q), kind }, signal, schema: MissingLedgerPageSchema });
export const nameMissingLedger = (kind: PartyKind, id: string, tallyName: string) => request(pathOf(ENDPOINTS.tally.missingLedgerName, { kind, id }), { body: { tallyName: tallyName.trim() }, schema: z.unknown() });
export const makeMissingLedger = (kind: PartyKind, id: string) => request(pathOf(ENDPOINTS.tally.missingLedgerMake, { kind, id }), { method: 'POST', schema: z.unknown() });

// ---------------------------------------------------------------- the opening-bills read and the number gaps (0.2.0 step 4-4)

/**
 * GET /tally/opening-bills (tally:view): the opening-bills read at cut-over for this Tally history, or none asked yet. The read
 * waits for the end of office hours (it is heavy, never made while people work in Tally) and releases the jobs held
 * BILL_NOT_IN_TALLY whose bill Tally shows open. States are kept as text: a new one must not stop the panel from loading.
 */
const OpeningBillsSchema = z.object({
  run: z
    .object({
      id: z.string(),
      /** WAITING (for the connector's answer), DONE or FAILED. */
      state: z.string(),
      epoch: n.nullish(),
      askedBy: text,
      askedAt: text,
      asks: n,
      rows: n,
      skipped: n,
      released: n,
      doneAt: text,
      error: text,
      read: z.object({ state: z.string(), attempts: n, error: text }).nullish(),
    })
    .nullable(),
  /** The connector on the Tally PC has the opening-bills read (an older one cannot make it: 422 CONNECTOR_TOO_OLD). */
  connectorHasIt: z.boolean(),
  /** A waiting read is made only once office hours end. */
  inOfficeHours: z.boolean(),
});
export type ApiOpeningBills = z.infer<typeof OpeningBillsSchema>;
export const getOpeningBills = (signal?: AbortSignal) => request(ENDPOINTS.tally.openingBills, { signal, schema: OpeningBillsSchema });
/** POST /tally/opening-bills/read (tally:manage, audited): asked once; asking again answers the same read (`asked` false), a failed one is read again. */
export const askOpeningBills = () => request(ENDPOINTS.tally.openingBillsRead, { method: 'POST', schema: OpeningBillsSchema.extend({ asked: z.boolean() }) });

/** A number gap the nightly check found in a Tally series, with where its "Look again" stands. */
const NumberGapSchema = z.object({
  id: z.string(),
  voucherType: z.string(),
  /** The financial year's first calendar year (2026 for 2026-27). */
  fy: n,
  /** The number with its numeric part as #: CW-#/26-27. */
  pattern: text,
  fromNo: z.string(),
  toNo: z.string(),
  /** The gap in words, from the service. */
  text: z.string(),
  foundAt: text,
  /** FILLED, LOOKING_AGAIN or OPEN. */
  state: z.string(),
  lookAgain: z
    .object({
      askedAt: text,
      askedBy: text,
      afterChange: text,
      waiting: z.boolean(),
      lookedAt: text,
      /** FILLED, PARTLY_FILLED or STILL_MISSING once looked at. */
      result: text,
      found: n.nullish(),
    })
    .nullable(),
  filledAt: text,
});
export type ApiNumberGap = z.infer<typeof NumberGapSchema>;
/** GET /tally/number-gaps (tally:view): newest found first, by cursor. */
export const listNumberGaps = (q: TallyPageQuery, signal?: AbortSignal) => request(ENDPOINTS.tally.numberGaps, { query: pageQuery(q), signal, schema: page(NumberGapSchema) });
/** POST /tally/number-gaps/:id/look-again (tally:manage, audited): looked at again once the next change read from Tally covers it. */
export const lookAgainAtGap = (id: string) => request(pathOf(ENDPOINTS.tally.numberGapLookAgain, byId(id)), { method: 'POST', schema: z.object({ asked: z.boolean(), gap: NumberGapSchema }) });

// ---------------------------------------------------------------- the read templates (0.2.0 step 5-4)

const ReadTemplateSchema = z.object({
  kind: z.string(),
  /** The kind in plain words, from the service. */
  label: z.string(),
  /** LIGHT, MEDIUM or HEAVY: from its p95, HEAVY for a list whose cost grows with the books, HEAVY with no time at all. */
  costClass: z.string(),
  growsWithBooks: z.boolean(),
  /** False: the time is still the figure measured on the client's data before install (T0); no read of it has run here yet. */
  measured: z.boolean(),
  lastMs: n.nullable(),
  lastAt: text,
  p95Ms: n.nullable(),
  runs: n,
  /** A read of it timed out or stopped Tally: none is sent until a person turns it back on. */
  suspect: z.boolean(),
  suspectAt: text,
  suspectReason: text,
  releasedAt: text,
  releasedBy: text,
});
export type ApiReadTemplate = z.infer<typeof ReadTemplateSchema>;
/** GET /tally/read-templates (tally:view): the kinds of read of this company's mode. One small list (a fixed set of kinds): no paging. */
export const listReadTemplates = (signal?: AbortSignal) => request(ENDPOINTS.tally.readTemplates, { signal, schema: z.object({ mode: z.string(), items: z.array(ReadTemplateSchema) }) });
/** POST /tally/read-templates/:kind/release (tally:manage, audited): a suspect kind back on, with the reason (NOTE_REQUIRED without one; 409 NOT_SUSPECT). */
export const releaseReadTemplate = (kind: string, note: string) => request(pathOf(ENDPOINTS.tally.readTemplateRelease, { kind }), { body: noteOf(note), schema: ReadTemplateSchema });
