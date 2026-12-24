// One error type for every refusal the API (or the network) gives. Screens read `code` and show `message`.
import { lowerFirst } from '../lib/format';

export interface ApiErrorInit {
  status: number;
  code: string;
  message: string;
  details?: unknown;
  requestId?: string | null;
  retryAfterSeconds?: number | null;
}

export class ApiError extends Error {
  /** HTTP status; 0 when no answer came back (no connection, a timeout, the request was cancelled). */
  readonly status: number;
  /**
   * The service's own code (`AUTH_INVALID_CREDENTIALS`, `OFFICE_CASH_SHORT`), or an HTTP phrase for the guards' and
   * validation's refusals (`Unauthorized`, `Forbidden`, `Bad Request`), or `NETWORK` / `ABORTED` from this client.
   */
  readonly code: string;
  readonly details: unknown;
  /** The trace id in the services' logs: shown small in error messages, for support. */
  readonly requestId: string | null;
  readonly retryAfterSeconds: number | null;

  constructor(init: ApiErrorInit) {
    super(init.message);
    this.name = 'ApiError';
    this.status = init.status;
    this.code = init.code;
    this.details = init.details ?? null;
    this.requestId = init.requestId ?? null;
    this.retryAfterSeconds = init.retryAfterSeconds ?? null;
  }

  /** No answer at all, or the server or its session store is down: the session is kept and the call may be retried. */
  get isUnreachable() {
    return (this.status === 0 && this.code !== 'ABORTED') || this.status >= 500;
  }
}

export const isApiError = (e: unknown): e is ApiError => e instanceof ApiError;

/** The words a person sees when no answer came back. */
export const UNREACHABLE_MESSAGE = "Can't reach the server. Check the connection; your work here is kept.";

/**
 * What a long list's refusals mean, in the words of the people using the screens (release 0.1.0): the services' own sentences
 * speak of cursors and sort columns. USE_CURSOR itself never reaches a screen (paging.ts).
 */
export const LIST_WORDS: Readonly<Record<string, string>> = {
  USE_CURSOR: 'That page is too far down the list to open on its own. Narrow the filters, or go there with Next.',
  INVALID_CURSOR: 'The list changed since this page was opened. Go back to its first page.',
  // 0.2.0 step 5-17: scan's document search and Tally's name-fix search answer it too (details.matches: how many it stopped at)
  SEARCH_TOO_BROAD: 'Too many rows match this search to look through them all. Search for more of the text, or choose dates or another filter.',
  // 0.2.0 step 5-17 (document-scan): a search in the bill's date order with no bill dates
  SEARCH_NEEDS_DATES: 'A search in invoice date order needs the invoice dates. Search for more of the text, or choose dates or another filter.',
  SORT_NOT_SUPPORTED: 'This list cannot be put in that order with these filters. Leave out a filter, or use the usual order.',
  SORT_RANGE_TOO_LARGE: 'These dates hold too many rows to put in that order. Choose a shorter period, or use the usual order.',
};

/** The end of dispatch's PAPERS_PENDING sentence, which names only billing's queues. */
const PAPERS_TAIL = /billing sees why on the e-Invoice and e-Way Bill queues\.?$/;

/**
 * 409 PAPERS_PENDING (a trip's start or a delivery waits for its stops' papers) names where each missing paper is followed up
 * (0.2.0 step 4-5): an invoice number still to come from Tally on the Tally sync's "Waiting for Tally's number" list, an IRN or
 * an e-Way Bill on billing's e-Invoice and e-Way Bill queues. The service's sentence is kept; only its last words change.
 */
