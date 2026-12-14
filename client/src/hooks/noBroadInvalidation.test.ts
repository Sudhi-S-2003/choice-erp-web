// 0.2.0 step 5-20a (CACHING.md C3): no write marks every live query stale. A write names the scopes of what it changed
// (hooks/liveCache.ts invalidateLive, liveRefresh); a narrowed predicate (`queryKey[0] === LIVE && <the names>`) is fine. This
// test reads every source file and fails on a broad live invalidation: a predicate that stops at LIVE, a call with no filter at
// all, or a key of LIVE alone (or LIVE and the book). One that must stay broad goes in ALLOWED with its reason.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function sources(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const file = path.join(dir, name);
    if (statSync(file).isDirectory()) {
      if (name !== 'test') sources(file, out);
    } else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(file);
  }
  return out;
}

/** Every line of the app's code, without comments (a comment may describe the old broad call). */
const lines = sources(SRC).flatMap((file) =>
  readFileSync(file, 'utf8')
    .replace(/\r\n/g, '\n')
    .replace(/\/\*[\s\S]*?\*\//g, (block) => block.replace(/[^\n]/g, ''))
    .split('\n')
    .map((text, i) => ({ file: path.relative(SRC, file).replace(/\\/g, '/'), line: i + 1, text: text.replace(/(^|[^:'"`])\/\/.*$/, '$1') })),
);

/**
 * The broad calls that must stay, by file, each with its reason. None today: every write of 5-20a names its scopes, the outbox's
 * listener too (store/outbox.ts OUTBOX_WRITE_SCOPES). Add an entry only with a reason a reviewer can check.
 */
const ALLOWED: Readonly<Record<string, string>> = {};

const BROAD = [
  // A predicate that stops at LIVE, or widens it (`=== LIVE || ...`): every live query
  /queryKey\[0\]\s*===\s*LIVE(?!\s*&&)/,
  /LIVE\s*===\s*\w+\.queryKey\[0\](?!\s*&&)/,
  // No filter at all: every query of the app
  /\b(invalidateQueries|refetchQueries|resetQueries)\(\s*\)/,
  // A key of LIVE alone, or LIVE and the book: every live query of the book
  /queryKey:\s*\[\s*LIVE\s*(,\s*[\w.?]+\s*)?\]/,
];

const offenders = () =>
  lines.filter((l) => BROAD.some((p) => p.test(l.text)) && !(l.file in ALLOWED)).map((l) => `${l.file}:${l.line}  ${l.text.trim()}`);

describe('no broad live invalidation (C3)', () => {
  it('every write refreshes its own scopes, never every live query', () => {
    expect(offenders()).toEqual([]);
  });

  it('the patterns catch the old broad calls', () => {
    const caught = (text: string) => BROAD.some((p) => p.test(text));
    expect(caught('qc.invalidateQueries({ predicate: (q) => q.queryKey[0] === LIVE })')).toBe(true);
    expect(caught('qc.invalidateQueries({ predicate: (q) => q.queryKey[0] === LIVE || q.queryKey[0] === OPEN_BOOK_PROFILE })')).toBe(true);
    expect(caught('qc.invalidateQueries()')).toBe(true);
    expect(caught('qc.invalidateQueries({ queryKey: [LIVE, company] })')).toBe(true);
    // Narrowed: fine
    expect(caught("qc.invalidateQueries({ predicate: (q) => q.queryKey[0] === LIVE && q.queryKey[2] === 'trips' })")).toBe(false);
    expect(caught("qc.invalidateQueries({ queryKey: [LIVE, company, 'statutory-docs', orderId] })")).toBe(false);
  });

  it('each allowed broad call is still there and says why', () => {
    for (const [file, reason] of Object.entries(ALLOWED)) {
      expect(reason.length, file).toBeGreaterThan(20);
      expect(lines.some((l) => l.file === file && BROAD.some((p) => p.test(l.text))), file).toBe(true);
    }
  });
});
