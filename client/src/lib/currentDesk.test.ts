// The desk the top bar names (lib/currentDesk.ts): always the desk of the item highlighted in the menu. 27 Nov 2026 (owner's
// report): Reports opened from the MD dashboard switched the desk to the billing counter. 23 Dec 2026 (owner's report): the desk was
// remembered apart from the page, so the top bar could say Supervisor over the MD dashboard.
import { describe, expect, it } from 'vitest';
import { desksFor } from '../auth/desks';
import { checksFor, deskEntry, menuFor } from '../layouts/deskNav';
import { SEEDED_ROLE_PERMISSIONS, type SeededRoleCode } from '../test/seededRoles.generated';
import { deskShown } from './currentDesk';

const held = (role: SeededRoleCode): ReadonlySet<string> => new Set<string>(SEEDED_ROLE_PERMISSIONS[role]);
const shown = (role: SeededRoleCode, path: string) => deskShown(menuFor(held(role)), path);

describe('the desk shown for a page', () => {
  it('stays with the MD dashboard for Reports, the activity log, the staff audit and the fleet board', () => {
    for (const path of ['/management/dashboard', '/reports', '/admin/activity', '/admin/staff-audit', '/admin/fleet']) {
      expect(shown('ADMIN', path)).toBe('management');
      expect(shown('MANAGEMENT', path)).toBe('management');
    }
  });

  it('is the billing counter for billing’s own Reports', () => {
    expect(shown('BILLING', '/reports')).toBe('billing');
  });

  it('follows the open item into any group of the menu, a record under it included', () => {
    expect(shown('ADMIN', '/billing/orders')).toBe('billing');
    expect(shown('ADMIN', '/billing/customers/123')).toBe('billing');
    expect(shown('ADMIN', '/purchase/suppliers')).toBe('purchase');
    expect(shown('ADMIN', '/admin/settings/tally')).toBe('admin');
    expect(shown('ADMIN', '/admin/staff/123')).toBe('admin');
  });

  it('is the owner of the address for a page the menu does not list, and none for a person’s own pages', () => {
    expect(shown('ADMIN', '/inventory/queue')).toBe('inventory');
    expect(shown('ADMIN', '/billing/email')).toBe('billing');
    for (const path of ['/', '/account', '/notifications', '/blogs/a-post']) expect(shown('ADMIN', path)).toBeUndefined();
  });

  it('is the desk chosen in the switcher, for every desk every role may open', () => {
    for (const role of Object.keys(SEEDED_ROLE_PERMISSIONS) as SeededRoleCode[])
      for (const desk of desksFor(held(role))) expect([role, desk.key, shown(role, deskEntry(desk, checksFor(held(role))))]).toEqual([role, desk.key, desk.key]);
  });
});
