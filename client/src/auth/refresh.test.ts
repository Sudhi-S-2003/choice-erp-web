// Renewal across tabs. Each "tab" is a fresh copy of the modules (vi.resetModules), sharing what tabs share in a browser:
// the network (fetch), localStorage and the Web Locks.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const renewed = (at: string) => json(201, { success: true, data: { token: 't', refreshToken: 'r', expiresIn: 10800, accessTokenExpiresAt: at, refreshTokenExpiresAt: '2026-11-14T00:00:00Z' } });
const refused = (status: number, code: string) => json(status, { success: false, error: { code, message: 'Refused.', details: null } });
const me = (at: string) =>
  json(200, {
    success: true,
    data: { id: 'u1', username: 'anjali', fullName: 'Anjali', actingRole: 'BILLING', roles: [], permissions: [], companies: ['CTL'], godowns: { CTL: 'ALL' }, businessTimeZone: 'Asia/Kolkata', displayTimeZone: 'Asia/Kolkata', displayTimeZoneSet: false, currentSession: { id: 's1', accessTokenExpiresAt: at, refreshTokenExpiresAt: '2026-11-14T00:00:00Z' } },
  });

/** A Web Lock: callers run one after another, in order. */
function fakeLocks() {
  let tail: Promise<unknown> = Promise.resolve();
  return {
    request: (_name: string, fn: () => Promise<unknown>) => {
      const run = tail.then(fn);
      tail = run.then(
        () => undefined,
        () => undefined,
      );
      return run;
    },
  };
}

const storage = new Map<string, string>();
let fetchMock: ReturnType<typeof vi.fn>;

async function openTab() {
  vi.resetModules();
  (await import('../config')).setConfigForTests({ apiBaseUrl: '/api' });
  return import('./refresh');
}

const callsTo = (path: string) => fetchMock.mock.calls.filter(([url]) => String(url) === `/api${path}`).length;

beforeEach(() => {
  storage.clear();
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => void storage.set(k, String(v)),
    removeItem: (k: string) => void storage.delete(k),
  });
  vi.stubGlobal('navigator', { userAgent: 'test', locks: fakeLocks() });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('refreshSession', () => {
  it('makes one refresh for calls made at once in one tab', async () => {
    fetchMock.mockImplementation(async () => renewed('2026-11-11T12:00:00Z'));
    const tab = await openTab();
    const outcomes = await Promise.all([tab.refreshSession(), tab.refreshSession(), tab.refreshSession()]);
    expect(outcomes).toEqual(['ok', 'ok', 'ok']);
    expect(callsTo('/auth/refresh')).toBe(1);
  });

  it('makes one refresh when two tabs need one at once', async () => {
    fetchMock.mockImplementation(async () => renewed('2026-11-11T12:00:00Z'));
    const a = await openTab();
    const b = await openTab();
    const outcomes = await Promise.all([a.refreshSession(), b.refreshSession()]);
    expect(outcomes).toEqual(['ok', 'ok']);
    expect(callsTo('/auth/refresh')).toBe(1);
  });

  it('tells the session the new expiry', async () => {
    fetchMock.mockImplementation(async () => renewed('2026-11-11T12:00:00Z'));
    const tab = await openTab();
    const onRenewed = vi.fn();
    tab.configureRefresh({ onRenewed });
    await tab.refreshSession();
    expect(onRenewed).toHaveBeenCalledWith('2026-11-11T12:00:00Z');
  });

  it('asks again when access changed during the refresh', async () => {
    fetchMock.mockResolvedValueOnce(refused(401, 'AUTH_SESSION_CHANGED')).mockResolvedValueOnce(renewed('2026-11-11T12:00:00Z'));
    const tab = await openTab();
    await expect(tab.refreshSession()).resolves.toBe('ok');
    expect(callsTo('/auth/refresh')).toBe(2);
  });

  it('checks the cookies before calling a refused refresh the end: another tab may have won', async () => {
    fetchMock.mockImplementation(async (url: string) => (url === '/api/auth/refresh' ? refused(401, 'AUTH_REFRESH_TOKEN_REVOKED') : me('2026-11-11T12:00:00Z')));
    const tab = await openTab();
    await expect(tab.refreshSession()).resolves.toBe('ok');
    expect(callsTo('/auth/me')).toBe(1);
    expect(callsTo('/auth/reauthenticate-remember-me')).toBe(0);
  });

  it('uses Remember Me when it was ticked, and only then', async () => {
    fetchMock.mockImplementation(async (url: string) =>
      url === '/api/auth/reauthenticate-remember-me' ? renewed('2026-11-11T12:00:00Z') : refused(401, url === '/api/auth/me' ? 'Unauthorized' : 'AUTH_REFRESH_TOKEN_EXPIRED'),
    );
    const ticked = await openTab();
    ticked.configureRefresh({ rememberMe: () => true });
    await expect(ticked.refreshSession()).resolves.toBe('ok');
    expect(callsTo('/auth/reauthenticate-remember-me')).toBe(1);

    storage.clear();
    const unticked = await openTab();
    unticked.configureRefresh({ rememberMe: () => false });
    await expect(unticked.refreshSession()).resolves.toBe('ended');
    expect(callsTo('/auth/reauthenticate-remember-me')).toBe(1);
  });

  it('keeps the session when the server cannot be reached', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    const tab = await openTab();
    await expect(tab.refreshSession()).resolves.toBe('offline');
  });

  it('skips its own refresh right after another tab renewed', async () => {
    fetchMock.mockImplementation(async () => renewed('2026-11-11T12:00:00Z'));
    const tab = await openTab();
    storage.set('choice-auth-renewed-at', String(Date.now()));
    await expect(tab.refreshSession()).resolves.toBe('ok');
    expect(callsTo('/auth/refresh')).toBe(0);
  });
});
