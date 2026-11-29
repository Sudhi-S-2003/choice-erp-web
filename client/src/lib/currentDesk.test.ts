// The desk shown for a page (lib/currentDesk.ts). 27 Nov 2026 (owner's report): Reports opened from the MD dashboard switched the
// desk to the billing counter. 29 Nov 2026 (navigation review): any item of another group did the same and moved that group to the
// top; Back did not restore the desk; a new tab lost the home desk.
import { describe, expect, it } from 'vitest';
import { menuOffers, sidebarOffers } from '../layouts/deskNav';
import { deskShows, resolveDesk } from './currentDesk';

describe('the desk shown for a page', () => {
  it('keeps the MD dashboard for Reports, the activity log, the staff audit and the fleet board opened from it', () => {
    for (const path of ['/reports', '/admin/activity', '/admin/staff-audit', '/admin/fleet']) {
      expect(menuOffers('management', path)).toBe(true);
    }
    expect(resolveDesk('billing', '/reports', 'management')).toBe('management');
    expect(resolveDesk('admin', '/admin/activity', 'management')).toBe('management');
  });

  it("keeps a desktop desk for any page its menu shows, so a click on another group's item never reorders the menu", () => {
    expect(sidebarOffers('/purchase/suppliers')).toBe(true);
    expect(deskShows('admin', '/purchase/suppliers')).toBe(true);
    expect(resolveDesk('purchase', '/purchase/suppliers', 'admin')).toBe('admin');
    expect(resolveDesk('billing', '/billing/orders', 'management')).toBe('management');
  });

  it('leaves a phone desk for a page outside its own tabs', () => {
    expect(deskShows('inventory', '/admin/staff-audit')).toBe(false);
    expect(resolveDesk('admin', '/admin/staff-audit', 'inventory')).toBe('admin');
  });

  it('takes a desk chosen on purpose, or the one this history entry showed, first', () => {
    expect(resolveDesk('admin', '/admin/overrides', 'management', deskShows, { chosen: 'admin' })).toBe('admin');
    expect(resolveDesk('billing', '/reports', 'admin', deskShows, { chosen: 'management' })).toBe('management');
  });

  it('never shows a desk the person may not open (an acting role changed)', () => {
    const allowed = (d: string) => d !== 'management';
    expect(resolveDesk('billing', '/reports', 'management', deskShows, { allowed })).toBe('billing');
    expect(resolveDesk('billing', '/reports', null, deskShows, { chosen: 'management', allowed })).toBe('billing');
  });

  it('uses the home desk in a new tab when its menu shows the page, else the page owner', () => {
    expect(resolveDesk('billing', '/reports', null, deskShows, { home: 'management' })).toBe('management');
    expect(resolveDesk('inventory', '/inventory/queue', null, deskShows, { home: 'driver' })).toBe('inventory');
    expect(resolveDesk('billing', '/reports', null)).toBe('billing');
  });
});
