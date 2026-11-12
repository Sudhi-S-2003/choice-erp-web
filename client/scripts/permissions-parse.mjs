// Reads auth-staff-service's permission catalogue (SYSTEM_PERMISSIONS in src/common/constants/permissions.constant.ts) and
// writes the client's typed copy. Split from sync-permissions.mjs so the parsing can be tested on a fixture.

/** The `SYSTEM_PERMISSIONS` array literal, parsed. Its entries are JSON-shaped objects: code, module, name, action, description. */
export function parseSystemPermissions(source) {
  const start = source.indexOf('export const SYSTEM_PERMISSIONS');
  if (start < 0) throw new Error('SYSTEM_PERMISSIONS was not found in the catalogue file');
  const open = source.indexOf('[', source.indexOf('=', start));
  let depth = 0;
  let end = -1;
  let inString = false;
  for (let i = open; i < source.length; i += 1) {
    const ch = source[i];
    if (inString) {
      if (ch === '\\') i += 1;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '[') depth += 1;
    else if (ch === ']') {
      depth -= 1;
      if (depth === 0) {
        end = i;
        break;
      }
    }
  }
  if (end < 0) throw new Error('The SYSTEM_PERMISSIONS array is not closed');
  // Trailing commas are valid TypeScript, not JSON
  const json = source.slice(open, end + 1).replace(/,(\s*[\]}])/g, '$1');
  const list = JSON.parse(json);
  const seen = new Set();
  for (const p of list) {
    for (const field of ['code', 'module', 'name', 'action', 'description']) {
      if (typeof p[field] !== 'string' || !p[field]) throw new Error(`A permission has no ${field}: ${JSON.stringify(p)}`);
    }
    if (seen.has(p.code)) throw new Error(`Permission ${p.code} is listed twice`);
    seen.add(p.code);
  }
  return list.map(({ code, module, name, action, description }) => ({ code, module, name, action, description }));
}

/**
 * The codes no staff role may hold: `EXTERNAL_ONLY_PERMISSIONS` (external apps such as the Tally connector) and
 * `SERVICE_ONLY_PERMISSIONS` (another service's own token). Their entries are string literals or `PERMISSIONS.KEY`, which
 * is resolved through the file's `PERMISSIONS` object. Every code must be in the catalogue.
 */
export function parseNoRolePermissions(source, catalogue) {
  const named = new Map();
  const block = /export const PERMISSIONS\s*=\s*\{([\s\S]*?)\}\s*as const/.exec(source);
  if (block) for (const m of block[1].matchAll(/([A-Z0-9_]+)\s*:\s*'([^']+)'/g)) named.set(m[1], m[2]);
  const known = new Set(catalogue.map((p) => p.code));
  const read = (name) => {
    const m = new RegExp(`export const ${name}[^=]*=\\s*\\[([^\\]]*)\\]`).exec(source);
    if (!m) throw new Error(`${name} was not found in the catalogue file`);
    return m[1]
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((entry) => {
        const literal = /^'([^']+)'$/.exec(entry);
        const ref = /^PERMISSIONS\.([A-Z0-9_]+)$/.exec(entry);
        const code = literal ? literal[1] : ref ? named.get(ref[1]) : undefined;
        if (!code) throw new Error(`${name} has an entry that cannot be read: ${entry}`);
        if (!known.has(code)) throw new Error(`${name} lists ${code}, which is not in SYSTEM_PERMISSIONS`);
        return code;
      });
  };
  return { externalOnly: read('EXTERNAL_ONLY_PERMISSIONS'), serviceOnly: read('SERVICE_ONLY_PERMISSIONS') };
}

