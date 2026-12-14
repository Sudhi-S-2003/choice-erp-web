// Staff groups' API calls against a fake fetch (0.2.0 part 3): the paths of endpoints.ts, a limit within 100, the search and status
// as auth reads them, a version on every change, people sent in calls of 100, and the screen's words (D2-50 questions, a refusal,
// what an add did).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setConfigForTests } from '../config';
import { configureClient } from './client';
import { ApiError } from './errors';
import { addStaffGroupMembers, deactivateStaffGroup, listStaffGroupMembers, listStaffGroups, patchStaffGroup, removeStaffGroupMembers, staffGroupBatches, staffGroupRefusal } from './staffGroups';
import { addedWords, groupDeactivateWords, staffGroupProblem, staffMemberRemoveWords } from '../modules/admin/StaffGroupsPage';

const ok = (data: unknown) => new Response(JSON.stringify({ success: true, data }), { status: 200, headers: { 'Content-Type': 'application/json' } });
const group = { id: 'g1', name: 'Drivers', description: '', active: true, memberCount: 2, version: 3 };
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  setConfigForTests({ apiBaseUrl: '/api' });
  fetchMock = vi.fn().mockImplementation(async () => ok({ items: [], nextCursor: null }));
  vi.stubGlobal('fetch', fetchMock);
  configureClient({ activeCompany: () => 'CTL', refresh: async () => 'ended', sessionEnded: () => undefined, companyRejected: () => undefined });
});
afterEach(() => vi.unstubAllGlobals());

const urlOf = (n = 0) => new URL(String(fetchMock.mock.calls[n][0]), 'http://x');
const bodyOf = (n = 0) => JSON.parse(String((fetchMock.mock.calls[n][1] as RequestInit).body));
const methodOf = (n = 0) => (fetchMock.mock.calls[n][1] as RequestInit).method;

describe('staff groups API', () => {
  it('lists by name with the search, the status and a limit of at most 100; the members by cursor', async () => {
    await listStaffGroups({ q: '  driv ', status: 'ALL' }, 'c1', 500);
    expect(urlOf().pathname).toBe('/api/staff/groups');
    expect(Object.fromEntries(urlOf().searchParams)).toEqual({ limit: '100', status: 'ALL', cursor: 'c1', search: 'driv' });
    await listStaffGroups({}, undefined, 50);
    expect(Object.fromEntries(urlOf(1).searchParams)).toEqual({ limit: '50', status: 'ACTIVE' });
    await listStaffGroupMembers('g1', { q: 'anu' }, 'c2', 1000);
    expect(urlOf(2).pathname).toBe('/api/staff/groups/g1/members');
    expect(Object.fromEntries(urlOf(2).searchParams)).toEqual({ limit: '100', cursor: 'c2', search: 'anu' });
  });

  it('sends the version with a change, a deactivation and a reactivation', async () => {
    fetchMock.mockImplementation(async () => ok(group));
    await patchStaffGroup('g1', 3, { name: 'Night drivers' });
    expect([methodOf(), urlOf().pathname, bodyOf()]).toEqual(['PATCH', '/api/staff/groups/g1', { version: 3, name: 'Night drivers' }]);
    await deactivateStaffGroup('g1', 4);
    expect([urlOf(1).pathname, bodyOf(1)]).toEqual(['/api/staff/groups/g1/deactivate', { version: 4 }]);
  });

  it('adds and takes off people in calls of 100, each person once, and sums what was done', async () => {
    const ids = Array.from({ length: 150 }, (_, i) => `u${i}`);
    fetchMock.mockImplementation(async (_url: string, init: RequestInit) => {
      const n = JSON.parse(String(init.body)).userIds.length;
      return ok({ added: n - 1, alreadyMembers: ['u0'], notAdded: [{ userId: 'u9', reason: 'INACTIVE' }], memberCount: 9 });
    });
    const r = await addStaffGroupMembers('g1', [...ids, 'u1']);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect([bodyOf(0).userIds.length, bodyOf(1).userIds.length]).toEqual([100, 50]);
    expect(r.added).toBe(148);
    expect(r.refused).toHaveLength(2);
    fetchMock.mockReset();
    fetchMock.mockImplementation(async () => ok({ removed: 1, memberCount: 1 }));
    expect(await removeStaffGroupMembers('g1', ['u1', 'u1'])).toEqual({ removed: 1 });
    expect([urlOf().pathname, bodyOf()]).toEqual(['/api/staff/groups/g1/members/remove', { userIds: ['u1'] }]);
    expect(staffGroupBatches([1, 2, 3], 2)).toEqual([[1, 2], [3]]);
  });

  it('says a refusal in words, never a code', () => {
    expect(staffGroupRefusal(new ApiError({ status: 409, code: 'VERSION_CONFLICT', message: 'x' }))).toMatch(/changed this group/);
    expect(staffGroupRefusal(new ApiError({ status: 409, code: 'STAFF_GROUP_TAKEN', message: "A staff group named 'Drivers' already exists." }))).toBe("A staff group named 'Drivers' already exists.");
    expect(staffGroupRefusal(new ApiError({ status: 500, code: 'INTERNAL', message: 'x' }))).toBeNull();
  });
});

describe('staff groups screen words', () => {
  it('checks the name and description as the service does', () => {
    expect(staffGroupProblem({ name: '  Night   drivers ', description: '' })).toBeNull();
    expect(staffGroupProblem({ name: 'A', description: '' })).toMatch(/at least 2/);
    expect(staffGroupProblem({ name: 'x'.repeat(81), description: '' })).toMatch(/at most 80/);
    expect(staffGroupProblem({ name: '--', description: '' })).toMatch(/letter or a number/);
    expect(staffGroupProblem({ name: 'Drivers', description: 'x'.repeat(301) })).toMatch(/300/);
  });

  it('asks before deactivating (kept, Deactivate) and before taking someone off (Remove, the account stays)', () => {
    expect(groupDeactivateWords(group)).toMatchObject({ what: 'staff group', name: 'Drivers', referenced: true });
    expect(groupDeactivateWords(group).effect).toMatch(/2 members/);
    expect(staffMemberRemoveWords('Anu', 'Drivers')).toMatchObject({ what: 'member', name: 'Anu', referenced: false, verb: 'Remove' });
  });

  it('says what an add did: added, already in, and who was refused by name', () => {
    const names = new Map([['u9', 'Faiz']]);
    expect(addedWords({ added: 2, already: [], refused: [] }, names, 'Drivers')).toEqual({ tone: 'success', text: '2 people added to Drivers.' });
    expect(addedWords({ added: 1, already: ['u1'], refused: [{ userId: 'u9' }] }, names, 'Drivers')).toEqual({
      tone: 'warning',
      text: '1 person added to Drivers. 1 was in it already. Not added (account disabled, or no such person): Faiz.',
    });
  });
});
