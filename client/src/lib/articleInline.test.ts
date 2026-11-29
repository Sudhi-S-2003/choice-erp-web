// The guides' inline marks: bold, code and links, with only in-app paths and https addresses as links.
import { describe, expect, it } from 'vitest';
import { badLinkTargets, inlineText, isAppPath, isHttpsUrl, parseInline } from './articleInline';

describe('parseInline', () => {
  it('reads bold, code and both kinds of link', () => {
    expect(parseInline('Run **this** with `--code -` then [open apps](/admin/settings/external-apps) or [docs](https://example.org/a)')).toEqual([
      { kind: 'text', text: 'Run ' },
      { kind: 'bold', children: [{ kind: 'text', text: 'this' }] },
      { kind: 'text', text: ' with ' },
      { kind: 'code', text: '--code -' },
      { kind: 'text', text: ' then ' },
      { kind: 'link', text: 'open apps', href: '/admin/settings/external-apps', external: false },
      { kind: 'text', text: ' or ' },
      { kind: 'link', text: 'docs', href: 'https://example.org/a', external: true },
    ]);
  });

  it('shows any other target as its words only', () => {
    for (const bad of ['javascript:alert', 'http://plain.example', '//evil.example', 'mailto:a@b.c', '/a\\b', 'https://user:pw@host.example'])
      expect(parseInline(`[click](${bad})`)).toEqual([{ kind: 'text', text: 'click' }]);
  });

  it('keeps a mark left open as typed, and code inside bold', () => {
    expect(parseInline('a ** b ` c')).toEqual([{ kind: 'text', text: 'a ** b ` c' }]);
    expect(parseInline('**see `x`**')).toEqual([{ kind: 'bold', children: [{ kind: 'text', text: 'see ' }, { kind: 'code', text: 'x' }] }]);
  });

  it('never makes HTML: tags stay text', () => {
    expect(parseInline('<script>alert(1)</script>')).toEqual([{ kind: 'text', text: '<script>alert(1)</script>' }]);
  });
});

describe('targets and words', () => {
  it('tells app paths and https addresses', () => {
    expect(isAppPath('/blogs/a#b')).toBe(true);
    expect(isAppPath('//x')).toBe(false);
    expect(isHttpsUrl('https://example.org')).toBe(true);
    expect(isHttpsUrl('http://example.org')).toBe(false);
  });
  it('gives plain words and the bad targets', () => {
    expect(inlineText('Rotate **the** `key`')).toBe('Rotate the key');
    expect(badLinkTargets('[a](/ok) [b](ftp://x)')).toEqual(['ftp://x']);
  });
});
