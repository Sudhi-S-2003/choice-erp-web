import { describe, expect, it } from 'vitest';
import { ROUTES } from '../auth/routes.generated';
import { allEndpoints, ENDPOINTS, pathOf } from './endpoints';

// The backend's routes, without their methods: `GET /staff/users/:id` → `/staff/users/:id`
const backendPaths = new Set(Object.keys(ROUTES).map((key) => key.slice(key.indexOf(' ') + 1)));

/**
 * Paths of the agreed contract that a service is building at the same time as the web (named, with the work they belong to).
 * Each leaves this list in the change whose `npm run sync-routes` brings its route: the test below fails until then.
 */
const AWAITING_BACKEND: readonly string[] = [];

describe('ENDPOINTS', () => {
  it('names only routes the backend has', () => {
    const unknown = allEndpoints().filter((p) => !backendPaths.has(p) && !AWAITING_BACKEND.includes(p));
    expect(unknown).toEqual([]);
  });

  it('waits only for routes the backend does not have yet (remove one once sync-routes brings it)', () => {
    expect(AWAITING_BACKEND.filter((p) => backendPaths.has(p))).toEqual([]);
    expect(AWAITING_BACKEND.filter((p) => !allEndpoints().includes(p as never))).toEqual([]);
  });

  it('names each path once', () => {
    const all = allEndpoints();
    expect(new Set(all).size).toBe(all.length);
  });
});

describe('pathOf', () => {
  it('fills and encodes the parts', () => {
    expect(pathOf(ENDPOINTS.staff.userRoles, { id: 'usr 1/a' })).toBe('/staff/users/usr%201%2Fa/roles');
    expect(pathOf(ENDPOINTS.customers.list)).toBe('/customers');
    expect(pathOf(ENDPOINTS.documentCheck.file, { sha256: 'ab12' })).toBe('/document-check/file/ab12');
  });

  it('refuses a part left without a value', () => {
    expect(() => pathOf(ENDPOINTS.inventory.item)).toThrow(':id');
  });
});
