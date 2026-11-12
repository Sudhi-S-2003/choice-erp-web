// Writes src/auth/permissions.generated.ts from auth-staff-service's catalogue, so no permission code is ever typed by hand.
// Also writes src/data/demoRolePermissions.generated.ts, the demo's seed copy of the standard roles (DEFAULT_ROLE_PERMISSIONS).
// Run it when auth's catalogue changes: npm run sync-permissions [path to permissions.constant.ts]
// The default path is the sibling checkout used in this workspace (choice-erp/services/auth-staff-service).
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseDefaultRolePermissions, parseNoRolePermissions, parseSystemPermissions, renderDemoRolePermissionsModule, renderPermissionsModule } from './permissions-parse.mjs';

const defaultSource = fileURLToPath(new URL('../../../services/auth-staff-service/src/common/constants/permissions.constant.ts', import.meta.url));
const source = process.argv[2] ?? defaultSource;
const target = fileURLToPath(new URL('../src/auth/permissions.generated.ts', import.meta.url));
const demoTarget = fileURLToPath(new URL('../src/data/demoRolePermissions.generated.ts', import.meta.url));
const label = 'auth-staff-service/src/common/constants/permissions.constant.ts';

const text = readFileSync(source, 'utf8');
const list = parseSystemPermissions(text);
const noRole = parseNoRolePermissions(text, list);
// Parse everything before writing anything, so a bad file leaves both outputs as they were
const roles = parseDefaultRolePermissions(text, list, noRole);
writeFileSync(target, renderPermissionsModule(list, label, noRole));
console.log(`Wrote ${list.length} permissions (${noRole.externalOnly.length + noRole.serviceOnly.length} that no role may hold) to src/auth/permissions.generated.ts`);
writeFileSync(demoTarget, renderDemoRolePermissionsModule(roles, label));
console.log(`Wrote ${roles.length} demo seed roles to src/data/demoRolePermissions.generated.ts`);
