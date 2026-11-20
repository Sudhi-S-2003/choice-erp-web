import { describe, expect, it } from 'vitest';
import { ROUTES } from '../auth/routes.generated';
import { allEndpoints, ENDPOINTS, pathOf } from './endpoints';

// The backend's routes, without their methods: `GET /staff/users/:id` → `/staff/users/:id`
const backendPaths = new Set(Object.keys(ROUTES).map((key) => key.slice(key.indexOf(' ') + 1)));

describe('ENDPOINTS', () => {
  it('names only routes the backend has', () => {
    const unknown = allEndpoints().filter((p) => !backendPaths.has(p));
    expect(unknown).toEqual([]);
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
  });

  it('refuses a part left without a value', () => {
    expect(() => pathOf(ENDPOINTS.inventory.item)).toThrow(':id');
  });
});
