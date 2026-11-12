import { describe, expect, it } from 'vitest';
import { parseDefaultRolePermissions, renderDemoRolePermissionsModule } from './permissions-parse.mjs';

const catalogue = ['order:create', 'order:read', 'staff:crew_view', 'admin:users:manage', 'tally_agent:jobs'].map((code) => ({ code }));
const noRole = { externalOnly: ['tally_agent:jobs'], serviceOnly: [] };

const FIXTURE = `
export const PERMISSIONS = { ADMIN_USERS_MANAGE: 'admin:users:manage', STAFF_CREW_VIEW: 'staff:crew_view' } as const;
/**
 * Standard roles. A ] or a { inside this comment must not confuse the parser.
 */
export const DEFAULT_ROLE_PERMISSIONS: Record<string, string[]> = {
  BILLING: [
    'order:create',
    "order:read", // a comment with a ] in it
    PERMISSIONS.STAFF_CREW_VIEW,
  ],
  ADMIN: [
    '*', // Wildcard: everything
  ],
  /* the MD */ MANAGEMENT: ['order:read'],
};
export const AFTER = { x: [1] };
`;

describe('parseDefaultRolePermissions', () => {
  it('reads each role in order: literals, PERMISSIONS.KEY, the wildcard, comments and trailing commas', () => {
    expect(parseDefaultRolePermissions(FIXTURE, catalogue, noRole)).toEqual([
      { role: 'BILLING', permissions: ['order:create', 'order:read', 'staff:crew_view'] },
      { role: 'ADMIN', permissions: ['*'] },
      { role: 'MANAGEMENT', permissions: ['order:read'] },
    ]);
  });

  it('refuses a code that is not in the catalogue', () => {
    expect(() => parseDefaultRolePermissions(FIXTURE.replace("'order:create'", "'order:delete'"), catalogue, noRole)).toThrow(/order:delete, which is not in SYSTEM_PERMISSIONS/);
  });

  it('refuses a code no role may hold', () => {
    expect(() => parseDefaultRolePermissions(FIXTURE.replace("'order:create'", "'tally_agent:jobs'"), catalogue, noRole)).toThrow(/no role may hold/);
  });

  it('refuses a code listed twice in a role, and a role listed twice', () => {
    expect(() => parseDefaultRolePermissions(FIXTURE.replace("'order:create'", "'order:read'"), catalogue, noRole)).toThrow(/order:read twice/);
    expect(() => parseDefaultRolePermissions(FIXTURE.replace('MANAGEMENT:', 'ADMIN:'), catalogue, noRole)).toThrow(/role ADMIN twice/);
  });

  it('refuses an entry it cannot read, and a file without the map', () => {
    expect(() => parseDefaultRolePermissions(FIXTURE.replace('PERMISSIONS.STAFF_CREW_VIEW', 'someFunction()'), catalogue, noRole)).toThrow(/cannot be read/);
    expect(() => parseDefaultRolePermissions(FIXTURE.replace("ADMIN: [\n    '*', // Wildcard: everything\n  ],", '...OTHER,'), catalogue, noRole)).toThrow(/cannot be read/);
    expect(() => parseDefaultRolePermissions('export const X = 1;', catalogue, noRole)).toThrow(/not found/);
  });
});

describe('renderDemoRolePermissionsModule', () => {
  it('writes demo seed data, typed against the catalogue, in the backend order', () => {
    const out = renderDemoRolePermissionsModule(parseDefaultRolePermissions(FIXTURE, catalogue, noRole), 'fixture');
    expect(out).toContain('DEMO SEED DATA ONLY');
    expect(out).toContain("import type { Permission } from '../auth/permissions.generated';");
    expect(out).toContain('} as const satisfies Readonly<Record<string, readonly DemoRolePermission[]>>;');
    expect(out.indexOf('  BILLING: [')).toBeLessThan(out.indexOf('  ADMIN: ['));
    expect(out).toContain('  ADMIN: [\n    "*",\n  ],');
  });
});
