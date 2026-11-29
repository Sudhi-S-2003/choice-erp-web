// Notice's tones: `info` and `success` announce a change (role="status", an icon); `neutral` is the plain grey box that
// explains (why a screen is closed to a role), read as the page's text (27 Nov 2026, in place of six copies).
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Notice } from './messages';

describe('Notice', () => {
  it('neutral is the plain grey paragraph: no icon, no role', () => {
    expect(renderToStaticMarkup(<Notice tone="neutral">Your role cannot open the outbox.</Notice>)).toBe(
      '<p class="rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-700 ring-1 ring-inset ring-slate-200">Your role cannot open the outbox.</p>',
    );
  });

  it('info and success still announce, with their icon', () => {
    for (const tone of ['info', 'success'] as const) {
      const html = renderToStaticMarkup(<Notice tone={tone}>Saved.</Notice>);
      expect(html.startsWith('<div role="status"')).toBe(true);
      expect(html).toContain('<svg');
    }
  });
});
