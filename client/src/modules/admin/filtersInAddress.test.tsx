// 27 Nov 2026, the filter work: lists read their filters from the address (useListFilters) and show them in the shared bar. A
// link or a refresh with filters in the address opens the list as it was: the chosen chip on, the dropdown's pill, and "Clear
// filters". A list that opens on a status other than All (the yards "In use") does not count being on it as a filter.
// Rendered on the server (no DOM); the lists' reads stay loading, which is enough for the bar.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { DifferencesPanel } from './tally/DifferencesPanel';
import { YardMaster } from './Yards';

const realError = console.error;
const quiet = vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
  if (!String(args[0]).includes('useLayoutEffect does nothing on the server')) realError(...args);
});
afterAll(() => quiet.mockRestore());

const render = (el: ReactNode, url: string) =>
  renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false } } })}>
      <MemoryRouter initialEntries={[url]}>{el}</MemoryRouter>
    </QueryClientProvider>,
  );

/** The chip named `label` and whether it is on. */
const chipOn = (html: string, label: string) => new RegExp(`aria-pressed="true"[^>]*>${label}<`).test(html);

describe('Tally differences: filters from the address', () => {
  it('opens on Open with nothing to clear', () => {
    const html = render(<DifferencesPanel canRun />, '/admin/tally?tab=differences');
    expect(chipOn(html, 'Open')).toBe(true);
    expect(html).not.toContain('Clear filters');
  });

  it('reads settled and the kind from a link, as a chip and a pill, with Clear filters', () => {
    const html = render(<DifferencesPanel canRun />, '/admin/tally?tab=differences&shown=settled&kind=EDITED');
    expect(chipOn(html, 'Settled')).toBe(true);
    expect(html).toContain('Kind: Edited in Tally');
    expect(html).toContain('Clear filters');
  });

  it('ignores a kind the list does not have', () => {
    const html = render(<DifferencesPanel canRun />, '/admin/tally?tab=differences&kind=NOT_A_KIND');
    expect(html).not.toContain('Kind:');
    expect(html).not.toContain('Clear filters');
  });
});

describe('Yards: a list that opens on "In use"', () => {
  it('is on In use without a filter, All first', () => {
    const html = render(<YardMaster />, '/admin/fleet');
    expect(chipOn(html, 'In use')).toBe(true);
    expect(html.indexOf('>All<')).toBeLessThan(html.indexOf('>In use<'));
    expect(html).not.toContain('Clear filters');
  });

  it('counts All (and the search) as narrowing the default, so Clear filters shows', () => {
    const html = render(<YardMaster />, '/admin/fleet?yards=all&yardQ=north');
    expect(chipOn(html, 'All')).toBe(true);
    expect(html).toContain('value="north"');
    expect(html).toContain('Clear filters');
  });
});
