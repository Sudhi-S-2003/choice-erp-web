// The strip over a list: a short filter is the shared Select (no native select with a mouse), as wide as its longest
// choice in the strip so choosing another never moves the strip; a long one is searchable; the filters in force show as
// pills that each remove their filter.
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { SearchFilterBar, type FilterFacet } from './SearchFilterBar';

const realError = console.error;
const quiet = vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
  if (!String(args[0]).includes('useLayoutEffect does nothing on the server')) realError(...args);
});
afterAll(() => quiet.mockRestore());

const noop = () => undefined;

const status = (value = ''): FilterFacet => ({
  id: 'status',
  label: 'Status',
  value,
  onChange: noop,
  options: [
    { value: 'DRAFT', label: 'Draft' },
    { value: 'AWAITING_APPROVAL', label: 'Waiting for approval' },
    { value: 'PAID', label: 'Paid' },
  ],
});

const supplier: FilterFacet = {
  id: 'supplier',
  label: 'Supplier',
  value: '',
  onChange: noop,
  options: Array.from({ length: 12 }, (_, i) => ({ value: `S${i}`, label: `Supplier ${i + 1}` })),
};

const render = (filters: FilterFacet[]) => renderToStaticMarkup(<SearchFilterBar search={{ value: '', onChange: noop, placeholder: 'Search bills' }} filters={filters} />);

describe('SearchFilterBar', () => {
  it('draws a short filter as the shared dropdown, named by its own label, never a native select with a mouse', () => {
    const html = render([status()]);
    expect(html).not.toContain('<select');
    expect(html).toMatch(/role="combobox"[^>]*aria-label="Status"/);
    expect(html).toContain('All (status)');
  });

  it('holds a short filter at its longest choice’s width in the strip, from 640 px only', () => {
    const html = render([status()]);
    expect(html).toContain('hidden sm:inline-grid');
    // One invisible copy per choice, "All (status)" included, in the field's grid cell
    const sizers = html.match(/<span aria-hidden="true" class="invisible col-start-1 row-start-1[^"]*">([^<]*)<\/span>/g) ?? [];
    expect(sizers).toHaveLength(4);
    expect(sizers.join('')).toContain('Waiting for approval');
    expect(html).toMatch(/role="combobox"[^>]*class="[^"]*col-start-1 row-start-1 w-full/);
  });

  it('makes a long filter searchable, with no width copies', () => {
    const html = render([supplier]);
    expect(html).toMatch(/role="combobox"[^>]*aria-label="Supplier"/);
    expect(html).not.toContain('sm:inline-grid');
  });

  it('shows a filter in force as a pill that removes it', () => {
    const html = render([status('PAID')]);
    expect(html).toContain('Status: Paid');
    expect(html).toContain('aria-label="Remove the Status filter"');
  });
});
