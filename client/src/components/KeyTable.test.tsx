// The keyboard-first list, drawn with the shared table pieces: the same rows as a table from 768 px and as cards below it,
// the first row highlighted for the keys, muted rows grey, the skeleton while the first page loads, the screen's own empty
// message, a custom card, and a totals row keyed by column.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { KeyTable, type Column } from './KeyTable';

interface Row {
  id: string;
  name: string;
  amount: string;
  note: string;
  disabled?: boolean;
}

const ROWS: Row[] = [
  { id: 'a', name: 'Hotel Saravana', amount: '₹1,24,500.00', note: 'Weekly' },
  { id: 'b', name: 'Anand Stores', amount: '₹2,000.00', note: 'Closed', disabled: true },
];

const COLUMNS: Column<Row>[] = [
  { key: 'name', header: 'Customer', cell: (r) => r.name, mobile: 'title' },
  { key: 'amount', header: 'Due', cell: (r) => r.amount, numeric: true },
  { key: 'note', header: 'Note', cell: (r) => r.note, mobile: 'hide' },
];

const render = (props: Partial<React.ComponentProps<typeof KeyTable<Row>>> = {}) =>
  renderToStaticMarkup(<KeyTable<Row> label="Customers" rows={ROWS} columns={COLUMNS} rowKey={(r) => r.id} onOpen={() => undefined} muted={(r) => !!r.disabled} {...props} />);

describe('KeyTable', () => {
  it('draws a table named for screen readers, one Tab stop, with the header band and every column', () => {
    const html = render();
    expect(html).toMatch(/<table[^>]*tabindex="0"[^>]*aria-label="Customers"/);
    expect(html).toContain('class="table-head"');
    expect(html.match(/scope="col"/g)).toHaveLength(3);
    expect(html).toContain('Hotel Saravana');
  });

  it('right-aligns a numeric column with tabular figures, in the header and the cells', () => {
    const html = render();
    expect(html).toMatch(/<th scope="col" class="[^"]*text-right tabular-nums[^"]*">Due<\/th>/);
    expect(html).toMatch(/<td class="[^"]*text-right tabular-nums[^"]*">₹1,24,500.00<\/td>/);
  });

  it('highlights the first row for the keys, and points the table at it', () => {
    const html = render();
    const first = /<tr id="([^"]+)" data-row="0" aria-selected="true"[^>]*class="([^"]*)"/.exec(html);
    expect(first).not.toBeNull();
    expect(first![2]).toContain('bg-brand-50');
    expect(html).toContain(`aria-activedescendant="${first![1]}"`);
    expect(html).toMatch(/data-row="1" aria-selected="false"/);
  });

  it('greys a muted row in the table and on its card, and shows the pointer on rows that open', () => {
    const html = render();
    const second = /<tr[^>]*data-row="1"[^>]*class="([^"]*)"/.exec(html)![1];
    expect(second).toContain('text-slate-400');
    expect(second).toContain('cursor-pointer');
    expect(html).toMatch(/role="button" tabindex="0" class="[^"]*text-slate-400/);
  });

  it('shows phone cards: the title column on top, the others as label and value, hidden ones left off', () => {
    const html = render();
    const cards = html.slice(html.indexOf('<ul'), html.indexOf('</ul>'));
    expect(cards).toContain('md:hidden');
    expect(cards).toContain('<dt class="text-xs text-slate-500">Due</dt>');
    expect(cards).not.toContain('Weekly');
    expect(cards.match(/role="button"/g)).toHaveLength(2);
  });

  it('uses the screen’s own card when given', () => {
    const html = render({ renderCard: (r) => <span data-card>{r.name} card</span> });
    expect(html).toContain('Hotel Saravana card');
  });

  it('shows the skeleton while the first page loads, and the screen’s empty message when there are no rows', () => {
    const loading = render({ rows: undefined, loading: true });
    expect(loading).toContain('aria-busy="true"');
    expect(loading).not.toContain('<table');
    expect(render({ rows: [], empty: <p>No customers yet.</p> })).toBe('<p>No customers yet.</p>');
  });

  it('adds a totals row under the columns it names, and a totals card on a phone', () => {
    const html = render({ footer: { name: 'Total', amount: '₹1,26,500.00' } });
    expect(html).toMatch(/<tfoot class="table-foot"><tr><td[^>]*>Total<\/td><td class="[^"]*text-right tabular-nums[^"]*">₹1,26,500.00<\/td><td[^>]*><\/td><\/tr><\/tfoot>/);
    expect(html).toContain('aria-label="Customers: totals"');
    // No totals asked: no footer at all
    expect(render()).not.toContain('<tfoot');
  });

  it('keeps its columns where they are when columns give widths, whatever the rows', () => {
    const html = render({ columns: [{ ...COLUMNS[0], width: '16rem' }, { ...COLUMNS[1], width: '9rem' }, COLUMNS[2]] });
    expect(html).toContain('data-layout="fixed"');
    expect(html).toContain('<colgroup><col style="width:16rem"/><col style="width:9rem"/><col/></colgroup>');
    expect(render()).not.toContain('colgroup');
  });

  it('floats its header on a long list, so a row the keys bring into view stops below it', () => {
    expect(render()).toContain('table-floating');
  });

  it('gives a filtered list one steady place for its skeleton, its empty message and its rows', () => {
    expect(render({ region: true })).toMatch(/^<div class="results-region min-w-0">/);
    expect(render({ region: true, rows: [], empty: <p>No customers match.</p> })).toBe('<div class="results-region min-w-0"><p>No customers match.</p></div>');
    expect(render({ region: true, rows: undefined, loading: true })).toMatch(/^<div class="results-region min-w-0"><div class="card overflow-hidden" aria-busy="true"/);
    expect(render()).not.toContain('results-region');
  });
});
