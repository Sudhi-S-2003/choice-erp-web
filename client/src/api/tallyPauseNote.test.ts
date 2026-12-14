// 0.2.0 step 3-5 (D2-56): the Tally queue's pause and resume, and a stopped read's resume, carry their reason, which tally-sync
// requires (NOTE_REQUIRED) and keeps in the audit. Shapes read from tally-sync's console.dto.ts (PauseDto, NoteDto) on 6 Dec 2026.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setConfigForTests } from '../config';
import { configureClient } from './client';
import { pauseTally } from './tally';
import { resumeTallyPull } from './tallyAdmin';

const answer = (data: unknown) => new Response(JSON.stringify({ success: true, data }), { status: 200, headers: { 'Content-Type': 'application/json' } });
const fetchMock = vi.fn();
const sent = () => {
  const [url, init] = fetchMock.mock.calls[fetchMock.mock.calls.length - 1] as [string, RequestInit];
  const u = new URL(url, 'http://test');
  return { path: u.pathname.replace(/^\/api/, ''), method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : undefined };
};
const stub = (data: unknown) => {
  fetchMock.mockResolvedValueOnce(answer(data));
  vi.stubGlobal('fetch', fetchMock);
};
beforeEach(() => {
  setConfigForTests({ apiBaseUrl: '/api' });
  configureClient({ activeCompany: () => 'CTL' });
});
afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
});

describe('Tally pause and resume: the reason goes with them', () => {
  it('a pause and a resume send paused and the reason, trimmed (POST /tally/pause)', async () => {
    stub({ paused: true });
    await expect(pauseTally(true, '  Month end in Tally ')).resolves.toEqual({ paused: true });
    expect(sent()).toEqual({ path: '/tally/pause', method: 'POST', body: { paused: true, note: 'Month end in Tally' } });
    stub({ paused: false });
    await pauseTally(false, 'Month end done');
    expect(sent().body).toEqual({ paused: false, note: 'Month end done' });
  });

  it('a stopped read goes on with its reason (POST /tally/pull/:id/resume)', async () => {
    const row = { id: 'p1', stream: 'CHANGES', tile: null, state: 'IDLE', rows: 0, unread: 0, attempts: 0, lastAt: null, errorCode: null, parkedAt: null };
    stub(row);
    await resumeTallyPull('p1', ' Tally is back ');
    expect(sent()).toEqual({ path: '/tally/pull/p1/resume', method: 'POST', body: { note: 'Tally is back' } });
  });
});
