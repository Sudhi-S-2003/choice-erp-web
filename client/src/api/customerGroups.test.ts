// Customer groups' API calls against a fake fetch (0.2.0 step 5-11): the paths of endpoints.ts, a limit within 100, the search and
// status as the service reads them, a version on every change, customers sent in calls of 100, the add from the filters page by
// page until the cursor ends, the refusals and reasons in words, a notice to a group and a group's statements.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setConfigForTests } from '../config';
import { configureClient } from './client';
import { ApiError } from './errors';
import {
  addCustomerGroupMembers,
  addCustomerGroupMembersFromFilters,
  CustomerGroupSchema,
  customerGroupBatches,
  customerGroupRefusal,
  filtersBody,
  listCustomerGroupMembers,
  listCustomerGroups,
  notAddedWords,
  patchCustomerGroup,
  reactivateCustomerGroup,
  removeCustomerGroupMembers,
} from './customerGroups';
import { noticeBody, noticeGroupRefusal, previewNotice, sendStatements } from './email';
import { toNoticePreview, toNoticeView } from './emailViews';
import { customerAddedWords, customerGroupDeactivateWords, customerGroupProblem, customerMemberRemoveWords, fromFiltersWords, lastMonthOf, statementRunWords } from '../modules/billing/CustomerGroups';
import { noticeMissing } from '../modules/email/Notices';

const ok = (data: unknown, status = 200) => new Response(JSON.stringify({ success: true, data }), { status, headers: { 'Content-Type': 'application/json' } });
const group = { id: 'g1', companyId: 'CTL', name: 'Coast hotels', description: null, active: true, memberCount: 2, version: 3, createdBy: 'u1', createdAt: '2026-12-01T05:00:00.000Z', updatedBy: 'u1', updatedAt: '2026-12-01T05:00:00.000Z' };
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

