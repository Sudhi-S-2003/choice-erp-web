// 0.2.0 step 5-4: Tally sync → Reading → Kinds of read. What the list says of each kind, and the two calls (paths from
// endpoints.ts): the list, and a suspect kind turned back on with its reason. Shapes read from tally-sync's presenters.ts
// (readTemplateView) and console.controller.ts on 9 Dec 2026. The button itself shows only to tally:manage (canRun).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { listReadTemplates, releaseReadTemplate, type ApiReadTemplate } from '../../../api/tallyAdmin';
import { configureClient } from '../../../api/client';
import { setConfigForTests } from '../../../config';
import { tallyRefusalText } from '../../../domain/tallyCodes';
import { ApiError } from '../../../api/errors';
import { costOf, durationText, timingSource } from './ReadTemplatesPanel';

const row = (t: Partial<ApiReadTemplate> = {}): ApiReadTemplate => ({
  kind: 'EXPORT_VOUCHER_TYPES',
  label: 'Voucher types',
  costClass: 'LIGHT',
  growsWithBooks: false,
  measured: true,
  lastMs: 240,
  lastAt: '2026-12-09T10:00:00.000Z',
  p95Ms: 1800,
  runs: 3,
  suspect: false,
  suspectAt: null,
  suspectReason: null,
  releasedAt: null,
  releasedBy: null,
  ...t,
});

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

describe('a kind of read', () => {
  it('names its cost class, and an unknown one as itself', () => {
    expect(costOf('LIGHT')).toEqual({ label: 'Light', tone: 'emerald' });
    expect(costOf('HEAVY').tone).toBe('rose');
    expect(costOf('constructor')).toEqual({ label: 'constructor', tone: 'slate' });
  });

  it('says a time as people read it', () => {
    expect(durationText(null)).toBe('—');
    expect(durationText(240)).toBe('240 ms');
    expect(durationText(1800)).toBe('1.8 s');
    expect(durationText(153000)).toBe('153 s');
  });

  it('says where its time comes from: reads here, the trial run, or none yet', () => {
    expect(timingSource(row())).toBe('3 reads');
    expect(timingSource(row({ measured: false, runs: 0 }))).toBe('From the trial run (T0)');
    expect(timingSource(row({ measured: false, runs: 0, p95Ms: null }))).toContain('waits for the evening');
  });
});

describe('the calls', () => {
  it('lists the kinds of the mode in one call, no paging (GET /tally/read-templates)', async () => {
    stub({ mode: 'REAL', items: [row(), row({ kind: 'EXPORT_MASTERS', costClass: 'HEAVY', growsWithBooks: true, suspect: true, suspectReason: 'Not answered within 10 minutes' })] });
    const r = await listReadTemplates();
    expect(sent()).toEqual({ path: '/tally/read-templates', method: 'GET', body: undefined });
    expect(r.items.map((i) => i.suspect)).toEqual([false, true]);
  });

  it('turns a suspect kind back on with its reason, trimmed (POST /tally/read-templates/:kind/release)', async () => {
    stub(row({ releasedAt: '2026-12-09T11:00:00.000Z', releasedBy: 'u1' }));
    const r = await releaseReadTemplate('EXPORT_MASTERS', '  Tally answers again ');
    expect(sent()).toEqual({ path: '/tally/read-templates/EXPORT_MASTERS/release', method: 'POST', body: { note: 'Tally answers again' } });
    expect(r.releasedBy).toBe('u1');
  });

  it('a kind already on, or one not known, is said in words', () => {
    expect(tallyRefusalText(new ApiError({ status: 409, code: 'NOT_SUSPECT', message: 'x' }))).toContain('already on');
    expect(tallyRefusalText(new ApiError({ status: 404, code: 'READ_TEMPLATE_NOT_FOUND', message: 'x' }))).toContain('Refresh the list');
  });
});
