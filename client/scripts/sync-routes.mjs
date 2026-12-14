// Writes src/auth/routes.generated.ts from the backend services' controllers: every route and the permissions it asks for.
// Run it when a backend route or its permission changes: npm run sync-routes [path to the services folder]
// The default path is the sibling checkout used in this workspace (choice-erp/services).
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseSystemPermissions } from './permissions-parse.mjs';
import { parseService, renderRoutesModule } from './routes-parse.mjs';

const servicesDir = process.argv[2] ?? fileURLToPath(new URL('../../../services', import.meta.url));
const target = fileURLToPath(new URL('../src/auth/routes.generated.ts', import.meta.url));

const catalogue = parseSystemPermissions(readFileSync(path.join(servicesDir, 'auth-staff-service/src/common/constants/permissions.constant.ts'), 'utf8'));
const known = new Set(catalogue.map((p) => p.code));

// document-render-service answers the owner services alone, with their service tokens (0.2.0 D2-48): the gateway routes
// nothing to it, so the app has no route of it to know
const NOT_BEHIND_THE_GATEWAY = new Set(['document-render-service']);
const services = readdirSync(servicesDir)
  .filter((name) => name.endsWith('-service') && !NOT_BEHIND_THE_GATEWAY.has(name) && statSync(path.join(servicesDir, name, 'src')).isDirectory())
  .sort();
const byService = services.map((name) => [name, parseService(path.join(servicesDir, name))]);
writeFileSync(target, renderRoutesModule(byService, known));
const total = byService.reduce((n, [, r]) => n + r.length, 0);
console.log(`Read ${total} routes from ${services.length} services into src/auth/routes.generated.ts`);
