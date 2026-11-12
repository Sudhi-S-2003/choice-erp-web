// The one way the app calls the API. Cookies carry the session (`credentials: 'include'`): this code never sees, stores or
// sends a token. Every refusal becomes an ApiError; what happens next follows the decision table in ./decision.ts.
import type { ZodType } from 'zod';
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
  /** Checks the answer's shape. Fields the schema does not name are dropped, so a token in an answer is never kept. */
  schema?: ZodType<T>;
  /** Never refresh after a 401 (the refresh code's own check of `/auth/me`, made while it holds the refresh lock). */
  noRefresh?: boolean;
}

export type RefreshOutcome = 'ok' | 'ended' | 'offline';

/** What the session store lends the client, set once at start-up (and replaced in tests). */
export interface ClientHooks {
  activeCompany(): string | null;
  refresh(): Promise<RefreshOutcome>;
  sessionEnded(): void;
  companyRejected(): void;
}

let hooks: ClientHooks = {
  activeCompany: () => null,
  refresh: async () => 'ended',
  sessionEnded: () => undefined,
  companyRejected: () => undefined,
};

export function configureClient(next: Partial<ClientHooks>) {
  hooks = { ...hooks, ...next };
}

export function request<T = unknown>(path: string, opts: RequestOptions<T> = {}): Promise<T> {
  return send(path, opts, false);
}

async function send<T>(path: string, opts: RequestOptions<T>, retried: boolean): Promise<T> {
  const hasBody = opts.body !== undefined;
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (hasBody) headers['Content-Type'] = 'application/json';
  const company = opts.company === undefined ? (isPublicAuthPath(path) ? null : hooks.activeCompany()) : opts.company;
  if (company) headers['X-Company-Id'] = company;

  let res: Response;
  try {
    res = await fetch(buildUrl(path, opts.query), {
      method: opts.method ?? (hasBody ? 'POST' : 'GET'),
      headers,
      body: hasBody ? JSON.stringify(opts.body) : undefined,
      credentials: 'include',
      cache: 'no-store',
      signal: opts.signal,
    });
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw new ApiError({ status: 0, code: 'ABORTED', message: 'Cancelled.' });
    throw new ApiError({ status: 0, code: 'NETWORK', message: UNREACHABLE_MESSAGE });
  }

  const body = await readBody(res);
  if (res.ok) {
    const data = unwrap(body);
    return opts.schema ? check(opts.schema, data, path, res) : (data as T);
  }

  const error = errorFromResponse(res.status, body, res.headers);
  switch (decide(res.status, error.code, path, retried || opts.noRefresh === true)) {
    case 'refresh-then-retry': {
      const outcome = await hooks.refresh();
      if (outcome === 'ok') return send(path, opts, true);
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

export function buildUrl(path: string, query?: Query): string {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(query ?? {})) if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
  const s = qs.toString();
  return `${config().apiBaseUrl}${path}${s ? `?${s}` : ''}`;
}

async function readBody(res: Response): Promise<unknown> {
  if (res.status === 204) return null;
  const type = res.headers.get('Content-Type') ?? '';
  try {
    return type.includes('json') ? await res.json() : await res.text();
  } catch {
    return null;
  }
}

/** `{ success: true, data }` → `data`; anything else as it came. */
function unwrap(body: unknown): unknown {
  if (typeof body === 'object' && body !== null && 'success' in body && 'data' in body) return (body as { data: unknown }).data;
  return body;
}

function check<T>(schema: ZodType<T>, data: unknown, path: string, res: Response): T {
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
