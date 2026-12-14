// The guides' API calls against a fake fetch: every list and picker sends a limit within the cap and one request (no loop to
// read "all"), the audience reads at most 5 pages, the public routes send no book, batches of 200 and 50, and refusals in words.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setConfigForTests } from '../config';
import { configureClient } from './client';
import { ApiError } from './errors';
import { publishGuide, addToAudience, getRelatedGuides, guideChanged, guideQuery, listAudience, removeFromAudience, guideRefusal, importSections, listGuides, listPublicGuides, listSections, listTags, imageSizeProblem, IMAGE_MIN_SIDE } from './blogs';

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
    fetchMock.mockImplementationOnce(async () => ok({ groups: [], people: page }));
    await listAudience('g1', 'cur');
    expect(urlOf(1).searchParams.get('limit')).toBe('100');
    expect(urlOf(1).searchParams.get('cursor')).toBe('cur');
    await listTags({ q: 'ta' }, true, undefined, 99);
    expect(urlOf(2).searchParams.get('limit')).toBe('50');
    await listSections('guide', true, { limit: 99 });
    expect(urlOf(3).searchParams.get('limit')).toBe('20');
    expect(urlOf(3).searchParams.get('from')).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it('asks the public routes with no book', async () => {
    await listPublicGuides({}, undefined, 10);
    expect(urlOf().pathname).toBe('/api/blogs/public');
    expect(headersOf()['X-Company-Id']).toBeUndefined();
  });

  it("asks for related posts on the guide's own route, signed in or public (5-8e)", async () => {
    await getRelatedGuides('rotate-a-key', true);
    expect(urlOf().pathname).toBe('/api/blogs/rotate-a-key/related');
    await getRelatedGuides('rotate-a-key', false);
    expect(urlOf(1).pathname).toBe('/api/blogs/public/rotate-a-key/related');
    expect(headersOf(1)['X-Company-Id']).toBeUndefined();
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
    // 0.2.0: a staff group auth could not name just now comes with a null name, and the editor still opens
    fetchMock.mockImplementationOnce(async () => ok({ groups: [{ id: 'gr2', name: null, active: null, memberCount: null }], people: page }));
    expect((await listAudience('g1', undefined)).groups[0]).toMatchObject({ id: 'gr2', name: null });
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
  it('refuses an import over 50', () => {
    expect(() => importSections('g', Array.from({ length: 51 }, () => ({ title: 't', blocks: [] })))).toThrow(/50/);
  });

  it('says the refusals in words', () => {
    expect(guideRefusal(new ApiError({ status: 413, code: 'HTTP_413', message: '' }))).toMatch(/too big/);
    expect(guideRefusal(new ApiError({ status: 409, code: 'SECTION_CHANGED', message: '' }))).toMatch(/section/);
    expect(guideRefusal(new ApiError({ status: 404, code: 'HTTP_404', message: '' }))).toMatch(/not available yet/);
    expect(guideRefusal(new ApiError({ status: 422, code: 'PUBLIC_HAS_NO_BOOK', message: '' }))).toMatch(/public post is for every book/);
    expect(guideRefusal(new ApiError({ status: 409, code: 'SLUG_TAKEN', message: '' }))).toMatch(/old address/);
    expect(guideRefusal(new ApiError({ status: 409, code: 'TOO_MANY_OLD_SLUGS', message: '' }))).toMatch(/20 old addresses/);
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

describe('tell readers on publish (0.2.0 part 5-10)', () => {
  const managed = { id: 'g1', slug: 'a-post', title: 'A post', status: 'PUBLISHED', version: 3, readersTold: true };
  it('sends tellReaders only when chosen, and reads whether readers were told', async () => {
    fetchMock.mockImplementation(async () => ok(managed));
    const told = await publishGuide('g1', 2, 5, true);
    expect(urlOf().pathname).toBe('/api/blogs/manage/g1/publish');
    expect(JSON.parse(String((fetchMock.mock.calls[0][1] as RequestInit).body))).toEqual({ version: 2, draftVersion: 5, tellReaders: true });
    expect(told.readersTold).toBe(true);
    await publishGuide('g1', 3, 5, false);
    expect(JSON.parse(String((fetchMock.mock.calls[1][1] as RequestInit).body))).toEqual({ version: 3, draftVersion: 5, tellReaders: false });
    await publishGuide('g1', 3, 5);
    expect(JSON.parse(String((fetchMock.mock.calls[2][1] as RequestInit).body))).toEqual({ version: 3, draftVersion: 5 });
  });
});
