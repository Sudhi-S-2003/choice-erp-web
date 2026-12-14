// Web 0.1.0 (26 Nov 2026): the notifications page split. Rendered on the server (no DOM) with the signed-in person's
// permissions set here and the answers put in the query cache as the live reads would leave them:
// - Staff announcements (/admin/announcements): the sent list for notification:view_all, New announcement for
//   notification:broadcast, each alone or both; on the supervisor's menu for either; ?compose=1 opens the composer;
// - the composer's checks (title, message, in-app link, chosen people) and the confirmation's words;
// - the notifications page: the inbox alone, "Announce to staff" only for someone who may announce, no sent list.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiSentPage } from '../../api/notifications';
import { checksFor, deskNav, NO_COUNTS, pageReads } from '../../layouts/deskNav';
import { SEEDED_ROLE_PERMISSIONS } from '../../test/seededRoles.generated';
import { announceCheck, reachWords } from './AnnounceDialog';
import NotificationsPage from './NotificationsPage';
import StaffAnnouncements, { reachedNobody } from './StaffAnnouncements';

const session = vi.hoisted(() => ({
  state: { status: 'signed-in', me: { id: 'u1' }, activeCompany: 'CTL' as string | null, permissions: new Set<string>() as ReadonlySet<string> },
}));
vi.mock('../../auth/session', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../auth/session')>();
  const useSession = Object.assign(<T,>(select: (s: typeof session.state) => T) => select(session.state), { getState: () => session.state, subscribe: () => () => undefined });
  return { ...real, useSession };
});
const realError = console.error;
const quiet = vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
  if (!String(args[0]).includes('useLayoutEffect does nothing on the server')) realError(...args);
});
afterAll(() => quiet.mockRestore());

const holding = (...permissions: string[]) => {
  session.state = { ...session.state, permissions: new Set(permissions) };
};
let qc: QueryClient;
beforeEach(() => {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
const render = (el: ReactNode, url = '/') =>
  renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[url]}>{el}</MemoryRouter>
    </QueryClientProvider>,
  );
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

const SENT: ApiSentPage = {
  items: [
    {
      id: 'n1',
      title: 'Godown closed on Sunday',
      body: 'Back on Monday.',
      category: 'ANNOUNCEMENT',
      actionUrl: null,
      channels: ['IN_APP'],
      audienceType: 'ALL',
      audiencePermissions: [],
      sourceEvent: null,
      status: 'COMPLETED',
      lastErrorCode: null,
      recipientCount: 12,
      inAppCount: 12,
      emailCount: 0,
      suppressedCount: 1,
      createdBy: 'u1',
      createdAt: '2026-11-26T05:30:00.000Z',
      completedAt: '2026-11-26T05:30:04.000Z',
    },
  ],
  pagination: { totalItems: 1, totalPages: 1, currentPage: 1, limit: 25, hasNextPage: false, hasPrevPage: false },
  nextCursor: null,
};
// The first page with no filters, as useSentNotifications keys it (0.2.0 step 2a-2: the order, no cursor, the size)
const SENT_KEY = ['staff-notifications', 'CTL', 'u1', 'sent', '', '', '', '', '', 'desc', '', 25];

describe('Staff announcements', () => {
  it('lists what was sent for notification:view_all, without the composer button', () => {
    holding('notification:view_all');
    qc.setQueryData(SENT_KEY, SENT);
    const html = render(<StaffAnnouncements />, '/admin/announcements');
    expect(text(html)).toContain('Godown closed on Sunday');
    expect(text(html)).toContain('12 in app');
    expect(text(html)).toContain('1 turned off');
    expect(text(html)).toContain('Delivered');
    expect(html).toContain('aria-label="Search announcements"');
    expect(text(html)).toContain('Every status');
    expect(html).not.toContain('New announcement');
  });

  it('offers New announcement for notification:broadcast alone, and says the list is not theirs', () => {
    holding('notification:broadcast');
    const html = render(<StaffAnnouncements />, '/admin/announcements');
    expect(text(html)).toContain('New announcement');
    expect(text(html)).toContain('The list of what was sent is for those who may read every notification');
    expect(html).not.toContain('Search announcements');
  });

  it('opens the composer from ?compose=1 for someone who may announce, never for someone who may not', () => {
    holding('notification:broadcast', 'notification:view_all');
    qc.setQueryData(SENT_KEY, SENT);
    const composing = render(<StaffAnnouncements />, '/admin/announcements?compose=1');
    expect(composing).toContain('<dialog');
    expect(text(composing)).toContain('Send announcement');
    expect(text(composing)).toContain('To staff in CTL');
    holding('notification:view_all');
    expect(render(<StaffAnnouncements />, '/admin/announcements?compose=1')).not.toContain('<dialog');
  });

  it('marks a finished one that reached nobody', () => {
    expect(reachedNobody({ status: 'COMPLETED', recipientCount: 0 })).toBe(true);
    expect(reachedNobody({ status: 'DELIVERING', recipientCount: 0 })).toBe(false);
    expect(reachedNobody({ status: 'COMPLETED', recipientCount: 3 })).toBe(false);
  });

  it('is on the supervisor menu for whoever may send or read them, and the page check reads those routes', () => {
    expect(pageReads('/admin/announcements')).toEqual(['GET /notifications', 'POST /notifications']);
    const shown = (held: string[]) => deskNav('admin', checksFor(new Set(held)), NO_COUNTS).some((g) => g.items.some((i) => i.to === '/admin/announcements'));
    // The supervisor (the wildcard) and the MD (who holds both) see it; the godown does not
    expect(shown(['*'])).toBe(true);
    expect(shown([...SEEDED_ROLE_PERMISSIONS.MANAGEMENT])).toBe(true);
    expect(shown([...SEEDED_ROLE_PERMISSIONS.INVENTORY])).toBe(false);
  });
});

