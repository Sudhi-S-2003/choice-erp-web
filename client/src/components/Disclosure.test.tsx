// The open-and-close section: a button that says whether it is open and what it opens, a panel hidden from the keyboard
// and screen readers while closed, motion that stops for a person who asks for less, and the screen's own hold on it.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Disclosure } from './Disclosure';

const draw = (props: Partial<Parameters<typeof Disclosure>[0]> = {}) =>
  renderToStaticMarkup(
    <Disclosure summary="Order lines" {...props}>
      <a href="#line-1">Line 1</a>
    </Disclosure>,
  );

describe('Disclosure', () => {
  it('starts closed: the button says so, and the panel is inert and hidden', () => {
    const html = draw();
    expect(html).toMatch(/<button type="button" id="([^"]+)-summary" aria-expanded="false" aria-controls="\1-panel"/);
    expect(html).toContain('inert=""');
    expect(html).toContain('invisible grid-rows-[0fr]');
    expect(html).toContain('Line 1'); // the content is kept, only hidden
    // …and held by the box that clips it, hidden text for screen readers too: it stretched the page under a closed section
    expect(html).toContain('<div class="relative min-h-0 overflow-hidden">');
  });

  it('opens at first with defaultOpen', () => {
    const html = draw({ defaultOpen: true });
    expect(html).toContain('aria-expanded="true"');
    expect(html).not.toContain('inert');
    expect(html).toContain('visible grid-rows-[1fr]');
    expect(html).toContain('rotate-90');
  });

  it('follows the screen when it holds open', () => {
    expect(draw({ open: true, defaultOpen: false })).toContain('aria-expanded="true"');
    expect(draw({ open: false, defaultOpen: true })).toContain('aria-expanded="false"');
  });

  it('moves gently, and not at all for reduced motion', () => {
    const closed = draw();
    expect(closed).toContain('duration-base ease-standard');
    expect(closed.match(/motion-reduce:transition-none/g)).toHaveLength(2);
    // Closing hides the content once the height has gone; opening shows it at once, so Tab reaches it straight away
    expect(closed).toContain('invisible grid-rows-[0fr] transition-[grid-template-rows,visibility]');
    expect(draw({ defaultOpen: true })).toContain('visible grid-rows-[1fr] transition-[grid-template-rows]"');
  });

  it('takes the section, summary and panel classes', () => {
    const html = draw({ className: 'mt-3', summaryClassName: 'text-sm font-semibold', panelClassName: 'pt-2' });
    expect(html).toMatch(/^<div class="mt-3">/);
    expect(html).toContain('text-sm font-semibold');
    expect(html).toContain('<div class="pt-2">');
  });
});
