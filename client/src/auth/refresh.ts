// Renewing the session, one tab at a time across the whole browser.
//
// Each refresh token works once, and one presented again more than 10 seconds after it was spent is taken as stolen: the
// server then ends every session of that sign-in, on every device (auth-token.service.ts, TOKEN_REUSE_GRACE_MS). Two tabs
// refreshing at once must therefore never both send the same token. So:
// - a Web Lock makes the tabs take turns;
// - a tab that gets the lock just after another tab renewed skips its own refresh (the new cookies are already shared);
// - a refresh that answers 401 is checked with GET /auth/me before anything is called ended: another tab may have won;
// - then Remember Me, if the person ticked it; only then has the session ended.
import { authApi } from '../api/auth';
import type { RefreshOutcome } from '../api/client';
import { isApiError } from '../api/errors';

const LOCK_NAME = 'choice-auth-refresh';
const CHANNEL_NAME = 'choice-auth';
const STAMP_KEY = 'choice-auth-renewed-at';
/** A renewal by another tab this recent means this tab's cookies are new already. */
export const FRESH_MS = 5000;

export type AuthMessage =
  | { type: 'renewed'; accessTokenExpiresAt: string }
  | { type: 'signed-out'; reason: 'signed-out' | 'ended' }
  | { type: 'signed-in' }
  /** The same person, new access (acting role): read `/auth/me` again. */
  | { type: 'changed' };

interface RefreshDeps {
  rememberMe(): boolean;
  onRenewed(accessTokenExpiresAt: string): void;
  now(): number;
}

let deps: RefreshDeps = { rememberMe: () => false, onRenewed: () => undefined, now: () => Date.now() };

export function configureRefresh(next: Partial<RefreshDeps>) {
  deps = { ...deps, ...next };
}

// ---------------------------------------------------------------- messages between tabs
// Browsers only: under Node (the tests) an open channel would keep the process alive
const channel: BroadcastChannel | null = typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(CHANNEL_NAME) : null;

export function broadcast(message: AuthMessage) {
  channel?.postMessage(message);
}

export function onAuthMessage(handler: (message: AuthMessage) => void): () => void {
  if (!channel) return () => undefined;
  const listener = (e: MessageEvent<AuthMessage>) => handler(e.data);
  channel.addEventListener('message', listener);
  return () => channel.removeEventListener('message', listener);
}

// ---------------------------------------------------------------- the shared "renewed at" mark (not a secret)
function readStamp(): number {
  try {
    return Number(localStorage.getItem(STAMP_KEY)) || 0;
  } catch {
    return 0;
  }
}

function writeStamp(at: number) {
  try {
    localStorage.setItem(STAMP_KEY, String(at));
  } catch {
    // Private mode: the lock still keeps the tabs in turn
  }
}

// ---------------------------------------------------------------- the refresh itself
let inFlight: Promise<RefreshOutcome> | null = null;

/** Renews the session. Calls made at once, in this tab, share one renewal; other tabs wait their turn. */
export function refreshSession(): Promise<RefreshOutcome> {
  if (!inFlight) inFlight = withLock(renew).finally(() => (inFlight = null));
  return inFlight;
}

type Attempt = { kind: 'ok'; expiresAt: string } | { kind: 'refused'; code: string } | { kind: 'offline' };

async function attempt(call: () => Promise<{ accessTokenExpiresAt: string }>): Promise<Attempt> {
  try {
    return { kind: 'ok', expiresAt: (await call()).accessTokenExpiresAt };
  } catch (e) {
    if (isApiError(e)) return e.isUnreachable ? { kind: 'offline' } : { kind: 'refused', code: e.code };
    throw e;
  }
}

async function renew(): Promise<RefreshOutcome> {
  if (deps.now() - readStamp() < FRESH_MS) return 'ok';

  let result = await attempt(authApi.refresh);
  // The person's access changed while the token was being checked: the token is unspent, so ask again
  if (result.kind === 'refused' && result.code === 'AUTH_SESSION_CHANGED') result = await attempt(authApi.refresh);
  if (result.kind === 'ok') return renewed(result.expiresAt);
  if (result.kind === 'offline') return 'offline';

  // Another tab (without the lock, in an older browser) may have spent the token first: do the cookies work?
  // (The winning tab already told every tab the new expiry; `currentSession` is not this session on auth up to 0.0.2-fix.3.)
  try {
    await authApi.meNoRefresh();
    return 'ok';
  } catch (e) {
    if (isApiError(e) && e.isUnreachable) return 'offline';
  }

  if (deps.rememberMe()) {
    const again = await attempt(authApi.rememberMe);
    if (again.kind === 'ok') return renewed(again.expiresAt);
    if (again.kind === 'offline') return 'offline';
  }
  return 'ended';
}

function renewed(expiresAt: string): RefreshOutcome {
  writeStamp(deps.now());
  broadcast({ type: 'renewed', accessTokenExpiresAt: expiresAt });
  deps.onRenewed(expiresAt);
  return 'ok';
}

type LockRequest = <T>(name: string, callback: () => Promise<T>) => Promise<T>;

/** Runs `fn` holding the browser-wide refresh lock, so tabs take turns. */
async function withLock<T>(fn: () => Promise<T>): Promise<T> {
  const locks = typeof navigator !== 'undefined' ? (navigator as { locks?: { request: LockRequest } }).locks : undefined;
  return locks ? locks.request(LOCK_NAME, fn) : fn();
}
