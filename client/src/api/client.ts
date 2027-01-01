// The one way the app calls the API. Cookies carry the session (`credentials: 'include'`): this code never sees, stores or
// sends a token. Every refusal becomes an ApiError; what happens next follows the decision table in ./decision.ts.
import type { ZodType, ZodTypeDef } from 'zod';

/** A schema that checks an answer into T; what it reads may have another shape (a transform reshapes it). */
type AnswerSchema<T> = ZodType<T, ZodTypeDef, unknown>;
import { worksInGodown } from '../auth/godown';
import { config } from '../config';
import { decide, isPublicAuthPath } from './decision';
import { ApiError, errorFromResponse, UNREACHABLE_MESSAGE } from './errors';

export type Query = Record<string, string | number | boolean | null | undefined>;

export interface RequestOptions<T> {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  query?: Query;
  body?: unknown;
  /** TanStack Query's signal: leaving a screen cancels its calls. */
  signal?: AbortSignal;
  /** The book for this call. Left out: the session's active book (none on the public auth routes). `null`: no header. */
  company?: string | null;
  /** The godown for this call (X-Godown-Id). Left out: the open one, for an API that works in a godown (auth/godown.ts). */
  godown?: string;
  /** Checks the answer's shape. Fields the schema does not name are dropped, so a token in an answer is never kept. */
  schema?: AnswerSchema<T>;
  /** Never refresh after a 401 (the refresh code's own check of `/auth/me`, made while it holds the refresh lock). */
  noRefresh?: boolean;
  /** The browser's cache for this call. Left out: what the answer's own Cache-Control says. */
  cache?: RequestCache;
  /** `If-Match: "<revision>"`: the version of a record this write was made from (an e-mail template's draft), so a newer one is refused, never overwritten. */
  ifMatch?: number;
  /** `Idempotency-Key: <key>` (0.2.0 part 5-20b): the same write sent again with the same key is done once (a message resent). 1 to 200 of A-Z a-z 0-9 . _ : - */
  idempotencyKey?: string;
}

export type RefreshOutcome = 'ok' | 'ended' | 'offline';

/** What the session store lends the client, set once at start-up (and replaced in tests). */
export interface ClientHooks {
  activeCompany(): string | null;
  /** The godown open on this page, or null where the whole company is meant (auth/godown.ts). */
  activeGodown(): string | null;
  refresh(): Promise<RefreshOutcome>;
  sessionEnded(): void;
  companyRejected(): void;
}

let hooks: ClientHooks = {
  activeCompany: () => null,
  activeGodown: () => null,
  refresh: async () => 'ended',
  sessionEnded: () => undefined,
  companyRejected: () => undefined,
};

export function configureClient(next: Partial<ClientHooks>) {
  hooks = { ...hooks, ...next };
}

export function request<T = unknown>(path: string, opts: RequestOptions<T> = {}): Promise<T> {
  return send(path, opts);
}

/** A multipart upload (a scanned document): the browser sets the boundary, the answer is the usual JSON envelope. */
export function upload<T = unknown>(path: string, form: FormData, opts: Omit<RequestOptions<T>, 'body' | 'method'> = {}): Promise<T> {
  return send(path, { ...opts, form });
}

/** A file from the API (a CSV export, a scanned original): the bytes as they came (a CSV keeps its BOM) and the server's name for it. */
export async function download(path: string, opts: Pick<RequestOptions<unknown>, 'query' | 'signal' | 'company'> = {}): Promise<{ blob: Blob; fileName: string | null; headers: Headers }> {
  const res = await exchange(path, { ...opts, accept: '*/*', cache: 'no-store' }, false);
  try {
    return { blob: await res.blob(), fileName: fileNameOf(res.headers.get('Content-Disposition')), headers: res.headers };
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw new ApiError({ status: 0, code: 'ABORTED', message: 'Cancelled.' });
    // The connection dropped part-way: a cut-off file is never handed on as if it were whole
    throw new ApiError({ status: 0, code: 'NETWORK', message: UNREACHABLE_MESSAGE });
  }
}

async function send<T>(path: string, opts: Exchange & { schema?: AnswerSchema<T> }): Promise<T> {
  const res = await exchange(path, opts, false);
  const data = unwrap(await readBody(res, opts.signal));
  return opts.schema ? check(opts.schema, data, path, res) : (data as T);
}

/** The book a call is for: the one named, else the session's (none on the public auth routes). */
const bookOf = (path: string, opts: Pick<Exchange, 'company'>) => (opts.company === undefined ? (isPublicAuthPath(path) ? null : hooks.activeCompany()) : opts.company);

const methodOf = (opts: Pick<Exchange, 'method' | 'body' | 'form'>) => opts.method ?? (opts.body !== undefined || opts.form ? 'POST' : 'GET');

/** The godown a call names: the one given, else the open one for an API that works in a godown. It belongs to the open book, so a call for the other book names none. */
function godownOf(path: string, opts: Pick<Exchange, 'company' | 'godown' | 'method' | 'body' | 'form'>): string | null {
  if (opts.godown) return opts.godown;
  const company = bookOf(path, opts);
  return company && company === hooks.activeCompany() && worksInGodown(methodOf(opts), path) ? hooks.activeGodown() : null;
}

