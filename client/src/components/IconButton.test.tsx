// The small icon-only button of the blog and e-mail block editors (one copy each until 27 Nov 2026): named by its label,
// a square 44 px target on touch, rose when it removes.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { IconButton } from './IconButton';

describe('IconButton', () => {
  it('is a ghost button named by its label, 44 px square on touch', () => {
    const html = renderToStaticMarkup(
      <IconButton label="Move row 2 up" onClick={() => undefined}>
        <svg aria-hidden="true" />
      </IconButton>,
    );
    expect(html).toContain('aria-label="Move row 2 up"');
    expect(html).toContain('data-variant="ghost"');
    expect(html).toContain('px-2 [@media(pointer:coarse)]:min-w-[44px]');
    expect(html).not.toContain('text-rose-700');
  });

  it('is rose when it removes, and a disabled one keeps a native hint', () => {
    const html = renderToStaticMarkup(
      <IconButton label="Remove row 2" danger disabled onClick={() => undefined}>
        <svg aria-hidden="true" />
      </IconButton>,
    );
    expect(html).toContain('text-rose-700 hover:bg-rose-50');
    expect(html).toContain('disabled=""');
    expect(html).toContain('title="Remove row 2"');
  });
});
