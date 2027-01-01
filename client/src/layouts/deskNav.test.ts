// The desks' menu follows permissions alone: for each standard role's seeded permissions, the groups it shows, and that a
// custom set of permissions gets exactly what it opens.
import { describe, expect, it } from 'vitest';
import { allows, canAny, heldByName } from '../auth/can';
import type { Permission } from '../auth/permissions.generated';
import { SEEDED_ROLE_PERMISSIONS, type SeededRoleCode } from '../test/seededRoles.generated';
import { ROUTES } from '../auth/routes.generated';
import { waitingIn } from './menuHere';
import { deskNav, menuFor, openItem, pageOpens, pageReads, type NavChecks, type NavCounts } from './deskNav';

const NONE: NavCounts = {
  flagged: 0,
  creditHolds: 0,
  priceHolds: 0,
  poApprovals: 3,
  billApprovals: 0,
  countApprovals: 0,
  orderScans: 0,
  billScans: 0,
  pendingProducts: 0,
  incomingOpen: 0,
  creditNoteFlags: 0,
  cashStockWaiting: 0,
  forYou: 2,
  tally: { count: 0, needsPerson: 0 },
};

/** What a standard role holds when the backend seeds it (the test fixture), as a session would hold it. */
const rolePermissions = (role: SeededRoleCode): ReadonlySet<string> => new Set<string>(SEEDED_ROLE_PERMISSIONS[role]);

const checksFor = (held: ReadonlySet<string>): NavChecks => ({
  allows: (rule) => allows(held, rule),
  byName: (rule) => rule.some((p) => heldByName(held, p)),
  reads: (route) => allows(held, ROUTES[route].anyOf),
});

const titles = (held: ReadonlySet<string>, desk: Parameters<typeof deskNav>[0]) => deskNav(desk, checksFor(held), NONE).map((g) => g.title);
const links = (held: ReadonlySet<string>, desk: Parameters<typeof deskNav>[0]) => deskNav(desk, checksFor(held), NONE).flatMap((g) => g.items.map((i) => i.to));

describe('deskNav, by the standard roles’ seeded permissions', () => {
  it('billing sees the sales desk only, with its own Reports link', () => {
    const held = rolePermissions('BILLING');
    expect(titles(held, 'billing')).toEqual(['Sales desk', 'You', 'Blog']);
    expect(links(held, 'billing')).toContain('/reports');
  });

  it('handovers to answer and cash to receive count on Home, and Home never lists itself as waiting', () => {
    const menu = deskNav('billing', checksFor(rolePermissions('BILLING')), NONE);
    expect(menu.flatMap((g) => g.items).find((i) => i.to === '/')?.count).toBe(2);
    expect(waitingIn(menu).map((w) => w.item.to)).not.toContain('/');
  });

  it('purchase sees its own desk only, with the approvals count', () => {
    const held = rolePermissions('PURCHASE');
    expect(titles(held, 'purchase')).toEqual(['Purchase', 'You', 'Blog']);
    expect(deskNav('purchase', checksFor(held), NONE)[0].items[0].count).toBe(3);
  });

  it('the supervisor sees every menu and none of the by-name links', () => {
    const held = rolePermissions('ADMIN');
    expect(titles(held, 'admin')).toEqual(['Supervisor', 'Sales desk', 'Purchase', 'Management', 'You', 'Blog']);
    // Reports is Management's here, never the sales desk's too
    expect(menuFor(held).find((g) => g.title === 'Management')?.items.map((i) => i.to)).toContain('/reports');
    expect(links(held, 'admin')).not.toContain('/purchase/reports');
    expect(links(held, 'admin')).not.toContain('/admin/settings/company');
    expect(links(held, 'admin')).toContain('/admin/settings');
    expect(deskNav('admin', checksFor(held), NONE).find((g) => g.title === 'Purchase')?.items[0].count).toBeUndefined();
  });

  it('offers the outbox once: the supervisor through E-mail, billing on its own desk (29 Nov 2026)', () => {
    expect(links(rolePermissions('ADMIN'), 'admin')).toContain('/admin/email');
    expect(links(rolePermissions('ADMIN'), 'admin')).not.toContain('/billing/email');
    expect(links(rolePermissions('BILLING'), 'billing')).toContain('/billing/email');
  });

  it('the MD sees their menu first, their own supervisor items, and not the supervisor’s', () => {
    const held = rolePermissions('MANAGEMENT');
    expect(titles(held, 'management')).toEqual(['Management', 'Sales desk', 'Supervisor', 'Purchase', 'You', 'Blog']);
    const all = links(held, 'management');
    expect(all).toContain('/admin/settings/company');
    expect(all).not.toContain('/admin/settings');
    expect(all).not.toContain('/admin/staff');
  });

  it('the accountant runs Tally sync and reads the books, with no page that only takes money or approves credit', () => {
    const held = rolePermissions('ACCOUNTANT');
    expect(titles(held, 'purchase')).toEqual(['Purchase', 'Sales desk', 'Supervisor', 'You', 'Blog']);
    const all = links(held, 'purchase');
    expect(all).toEqual(expect.arrayContaining(['/admin/settings/tally', '/billing/orders', '/billing/customers', '/billing/receipts', '/billing/credit-notes', '/billing/statutory', '/billing/office-cash', '/reports', '/purchase/orders', '/purchase/bills', '/purchase/payments']));
    for (const page of ['/billing/new', '/billing/counter', '/billing/dispatch', '/admin/overrides', '/admin/settings', '/admin/staff', '/management/dashboard']) expect(all).not.toContain(page);
  });

  it('lists each page once', () => {
    for (const held of [rolePermissions('ADMIN'), rolePermissions('MANAGEMENT'), rolePermissions('BILLING')]) {
      const all = links(held, 'billing');
      expect(new Set(all).size).toBe(all.length);
    }
  });
});

