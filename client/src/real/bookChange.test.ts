// A switch of godown or company (0.5.0): everything on screen is asked again for the new one, an answer still on its way for the old
// one is never shown, and nothing of the old one stays in the lists' places, the filters or the order form. The session, the client
// and the query cache are the real ones; only the network is a stand-in.
import { QueryObserver, type QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Me } from '../api/auth';
import { getCreditNoteFlagCount } from '../api/badges';
import { countPickingQueue } from '../api/inventory';
import { useSession } from '../auth/session';
import { setConfigForTests } from '../config';
import { LIVE } from '../hooks/useApi';
import { useDraftOrder } from '../store/draftOrder';
import { newQueryClient, startAgainOnChange } from './bookChange';

// The draft order's store takes localStorage as it loads, and node has none
vi.hoisted(() => {
  const kept = new Map<string, string>();
  globalThis.localStorage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k), clear: () => kept.clear(), key: () => null, length: 0 } as Storage;
});

const MAIN = '11111111-1111-4111-8111-111111111111';
const MARKET = '22222222-2222-4222-8222-222222222222';
const PETTAH = '33333333-3333-4333-8333-333333333333';
const WAITING: Record<string, number> = { [MAIN]: 2, [MARKET]: 7, [PETTAH]: 4 };

interface Call {
  path: string;
  company: string | null;
  godown: string | null;
  answer: () => void;
}
let calls: Call[];
let qc: QueryClient;
const address = { pathname: '/inventory/queue', search: '' };
const readdress = vi.fn();
const settle = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  calls = [];
  readdress.mockReset();
  Object.assign(address, { pathname: '/inventory/queue', search: '' });
  setConfigForTests({ apiBaseUrl: '/api' });
  vi.stubGlobal('window', { location: address });
  vi.stubGlobal(
    'fetch',
    vi.fn(
      (url: string, init: RequestInit) =>
        new Promise<Response>((resolve) => {
          const h = new Headers(init.headers);
          const godown = h.get('X-Godown-Id');
          const company = h.get('X-Company-Id');
          const total = godown ? WAITING[godown] : company === 'FS' ? 30 : 50;
          calls.push({
            path: new URL(url, 'http://localhost').pathname,
            company,
            godown,
            answer: () => resolve(new Response(JSON.stringify({ success: true, data: { items: [], pagination: { totalItems: total, limit: 1 }, nextCursor: null } }), { status: 200, headers: { 'content-type': 'application/json' } })),
          });
        }),
    ),
  );
  qc = newQueryClient();
  startAgainOnChange(qc, readdress);
  useSession.setState({
    status: 'signed-in',
    me: { id: 'usr-1', companies: ['CTL', 'FS'], godowns: { CTL: [MAIN, MARKET], FS: [PETTAH] }, roles: [] } as unknown as Me,
    permissions: new Set(['inventory:pick_verify']),
    activeCompany: 'CTL',
    activeGodown: MAIN,
  });
});
afterEach(() => {
  qc.clear();
  vi.unstubAllGlobals();
});

/** The queue's count as its tab shows it: read with the open company and godown. */
function watchQueue() {
  const shown: (number | undefined)[] = [];
  const o = new QueryObserver(qc, { queryKey: [LIVE, useSession.getState().activeCompany, 'picking-queue', 'count'], queryFn: ({ signal }) => countPickingQueue({}, signal) });
  const stop = o.subscribe((r) => shown.push(r.data?.total));
  return { stop, shown, now: () => o.getCurrentResult().data?.total };
}

describe('another godown', () => {
  it('asks every count again for it, and the old one never comes back', async () => {
    const first = watchQueue();
    await settle();
    calls[0].answer();
    await settle();
    expect(first.now()).toBe(2);
    first.stop();

    useSession.getState().setGodown(MARKET);
    const second = watchQueue();
    expect(second.now()).toBeUndefined(); // nothing of the old godown while it loads
    await settle();
    expect(calls.map((c) => [c.company, c.godown])).toEqual([['CTL', MAIN], ['CTL', MARKET]]);
    calls[1].answer();
    await settle();
    expect(second.now()).toBe(7);
    expect(second.shown).not.toContain(2);

    useSession.getState().setGodown(MAIN); // and back: read again, not remembered
    const third = watchQueue();
    await settle();
    expect(calls).toHaveLength(3);
    second.stop();
    third.stop();
  });

  it('drops an answer still on its way for the old one', async () => {
    const first = watchQueue();
    await settle();
    first.stop();
    useSession.getState().setGodown(MARKET);
    const second = watchQueue();
    await settle();
    calls[1].answer();
    await settle();
    calls[0].answer(); // the slow one, last
    await settle();
    expect(second.now()).toBe(7);
    expect(second.shown).not.toContain(2);
    second.stop();
  });

  it("starts the lists at their first page and keeps the company's own filters", () => {
    address.search = `?q=rice&brand=${PETTAH}&cursor=abc&done.cursor=def`;
    useSession.getState().setGodown(MARKET);
    expect(readdress).toHaveBeenCalledWith(`?q=rice&brand=${PETTAH}`);
  });

  it('is refused when it is not theirs', () => {
    useSession.getState().setGodown(PETTAH);
    expect(useSession.getState().activeGodown).toBe(MAIN);
  });
});

describe('another company', () => {
  it("opens that company's own godown and asks its counts with both", async () => {
    useSession.getState().setCompany('FS');
    expect(useSession.getState().activeGodown).toBe(PETTAH);
    const queue = watchQueue();
    const flags = getCreditNoteFlagCount();
    await settle();
    expect(calls.map((c) => [c.company, c.godown])).toEqual([['FS', PETTAH], ['FS', null]]); // billing's count is the company's: no godown
    calls.forEach((c) => c.answer());
    await flags;
    await settle();
    expect(queue.now()).toBe(4);
    queue.stop();
  });

  it("drops the last one's records from the filters, and leaves an address with none alone", () => {
    address.search = `?q=rice&brand=${MAIN}&show=LATE`;
    useSession.getState().setCompany('FS');
    expect(readdress).toHaveBeenCalledWith('?q=rice&show=LATE');
    readdress.mockReset();
    address.search = '?q=rice';
    useSession.getState().setCompany('CTL');
    expect(readdress).not.toHaveBeenCalled();
  });

  it('puts the order being typed aside, and brings it back with its own company', () => {
    useDraftOrder.getState().set({ customerId: 'cust-ctl', godownId: MAIN });
    useSession.getState().setCompany('FS');
    expect(useDraftOrder.getState()).toMatchObject({ customerId: null, godownId: '' });
    useDraftOrder.getState().set({ customerId: 'cust-fs' });
    useSession.getState().setCompany('CTL');
    expect(useDraftOrder.getState()).toMatchObject({ customerId: 'cust-ctl', godownId: MAIN });
    useDraftOrder.getState().reset();
    useSession.getState().setCompany('FS');
    expect(useDraftOrder.getState().customerId).toBe('cust-fs');
    useDraftOrder.getState().reset();
  });
});
