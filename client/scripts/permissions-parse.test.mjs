import { describe, expect, it } from 'vitest';
import { parseNoRolePermissions, parseSystemPermissions, renderPermissionsModule } from './permissions-parse.mjs';

describe('parseNoRolePermissions', () => {
  const source = `
export const PERMISSIONS = {
  TALLY_CONNECTOR_JOBS: 'tally_connector:jobs',
  MAIL: 'notification:staff_security_mail',
} as const;
export const EXTERNAL_ONLY_PERMISSIONS: readonly string[] = [PERMISSIONS.TALLY_CONNECTOR_JOBS];
export const SERVICE_ONLY_PERMISSIONS: readonly string[] = ['customer:tally_group_sync', PERMISSIONS.MAIL];
`;
  const catalogue = ['tally_connector:jobs', 'notification:staff_security_mail', 'customer:tally_group_sync'].map((code) => ({ code }));

  it('resolves PERMISSIONS.KEY references and string literals', () => {
    expect(parseNoRolePermissions(source, catalogue)).toEqual({
      externalOnly: ['tally_connector:jobs'],
      serviceOnly: ['customer:tally_group_sync', 'notification:staff_security_mail'],
    });
  });

  it('refuses a code that is not in the catalogue', () => {
    expect(() => parseNoRolePermissions(source, catalogue.slice(0, 2))).toThrow(/not in SYSTEM_PERMISSIONS/);
  });

  it('renders the lists into the module', () => {
    const out = renderPermissionsModule([{ code: 'tally_connector:jobs', module: 'Tally', name: 'Jobs', action: 'READ', description: 'x' }], 'test', { externalOnly: ['tally_connector:jobs'], serviceOnly: [] });
    expect(out).toContain('export const EXTERNAL_ONLY_PERMISSIONS: readonly Permission[] = ["tally_connector:jobs"];');
    expect(out).toContain('export const PERMISSION_MODULES = ["Tally"] as const;');
  });
});

const FIXTURE = `
export const PERMISSIONS = { ADMIN_ROLES_MANAGE: 'admin:roles:manage' } as const;
export const SYSTEM_PERMISSIONS: PermissionDefinition[] = [
  {
    "code": "order:read",
    "module": "Orders",
    "name": "View Orders",
    "action": "READ",
    "description": "See orders, with a ] and a \\"quote\\" inside"
  },
  {
    "code": "admin:roles:manage",
    "module": "Reporting & Admin",
    "name": "Manage Roles",
    "action": "EXECUTE",
    "description": "Create roles",
  },
];
export const ALL_PERMISSION_CODES = SYSTEM_PERMISSIONS.map((p) => p.code);
`;

describe('parseSystemPermissions', () => {
  it('reads the array, brackets and quotes inside strings and trailing commas included', () => {
    const list = parseSystemPermissions(FIXTURE);
    expect(list.map((p) => p.code)).toEqual(['order:read', 'admin:roles:manage']);
    expect(list[0].description).toContain('] and a "quote"');
  });

  it('refuses a code listed twice', () => {
    const twice = FIXTURE.replace('"admin:roles:manage"', '"order:read"');
    expect(() => parseSystemPermissions(twice)).toThrow(/listed twice/);
  });

  it('refuses a file without the catalogue', () => {
    expect(() => parseSystemPermissions('export const X = 1;')).toThrow(/not found/);
  });
});

describe('renderPermissionsModule', () => {
  it('sorts by code and types the codes', () => {
    const out = renderPermissionsModule(parseSystemPermissions(FIXTURE), 'fixture');
    expect(out.indexOf('admin:roles:manage')).toBeLessThan(out.indexOf('order:read'));
    expect(out).toContain("export type Permission = (typeof PERMISSION_LIST)[number]['code'];");
    expect(out).toContain('export const PERMISSION_COUNT = 2;');
  });
});
