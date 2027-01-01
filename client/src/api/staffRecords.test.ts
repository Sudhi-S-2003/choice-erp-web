// The staff record calls without a server (0.2.0 part 8): the list's employment filter, the leaving check, a leaving and a
// rejoining, the joining date and a period's correction, and the two managed lists sending the version they were read at.
// Invented people and numbers.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setConfigForTests } from '../config';
import { configureClient } from './client';
import { blockersOf, staffApi, staffListApi } from './staff';

let fetchMock: ReturnType<typeof vi.fn>;
const JSON_TYPE = { 'Content-Type': 'application/json' };
const init = (call = 0) => fetchMock.mock.calls[call][1] as RequestInit;
const sent = (call = 0) => JSON.parse(init(call).body as string);
const urlOf = (call = 0) => new URL(fetchMock.mock.calls[call][0] as string, 'http://localhost');
const answer = (data: unknown) => fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ success: true, data, timestamp: '' }), { status: 200, headers: JSON_TYPE }));

beforeEach(() => {
  setConfigForTests({ apiBaseUrl: '/api' });
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  configureClient({ activeCompany: () => 'CTL' });
});
afterEach(() => vi.unstubAllGlobals());

const role = { id: 'r1', code: 'DRIVER', name: 'Driver' };
const account = {
  id: 'usr-one',
  username: 'staff.one',
  fullName: 'Staff One',
  email: null,
  phone: null,
  employeeCode: 'EMP/01',
  designation: { id: 'des-1', name: 'Driver', active: true },
  contactVia: { id: 'usr-two', name: 'Colleague Two', designation: null, companies: ['CTL'], phone: '9000000002', employment: 'WORKING', isActive: true },
  employment: { status: 'LEFT', joinedOn: '2020-01-01', leftOn: '2026-12-01', periods: [{ id: 'p1', joinedOn: '2020-01-01', joinedRecordedBy: null, leftOn: '2026-12-01', leftReason: { id: 'lr-1', name: 'Resigned' }, leftRecordedBy: null }] },
  companies: ['CTL'],
  godowns: { CTL: 'ALL' },
  isActive: false,
  role,
  roles: [role],
  mustChangePassword: false,
  createdAt: '2020-01-01T00:00:00.000Z',
  createdBy: null,
  disabledBy: null,
  activeSessions: 0,
};
const toMove = { trips: [], picks: [], handovers: [], cut: false };
const entry = (over = {}) => ({ id: 'des-1', name: 'Driver', active: true, version: 3, ...over });

describe('the staff list', () => {
  it('sends the employment filter as the service takes it', async () => {
    answer({ items: [], pagination: { page: 1, limit: 25, totalItems: 0, totalPages: 0, hasNextPage: false, hasPrevPage: false }, nextCursor: null });
    await staffApi.list({ employment: 'LEFT', limit: 25 });
    expect(urlOf().pathname).toBe('/api/staff/users');
    expect(urlOf().searchParams.get('employment')).toBe('LEFT');
  });
});

describe('employment', () => {
  it('asks the leaving check, then records the leaving and reads the sessions ended', async () => {
    answer({ userId: 'usr-one', employment: 'WORKING', joinedOn: null, joinedOnRequired: true, ownAccount: false, canLeave: true, blockers: [], toMove });
    const check = await staffApi.leavingCheck('usr-one');
    expect(urlOf().pathname).toBe('/api/staff/users/usr-one/leaving-check');
    expect(check.joinedOnRequired).toBe(true);

    answer({ ...account, sessionsEnded: 2, toMove });
    const left = await staffApi.leave('usr-one', { leftOn: '2026-12-01', reasonId: 'lr-1', joinedOn: '2020-01-01' });
    expect(urlOf(1).pathname).toBe('/api/staff/users/usr-one/leave');
    expect(init(1).method).toBe('POST');
    expect(sent(1)).toEqual({ leftOn: '2026-12-01', reasonId: 'lr-1', joinedOn: '2020-01-01' });
    expect(left.sessionsEnded).toBe(2);
    expect(left.employment?.periods[0].leftReason?.name).toBe('Resigned');
  });

  it('rejoins with the roles, records a joining date and corrects a period', async () => {
    answer(account);
    await staffApi.rejoin('usr-one', { joinedOn: '2026-12-05', roles: ['r1'], primaryRole: 'r1' });
    expect(urlOf().pathname).toBe('/api/staff/users/usr-one/rejoin');
    expect(sent()).toEqual({ joinedOn: '2026-12-05', roles: ['r1'], primaryRole: 'r1' });

    answer(account);
    await staffApi.recordJoining('usr-one', { joinedOn: '2020-01-01' });
    expect(urlOf(1).pathname).toBe('/api/staff/users/usr-one/employment');

    answer(account);
    await staffApi.correctPeriod('usr-one', 'p1', { joinedOn: '2020-01-02' });
    expect(urlOf(2).pathname).toBe('/api/staff/users/usr-one/employment/p1');
    expect(init(2).method).toBe('PATCH');
    expect(sent(2)).toEqual({ joinedOn: '2020-01-02' });
  });

  it('reads the blockers a refused leaving carries, and none from anything else', () => {
    const blockers = [{ kind: 'TRIP_ON_ROAD', companyId: 'CTL', tripId: 't1', tripNumber: 'TRP-0001', context: null }];
    expect(blockersOf({ blockers })).toHaveLength(1);
    expect(blockersOf({ blockers: [{ kind: 'OTHER' }] })).toEqual([]);
    expect(blockersOf(null)).toEqual([]);
  });
});

describe('the managed lists', () => {
  it('pages designations on the server and changes them from the version read', async () => {
    const api = staffListApi('designations');
    answer({ items: [entry()], pagination: { page: 1, limit: 25, totalItems: 1, totalPages: 1, hasNextPage: false, hasPrevPage: false }, nextCursor: null });
    await api.list({ search: 'dri', status: 'ALL', limit: 25 });
    expect(urlOf().pathname).toBe('/api/staff/designations');
    expect(urlOf().searchParams.get('status')).toBe('ALL');

    answer(entry({ name: 'Senior driver', version: 4 }));
    await api.rename('des-1', 'Senior driver', 3);
    expect(init(1).method).toBe('PATCH');
    expect(sent(1)).toEqual({ name: 'Senior driver', version: 3 });

    answer(entry({ active: false, version: 5 }));
    await api.deactivate('des-1', 4);
    expect(urlOf(2).pathname).toBe('/api/staff/designations/des-1/deactivate');
    expect(sent(2)).toEqual({ version: 4 });
  });

  it('reactivates and deletes a leaving reason on its own paths', async () => {
    const api = staffListApi('leavingReasons');
    answer(entry({ id: 'lr-1', name: 'Resigned', version: 2 }));
    await api.reactivate('lr-1', 1);
    expect(urlOf().pathname).toBe('/api/staff/leaving-reasons/lr-1/reactivate');
    answer({ id: 'lr-1', deleted: true });
    await api.remove('lr-1');
    expect(urlOf(1).pathname).toBe('/api/staff/leaving-reasons/lr-1');
    expect(init(1).method).toBe('DELETE');
  });
});
