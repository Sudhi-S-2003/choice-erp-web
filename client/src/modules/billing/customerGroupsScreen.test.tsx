// The customer groups screens (0.2.0 step 5-11), rendered on the server (no DOM) with the signed-in person's permissions set here
// and the live answers put in the query cache as the reads would leave them: the list and one group with its members, what
// each permission opens (customer:read views, customer:group_manage keeps, email:notice_send sends statements), the menu item
// beside Customers & dues, and a notice's "A customer group" audience with the sent list naming the group and a statement run.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setConfigForTests } from '../../config';
import { LIVE } from '../../hooks/useApi';
import { checksFor, deskNav, NO_COUNTS, pageReads } from '../../layouts/deskNav';
import { SEEDED_ROLE_PERMISSIONS } from '../../test/seededRoles.generated';
import Notices from '../email/Notices';
import CustomerGroups, { CustomerGroupPage } from './CustomerGroups';

const session = vi.hoisted(() => ({ state: { me: null, activeCompany: 'CTL' as string | null, permissions: new Set<string>() as ReadonlySet<string> } }));
vi.mock('../../auth/session', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../auth/session')>();
  const useSession = Object.assign(<T,>(select: (s: typeof session.state) => T) => select(session.state), { getState: () => session.state, subscribe: () => () => undefined });
  return { ...real, useSession };
});
vi.mock('../../hooks/useUnsavedGuard', () => ({ useUnsavedGuard: () => () => undefined, hasUnsavedChanges: () => false }));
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
  setConfigForTests({ apiBaseUrl: '/api' });
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
const put = (key: unknown[], data: unknown) => qc.setQueryData([LIVE, 'CTL', ...key], data);
const pages = (items: unknown[], totalItems = items.length) => ({ pages: [{ items, pagination: { totalItems, limit: 50 }, nextCursor: null }], pageParams: [undefined] });
const render = (el: ReactNode, url: string, path = '*') =>
  renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route path={path} element={el} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );

const GROUP = { id: 'g1', companyId: 'CTL', name: 'Coast hotels', description: 'Along the coast road', active: true, memberCount: 2, version: 3, createdAt: '2026-12-01T05:00:00.000Z', updatedAt: '2026-12-01T05:00:00.000Z', createdByName: null, updatedByName: null };
const MEMBERS = [
  { customerId: 'c1', code: 'C001', name: 'Sea View Stores', customerType: 'HORECA', area: 'Beach', hasEmail: true, active: true, sisterCompany: false, addedAt: '2026-12-02T05:00:00.000Z', addedBy: 'u1', addedByName: null },
  { customerId: 'c2', code: 'C002', name: 'Harbour Mart', customerType: 'RETAIL', area: 'Port', hasEmail: false, active: false, sisterCompany: false, addedAt: '2026-12-01T05:00:00.000Z', addedBy: 'u1', addedByName: null },
];
const putList = () => put(['customer-groups', '', 'ACTIVE', 50], pages([GROUP, { ...GROUP, id: 'g2', name: 'Supermarkets north', memberCount: 0 }]));
const putGroup = () => {
  put(['customer-group', 'g1'], GROUP);
  put(['customer-group-members', 'g1', '', 100], pages(MEMBERS));
};

describe('customer groups list', () => {
  it('lists the groups from the server with their counts; the keeper gets New group', () => {
    holding('*');
    putList();
    const html = render(<CustomerGroups />, '/billing/customer-groups');
    expect(html).toContain('Coast hotels');
    expect(html).toContain('Supermarkets north');
    expect(html).toContain('2 customers');
    expect(html).toContain('New group');
  });

  it('customer:read alone views the list without New group; without it, a plain note', () => {
    holding(...SEEDED_ROLE_PERMISSIONS.BILLING);
    putList();
    const html = render(<CustomerGroups />, '/billing/customer-groups');
    expect(html).toContain('Coast hotels');
    expect(html).not.toContain('New group');
    holding('order:create');
    expect(render(<CustomerGroups />, '/billing/customer-groups')).toContain('Your role cannot see customer groups');
  });
});

