// Staff notifications without a server: the inbox, badge, read and preference calls send exactly what
// notification-email-service takes, an announcement's body has the audience in the service's own words, and a link from
// a notification is followed only when it is a path inside this app.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setConfigForTests } from '../config';
import { safeActionUrl } from '../components/NotificationBell';
import { configureClient } from './client';
import {
  broadcastBody,
  broadcastNotification,
  getUnreadCount,
  listMyNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  setNotificationPreferences,
} from './notifications';

let fetchMock: ReturnType<typeof vi.fn>;
const JSON_TYPE = { 'Content-Type': 'application/json' };
const init = (call = 0) => fetchMock.mock.calls[call][1] as RequestInit;
const sent = (call = 0) => JSON.parse(init(call).body as string);
const urlOf = (call = 0) => new URL(fetchMock.mock.calls[call][0] as string, 'http://localhost');
const answer = (data: unknown, status = 200) => fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ success: true, data, timestamp: '' }), { status, headers: JSON_TYPE }));

beforeEach(() => {
  setConfigForTests({ apiBaseUrl: '/api' });
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  configureClient({ activeCompany: () => 'CTL' });
});
afterEach(() => vi.unstubAllGlobals());

const PAGE = { totalItems: 1, totalPages: 1, currentPage: 1, limit: 25, hasNextPage: false, hasPrevPage: false };
const inboxRow = (over: Record<string, unknown> = {}) => ({
  id: 'r1',
  notificationId: 'n1',
  title: 'Order SO-0042 is on credit hold',
  body: 'Fresh Mart is over its limit.',
  category: 'APPROVAL',
  actionUrl: '/admin/overrides',
  sourceEvent: 'order.credit_hold',
  isRead: false,
  readAt: null,
  createdAt: '2026-11-17T05:00:00.000Z',
  ...over,
});

describe('my inbox', () => {
  it('asks for unread approvals newest first, in the open book, with the limit capped at 100', async () => {
    answer({ items: [inboxRow()], pagination: PAGE, nextCursor: null });
    const page = await listMyNotifications({ isRead: false, category: ['APPROVAL', 'CREDIT_ALERT'], cursor: 'c2', limit: 500 });
    const u = urlOf();
    expect(u.pathname).toBe('/api/notifications/me');
    expect(u.searchParams.get('isRead')).toBe('false');
    expect(u.searchParams.get('category')).toBe('APPROVAL,CREDIT_ALERT');
    expect(u.searchParams.get('cursor')).toBe('c2');
    expect(u.searchParams.get('limit')).toBe('100');
    expect(u.searchParams.get('sortOrder')).toBe('desc');
    expect(init().headers).toMatchObject({ 'X-Company-Id': 'CTL' });
    expect(page.items[0]).toMatchObject({ id: 'r1', isRead: false, category: 'APPROVAL' });
  });

  it('leaves the read filter out for both, and reads a category it does not know as SYSTEM', async () => {
    answer({ items: [inboxRow({ category: 'SOMETHING_NEW' })], pagination: PAGE, nextCursor: null });
    const page = await listMyNotifications({ limit: 25 });
    expect(urlOf().searchParams.has('isRead')).toBe(false);
    expect(urlOf().searchParams.has('category')).toBe(false);
    expect(page.items[0].category).toBe('SYSTEM');
  });

  it('reads the badge, marks one row and then all of them read', async () => {
    answer({ unread: 3 });
    expect(await getUnreadCount()).toBe(3);
    expect(urlOf(0).pathname).toBe('/api/notifications/me/unread-count');

    answer({ id: 'r1', isRead: true });
    await markNotificationRead('r1');
    expect(urlOf(1).pathname).toBe('/api/notifications/me/r1/read');
    expect(init(1).method).toBe('PATCH');

    answer({ updated: 2 });
    expect(await markAllNotificationsRead()).toBe(2);
    expect(urlOf(2).pathname).toBe('/api/notifications/me/read-all');
    expect(init(2).method).toBe('PATCH');
  });

  it('changes only the preference it names', async () => {
    answer({ inAppEnabled: true, emailEnabled: false });
    const p = await setNotificationPreferences({ emailEnabled: false });
    expect(init().method).toBe('PUT');
    expect(sent()).toEqual({ emailEnabled: false });
    expect(p).toEqual({ inAppEnabled: true, emailEnabled: false });
  });
});

describe('announcements', () => {
  it('names one person as individual, several as selected, everyone as all', () => {
    const base = { title: ' Godown closed Sunday ', body: ' Back on Monday. ', clientRequestId: 'req-1' };
    expect(broadcastBody({ ...base, audience: { kind: 'selected', userIds: ['usr-a'] } })).toEqual({ title: 'Godown closed Sunday', body: 'Back on Monday.', audience: 'individual', userId: 'usr-a', clientRequestId: 'req-1' });
    expect(broadcastBody({ ...base, audience: { kind: 'selected', userIds: ['usr-a', 'usr-b'] } })).toMatchObject({ audience: 'selected', userIds: ['usr-a', 'usr-b'] });
    const all = broadcastBody({ ...base, audience: { kind: 'all' }, actionUrl: '  ', channels: ['IN_APP', 'EMAIL'] });
    expect(all).toEqual({ title: 'Godown closed Sunday', body: 'Back on Monday.', audience: 'all', channels: ['IN_APP', 'EMAIL'], clientRequestId: 'req-1' });
    expect(all).not.toHaveProperty('actionUrl');
  });

  it('posts the announcement and reads the 202 answer', async () => {
    answer({ id: 'n9', status: 'PENDING', duplicate: false }, 202);
    const r = await broadcastNotification({ title: 'Stock-take Friday', body: 'Counts start at 9.', actionUrl: '/admin/stock-take', audience: { kind: 'all' }, clientRequestId: 'req-2' });
    expect(urlOf().pathname).toBe('/api/notifications');
    expect(init().method).toBe('POST');
    expect(sent()).toMatchObject({ audience: 'all', actionUrl: '/admin/stock-take', clientRequestId: 'req-2' });
    expect(r).toEqual({ id: 'n9', status: 'PENDING', duplicate: false });
  });
});

describe('links in notifications', () => {
  it('follows a path inside the app only', () => {
    expect(safeActionUrl('/billing/customers/cust-003')).toBe('/billing/customers/cust-003');
    expect(safeActionUrl('/admin/overrides')).toBe('/admin/overrides');
    expect(safeActionUrl('//evil.example/x')).toBeNull();
    expect(safeActionUrl('https://evil.example')).toBeNull();
    expect(safeActionUrl('javascript:alert(1)')).toBeNull();
    expect(safeActionUrl(null)).toBeNull();
  });
});
