// The access map takes every rule from the backend's routes, so these tests pin what the routes say today: if a route's
// permission changes in the backend, `npm run sync-routes` updates routes.generated.ts and these fail until the app agrees.
import { describe, expect, it } from 'vitest';
import { ACCESS, ADMIN_DESK } from './access';
import { allows } from './can';
import { ROUTES } from './routes.generated';

describe('the access map', () => {
  it('takes each rule from the backend route the screen calls', () => {
    expect(ACCESS.staffScreen).toEqual(ROUTES['GET /staff/users/:id'].anyOf);
    expect(ACCESS.rolesScreen).toEqual(ROUTES['GET /admin/roles'].anyOf);
    expect(ACCESS.salesVoucher).toEqual(ROUTES['POST /orders'].anyOf);
  });
  it('treats a route with no permission of its own as open to anyone signed in', () => {
    expect(ACCESS.ownAccount).toEqual([]);
    expect(allows(new Set(), ACCESS.ownAccount)).toBe(true);
  });
  it('unions the routes a screen uses', () => {
    expect(ACCESS.receiptNote).toEqual(expect.arrayContaining([...ROUTES['POST /purchase/receiving/arrival'].anyOf, ...ROUTES['POST /purchase/receiving/:id/inspect'].anyOf]));
    expect(ADMIN_DESK).toEqual(expect.arrayContaining([...ACCESS.staffScreen, ...ACCESS.rolesScreen]));
  });
  it('lets the wildcard through every rule, and nobody through a rule they hold nothing of', () => {
    for (const rule of Object.values(ACCESS)) {
      expect(allows(new Set(['*']), rule)).toBe(true);
      if (rule.length) expect(allows(new Set(['nothing:at_all']), rule)).toBe(false);
    }
  });
});
