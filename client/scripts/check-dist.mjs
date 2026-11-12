// A1: fails the build if `dist` holds any real client data. Run by `npm run build` after `vite build`.
// It looks for the dataset marker and, when this PC has the local dataset (src/data/real/*.json), for the
// real GSTINs, PAN, bank account numbers and party names in every built file. Vercel builds never have the
// dataset, and vite.config.ts never bundles it; this check makes sure of both.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const dist = join(root, 'dist');
const realDir = join(root, 'src', 'data', 'real');
// Spelled in two parts so this script (and the app's own check) never contain the marker itself.
const MARKER = ['CHOICE-REAL-DATA', 'LOCAL-ONLY'].join('/');

function files(dir) {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : [p];
  });
}

if (!existsSync(dist)) {
  console.error('check-dist: no dist folder — run vite build first.');
  process.exit(1);
}

const needles = new Map([[MARKER, 'the real-data marker']]);
// Party names that were already in the committed demo seed before A1 (from the original spec). They are
// reported, not refused: renaming the demo customers is the client's call (see README, A1 open items).
const seedText = readFileSync(join(root, 'src', 'data', 'seed.ts'), 'utf8');
const known = new Set();
if (existsSync(realDir)) {
  for (const f of readdirSync(realDir).filter((n) => n.endsWith('.json'))) {
    const ds = JSON.parse(readFileSync(join(realDir, f), 'utf8'));
    const c = ds.company ?? {};
    for (const [k, label] of [['gstin', 'company GSTIN'], ['pan', 'company PAN'], ['bankAccount', 'company bank account']]) if (c[k] && String(c[k]).length >= 8) needles.set(String(c[k]), `${f}: ${label}`);
    // A4: bank ledger names can hold account numbers.
    for (const b of ds.banks ?? []) if (b.tallyName && b.tallyName.length >= 6) needles.set(b.tallyName, `${f}: a bank ledger`);
    for (const p of [...(ds.customers ?? []), ...(ds.suppliers ?? [])]) {
      if (p.gstin) needles.set(p.gstin, `${f}: a party GSTIN`);
      if (!p.tallyName || p.tallyName.length < 12 || /^cash sales/i.test(p.tallyName)) continue;
      if (seedText.includes(p.tallyName)) known.add(p.tallyName);
      else needles.set(p.tallyName, `${f}: a party name`);
    }
  }
}

const hits = [];
for (const file of files(dist).filter((p) => /\.(js|mjs|css|html|json|webmanifest|map|txt|svg)$/.test(p))) {
  const text = readFileSync(file, 'utf8');
  for (const [needle, label] of needles) {
    if (text.includes(needle)) {
      hits.push(`${file.slice(root.length)}: ${label}`);
      break;
    }
  }
}

if (hits.length) {
  console.error(`check-dist: REAL DATA FOUND in the production build — do not deploy:\n  ${hits.join('\n  ')}`);
  process.exit(1);
}
if (known.size) console.warn(`check-dist: note — ${known.size} name(s) in the committed demo seed match real Tally ledgers (pre-A1, from the spec): ${[...known].join(', ')}.`);
console.log(`check-dist: no real data in dist (${needles.size} markers checked${existsSync(realDir) ? ', local dataset present' : ''}).`);