export function papersPendingText(message: string, details: unknown): string {
  const stops = typeof details === 'object' && details !== null ? (details as { stops?: unknown }).stops : null;
  const missing = new Set<unknown>(Array.isArray(stops) ? stops.flatMap((s: { missing?: unknown }) => (Array.isArray(s?.missing) ? s.missing : [])) : []);
  const where = [
    missing.has('INVOICE') && "the invoice numbers still to come from Tally are on Tally sync, Jobs, \"Waiting for Tally's number\" (the supervisor)",
    (missing.has('IRN') || missing.has('EWAY_BILL')) && 'the IRN and e-Way Bills on billing’s e-Invoices & e-Way Bills queues',
  ].filter((w): w is string => !!w);
  if (where.length === 0) return message;
  const tail = `${where.join('; ')}.`;
  return PAPERS_TAIL.test(message) ? message.replace(PAPERS_TAIL, tail) : `${message} ${tail.charAt(0).toUpperCase()}${tail.slice(1)}`;
}

const NOT_FOUND_ID = /^(.+?) [0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12} (?:does not exist|not found)(?: in [A-Z]+)?\.?$/i;

/** "Trip 01a2b269-… does not exist" without the long id, which tells a person nothing. */
export function notFoundText(message: string): string {
  const what = NOT_FOUND_ID.exec(message)?.[1];
  return what ? `This ${lowerFirst(what)} could not be found. It may have been removed, or be another company's.` : message;
}

/**
 * Builds an ApiError from a failed answer. The envelope is `{ success: false, error: { code, message, details }, requestId }`;
 * anything else (a proxy's HTML page, an empty body) still gives a usable error.
 */
export function errorFromResponse(status: number, body: unknown, headers: Headers): ApiError {
  const env = (typeof body === 'object' && body !== null ? body : {}) as {
    error?: { code?: unknown; message?: unknown; details?: unknown } | string;
    message?: unknown;
    requestId?: unknown;
  };
  const err = typeof env.error === 'object' && env.error !== null ? env.error : null;
  const code = typeof err?.code === 'string' ? err.code : typeof env.error === 'string' ? env.error : `HTTP_${status}`;
  const message =
    LIST_WORDS[code] ??
    (typeof err?.message === 'string' && err.message
      ? err.message
      : typeof env.message === 'string' && env.message
        ? env.message
        : status >= 500
          ? UNREACHABLE_MESSAGE
          : `The server refused this (${status}).`);
  const details = err?.details ?? null;
  const words = code === 'PAPERS_PENDING' ? papersPendingText(message, details) : notFoundText(message);
  const fromDetails =
    typeof details === 'object' && details !== null && typeof (details as { retryAfterSeconds?: unknown }).retryAfterSeconds === 'number'
      ? (details as { retryAfterSeconds: number }).retryAfterSeconds
      : null;
  const header = Number(headers.get('Retry-After'));
  return new ApiError({
    status,
    code,
    message: words,
    details,
    requestId: typeof env.requestId === 'string' ? env.requestId : headers.get('X-Request-Id'),
    retryAfterSeconds: fromDetails ?? (Number.isFinite(header) && header > 0 ? header : null),
  });
}

// ---------------------------------------------------------------- an older service (staging between releases)
// The services refuse a query parameter they do not know (ValidationPipe forbidNonWhitelisted), and answer Nest's own
// 404 for a route they do not have yet. A screen that uses a new filter or route reads these to fall back honestly (the
// old way, or a note that the filter comes with the next update) instead of showing a refusal or a false empty list.

/** The older service does not know the query parameter `name` yet: 400 "property <name> should not exist". */
export function refusesParam(e: unknown, ...names: string[]): boolean {
  if (!isApiError(e) || e.status !== 400) return false;
  const said = [e.message, ...(Array.isArray(e.details) ? e.details.map(String) : [])].join(' ');
  return names.some((n) => said.includes(`property ${n} should not exist`));
}

/** The service has no such route yet (an older release): Nest's 404 "Cannot GET /path", never a record not found. */
export function isMissingRoute(e: unknown): boolean {
  return isApiError(e) && e.status === 404 && /^Cannot (GET|POST|PUT|PATCH|DELETE) /.test(e.message);
}
