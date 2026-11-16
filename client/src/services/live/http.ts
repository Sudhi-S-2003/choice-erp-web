// Live mode: the one place the app talks HTTP. Every call carries the access token and the open company,
// unwraps the API's `{ success, data }` envelope, renews the access token once on a 401, and turns an error
// answer into the app's own ApiError, so screens show it exactly as they show the in-browser services' errors.
import { useAuth } from '../../store/auth';
import { useBook } from '../../store/book';
import { ApiError } from '../errors';
import { API_BASE } from './config';

type QueryValue = string | number | boolean | null | undefined | readonly string[];
export type Query = Record<string, QueryValue>;

interface RequestOptions {
  query?: Query;
  body?: unknown;
  /** false: a sign-in or refresh call — no token is sent and a 401 does not trigger a refresh. */
  auth?: boolean;
}

/** A paged list answer (offset pages and/or keyset cursors). */
export interface Page<T> {
  items: T[];
  pagination?: { totalItems: number; totalPages: number; currentPage: number; limit: number; hasNextPage: boolean; hasPrevPage: boolean };
  nextCursor?: string | null;
}

interface Envelope<T> {
  success: boolean;
  data?: T;
  error?: { code?: string; message?: string; details?: unknown };
}

// Something changed on the server: listeners (the query cache) refetch what is on screen.
const writeListeners = new Set<() => void>();
export function onLiveWrite(fn: () => void) {
  writeListeners.add(fn);
  return () => void writeListeners.delete(fn);
}

function buildUrl(path: string, query?: Query) {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query ?? {})) {
    if (v === undefined || v === null || v === '') continue;
    if (Array.isArray(v)) {
      if (v.length) params.set(k, v.join(','));
    } else params.set(k, String(v));
  }
  const qs = params.toString();
  return `${API_BASE}${path}${qs ? `?${qs}` : ''}`;
}

async function send(method: string, path: string, opts: RequestOptions) {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  const { token } = useAuth.getState();
  if (opts.auth !== false && token) headers.Authorization = `Bearer ${token}`;
  // Always name the book: without the header the API falls back to CTL, and a call could land in the wrong company.
  const company = useBook.getState().company;
  if (company) headers['X-Company-Id'] = company;
  try {
    return await fetch(buildUrl(path, opts.query), {
      method,
      headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      credentials: 'same-origin',
    });
  } catch {
    throw new ApiError(0, 'NETWORK', 'Cannot reach the server. Check the connection and try again.');
  }
}

export async function request<T>(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, opts: RequestOptions = {}): Promise<T> {
  let res = await send(method, path, opts);
  if (res.status === 401 && opts.auth !== false && useAuth.getState().refreshToken && (await refreshSession())) {
    res = await send(method, path, opts);
  }
  const payload = (await res.json().catch(() => null)) as Envelope<T> | null;
  if (!res.ok || payload?.success === false) {
    // Still refused after a refresh: the session is over, so the sign-in screen shows.
    if (res.status === 401 && opts.auth !== false) useAuth.getState().clear();
    const err = payload?.error;
    throw new ApiError(res.status, err?.code || `HTTP_${res.status}`, err?.message || res.statusText || 'The request failed');
  }
  if (method !== 'GET' && opts.auth !== false) writeListeners.forEach((fn) => fn());
  return (payload && typeof payload === 'object' && 'data' in payload ? payload.data : payload) as T;
}

export const http = {
  get: <T>(path: string, query?: Query) => request<T>('GET', path, { query }),
  post: <T>(path: string, body: unknown = {}) => request<T>('POST', path, { body }),
  put: <T>(path: string, body: unknown = {}) => request<T>('PUT', path, { body }),
  patch: <T>(path: string, body: unknown = {}) => request<T>('PATCH', path, { body }),
  del: <T>(path: string) => request<T>('DELETE', path),
};

/**
 * Every row of a list, following keyset cursors (or page numbers where the route has no cursor). The screens
 * were built on whole lists, so they get one; `maxPages` × 100 rows caps a runaway list.
 */
export async function listAll<T>(path: string, query: Query = {}, maxPages = 20): Promise<T[]> {
  const rows: T[] = [];
  let cursor: string | undefined;
  let page = 1;
  for (let i = 0; i < maxPages; i++) {
    const data = await http.get<Page<T>>(path, { ...query, limit: 100, cursor, page: !cursor && page > 1 ? page : undefined });
    rows.push(...(data.items ?? []));
    if (data.nextCursor) {
      cursor = data.nextCursor;
      continue;
    }
    if (!cursor && data.pagination?.hasNextPage) {
      page++;
      continue;
    }
    break;
  }
  return rows;
}

// One refresh at a time: refresh tokens work once, so parallel 401s must share the same renewal.
let refreshing: Promise<boolean> | null = null;
export function refreshSession(): Promise<boolean> {
  refreshing ??= (async () => {
    const refreshToken = useAuth.getState().refreshToken;
    if (!refreshToken) return false;
    try {
      const data = await request<{ token: string; refreshToken: string }>('POST', '/auth/refresh', { body: { refreshToken }, auth: false });
      useAuth.getState().setTokens(data.token, data.refreshToken);
      return true;
    } catch {
      useAuth.getState().clear();
      return false;
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}