describe('one customer group', () => {
  it('shows the members newest first with the keeper actions and Send statements', () => {
    holding('*');
    putGroup();
    const html = render(<CustomerGroupPage />, '/billing/customer-groups/g1', '/billing/customer-groups/:id');
    for (const words of ['Coast hotels', 'Sea View Stores', 'Harbour Mart', 'Deactivated', 'no e-mail', 'Add customers', "Add from the customer list's filters", 'Rename', 'Deactivate', 'Send statements']) expect(html).toContain(words.replace(/'/g, '&#x27;'));
    expect(html.indexOf('Sea View Stores')).toBeLessThan(html.indexOf('Harbour Mart'));
  });

  it('a billing role reads the group and may send its statements, but neither sees nor changes its members', () => {
    holding(...SEEDED_ROLE_PERMISSIONS.BILLING);
    putGroup();
    const html = render(<CustomerGroupPage />, '/billing/customer-groups/g1', '/billing/customer-groups/:id');
    expect(html).toContain('Coast hotels');
    expect(html).toContain('Send statements');
    expect(html).toContain('Only someone who keeps customer groups sees who is in one');
    for (const words of ['Sea View Stores', 'Add customers', 'Rename', 'Deactivate']) expect(html).not.toContain(words);
  });

  it('an inactive group offers no statements, and Bring back to the keeper', () => {
    holding('*');
    putGroup();
    put(['customer-group', 'g1'], { ...GROUP, active: false });
    const html = render(<CustomerGroupPage />, '/billing/customer-groups/g1', '/billing/customer-groups/:id');
    expect(html).not.toContain('Send statements');
    expect(html).toContain('Bring back');
  });
});

describe('the menu and a notice to a group', () => {
  const links = (held: readonly string[]) => deskNav('billing', checksFor(new Set(held)), NO_COUNTS).flatMap((g) => g.items.map((i) => i.to));

  it('Customer groups sits beside Customers & dues for whoever may read the groups', () => {
    const billing = links(SEEDED_ROLE_PERMISSIONS.BILLING);
    expect(billing.indexOf('/billing/customer-groups')).toBe(billing.indexOf('/billing/customers') + 1);
    expect(links(['order:create'])).not.toContain('/billing/customer-groups');
    expect(pageReads('/billing/customer-groups')).toEqual(['GET /customers/groups']);
  });

  it('offers "A customer group" to a sender who may read the groups, and lists a group notice and a statement run', () => {
    holding(...SEEDED_ROLE_PERMISSIONS.BILLING);
    put(['notices', '', '', 1, 10], {
      items: [
        { id: 'n2', noticeNo: 'NTC-0002', title: 'Statements for 2026-11', body: '', kind: 'STATEMENT', month: '2026-11', audience: { kind: 'GROUP', groupId: 'g1', groupName: 'Coast hotels' }, status: 'COMPLETED', recipients: 2, queued: 1, skipped: 1, createdBy: 'u1', createdAt: '2026-12-02T05:00:00.000Z' },
        { id: 'n1', noticeNo: 'NTC-0001', title: 'Holiday', body: 'Closed', kind: 'NOTICE', month: null, audience: { kind: 'GROUP', groupId: 'g2', groupName: 'Supermarkets north' }, status: 'COMPLETED', recipients: 3, queued: 3, skipped: 0, createdBy: 'u1', createdAt: '2026-12-01T05:00:00.000Z' },
      ],
      pagination: { totalItems: 2, page: 1, limit: 10 },
    });
    const html = render(<Notices base="/billing/email" />, '/billing/email?tab=notices');
    expect(html).toContain('A customer group');
    expect(html).toContain('Statements · 2026-11');
    expect(html).toContain('Coast hotels · ');
    expect(html).toContain('Supermarkets north · ');
    holding('email:notice_send');
    expect(render(<Notices base="/billing/email" />, '/billing/email?tab=notices')).not.toContain('A customer group');
  });
});
