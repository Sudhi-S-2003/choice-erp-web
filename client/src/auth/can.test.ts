import { describe, expect, it } from 'vitest';
import { can, canAny } from './can';
import { desksFor, homeFor } from './desks';
import { PERMISSION_COUNT, PERMISSION_LIST } from './permissions.generated';
import { chooseCompany } from './session';

describe('can', () => {
  it('reads the acting role’s permissions', () => {
    const held = new Set(['order:create', 'order:read']);
    expect(can(held, 'order:create')).toBe(true);
    expect(can(held, 'admin:users:manage')).toBe(false);
    expect(canAny(held, ['admin:users:manage', 'order:read'])).toBe(true);
  });

  it('treats the supervisor’s wildcard as every permission, as the backend does', () => {
    expect(can(new Set(['*']), 'admin:roles:manage')).toBe(true);
    expect(can(new Set(['*.*']), 'tally:view')).toBe(true);
  });
});

describe('desks', () => {
  it('opens a desk by permission, never by role name, and homes on the first live one', () => {
    expect(desksFor(new Set(['inventory:stock_read', 'reports:executive_dashboard'])).map((d) => d.key)).toEqual(['inventory', 'management']);
    expect(desksFor(new Set(['*'])).length).toBe(7);
    // Phase 1: only the staff and roles desk is live, so a supervisor homes there and everyone else on the overview
    expect(homeFor(new Set(['*']))).toBe('/admin');
    expect(homeFor(new Set(['admin:roles:manage']))).toBe('/admin');
    expect(homeFor(new Set(['order:create']))).toBe('/');
    expect(homeFor(new Set(['order:read']))).toBe('/');
  });
});

describe('the generated catalogue', () => {
  it('holds every code once', () => {
    const codes = PERMISSION_LIST.map((p) => p.code);
    expect(codes.length).toBe(PERMISSION_COUNT);
    expect(new Set(codes).size).toBe(codes.length);
  });
});

describe('chooseCompany', () => {
  it('keeps the remembered book only if it is still the person’s, else their only one, else none', () => {
    expect(chooseCompany({ companies: ['CTL', 'FS'] }, 'FS')).toBe('FS');
    expect(chooseCompany({ companies: ['CTL'] }, 'FS')).toBe('CTL');
    expect(chooseCompany({ companies: ['CTL', 'FS'] }, null)).toBeNull();
  });
});
