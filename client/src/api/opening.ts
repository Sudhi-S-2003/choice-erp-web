// Opening balances at go-live, per company. Each kind lives with the service that owns it: stock with
// inventory-godown-service, customer bills and cash and bank with customer-receivables-service, supplier bills with
// procurement-payables-service. Every route is admin:settings:manage. Shapes are the services' answers (opening.service.ts
// in each) and the staging traces (inventory.md, customers.md, purchase.md). Paths come from ./endpoints.ts.
//
// Where the services differ from each other:
// - Stock is checked and saved in one step (POST /inventory/opening/import, which keeps the file and answers an importId)
//   and posted by that id (POST /inventory/opening/confirm). The other kinds are checked (…/preview, nothing saved) and
//   posted by sending the same file again (…/post).
// - GET /inventory/opening/status answers for every kind and every owner (it reads the owners' views), so the screen
//   needs no other status call. POST /inventory/opening/go-live locks every kind at once: stock here, then each owner
//   through its own …/opening/lock (those are for the go-live, not for the screen). Repeating it finishes an owner that
//   did not lock (502 GO_LIVE_INCOMPLETE names it); a company fully live answers 409 ALREADY_LIVE.
// - Stock is valued at cost: the status gives its totals only to those who may see cost (null otherwise).
import { z } from 'zod';
import { download, request } from './client';
import { ENDPOINTS } from './endpoints';

export type OpeningKind = 'STOCK' | 'CUSTOMER_BILLS' | 'SUPPLIER_BILLS' | 'CASH_BANK';

const text = z.string().nullish();
const KindCountSchema = z.object({ entries: z.number(), total: z.number().nullable() });

const StatusSchema = z.object({
  /** Set only once every kind is locked. */
  goLiveAt: text,
  goLiveBy: text,
  /** Each kind's own lock: a go-live that did not finish leaves some kinds locked. */
  goLive: z.array(z.object({ kind: z.string(), goLiveAt: text })),
  counts: z.object({ STOCK: KindCountSchema, CUSTOMER_BILLS: KindCountSchema, SUPPLIER_BILLS: KindCountSchema, CASH_BANK: KindCountSchema }),
  cashBank: z.array(z.object({ account: z.string(), kind: z.string(), amount: z.number() })),
  imports: z.array(
    z.object({
      id: z.string(),
      kind: z.string(),
      label: z.string(),
      rows: z.number(),
      total: z.number().nullable(),
      replaced: z.boolean(),
      at: z.string(),
      byName: z.string(),
    }),
  ),
});
export type ApiOpeningStatus = z.infer<typeof StatusSchema>;

/** GET /inventory/opening/status: every kind's entries and totals, the latest imports, the go-live. */
export const getOpeningStatus = (signal?: AbortSignal) => request(ENDPOINTS.inventory.openingStatus, { signal, schema: StatusSchema });

/** The sample CSV for a kind: example rows from this book's own masters that pass the import's checks. */
const SAMPLE: Record<OpeningKind, string> = {
  STOCK: ENDPOINTS.inventory.openingSample,
  CUSTOMER_BILLS: ENDPOINTS.customers.openingSample,
  SUPPLIER_BILLS: ENDPOINTS.purchase.openingSample,
  CASH_BANK: ENDPOINTS.customers.openingCashBankSample,
};
export const downloadOpeningSample = (kind: OpeningKind) => download(SAMPLE[kind]);

const PreviewRowSchema = z.object({
  line: z.number(),
  ok: z.boolean(),
  error: text,
  /** What the row will post, in the order of `columns`. */
  cells: z.array(z.string()),
  amount: z.number(),
});
const PreviewSchema = z.object({
  /** Stock only: the saved file that confirm posts. */
  importId: z.string().optional(),
  columns: z.array(z.string()),
  valid: z.number(),
  invalid: z.number(),
  total: z.number(),
  /** Earlier opening entries of the kind that posting replaces. */
  replaces: z.number(),
  /** Why the file cannot be posted at all (the kind is locked). */
  blocked: text,
  items: z.array(PreviewRowSchema),
  pagination: z.object({ totalItems: z.number() }),
});
export type ApiOpeningPreview = z.infer<typeof PreviewSchema>;

/** Refused rows come first, so the first 100 show what needs fixing. */
const PREVIEW_ROWS = { page: 1, limit: 100 };
const PREVIEW: Record<Exclude<OpeningKind, 'STOCK'>, string> = {
  CUSTOMER_BILLS: ENDPOINTS.customers.openingPreview,
  SUPPLIER_BILLS: ENDPOINTS.purchase.openingPreview,
  CASH_BANK: ENDPOINTS.customers.openingCashBankPreview,
};

/** Every row checked. Stock keeps the file for the confirm (a newer upload replaces it); the other kinds save nothing. */
export const previewOpening = (kind: OpeningKind, csv: string) =>
  kind === 'STOCK'
    ? request(ENDPOINTS.inventory.openingImport, { body: { kind, csv }, query: PREVIEW_ROWS, schema: PreviewSchema })
    : request(PREVIEW[kind], { body: { csv }, query: PREVIEW_ROWS, schema: PreviewSchema });

const PostedSchema = z.object({ posted: z.number(), total: z.number() });
const POST: Record<Exclude<OpeningKind, 'STOCK'>, string> = {
  CUSTOMER_BILLS: ENDPOINTS.customers.openingPost,
  SUPPLIER_BILLS: ENDPOINTS.purchase.openingPost,
  CASH_BANK: ENDPOINTS.customers.openingCashBankPost,
};

/**
 * Posts the checked file as OPENING entries, all or nothing. `replace` is needed when earlier entries exist (409
 * CONFIRM_REPLACE otherwise). Stock posts the saved import by its id (409 OPENING_IMPORT_STALE after a newer upload).
 */
export const postOpening = (kind: OpeningKind, csv: string, importId: string | null, replace: boolean) =>
  kind === 'STOCK'
    ? request(ENDPOINTS.inventory.openingConfirm, { body: { importId, replace }, schema: PostedSchema })
    : request(POST[kind], { body: { csv, replace }, schema: PostedSchema });

/** POST /inventory/opening/go-live: locks every kind, at every owner. Permanent. (Not run on staging: it cannot be undone.) */
export const markGoLive = () => request(ENDPOINTS.inventory.openingGoLive, { method: 'POST', schema: z.object({ complete: z.boolean(), goLiveAt: text }) });