describe('customer groups API', () => {
  it('reads a group as the service sends it (the names only on one group)', () => {
    expect(CustomerGroupSchema.parse(group)).toMatchObject({ id: 'g1', memberCount: 2, version: 3 });
    expect(CustomerGroupSchema.parse({ ...group, createdByName: 'Anu', updatedByName: null }).createdByName).toBe('Anu');
  });

  it('lists by name with the search, the status and a limit of at most 100; the members by cursor', async () => {
    await listCustomerGroups({ q: '  coast ', status: 'ALL' }, 'c1', 500);
    expect(urlOf().pathname).toBe('/api/customers/groups');
    expect(Object.fromEntries(urlOf().searchParams)).toEqual({ limit: '100', status: 'ALL', cursor: 'c1', search: 'coast' });
    await listCustomerGroups({}, undefined, 50);
    expect(Object.fromEntries(urlOf(1).searchParams)).toEqual({ limit: '50', status: 'ACTIVE' });
    await listCustomerGroupMembers('g1', { q: 'mart' }, 'c2', 1000);
    expect(urlOf(2).pathname).toBe('/api/customers/groups/g1/members');
    expect(Object.fromEntries(urlOf(2).searchParams)).toEqual({ limit: '100', cursor: 'c2', search: 'mart' });
  });

  it('sends the version with a change and a reactivation', async () => {
    fetchMock.mockImplementation(async () => ok(group));
    await patchCustomerGroup('g1', 3, { description: 'North' });
    expect([methodOf(), urlOf().pathname, bodyOf()]).toEqual(['PATCH', '/api/customers/groups/g1', { version: 3, description: 'North' }]);
    await reactivateCustomerGroup('g1', 4);
    expect([urlOf(1).pathname, bodyOf(1)]).toEqual(['/api/customers/groups/g1/reactivate', { version: 4 }]);
  });

  it('adds and takes off customers in calls of 100, each once, and sums what was done', async () => {
    const ids = Array.from({ length: 150 }, (_, i) => `c${i}`);
    fetchMock.mockImplementation(async (_url: string, init: RequestInit) => {
      const n = JSON.parse(String(init.body)).customerIds.length;
      return ok({ added: n - 1, alreadyMembers: ['c0'], notAdded: [{ customerId: 'c9', reason: 'SISTER_COMPANY' }], memberCount: 9 });
    });
    const r = await addCustomerGroupMembers('g1', [...ids, 'c1']);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect([bodyOf(0).customerIds.length, bodyOf(1).customerIds.length]).toEqual([100, 50]);
    expect([r.added, r.refused.length, r.memberCount]).toEqual([148, 2, 9]);
    fetchMock.mockReset();
    fetchMock.mockImplementation(async () => ok({ removed: 1, memberCount: 1 }));
    expect(await removeCustomerGroupMembers('g1', ['c1', 'c1'])).toEqual({ removed: 1 });
    expect([urlOf().pathname, bodyOf()]).toEqual(['/api/customers/groups/g1/members/remove', { customerIds: ['c1'] }]);
    expect(customerGroupBatches([1, 2, 3], 2)).toEqual([[1, 2], [3]]);
  });

  it('adds from the filters page by page, following nextCursor until it is null, with a running total', async () => {
    const answers = [
      { scanned: 100, added: 90, alreadyMembers: 10, memberCount: 92, nextCursor: 'p2' },
      { scanned: 100, added: 100, alreadyMembers: 0, memberCount: 192, nextCursor: 'p3' },
      { scanned: 5, added: 4, alreadyMembers: 1, memberCount: 196, nextCursor: null },
    ];
    fetchMock.mockImplementation(async () => ok(answers.shift()));
    const seen: number[] = [];
    const t = await addCustomerGroupMembersFromFilters('g1', { area: ' Kannur ', ownerId: 'UNASSIGNED', customerType: '' }, (x) => seen.push(x.added));
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(urlOf().pathname).toBe('/api/customers/groups/g1/members/from-filters');
    expect(bodyOf(0)).toEqual({ area: 'Kannur', ownerId: 'UNASSIGNED', limit: 100 });
    expect([bodyOf(1).cursor, bodyOf(2).cursor]).toEqual(['p2', 'p3']);
    expect(seen).toEqual([90, 190, 194]);
    expect(t).toEqual({ scanned: 205, added: 194, alreadyMembers: 11, memberCount: 196, done: true });
    expect(fromFiltersWords(t)).toBe('194 added · 11 already in it · 205 looked at');
  });

  it('stops after the page in hand when asked, and sends nothing without a filter', async () => {
    fetchMock.mockImplementation(async () => ok({ scanned: 100, added: 100, alreadyMembers: 0, memberCount: 100, nextCursor: 'more' }));
    const t = await addCustomerGroupMembersFromFilters('g1', { customerType: 'HORECA' }, undefined, () => true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(t.done).toBe(false);
    expect(filtersBody({ area: '  ', ownerId: '', customerType: '' })).toBeNull();
    await expect(addCustomerGroupMembersFromFilters('g1', {})).rejects.toMatchObject({ code: 'NO_FILTER' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('says a refusal and a reason in words, never a code', () => {
    expect(customerGroupRefusal(new ApiError({ status: 409, code: 'VERSION_CONFLICT', message: 'x' }))).toMatch(/changed this group/);
    expect(customerGroupRefusal(new ApiError({ status: 409, code: 'CUSTOMER_GROUP_TAKEN', message: "A customer group named 'Coast hotels' already exists." }))).toBe("A customer group named 'Coast hotels' already exists.");
    expect(customerGroupRefusal(new ApiError({ status: 404, code: 'CUSTOMER_GROUP_NOT_FOUND', message: 'x' }))).toMatch(/not there any more/);
    expect(customerGroupRefusal(new ApiError({ status: 400, code: 'NO_FILTER', message: 'x' }))).toBe('Choose an area, a collection owner or a customer type.');
    expect(customerGroupRefusal(new ApiError({ status: 400, code: 'USE_CURSOR', message: 'x' }))).toMatch(/read again/);
    expect(customerGroupRefusal(new ApiError({ status: 500, code: 'INTERNAL', message: 'x' }))).toBeNull();
    expect([notAddedWords('UNKNOWN'), notAddedWords('INACTIVE'), notAddedWords('SISTER_COMPANY')]).toEqual(['not a customer of this book', 'deactivated', "the sister company's ledger is never in a group"]);
    expect(noticeGroupRefusal(new ApiError({ status: 409, code: 'CUSTOMER_GROUP_INACTIVE', message: 'x' }))).toMatch(/deactivated/);
    expect(noticeGroupRefusal(new ApiError({ status: 404, code: 'CUSTOMER_GROUP_NOT_FOUND', message: 'x' }))).toMatch(/Choose another/);
    expect(noticeGroupRefusal(new ApiError({ status: 400, code: 'INVALID_MONTH', message: 'x' }))).toMatch(/finished month/);
  });
});

describe('a notice to a customer group, and a group statements', () => {
  it('sends {kind: GROUP, groupId} and reads the group back from the preview', async () => {
    expect(noticeBody({ title: ' Holiday ', body: ' Closed ', audience: { kind: 'GROUP', groupId: 'g1' } })).toEqual({ title: 'Holiday', body: 'Closed', audience: { kind: 'GROUP', groupId: 'g1' } });
    expect(noticeMissing({ title: 'Holiday', body: 'Closed', audience: { kind: 'GROUP', groupId: '' } })).toBe('Choose a customer group.');
    fetchMock.mockImplementation(async () => ok({ matchingCustomerCount: 2, withEmailCount: 1, subject: 'Holiday', preheader: '', body: 'Closed', frameUrl: null, sample: [], group: { id: 'g1', name: 'Coast hotels', memberCount: 2 } }));
    const v = toNoticePreview(await previewNotice({ title: 'Holiday', body: 'Closed', audience: { kind: 'GROUP', groupId: 'g1' } }));
    expect(bodyOf().audience).toEqual({ kind: 'GROUP', groupId: 'g1' });
    expect(v.group).toEqual({ id: 'g1', name: 'Coast hotels', memberCount: 2 });
  });

  it('lists a statement run with its month and a group by its stored name', () => {
    const n = toNoticeView({ id: 'n2', noticeNo: 'NTC-0002', title: 'Statements for 2026-11', body: '', kind: 'STATEMENT', month: '2026-11', audience: { kind: 'GROUP', groupId: 'g1', groupName: 'Coast hotels' }, status: 'PENDING', recipients: 2, queued: 1, skipped: 1, createdBy: 'u1', createdAt: '2026-12-01T05:00:00.000Z' });
    expect(n).toMatchObject({ kind: 'STATEMENT', month: '2026-11', audience: { kind: 'GROUP', groupName: 'Coast hotels' } });
  });

  it('sends the statements with the month and the request id, and says the answer', async () => {
    const run = { id: 'n2', noticeNo: 'NTC-0002', kind: 'STATEMENT', month: '2026-11', title: 'Statements for 2026-11', status: 'PENDING', matchingCustomerCount: 2, recipients: 2, queued: 1, skipped: 1, unsubscribed: 0, countsCapped: false, duplicate: false, createdAt: '2026-12-01T05:00:00.000Z' };
    fetchMock.mockImplementation(async () => ok(run, 201));
    const r = await sendStatements({ groupId: 'g1', month: '2026-11', clientRequestId: 'req-1' });
    expect([urlOf().pathname, bodyOf()]).toEqual(['/api/notices/statements', { groupId: 'g1', month: '2026-11', clientRequestId: 'req-1' }]);
    expect(statementRunWords(r)).toBe('NTC-0002: statements for 2026-11 to 2 customers, 1 e-mail to go, 1 customer without an address skipped.');
    expect(statementRunWords({ ...r, duplicate: true })).toMatch(/^Already sent: /);
    expect(lastMonthOf('2026-12-09')).toBe('2026-11');
    expect(lastMonthOf('2027-01-01')).toBe('2026-12');
  });
});

describe('customer groups screen words', () => {
  it('checks the name and description as the service does', () => {
    expect(customerGroupProblem({ name: '  Coast   hotels ', description: '' })).toBeNull();
    expect(customerGroupProblem({ name: 'A', description: '' })).toMatch(/at least 2/);
    expect(customerGroupProblem({ name: '--', description: '' })).toMatch(/letter or a number/);
    expect(customerGroupProblem({ name: 'Hotels', description: 'x'.repeat(301) })).toMatch(/300/);
  });

  it('asks before deactivating (kept) and before taking customers off (Remove, the records stay)', () => {
    expect(customerGroupDeactivateWords(group)).toMatchObject({ what: 'customer group', name: 'Coast hotels', referenced: true });
    expect(customerMemberRemoveWords(3, null, 'Coast hotels')).toMatchObject({ what: 'customers', name: '3 customers', referenced: false, verb: 'Remove' });
    expect(customerMemberRemoveWords(1, 'Sea View', 'Coast hotels').name).toBe('Sea View');
  });

  it('says what an add did: added, already in, and who was not added and why, by name', () => {
    const names = new Map([['c9', 'Sea View']]);
    expect(customerAddedWords({ added: 2, already: [], refused: [] }, names, 'Coast hotels')).toEqual({ tone: 'success', text: '2 customers added to Coast hotels.' });
    expect(customerAddedWords({ added: 1, already: ['c1'], refused: [{ customerId: 'c9', reason: 'INACTIVE' }] }, names, 'Coast hotels')).toEqual({
      tone: 'warning',
      text: '1 customer added to Coast hotels. 1 was in it already. Not added: Sea View (deactivated).',
    });
  });
});
