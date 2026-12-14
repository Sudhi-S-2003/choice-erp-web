// 0.2.0 step 5-20a: the searches whose answers changed in 5-17. Tally's name-fix search answers with no total and a cursor (or
// SEARCH_TOO_BROAD), scan's document search can say SEARCH_NEEDS_DATES or SEARCH_TOO_BROAD: each reads in plain words with what
// to do (search for more of the text, or choose dates or another filter). Shapes read from tally-sync name-fixes.service.ts and
// document-scan documents.service.ts on 11 Dec 2026.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setConfigForTests } from '../config';
import { configureClient } from './client';
import { errorFromResponse, LIST_WORDS } from './errors';
import { listNameFixes } from './tallyAdmin';

const JSON_TYPE = { 'Content-Type': 'application/json' };
const fetchMock = vi.fn();
beforeEach(() => {
  setConfigForTests({ apiBaseUrl: '/api' });
  configureClient({ activeCompany: () => 'CTL' });
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
});

const fix = { id: 'f1', subjectKind: 'CUSTOMER', subjectId: 'c1', label: 'A customer', tallyName: 'Customer A', automatic: false, createdAt: '2026-12-01T05:00:00.000Z' };

describe('the name-fix search (tally-sync, 0.2.0 step 5-17)', () => {
  it('reads a searched answer with no total, by its cursor', async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ success: true, data: { items: [fix], pagination: { limit: 25, totalItems: null }, nextCursor: 'n1' } }), { status: 200, headers: JSON_TYPE }));
    const r = await listNameFixes({ limit: 25, search: '  Customer ' });
    expect(new URL(fetchMock.mock.calls[0][0] as string, 'http://test').searchParams.get('search')).toBe('Customer');
    expect([r.items.length, r.nextCursor]).toEqual([1, 'n1']);
  });

  it('reads the end of the list when the cursor is left out', async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ success: true, data: { items: [], pagination: { limit: 25, totalItems: null } } }), { status: 200, headers: JSON_TYPE }));
    expect((await listNameFixes({ limit: 25, search: 'x' })).nextCursor).toBeNull();
  });

  it('a search too broad is said plainly', async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ success: false, error: { code: 'SEARCH_TOO_BROAD', message: 'Too many matches', details: { matches: 5000 } } }), { status: 400, headers: JSON_TYPE }));
    await expect(listNameFixes({ limit: 25, search: 'a' })).rejects.toMatchObject({ code: 'SEARCH_TOO_BROAD', message: LIST_WORDS.SEARCH_TOO_BROAD });
  });
});

describe('the document search refusals (document-scan, 0.2.0 step 5-17)', () => {
  it('say to search for more of the text, or choose dates or another filter', () => {
    for (const code of ['SEARCH_NEEDS_DATES', 'SEARCH_TOO_BROAD']) {
      const e = errorFromResponse(400, { success: false, error: { code, message: 'service words', details: { matches: 5000 } } }, new Headers());
      expect(e.message).toBe(LIST_WORDS[code]);
      expect(e.message).toMatch(/Search for more of the text, or choose dates or another filter\.$/);
    }
  });
});
