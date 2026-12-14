// One choice in a row of filter chips (five screens wrote it out until 27 Nov 2026): a real button, pressed or not.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ToggleChip } from './ToggleChip';

describe('ToggleChip', () => {
  it('says whether it is pressed, and fills with the brand colour when it is', () => {
    const on = renderToStaticMarkup(
      <ToggleChip on onClick={() => undefined}>
        All
      </ToggleChip>,
    );
    expect(on).toMatch(/^<button type="button" aria-pressed="true"[^>]*class="[^"]*bg-brand-600 text-white ring-brand-600"[^>]*>All<\/button>$/);
    const off = renderToStaticMarkup(
      <ToggleChip on={false} onClick={() => undefined} title="Price changes from a rule">
        Rules
      </ToggleChip>,
    );
    expect(off).toContain('aria-pressed="false"');
    expect(off).toContain('title="Price changes from a rule"');
    expect(off).toContain('bg-white text-slate-700 ring-slate-200 hover:ring-slate-300');
    expect(off).toContain('[@media(pointer:coarse)]:min-h-[44px]');
    expect(off).toContain('[@media(pointer:coarse)]:min-w-[44px]');
  });
});
