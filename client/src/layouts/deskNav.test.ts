// The desks' menu follows permissions alone: for each standard role's seeded permissions, the groups it shows, and that a
// custom set of permissions gets exactly what it opens.
import { describe, expect, it } from 'vitest';
import { allows, canAny, heldByName } from '../auth/can';
import type { Permission } from '../auth/permissions.generated';
import { SEEDED_ROLE_PERMISSIONS, type SeededRoleCode } from '../test/seededRoles.generated';
import { ROUTES } from '../auth/routes.generated';
import { deskNav, pageReads, type NavChecks, type NavCounts } from './deskNav';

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
    expect(titles(held, 'billing')).toEqual(['Sales desk', 'Blog']);
    expect(links(held, 'billing')).toContain('/reports');
  });

  it('purchase sees its own desk only, with the approvals count', () => {
    const held = rolePermissions('PURCHASE');
    expect(titles(held, 'purchase')).toEqual(['Purchase', 'Blog']);
    expect(deskNav('purchase', checksFor(held), NONE)[0].items[0].count).toBe(3);
  });

  it('the supervisor sees every menu, the open desk first, and none of the by-name links', () => {
    const held = rolePermissions('ADMIN');
    expect(titles(held, 'admin')).toEqual(['Supervisor', 'Sales desk', 'Purchase', 'Management', 'Blog']);
    expect(titles(held, 'billing')).toEqual(['Sales desk', 'Supervisor', 'Purchase', 'Management', 'Blog']);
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
    expect(titles(held, 'management')).toEqual(['Management', 'Sales desk', 'Supervisor', 'Purchase', 'Blog']);
    const all = links(held, 'management');
    expect(all).toContain('/admin/settings/company');
    expect(all).not.toContain('/admin/settings');
    expect(all).not.toContain('/admin/staff');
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
    expect(titles(held, 'billing')).toEqual(['Sales desk', 'Supervisor', 'Blog']);
    expect(links(held, 'billing')).toContain('/admin/overrides');
    expect(links(held, 'billing')).not.toContain('/admin/settings');
  });

  it('shows nothing without permissions', () => {
    expect(titles(new Set(), 'billing')).toEqual([]);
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
