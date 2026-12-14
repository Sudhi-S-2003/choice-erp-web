// The site's Content-Security-Policy (sws.toml) against how the app shows a PDF: in a blob: frame, never in an <object> or
// <embed> (object-src 'none'). Found on staging, 15 Dec 2026: "This content is blocked" in place of every PDF.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const src = resolve(dirname(fileURLToPath(import.meta.url)), '..');
// The image's build stage holds client/ only, so the policy itself is checked where the whole repository is
const settings = resolve(src, '../../sws.toml');

describe('PDFs under the site policy', () => {
  it.skipIf(!existsSync(settings))('frames may show a blob:, plug-ins stay off', () => {
    const policy = /^Content-Security-Policy = "(.+)"$/m.exec(readFileSync(settings, 'utf8'))?.[1] ?? '';
    const of = (name: string) => policy.split(';').map((d) => d.trim().split(/\s+/)).find((d) => d[0] === name)?.slice(1);
    expect(of('frame-src')).toContain('blob:');
    expect(of('object-src')).toEqual(["'none'"]);
    expect(of('script-src')).toEqual(["'self'"]);
  });

  it('no screen uses <object> or <embed>', () => {
    const files = (readdirSync(src, { recursive: true }) as string[]).filter((f) => f.endsWith('.tsx') && !f.endsWith('.test.tsx'));
    expect(files.length).toBeGreaterThan(50);
    expect(files.filter((f) => /<(object|embed)\s+[a-z]+=/.test(readFileSync(join(src, f), 'utf8')))).toEqual([]);
  });
});