describe('the composer', () => {
  const draft = { title: 'Godown closed', body: 'Back on Monday.', link: '', who: 'all' as const, picked: [] as string[] };

  it('needs a title of 3 characters, a message, an in-app link and someone to send to', () => {
    expect(announceCheck(draft)).toEqual({ ready: true, problem: null });
    expect(announceCheck({ ...draft, title: '' })).toEqual({ ready: false, problem: null });
    expect(announceCheck({ ...draft, title: 'Hi' })).toEqual({ ready: false, problem: 'The title needs at least 3 characters.' });
    expect(announceCheck({ ...draft, body: '  ' }).ready).toBe(false);
    expect(announceCheck({ ...draft, link: 'https://example.com' })).toEqual({ ready: false, problem: 'The link must be a path in this app, such as /billing/dispatch.' });
    expect(announceCheck({ ...draft, link: '/billing/dispatch' }).ready).toBe(true);
    expect(announceCheck({ ...draft, who: 'selected' })).toEqual({ ready: false, problem: 'Choose at least one person.' });
    expect(announceCheck({ ...draft, who: 'selected', picked: ['u2'] }).ready).toBe(true);
  });

  it('says who it reaches before it goes', () => {
    expect(reachWords('all', [], 'CTL', false)).toBe('It reaches all staff who work in CTL, in the app. It cannot be taken back once sent.');
    expect(reachWords('selected', ['Asha Rao', 'Vikram S'], 'CTL', true)).toBe('It reaches Asha Rao and Vikram S, in the app and by e-mail to their staff address. It cannot be taken back once sent.');
    expect(reachWords('selected', ['A', 'B', 'C', 'D', 'E'], 'CTL', false)).toContain('5 people: A, B, C and 2 more');
  });
});

describe('the notifications page', () => {
  it('is the inbox alone: no composer and no sent list, and Announce to staff only for someone who may announce', () => {
    holding('notification:broadcast', 'notification:view_all');
    const announcer = text(render(<NotificationsPage />, '/notifications'));
    expect(announcer).toContain('Announce to staff');
    expect(announcer).toContain('Preferences');
    expect(announcer).not.toContain('Sent and raised');
    expect(announcer).not.toContain('Send announcement');
    holding();
    const anyone = text(render(<NotificationsPage />, '/notifications'));
    expect(anyone).not.toContain('Announce to staff');
    expect(anyone).toContain('Every kind');
  });

  // 27 Nov 2026: the inbox's filters live in the address, so a refresh or Back keeps them
  it('reads its filters from the address: Unread chosen, the kind and the days as pills, Clear filters offered', () => {
    holding();
    const html = render(<NotificationsPage />, '/notifications?status=unread&kind=DISPATCH&from=2026-11-01&to=2026-11-26');
    expect(html).toMatch(/aria-pressed="true"[^>]*>Unread/);
    expect(html).toMatch(/aria-pressed="false"[^>]*>All/);
    expect(text(html)).toContain('Kind: Dispatch');
    expect(text(html)).toContain('Received:');
    expect(text(html)).toContain('Clear filters');
  });

  it('ignores what a mistyped link carries: All chosen and nothing to clear', () => {
    holding();
    const html = render(<NotificationsPage />, '/notifications?status=maybe&kind=GOSSIP&from=27-11-2026');
    expect(html).toMatch(/aria-pressed="true"[^>]*>All/);
    expect(text(html)).not.toContain('Clear filters');
  });
});
