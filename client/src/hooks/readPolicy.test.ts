// When the app reads again by itself (hooks/readPolicy.ts; 15 Dec 2026, owner's report of too many requests with several people at
// work). On the real React Query client with fake timers: how many requests one open screen makes while work waits.
import { focusManager, QueryClient, QueryObserver } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/errors';
import { POLL_SLOWEST_MS, pollWhile, retryRead, retryReadDelay } from './readPolicy';

// React Query polls only in a browser, which it tells by `window` as it loads; these tests run in Node
vi.hoisted(() => {
  vi.stubGlobal('window', { addEventListener: () => undefined, removeEventListener: () => undefined });
});

const MINUTE = 60_000;
let qc: QueryClient;
let waiting: boolean;
let read: ReturnType<typeof vi.fn>;

/** A screen polling as the Tally sync does (8 s while its queue waits). */
const open = () =>
  new QueryObserver(qc, { queryKey: ['console'], queryFn: read as () => Promise<{ waiting: boolean }>, retry: false, refetchInterval: pollWhile<{ waiting: boolean }>({ ms: 8000, while: (a) => a.waiting }) }).subscribe(() => undefined);

/** Requests made in the next `ms`. */
const during = async (ms: number) => {
  const before = read.mock.calls.length;
  await vi.advanceTimersByTimeAsync(ms);
  return read.mock.calls.length - before;
};

beforeEach(() => {
  vi.useFakeTimers();
  waiting = true;
  read = vi.fn(async () => ({ waiting }));
  qc = new QueryClient();
  qc.mount();
  focusManager.setFocused(true);
});
afterEach(() => {
  qc.clear();
  qc.unmount();
  focusManager.setFocused(undefined);
  vi.useRealTimers();
});

describe('pollWhile', () => {
  it('asks quickly at first, then twice a minute while the work stays stuck, never in a hidden tab', async () => {
    const close = open();
    // After the first read, the first minute is as quick as before: every 8 s
    expect(await during(MINUTE)).toBe(7);
    await during(9 * MINUTE);
    // Ten minutes on: 2 a minute, where it was 7.5 for as long as the screen was open
    expect(await during(10 * MINUTE)).toBe(20);
    focusManager.setFocused(false);
    expect(await during(5 * MINUTE)).toBe(0);
    close();
  });

  it('stops when nothing is moving, and the next wait starts quick again', async () => {
    const close = open();
    await during(10 * MINUTE);
    waiting = false;
    await during(MINUTE);
    expect(await during(5 * MINUTE)).toBe(0);
    waiting = true;
    await qc.invalidateQueries({ queryKey: ['console'] });
    expect(await during(MINUTE)).toBe(7);
    close();
  });

  it('asks at the slowest pace after a failed read, and keeps a slower pace of its own', () => {
    const query = (over: object) => ({ state: { data: { waiting: true }, dataUpdatedAt: 0, status: 'success', ...over } });
    const pace = pollWhile<{ waiting: boolean }>({ ms: 8000, while: (a) => a.waiting });
    expect(pace(query({}))).toBe(8000);
    expect(pace(query({ status: 'error' }))).toBe(POLL_SLOWEST_MS);
    expect(pace(query({ data: undefined }))).toBe(false);
    expect(pollWhile({ ms: MINUTE, while: () => true })(query({}))).toBe(MINUTE);
  });
});

describe('a failed read tried again', () => {
  const error = (status: number, retryAfterSeconds: number | null = null) => new ApiError({ status, code: 'X', message: 'x', retryAfterSeconds });

  it('twice at most, and only when the server could not be reached or asked for a wait of seconds', () => {
    expect([0, 1, 2].map((n) => retryRead(n, error(0)))).toEqual([true, true, false]);
    expect(retryRead(0, error(503))).toBe(true);
    expect(retryRead(0, error(429, 1))).toBe(true);
    expect(retryRead(0, error(429, 240))).toBe(false);
    expect(retryRead(0, error(429))).toBe(false);
    expect(retryRead(0, error(404))).toBe(false);
  });

  it('after the wait asked for, spread out so that screens do not all come back together', () => {
    const waits = Array.from({ length: 50 }, () => retryReadDelay(0, error(429, 3)));
    expect(Math.min(...waits)).toBeGreaterThanOrEqual(3000);
    expect(Math.max(...waits)).toBeLessThanOrEqual(4500);
    expect(new Set(waits).size).toBeGreaterThan(10);
  });
});