describe('deskNav, by any set of permissions', () => {
  it('opens exactly what a custom role holds', () => {
    // A "senior cashier" with order entry and the credit queue, and nothing else
    const held = new Set<Permission>(['order:create', 'order:credit_override']);
    expect(canAny(held, ['order:create'])).toBe(true);
    expect(titles(held, 'billing')).toEqual(['Sales desk', 'Supervisor', 'You', 'Blog']);
    expect(links(held, 'billing')).toContain('/admin/overrides');
    expect(links(held, 'billing')).not.toContain('/admin/settings');
  });

  it('shows a person’s own pages and the blog alone without permissions', () => {
    expect(titles(new Set(), 'billing')).toEqual(['You', 'Blog']);
  });

  it('shows the staff records to a role that only keeps them', () => {
    const held = new Set<string>(ROUTES['GET /staff/users/:id'].anyOf);
    expect(titles(held, 'billing')).toEqual(['Supervisor', 'You', 'Blog']);
    expect(links(held, 'billing')).toContain('/admin/staff');
    expect(links(held, 'billing')).not.toContain('/admin/overrides');
  });
});

describe('deskNav, by the routes a page reads', () => {
  it('the MD is not offered pages whose lists their role cannot read', () => {
    // The sales desk opens for the MD (invoices, customers), but orders, dispatch, the counter and the credit queue do not
    const all = links(rolePermissions('MANAGEMENT'), 'management');
    for (const page of ['/billing/orders', '/billing/overview', '/billing/discrepancies', '/billing/dispatch', '/billing/counter', '/billing/email', '/billing/new', '/admin/overrides', '/admin/price-approvals']) {
      expect(all).not.toContain(page);
    }
    for (const page of ['/management/dashboard', '/billing/customers', '/billing/credit-notes', '/admin/cash-stock-approvals', '/purchase/orders']) {
      expect(all).toContain(page);
    }
  });

  it('the supervisor and billing keep the pages they use', () => {
    expect(links(rolePermissions('ADMIN'), 'admin')).toEqual(expect.arrayContaining(['/billing/orders', '/admin/overrides', '/admin/price-approvals', '/billing/dispatch']));
    expect(links(rolePermissions('BILLING'), 'billing')).toEqual(expect.arrayContaining(['/billing/orders', '/billing/new', '/billing/dispatch', '/billing/counter']));
  });

  it('pageReads finds a page by its address', () => {
    expect(pageReads('/billing/orders')).toEqual(['GET /orders']);
    expect(pageReads('/admin/cash-stock-approvals')).toContain('GET /stock-docs');
    expect(pageReads('/billing/customers/123')).toBeUndefined();
  });
});

describe('pageOpens, for a page opened by its address (web walk, 14 Dec 2026)', () => {
  it('checks a section listed under another page by its own rules, not only the menu pages', () => {
    // The MD reached /admin/settings/external-apps by address and saw an empty list with "New external app"
    expect(pageOpens('/admin/settings/external-apps', checksFor(rolePermissions('MANAGEMENT')))).toBe(false);
    expect(pageOpens('/admin/settings/external-apps', checksFor(rolePermissions('ADMIN')))).toBe(true);
    expect(pageOpens('/admin/settings/external-apps', checksFor(rolePermissions('BILLING')))).toBe(false);
  });

  it('keeps the menu pages’ check by their routes, and lets a page the menus do not list through', () => {
    expect(pageOpens('/billing/orders', checksFor(rolePermissions('BILLING')))).toBe(true);
    expect(pageOpens('/billing/orders', checksFor(rolePermissions('DRIVER')))).toBe(false);
    expect(pageOpens('/billing/customers/123', checksFor(new Set()))).toBe(true);
  });

  it('does not refuse a page for a duty held by name only: the supervisor may look at a new credit note', () => {
    // The menu leaves "New credit note" out for the supervisor (DESK_BY_NAME.creditNoteRaise); the page opens to look
    expect(pageOpens('/billing/credit-notes/new', checksFor(rolePermissions('ADMIN')))).toBe(true);
    expect(pageOpens('/billing/credit-notes/new', checksFor(rolePermissions('BILLING')))).toBe(true);
  });
});

describe('menuFor, the one menu of a person (23 Dec 2026)', () => {
  it('starts with the person’s own desk and has one order', () => {
    const order = (role: SeededRoleCode) => menuFor(rolePermissions(role)).map((g) => g.title);
    expect(order('ADMIN')).toEqual(['Supervisor', 'Sales desk', 'Purchase', 'Management', 'You', 'Blog']);
    expect(order('MANAGEMENT')).toEqual(['Management', 'Sales desk', 'Supervisor', 'Purchase', 'You', 'Blog']);
    expect(order('BILLING')).toEqual(['Sales desk', 'You', 'Blog']);
    expect(order('PURCHASE')).toEqual(['Purchase', 'You', 'Blog']);
  });
});

describe('openItem, the one highlighted item', () => {
  const at = (path: string) => openItem(menuFor(rolePermissions('ADMIN')), path)?.item.label;
  it('is the longest address that starts the page’s', () => {
    expect(at('/admin/settings/tally')).toBe('Tally sync');
    expect(at('/admin/settings/numbering')).toBe('Rules & settings');
    expect(at('/admin/roles/new')).toBe('Roles and permissions');
    expect(at('/billing/customers/123')).toBe('Customers & dues');
  });

  it('is Home only for Home, and none for a page no item leads to', () => {
    expect(at('/')).toBe('Home');
    expect(at('/inventory/queue')).toBeUndefined();
  });
});