/** The source between the `open` bracket and its partner, with comments taken out. Brackets inside strings do not count. */
function bracketBody(source, open, name) {
  const pairs = { '{': '}', '[': ']' };
  const stack = [];
  let out = '';
  for (let i = open; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === '/' && source[i + 1] === '/') {
      while (i < source.length && source[i] !== '\n') i += 1;
      out += '\n';
      continue;
    }
    if (ch === '/' && source[i + 1] === '*') {
      const close = source.indexOf('*/', i + 2);
      if (close < 0) break;
      i = close + 1;
      out += ' ';
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      let j = i + 1;
      while (j < source.length && source[j] !== ch) j += source[j] === '\\' ? 2 : 1;
      out += source.slice(i, j + 1);
      i = j;
      continue;
    }
    out += ch;
    if (pairs[ch]) stack.push(pairs[ch]);
    else if (ch === '}' || ch === ']') {
      if (stack.pop() !== ch) throw new Error(`${name} has a bracket that does not match`);
      if (!stack.length) return out.slice(1, -1);
    }
  }
  throw new Error(`${name} is not closed`);
}

/**
 * `DEFAULT_ROLE_PERMISSIONS`: what each standard role holds when the backend seeds it, in the file's order. Each role's
 * list holds string literals or `PERMISSIONS.KEY`. Every code must be in the catalogue (or be the wildcard `*` / `*.*`),
 * none may be one no role may hold, and none may be listed twice.
 */
export function parseDefaultRolePermissions(source, catalogue, noRole = { externalOnly: [], serviceOnly: [] }) {
  const name = 'DEFAULT_ROLE_PERMISSIONS';
  const start = source.indexOf(`export const ${name}`);
  if (start < 0) throw new Error(`${name} was not found in the catalogue file`);
  const body = bracketBody(source, source.indexOf('{', source.indexOf('=', start)), name);
  const named = new Map();
  const block = /export const PERMISSIONS\s*=\s*\{([\s\S]*?)\}\s*as const/.exec(source);
  if (block) for (const m of block[1].matchAll(/([A-Z0-9_]+)\s*:\s*'([^']+)'/g)) named.set(m[1], m[2]);
  const known = new Set(catalogue.map((p) => p.code));
  const banned = new Set([...noRole.externalOnly, ...noRole.serviceOnly]);
  const roles = [];
  const entry = /\s*(?:([A-Za-z_][A-Za-z0-9_]*)|'([^']+)'|"([^"]+)")\s*:\s*\[([^\]]*)\]\s*(?:,|$)/y;
  let at = 0;
  while (at < body.length && body.slice(at).trim()) {
    entry.lastIndex = at;
    const m = entry.exec(body);
    if (!m) throw new Error(`${name} has an entry that cannot be read: ${body.slice(at).trim().slice(0, 60)}`);
    at = entry.lastIndex;
    const role = m[1] ?? m[2] ?? m[3];
    if (roles.some((r) => r.role === role)) throw new Error(`${name} lists the role ${role} twice`);
    const permissions = m[4]
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((item) => {
        const literal = /^'([^']+)'$/.exec(item) ?? /^"([^"]+)"$/.exec(item);
        const ref = /^PERMISSIONS\.([A-Z0-9_]+)$/.exec(item);
        const code = literal ? literal[1] : ref ? named.get(ref[1]) : undefined;
        if (!code) throw new Error(`${name}.${role} has an entry that cannot be read: ${item}`);
        if (code !== '*' && code !== '*.*' && !known.has(code)) throw new Error(`${name}.${role} lists ${code}, which is not in SYSTEM_PERMISSIONS`);
        if (banned.has(code)) throw new Error(`${name}.${role} lists ${code}, which no role may hold`);
        return code;
      });
    const twice = permissions.find((c, i) => permissions.indexOf(c) !== i);
    if (twice) throw new Error(`${name}.${role} lists ${twice} twice`);
    roles.push({ role, permissions });
  }
  if (!roles.length) throw new Error(`${name} lists no roles`);
  return roles;
}

/**
 * The demo's copy of the standard roles, a separate file from the catalogue. Demo seed data only: real mode reads roles from
 * the API. Kept in the backend's order, so a regenerated file changes only where the backend's list did.
 */
