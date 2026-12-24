// The strip over a list: a short filter is the shared Select (no native select with a mouse), as wide as its longest
// choice in the strip so choosing another never moves the strip; a long one is searchable; the filters in force show as
// pills that each remove their filter.
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { FilterRows, SearchFilterBar, type DateFacet, type FilterFacet } from './SearchFilterBar';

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
    expect(html).toContain('aria-label="Remove Status: Paid"');
  });
});

describe('SearchFilterBar date ranges', () => {
  const billDate = (from = '', to = ''): DateFacet => ({ label: 'Bill date', value: { from, to }, onChange: noop });
  const withDates = (dates: DateFacet[], filters: FilterFacet[] = []) =>
    renderToStaticMarkup(<SearchFilterBar search={{ value: '', onChange: noop, placeholder: 'Search bills' }} filters={filters} dates={dates} />);

  it('puts a date range in the strip from 640 px, reading its placeholder until one is chosen', () => {
    const html = withDates([billDate()]);
    expect(html).toContain('hidden sm:block');
    expect(html).toContain('Any bill date');
    expect(html).toContain('aria-label="Bill date, any date"');
    expect(html).not.toContain('Filters in use');
  });

  it('shows a chosen range as a pill that removes it, and gives the phone a Filters button with the count', () => {
    const html = withDates([billDate('2026-11-01', '2026-11-26')], [status('PAID')]);
    expect(html).toContain('Bill date: 1 Nov to 26 Nov 2026');
    expect(html).toContain('aria-label="Remove Bill date: 1 Nov to 26 Nov 2026"');
    expect(html).toMatch(/Filters<span[^>]*>2<\/span>/);
    expect(html).toContain('Clear filters');
  });

  it('gives a phone the Filters button for date ranges alone, and keeps ids free of spaces', () => {
    const html = withDates([billDate('', '2026-11-26')]);
    expect(html).toContain('Filters');
    expect(html).toContain('Bill date: up to 26 Nov 2026');
    expect(html).toMatch(/id="[^"]*-date-Bill-date"/);
  });
});

describe('the Filters window', () => {
  it('gives each filter one line: its name and one field, a date range being the strip’s own field', () => {
    const range = (label: string): DateFacet => ({ label, placeholder: `${label} any day`, value: { from: '', to: '' }, onChange: noop });
    const html = renderToStaticMarkup(<FilterRows id="w" filters={[status()]} dates={[range('Invoiced'), range('Delivered')]} toggles={[]} />);
    expect([...html.matchAll(/<label for="([^"]+)"[^>]*>([^<]+)</g)].map((m) => [m[1], m[2]])).toEqual([
      ['w-status', 'Status'],
      ['w-date-Invoiced', 'Invoiced'],
      ['w-date-Delivered', 'Delivered'],
    ]);
    expect(html.match(/>Any day</g)).toHaveLength(2);
    // The quick ranges and the calendar are in the field's own panel, not laid out in the window
    expect(html).not.toContain('This financial year');
  });
});

describe('SearchFilterBar layout', () => {
  it('keeps the search box at 22rem beside the filters from 640 px (they wrap to the next row first), 14rem on a phone', () => {
    const html = renderToStaticMarkup(
      <SearchFilterBar
        search={{ value: '', onChange: noop, placeholder: 'e-Way Bill no, invoice, buyer or vehicle' }}
        filters={[status()]}
        dates={[
          { label: 'Invoice date', value: { from: '', to: '' }, onChange: noop },
          { label: 'Valid until', value: { from: '', to: '' }, onChange: noop, lookAhead: true },
        ]}
      />,
    );
    expect(html).toContain('class="flex flex-wrap items-center gap-2"');
    expect(html).toMatch(/class="relative min-w-0 flex-1 basis-56 sm:basis-\[22rem\]"/);
    // Each date facet is its own wrapping item, never squeezing the search box
    expect(html.match(/class="hidden sm:block"/g)).toHaveLength(2);
  });
});
