// The guides' API calls against a fake fetch: every list and picker sends a limit within the cap and one request (no loop to
// read "all"), the audience reads at most 5 pages, the public routes send no book, batches of 200 and 50, and refusals in words.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setConfigForTests } from '../config';
import { configureClient } from './client';
import { ApiError } from './errors';
import { addToAudience, batchesOf, guideChanged, guideQuery, listAudience, removeFromAudience, guideRefusal, importSections, listGuides, listMembers, listPublicGuides, listReaderGroups, listSections, listTags, refusedIdsOf, imageSizeProblem, IMAGE_MIN_SIDE } from './blogs';

const ok = (data: unknown) => new Response(JSON.stringify({ success: true, data }), { status: 200, headers: { 'Content-Type': 'application/json' } });
const page = { items: [], nextCursor: null };
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  setConfigForTests({ apiBaseUrl: '/api' });
  fetchMock = vi.fn().mockImplementation(async () => ok(page));
  vi.stubGlobal('fetch', fetchMock);
  configureClient({ activeCompany: () => 'CTL', refresh: async () => 'ended', sessionEnded: () => undefined, companyRejected: () => undefined });
});
afterEach(() => vi.unstubAllGlobals());

const urlOf = (n = 0) => new URL(String(fetchMock.mock.calls[n][0]), 'http://x');
const headersOf = (n = 0) => (fetchMock.mock.calls[n][1] as RequestInit).headers as Record<string, string>;

describe('limits and one request', () => {
  it('sends a limit within each cap and reads one page per call', async () => {
    await listGuides({ q: 'ta', tags: ['a', 'b', 'c', 'd', 'e', 'f'] }, undefined, 500);
    expect(urlOf().searchParams.get('limit')).toBe('50');
    expect(urlOf().searchParams.get('q')).toBeNull();
    expect(urlOf().searchParams.get('tag')).toBe('a,b,c,d,e');
    await listMembers('g1', {}, 'cur', 1000);
    expect(urlOf(1).searchParams.get('limit')).toBe('100');
    expect(urlOf(1).searchParams.get('cursor')).toBe('cur');
    await listReaderGroups({ q: 'ops', active: true }, undefined, 999);
    expect(urlOf(2).searchParams.get('limit')).toBe('50');
    await listTags({ q: 'ta' }, true, undefined, 99);
    expect(urlOf(3).searchParams.get('limit')).toBe('50');
    await listSections('guide', true, { limit: 99 });
    expect(urlOf(4).searchParams.get('limit')).toBe('20');
    expect(urlOf(4).searchParams.get('from')).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(5);
  });

  it('asks the public routes with no book', async () => {
    await listPublicGuides({}, undefined, 10);
    expect(urlOf().pathname).toBe('/api/blogs/public');
    expect(headersOf()['X-Company-Id']).toBeUndefined();
  });

  it('reads one part of a guide audience (100 people) per call, and changes it in steps', async () => {
    // The service's real answer (staging, 27 Nov 2026): the people are a page of their own
    fetchMock.mockImplementation(async () =>
      ok({
        visibility: 'RESTRICTED',
        groups: [{ id: 'gr1', name: 'Readers', active: true, memberCount: 0 }],
        people: { items: [{ userId: 'u', name: null, isActive: true, addedAt: '2026-11-27T01:13:49.087Z' }], pagination: { totalItems: 1 }, nextCursor: 'more' },
        reachesAbout: 1,
        reachesAboutCapped: false,
      }),
    );
    const a = await listAudience('g1', undefined);
    expect(a.people.map((p) => p.userId)).toEqual(['u']);
    expect(a.nextCursor).toBe('more');
    expect(a.groups[0].name).toBe('Readers');
    expect(a.reachesAbout).toBe(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(urlOf(0).searchParams.get('limit')).toBe('100');
    await addToAudience('g1', { userIds: ['u1'] });
    expect(urlOf(1).pathname).toBe('/api/blogs/manage/g1/audience/add');
    expect(JSON.parse(String((fetchMock.mock.calls[1][1] as RequestInit).body))).toEqual({ userIds: ['u1'] });
    await removeFromAudience('g1', { groupIds: ['gr1'] });
    expect(urlOf(2).pathname).toBe('/api/blogs/manage/g1/audience/remove');
    expect(() => addToAudience('g1', { userIds: Array.from({ length: 201 }, (_, i) => String(i)) })).toThrow(/200/);
  });

  it('knows a guide republished under the reader', () => {
    expect(guideChanged(new ApiError({ status: 409, code: 'GUIDE_CHANGED', message: '' }))).toBe(true);
    expect(guideChanged(new ApiError({ status: 409, code: 'ARTICLE_CHANGED', message: '' }))).toBe(false);
  });

  it('builds the query from the filters only', () => {
    expect(guideQuery({ q: '  private key ', kind: 'DAILY', from: '2026-11-01' }, undefined, 0)).toEqual({ limit: 1, q: 'private key', kind: 'DAILY', from: '2026-11-01' });
  });
});

describe('batches and refusals', () => {
  it('cuts people into 200 and refuses an import over 50', () => {
    expect(batchesOf(Array.from({ length: 450 }, (_, i) => i)).map((b) => b.length)).toEqual([200, 200, 50]);
    expect(() => importSections('g', Array.from({ length: 51 }, () => ({ title: 't', blocks: [] })))).toThrow(/50/);
    expect(refusedIdsOf({ added: 3, notAdded: [{ userId: 'u9' }], inactive: ['u8'] })).toEqual(['u9', 'u8']);
  });

  it('says the refusals in words', () => {
    expect(guideRefusal(new ApiError({ status: 413, code: 'HTTP_413', message: '' }))).toMatch(/too big/);
    expect(guideRefusal(new ApiError({ status: 409, code: 'SECTION_CHANGED', message: '' }))).toMatch(/section/);
    expect(guideRefusal(new ApiError({ status: 404, code: 'HTTP_404', message: '' }))).toMatch(/not available yet/);
    expect(guideRefusal(new ApiError({ status: 400, code: 'INVALID_BODY', message: 'x', details: { index: 2, reason: 'unknown mark' } }))).toBe('Block 3: unknown mark');
  });
});

describe('picture size (owner review, 27 Nov 2026)', () => {
  it('refuses a picture too small to read, in words, and takes a screenshot', () => {
    expect(imageSizeProblem(1, 1)).toMatch(/too small to read \(1 × 1 px\)/);
    expect(imageSizeProblem(IMAGE_MIN_SIDE - 1, 500)).not.toBeNull();
    expect(imageSizeProblem(500, IMAGE_MIN_SIDE - 1)).not.toBeNull();
    expect(imageSizeProblem(IMAGE_MIN_SIDE, IMAGE_MIN_SIDE)).toBeNull();
    expect(imageSizeProblem(1366, 768)).toBeNull();
  });
});