export function renderDemoRolePermissionsModule(roles, sourceLabel) {
  const lines = roles.flatMap(({ role, permissions }) => [`  ${role}: [`, ...permissions.map((c) => `    ${JSON.stringify(c)},`), '  ],']);
  return [
    `// Generated by scripts/sync-permissions.mjs from ${sourceLabel}`,
    '// (DEFAULT_ROLE_PERMISSIONS). Do not edit by hand: run `npm run sync-permissions`.',
    '//',
    '// DEMO SEED DATA ONLY. The in-browser demo has no roles table, so this stands in for it: what each standard role holds when',
    "// the backend seeds it. The demo's checks ask for permissions through it, the way the real app does. Real mode never reads",
    '// this file: there a person\'s roles and permissions come from the API, and a supervisor can change what any role holds.',
    "import type { Permission } from '../auth/permissions.generated';",
    '',
    "/** A code a role may hold: a permission, or the supervisor's wildcard (every permission). */",
    "export type DemoRolePermission = Permission | '*' | '*.*';",
    '',
    'export const DEMO_ROLE_PERMISSIONS = {',
    ...lines,
    '} as const satisfies Readonly<Record<string, readonly DemoRolePermission[]>>;',
    '',
    'export type DemoRoleCode = keyof typeof DEMO_ROLE_PERMISSIONS;',
    '',
  ].join('\n');
}

/** The TypeScript file the client imports. Stable order (by code), so a regenerated file changes only where the catalogue did. */
export function renderPermissionsModule(list, sourceLabel, noRole = { externalOnly: [], serviceOnly: [] }) {
  const sorted = [...list].sort((a, b) => a.code.localeCompare(b.code));
  const lines = sorted.map(
    (p) => `  { code: ${JSON.stringify(p.code)}, module: ${JSON.stringify(p.module)}, name: ${JSON.stringify(p.name)}, action: ${JSON.stringify(p.action)}, description: ${JSON.stringify(p.description)} },`,
  );
  const modules = [...new Set(list.map((p) => p.module))];
  const codes = (arr) => `[${arr.map((c) => JSON.stringify(c)).join(', ')}]`;
  return [
    `// Generated by scripts/sync-permissions.mjs from ${sourceLabel}. Do not edit by hand: run \`npm run sync-permissions\`.`,
    '// Every permission the backend declares, all of them, whether or not a screen uses it yet. A code not in this list does',
    '// not compile in can(), the desks or the keys. Roles are not here on purpose: they are labels the API lists, and no code',
    '// in this app may depend on a role name (rule.md, section 1).',
    '',
    'export const PERMISSION_LIST = [',
    ...lines,
    '] as const;',
    '',
    "export type Permission = (typeof PERMISSION_LIST)[number]['code'];",
    "export type PermissionDef = (typeof PERMISSION_LIST)[number];",
    "export type PermissionAction = PermissionDef['action'];",
    '',
    `export const PERMISSION_COUNT = ${sorted.length};`,
    '',
    '/** The catalogue by code: `PERMISSIONS_BY_CODE["admin:users:manage"].name`. */',
    'export const PERMISSIONS_BY_CODE: Readonly<Record<Permission, PermissionDef>> = Object.freeze(',
    '  Object.fromEntries(PERMISSION_LIST.map((p) => [p.code, p])) as Record<Permission, PermissionDef>,',
    ');',
    '',
    "/** The modules, in the backend's order: the role matrix's groups. */",
    `export const PERMISSION_MODULES = ${JSON.stringify(modules)} as const;`,
    '',
    '/** Held only by external apps (the Tally connector): no staff role may hold them. */',
    `export const EXTERNAL_ONLY_PERMISSIONS: readonly Permission[] = ${codes(noRole.externalOnly)};`,
    '',
    "/** Carried only by another service's own token: no staff role may hold them. */",
    `export const SERVICE_ONLY_PERMISSIONS: readonly Permission[] = ${codes(noRole.serviceOnly)};`,
    '',
    '/** Every code no role may hold: a role editor lists them but cannot grant them. */',
    'export const NO_ROLE_PERMISSIONS: readonly Permission[] = [...EXTERNAL_ONLY_PERMISSIONS, ...SERVICE_ONLY_PERMISSIONS];',
    '',
    '/** Whether a string from the API is a code this app knows. */',
    'export const isPermission = (code: string): code is Permission => Object.prototype.hasOwnProperty.call(PERMISSIONS_BY_CODE, code);',
    '',
  ].join('\n');
}
