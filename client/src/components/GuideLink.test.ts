// Every guide address written in the app's code is one the support service's seed creates (contract section 11 F), so a screen
// never links to a guide that a fresh install does not have.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { RESERVED_SLUGS } from '../domain/guides';
import { guideFromOf, pageNameOf, SEEDED_GUIDE_SLUGS } from './GuideLink';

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

describe('guide links', () => {
  it('names only seeded guides', () => {
    const used = new Set<string>();
    for (const file of sources(SRC)) {
      const text = readFileSync(file, 'utf8');
      for (const m of text.matchAll(/<GuideLink[^>]*\bslug="([^"]+)"/g)) used.add(m[1]);
      // A path to one guide typed in the code: /blogs/<slug> (not the app's own /blogs/manage, /blogs/public ... routes)
      for (const m of text.matchAll(/['"`]\/blogs\/([a-z0-9]+(?:-[a-z0-9]+)*)['"`?#]/g)) if (!RESERVED_SLUGS.includes(m[1])) used.add(m[1]);
    }
    expect(used.size).toBeGreaterThan(0);
    expect([...used].filter((s) => !(SEEDED_GUIDE_SLUGS as readonly string[]).includes(s))).toEqual([]);
  });
});

describe('the way back from a guide (29 Nov 2026)', () => {
  it("names the page from the tab's title, or says the previous screen", () => {
    expect(pageNameOf('Rules & settings · Choice ERP')).toBe('Rules & settings');
    expect(pageNameOf('Choice ERP')).toBe('the previous screen');
    expect(pageNameOf('')).toBe('the previous screen');
  });
  it('takes only an in-app address as where it came from', () => {
    expect(guideFromOf({ from: { to: '/admin/settings/external-apps?app=1', label: 'Rules & settings' } })).toEqual({ to: '/admin/settings/external-apps?app=1', label: 'Rules & settings' });
    expect(guideFromOf({ from: { to: 'https://evil.example', label: 'x' } })).toBeNull();
    expect(guideFromOf(null)).toBeNull();
  });
});
