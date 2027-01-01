// Reads the backend services' controllers and writes, for every route, the permissions its guard asks for. The web app's
// access map (src/auth/access.ts) takes each screen's, button's and key's permission from the route it calls, so the
// frontend checks exactly what the backend enforces. Split from sync-routes.mjs so the parsing can be tested on fixtures.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const HTTP = ['Get', 'Post', 'Put', 'Patch', 'Delete', 'All'];

/** Every .ts file under `dir`, skipping tests, node_modules and build output. */
export function sourceFiles(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist' || name.startsWith('.')) continue;
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) out.push(...sourceFiles(p));
    else if (name.endsWith('.ts') && !name.endsWith('.spec.ts') && !name.endsWith('.d.ts')) out.push(p);
  }
  return out;
}

/** Splits `a, 'b,c', [d, e]` at top-level commas. */
function splitArgs(text) {
  const parts = [];
  let depth = 0;
  let quote = null;
  let cur = '';
  for (const ch of text) {
    if (quote) {
      cur += ch;
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') quote = ch;
    else if ('([{'.includes(ch)) depth++;
    else if (')]}'.includes(ch)) depth--;
    if (ch === ',' && depth === 0) {
      if (cur.trim()) parts.push(cur.trim());
      cur = '';
    } else cur += ch;
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

/** The text inside the parentheses that open at `open` (the index of the `(`). */
function inside(text, open) {
  let depth = 0;
  let quote = null;
  for (let i = open; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (ch === quote && text[i - 1] !== '\\') quote = null;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') quote = ch;
    else if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth === 0) return text.slice(open + 1, i);
    }
  }
  throw new Error('Unclosed parenthesis');
}

const stringOf = (s) => {
  const m = /^(['"`])(.*)\1$/s.exec(s.trim());
  return m ? m[2] : null;
};

/**
 * The service's named codes: `export const NAME = { KEY: 'code' }`, `export const NAME = 'code'` and
 * `export const NAME = [A.B, 'c']`, from every source file, so `PERMISSIONS.ORDER_CREATE` and `HANDOVER_FORCE` resolve.
 */
export function collectConstants(texts) {
  const objects = new Map();
  const scalars = new Map();
  const arrays = new Map();
  for (const text of texts) {
    for (const m of text.matchAll(/(?:export\s+)?const\s+([A-Z][A-Z0-9_]*)\s*(?::[^=]+)?=\s*\{([\s\S]*?)\}\s*(?:as const)?\s*;/g)) {
      const map = new Map();
      for (const e of m[2].matchAll(/([A-Z][A-Z0-9_]*)\s*:\s*(['"])([^'"]+)\2/g)) map.set(e[1], e[3]);
      if (map.size) objects.set(m[1], map);
    }
    for (const m of text.matchAll(/(?:export\s+)?const\s+([A-Z][A-Z0-9_]*)\s*(?::[^=]+)?=\s*(['"])([a-z_*][^'"]*)\2\s*;/g)) scalars.set(m[1], m[3]);
    for (const m of text.matchAll(/(?:export\s+)?const\s+([A-Z][A-Z0-9_]*)\s*(?::[^=]+)?=\s*\[([^\]]*)\]/g)) arrays.set(m[1], m[2]);
  }
  return { objects, scalars, arrays };
}

function resolve(arg, consts, where) {
  const s = stringOf(arg);
  if (s !== null) return [s];
  const spread = /^\.\.\.\s*([A-Z][A-Z0-9_]*)$/.exec(arg);
  if (spread && consts.arrays.has(spread[1])) return splitArgs(consts.arrays.get(spread[1])).flatMap((a) => resolve(a, consts, where));
  const dotted = /^([A-Z][A-Z0-9_]*)\.([A-Z][A-Z0-9_]*)$/.exec(arg);
  if (dotted && consts.objects.get(dotted[1])?.has(dotted[2])) return [consts.objects.get(dotted[1]).get(dotted[2])];
  if (/^[A-Z][A-Z0-9_]*$/.test(arg) && consts.scalars.has(arg)) return [consts.scalars.get(arg)];
  if (/^[A-Z][A-Z0-9_]*$/.test(arg) && consts.arrays.has(arg)) return splitArgs(consts.arrays.get(arg)).flatMap((a) => resolve(a, consts, where));
  throw new Error(`${where}: cannot resolve the permission "${arg}"`);
}

const joinPath = (...parts) => `/${parts.map((p) => p.replace(/^\/+|\/+$/g, '')).filter(Boolean).join('/')}`;

function pathsOf(args) {
  if (!args.trim()) return [''];
  const s = stringOf(args);
  if (s !== null) return [s];
  const arr = /^\[([\s\S]*)\]$/.exec(args.trim());
  if (arr) return splitArgs(arr[1]).map((a) => stringOf(a) ?? '');
  const obj = /path\s*:\s*(['"])([^'"]*)\1/.exec(args);
  return [obj ? obj[2] : ''];
}

/**
 * The routes of one source file: `{ key: 'GET /staff/users', anyOf: [...], public: bool }`. A route with neither
 * @RequirePermissions nor @Public is open to anyone signed in (anyOf: []). A method's decorators replace its class's.
 */
export function parseControllers(text, consts, file = 'file') {
  const routes = [];
  const lines = text.split(/\r?\n/);
  let pending = [];
  let cls = null;
  let open = 0;
  // The route whose signature is being read: a parameter taking @Godowns() (or @CrewGodowns()) means it works in a godown
  let last = [];
  const readGodown = (line) => {
    if (!/^(\/\/|\/?\*)/.test(line) && /@(Crew)?Godowns\(/.test(line)) for (const route of last) route.godown = true;
  };
  const flush = () => {
    const block = pending.join('\n');
    pending = [];
    return block;
  };
  const decorators = (block) => {
    const found = { http: [], perms: null, isPublic: false, controller: null };
    for (const m of block.matchAll(/@([A-Za-z]+)\s*\(/g)) {
      const args = inside(block, m.index + m[0].length - 1);
      if (HTTP.includes(m[1])) found.http.push({ method: m[1] === 'All' ? 'ALL' : m[1].toUpperCase(), paths: pathsOf(args) });
      else if (m[1] === 'RequirePermissions') found.perms = splitArgs(args).flatMap((a) => resolve(a, consts, file));
      else if (m[1] === 'Public') found.isPublic = true;
      else if (m[1] === 'Controller') found.controller = pathsOf(args)[0];
    }
    return found;
  };
  for (const raw of lines) {
    const line = raw.trim();
    if (open > 0 || line.startsWith('@')) {
      readGodown(line);
      pending.push(raw);
      for (const ch of raw) open += ch === '(' ? 1 : ch === ')' ? -1 : 0;
      continue;
    }
    if (!line || line.startsWith('//') || line.startsWith('*') || line.startsWith('/*')) continue;
    const block = flush();
    if (/^export\s+(?:default\s+)?class\s/.test(line) || /^class\s/.test(line)) {
      const d = decorators(block);
      cls = d.controller === null ? null : { prefix: d.controller, perms: d.perms, isPublic: d.isPublic };
      continue;
    }
    if (!cls || !block) continue;
    const d = decorators(block);
    if (!d.http.length) continue;
    const isPublic = d.isPublic || (cls.isPublic && !d.perms);
    const anyOf = isPublic ? [] : (d.perms ?? cls.perms ?? []);
    last = d.http.flatMap((h) => h.paths.map((p) => ({ key: `${h.method} ${joinPath(cls.prefix, p)}`, anyOf: [...new Set(anyOf)], public: isPublic })));
    routes.push(...last);
    readGodown(line);
  }
  return routes;
}

/** Every route of one service folder. */
export function parseService(serviceDir) {
  const files = sourceFiles(path.join(serviceDir, 'src'));
  const texts = files.map((f) => readFileSync(f, 'utf8'));
  const consts = collectConstants(texts);
  // Two controllers may each keep a list of their own under one name (READERS): the file's own constant wins there
  const own = (text) => {
    const local = collectConstants([text]);
    return { objects: new Map([...consts.objects, ...local.objects]), scalars: new Map([...consts.scalars, ...local.scalars]), arrays: new Map([...consts.arrays, ...local.arrays]) };
  };
  return files.flatMap((f, i) => (texts[i].includes('@Controller(') ? parseControllers(texts[i], own(texts[i]), path.relative(serviceDir, f)) : []));
}

/** The generated module: one entry per route, sorted, with the service that owns it. */
export function renderRoutesModule(byService, known) {
  const entries = [];
  const seen = new Map();
  for (const [service, routes] of byService) {
    for (const r of routes) {
      // Each service's own info, health and metrics routes: not part of the API the app calls, and every service has them
      if (r.key === 'GET /' || r.key.startsWith('GET /health') || r.key.startsWith('GET /readyz') || r.key.startsWith('GET /metrics')) continue;
      const before = seen.get(r.key);
      if (before && before !== service) throw new Error(`${r.key} is served by both ${before} and ${service}`);
      seen.set(r.key, service);
      for (const code of r.anyOf) if (code !== '*' && !known.has(code)) throw new Error(`${service} ${r.key} asks for ${code}, which is not in the catalogue`);
      entries.push({ ...r, service });
    }
  }
  entries.sort((a, b) => a.key.localeCompare(b.key));
  const lines = entries.map(
    (e) => `  ${JSON.stringify(e.key)}: { service: ${JSON.stringify(e.service)}, ${e.public ? 'public: true, ' : ''}${e.godown ? 'godown: true, ' : ''}anyOf: [${e.anyOf.map((c) => JSON.stringify(c)).join(', ')}] },`,
  );
  return [
    '// Generated by scripts/sync-routes.mjs from the backend services\' controllers. Do not edit by hand: run `npm run sync-routes`.',
    '// Every route, with the permissions its guard asks for (any one is enough; `*` holds them all). `anyOf: []` means anyone',
    '// signed in; `public: true` means no sign-in. The access map (src/auth/access.ts) reads screens\' and keys\' rules from here.',
    '// `godown: true` works in a godown: it takes X-Godown-Id, which every other route refuses (src/auth/godown.ts).',
    "import type { Permission } from './permissions.generated';",
    '',
    'export interface RouteRule {',
    '  service: string;',
    '  public?: true;',
    '  godown?: true;',
    '  anyOf: readonly Permission[];',
    '}',
    '',
    'export const ROUTES = {',
    ...lines,
    '} as const satisfies Record<string, RouteRule>;',
    '',
    'export type RouteKey = keyof typeof ROUTES;',
    '',
    `export const ROUTE_COUNT = ${entries.length};`,
    '',
  ].join('\n');
}
