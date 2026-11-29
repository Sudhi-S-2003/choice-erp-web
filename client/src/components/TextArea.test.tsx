// The app's one multi-line text box (27 Nov 2026): it grows with its text between its row limits instead of scrolling inside
// a fixed box, and counts toward its limit when it has one.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { countText, grownHeight, TextArea } from './TextArea';

describe('TextArea', () => {
  it('grows with the text between its row limits (24 px a line, 16 px padding, the border)', () => {
    // Empty: the minimum rows
    expect(grownHeight(0, 2, 3, 16)).toBe(3 * 24 + 16 + 2);
    // Ten lines of text: exactly that tall
    expect(grownHeight(10 * 24 + 16, 2, 3, 16)).toBe(10 * 24 + 16 + 2);
    // Past the maximum: it stops growing (then the box scrolls)
    expect(grownHeight(40 * 24 + 16, 2, 3, 16)).toBe(16 * 24 + 16 + 2);
  });

  it('counts toward its limit in Indian digits, and says nothing without one', () => {
    expect(countText(1200, 3000)).toBe('1,200 of 3,000');
    expect(countText(5, undefined)).toBeNull();
  });

  it('draws the app input look, never resizable by hand, with the count under it', () => {
    const html = renderToStaticMarkup(<TextArea id="n" value="Hello" maxLength={300} onChange={() => undefined} minRows={2} />);
    expect(html).toContain('class="input resize-none');
    expect(html).toContain('rows="2"');
    expect(html).toContain('maxLength="300"');
    expect(html).toContain('5 of 300');
  });

  it('shows no count when told not to, and is monospaced or large when asked', () => {
    const html = renderToStaticMarkup(<TextArea value="x" maxLength={50} counter={false} mono large onChange={() => undefined} />);
    expect(html).not.toContain(' of 50');
    expect(html).toContain('font-mono');
    expect(html).toContain('text-base');
  });
});
