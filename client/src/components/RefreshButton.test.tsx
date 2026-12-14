// The top bar's Refresh: named for a screen reader, with the time of what is on screen, and no second press while it reads.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { RefreshButton } from './RefreshButton';

const html = (o: { readAt?: number; busy?: boolean }) => renderToStaticMarkup(<RefreshButton screen={{ offered: true, readAt: 0, busy: false, said: '', refresh: async () => undefined, ...o }} />);

describe('RefreshButton', () => {
  it('names itself and says when the screen was read, once it has been', () => {
    const shown = html({ readAt: Date.parse('2026-12-15T09:05:00Z') });
    expect(shown).toContain('aria-label="Refresh this screen"');
    expect(shown).toContain('aria-keyshortcuts="Alt+R"');
    expect(shown).toMatch(/Updated <time [^>]*>2:35 pm<\/time>/);
    expect(html({})).not.toContain('Updated');
  });

  it('is marked busy, not disabled, while it reads', () => {
    const shown = html({ busy: true });
    expect(shown).toMatch(/aria-disabled="true" aria-busy="true"/);
    expect(shown).not.toContain(' disabled=');
  });
});
