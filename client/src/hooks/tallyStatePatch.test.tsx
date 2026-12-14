// 14 Dec 2026 (live pairing on staging): after Pause the Overview still said "Running" with a Pause button, and after Disable the
// setup still showed the old pairing, both until a reload. A pause, a resume and a disable now write their outcome into this book's
// cached Tally reads the moment the service answers (useTallyActions patchPaused, patchDisabled), and the `tally` scope is still
// marked stale so everything is read again. Run for real over React Query and the API modules; only api/client.ts request answers.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LIVE } from './useApi';
import { patchDisabled, patchPaused, useTallyActions } from './useTallyActions';

const http = vi.hoisted(() => ({ request: vi.fn() }));
const session = vi.hoisted(() => ({ state: { activeCompany: 'FS' as string | null, permissions: new Set<string>(['*']) as ReadonlySet<string> } }));
vi.mock('../auth/session', async (importOriginal) => {
  const real = await importOriginal<typeof import('../auth/session')>();
  const useSession = Object.assign(<T,>(select: (s: typeof session.state) => T) => select(session.state), { getState: () => session.state, subscribe: () => () => undefined });
  return { ...real, useSession };
});
vi.mock('../api/client', async (importOriginal) => ({ ...(await importOriginal<typeof import('../api/client')>()), request: http.request }));

let qc: QueryClient;
const conn = (id: string, over: Record<string, unknown> = {}) => ({ id, status: 'ACTIVE', paused: false, tallyCompanyName: 'Food Solutions', mode: 'REAL', ...over });
type Seen = { health: { paused: boolean } };
type Page = { items: { id: string; status: string; paused: boolean }[] };
type Setup = { connection: { id: string; paused: boolean } | null };

function seed(book: string) {
  qc.setQueryData([LIVE, book, 'tally-console', 'u1'], { company: book, health: { paused: false, connector: true } });
  qc.setQueryData([LIVE, book, 'tally-connections', '', 10], { items: [conn(`${book}-new`), conn(`${book}-old`, { status: 'DISABLED' })], nextCursor: null });
  qc.setQueryData([LIVE, book, 'tally-setup', ''], { connection: conn(`${book}-new`), app: null });
  qc.setQueryData([LIVE, book, 'tally-freshness'], { paired: true, paused: false });
}
const consoleOf = (book: string) => qc.getQueryData<Seen>([LIVE, book, 'tally-console', 'u1'])!;
const pageOf = (book: string) => qc.getQueryData<Page>([LIVE, book, 'tally-connections', '', 10])!;
const setupOf = (book: string) => qc.getQueryData<Setup>([LIVE, book, 'tally-setup', ''])!;

function capture<T>(hook: () => T): T {
  let out: { value: T } | null = null;
  function Probe() {
    out = { value: hook() };
    return null;
  }
  renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <Probe />
    </QueryClientProvider>,
  );
  return (out as { value: T } | null)!.value;
}

beforeEach(() => {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  seed('FS');
  seed('CTL');
  http.request.mockReset();
});
afterEach(() => qc.clear());

describe('a pause or a resume shows at once', () => {
  it('writes the new state into the console, the active card, the setup and the freshness of this book only', () => {
    patchPaused(qc, 'FS', true);
    expect(consoleOf('FS').health).toEqual({ paused: true, connector: true });
    expect(pageOf('FS').items.map((c) => [c.id, c.paused])).toEqual([
      ['FS-new', true],
      ['FS-old', false],
    ]);
    expect(setupOf('FS').connection?.paused).toBe(true);
    expect(qc.getQueryData<{ paused: boolean }>([LIVE, 'FS', 'tally-freshness'])?.paused).toBe(true);
    // The other book is left as it was
    expect(consoleOf('CTL').health.paused).toBe(false);
    expect(pageOf('CTL').items[0].paused).toBe(false);
    patchPaused(qc, 'FS', false);
    expect(consoleOf('FS').health.paused).toBe(false);
  });

  it('the Pause action: the service’s answer on screen at once, and the Tally reads still marked stale to be read again', async () => {
    http.request.mockResolvedValue({ paused: true });
    await expect(capture(() => useTallyActions()).pause(true, 'Month end in Tally')).resolves.toEqual({ paused: true });
    expect(consoleOf('FS').health.paused).toBe(true);
    expect(pageOf('FS').items[0].paused).toBe(true);
    expect(qc.getQueryState([LIVE, 'FS', 'tally-console', 'u1'])?.isInvalidated).toBe(true);
  });

  it('a refused pause changes nothing on screen, yet marks the reads stale (what is shown may be old)', async () => {
    http.request.mockRejectedValue(new Error('refused'));
    await expect(capture(() => useTallyActions()).pause(true, 'Month end')).rejects.toThrow('refused');
    expect(consoleOf('FS').health.paused).toBe(false);
    expect(qc.getQueryState([LIVE, 'FS', 'tally-console', 'u1'])?.isInvalidated).toBe(true);
  });
});

describe('a disable shows at once', () => {
  it('puts the disabled connection in its card’s place and resets the setup, so the old pairing is never shown again', () => {
    patchDisabled(qc, 'FS', conn('FS-new', { status: 'DISABLED', disabledAt: '2026-12-14T09:00:00.000Z' }) as never);
    expect(pageOf('FS').items.map((c) => c.status)).toEqual(['DISABLED', 'DISABLED']);
    expect(qc.getQueryData([LIVE, 'FS', 'tally-setup', ''])).toBeUndefined();
    // The other book keeps its setup and its card
    expect(setupOf('CTL').connection?.id).toBe('CTL-new');
    expect(pageOf('CTL').items[0].status).toBe('ACTIVE');
  });

  it('the Disable action: the service’s answer in the list and the setup reset', async () => {
    http.request.mockResolvedValue(conn('FS-new', { status: 'DISABLED' }));
    await capture(() => useTallyActions()).disableConnection('FS-new', 'Test pairing done');
    expect(pageOf('FS').items[0].status).toBe('DISABLED');
    expect(qc.getQueryData([LIVE, 'FS', 'tally-setup', ''])).toBeUndefined();
  });

  it('with no book open nothing is written', () => {
    patchPaused(qc, null, true);
    patchDisabled(qc, null, conn('FS-new', { status: 'DISABLED' }) as never);
    expect(consoleOf('FS').health.paused).toBe(false);
    expect(setupOf('FS').connection?.id).toBe('FS-new');
  });
});