interface Exchange extends Omit<RequestOptions<unknown>, 'schema'> {
  /** A multipart body, sent as it is. */
  form?: FormData;
  accept?: string;
}

/** One call, refreshed and retried once after an expired session; answers the successful response unread, else throws. */
async function exchange(path: string, opts: Exchange, retried: boolean): Promise<Response> {
  const hasBody = opts.body !== undefined;
  const headers: Record<string, string> = { Accept: opts.accept ?? 'application/json' };
  if (hasBody) headers['Content-Type'] = 'application/json';
  const company = bookOf(path, opts);
  if (company) headers['X-Company-Id'] = company;
  const godown = godownOf(path, opts);
  if (godown) headers['X-Godown-Id'] = godown;
  if (opts.ifMatch !== undefined) headers['If-Match'] = `"${Math.max(0, Math.floor(opts.ifMatch))}"`;
  if (opts.idempotencyKey) headers['Idempotency-Key'] = opts.idempotencyKey;

  let res: Response;
  try {
    res = await fetch(buildUrl(path, opts.query), {
      method: methodOf(opts),
      headers,
      body: opts.form ?? (hasBody ? JSON.stringify(opts.body) : undefined),
      credentials: 'include',
      // Left to the answer: the services mark every answer no-store, so the browser keeps none. Asking for no-store here as well
      // makes Chromium skip its record of the CORS checks (OPTIONS) too, and every call then goes out twice (15 Dec 2026)
      cache: opts.cache,
      signal: opts.signal,
    });
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw new ApiError({ status: 0, code: 'ABORTED', message: 'Cancelled.' });
    throw new ApiError({ status: 0, code: 'NETWORK', message: UNREACHABLE_MESSAGE });
  }

  if (res.ok) return res;

  const error = errorFromResponse(res.status, await readBody(res, opts.signal), res.headers);
  switch (decide(res.status, error.code, path, retried || opts.noRefresh === true)) {
    case 'refresh-then-retry': {
      const outcome = await hooks.refresh();
      if (outcome === 'ok') return exchange(path, opts, true);
      if (outcome === 'offline') throw new ApiError({ status: 0, code: 'NETWORK', message: UNREACHABLE_MESSAGE, requestId: error.requestId });
      hooks.sessionEnded();
      throw error;
    }
    case 'reset-company':
      hooks.companyRejected();
      throw error;
    default:
      throw error;
  }
}

/** `attachment; filename="a.csv"; filename*=UTF-8''a%20b.csv` → the UTF-8 name when given, else the plain one. */
export function fileNameOf(disposition: string | null): string | null {
  if (!disposition) return null;
  const star = /filename\*\s*=\s*UTF-8''([^;]+)/i.exec(disposition);
  if (star) {
    try {
      return decodeURIComponent(star[1].trim());
    } catch {
      // fall through to the plain name
    }
  }
  const plain = /filename\s*=\s*"([^"]*)"|filename\s*=\s*([^;]+)/i.exec(disposition);
  return (plain?.[1] ?? plain?.[2])?.trim() || null;
}

export function buildUrl(path: string, query?: Query): string {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(query ?? {})) if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
  const s = qs.toString();
  return `${config().apiBaseUrl}${path}${s ? `?${s}` : ''}`;
}

/**
 * The answer's body (null for 204). Reading it can fail after the headers came (O32, 13 Dec 2026): a read cancelled then
 * (the screen was left) is ABORTED, and a successful answer cut off by the connection is NETWORK; neither is handed on as a
 * null answer, which the schema check would report as a wrong shape. A body that came whole but is not JSON stays null
 * (BAD_RESPONSE under a schema), and a refusal whose body cannot be read keeps its own status.
 */
async function readBody(res: Response, signal?: AbortSignal): Promise<unknown> {
  if (res.status === 204) return null;
  const type = res.headers.get('Content-Type') ?? '';
  try {
    return type.includes('json') ? await res.json() : await res.text();
  } catch (e) {
    if (signal?.aborted || (e instanceof DOMException && e.name === 'AbortError')) throw new ApiError({ status: 0, code: 'ABORTED', message: 'Cancelled.' });
    if (res.ok && !(e instanceof SyntaxError)) throw new ApiError({ status: 0, code: 'NETWORK', message: UNREACHABLE_MESSAGE });
    return null;
  }
}

/** `{ success: true, data }` → `data`; anything else as it came. */
function unwrap(body: unknown): unknown {
  if (typeof body === 'object' && body !== null && 'success' in body && 'data' in body) return (body as { data: unknown }).data;
  return body;
}

function check<T>(schema: AnswerSchema<T>, data: unknown, path: string, res: Response): T {
  const parsed = schema.safeParse(data);
  if (parsed.success) return parsed.data;
  // Only where the shape differs, never the data itself: an answer can hold a person's details
  console.error(`Unexpected answer from ${path}:`, parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
  throw new ApiError({
    status: res.status,
    code: 'BAD_RESPONSE',
    message: "The server's answer was not in the expected form. Try again; if it keeps happening, tell support.",
    requestId: res.headers.get('X-Request-Id'),
  });
}
