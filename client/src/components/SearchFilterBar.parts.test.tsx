// The filter bar's new parts (27 Nov 2026): the count's words, which status chips show, the shared "no results" state.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { FilteredEmpty } from './FilteredEmpty';
import { resultCountText, sameChips, SearchFilterBar, stripKeys, visibleChips, type ChipFacet } from './SearchFilterBar';

const noop = () => undefined;

describe('the filter bar', () => {
  it('says the list size in Indian digits, singular for one, with + when capped', () => {
    expect(resultCountText({ total: 86, noun: ['order', 'orders'] })).toBe('86 orders');
    expect(resultCountText({ total: 1, noun: ['order', 'orders'] })).toBe('1 order');
    expect(resultCountText({ total: 1000, capped: true, noun: ['bill', 'bills'] })).toBe('1,000+ bills');
    expect(resultCountText({ total: 125000, noun: ['row', 'rows'] })).toBe('1,25,000 rows');
    expect(resultCountText({ total: null, noun: ['order', 'orders'] })).toBeNull();
  });

  it('folds status chips with a count of 0 under More, keeping the chosen one and unknown counts', () => {
    const facet: ChipFacet = {
      id: 's',
      label: 'Status',
      value: 'LOADING',
      onChange: noop,
      options: [
        { value: 'DRAFT', label: 'Draft', count: 0 },
        { value: 'CREDIT_HOLD', label: 'Credit hold', count: 1 },
        { value: 'LOADING', label: 'Loading', count: 0 },
        { value: 'X', label: 'Unknown', count: null },
      ],
    };
    expect(visibleChips(facet).map((o) => o.value)).toEqual(['CREDIT_HOLD', 'LOADING', 'X']);
  });

  it('shows Clear filters from the first narrowing, the search alone included, and the count beside it', () => {
    const html = renderToStaticMarkup(<SearchFilterBar search={{ value: 'rice', onChange: noop }} count={{ total: 3, noun: ['order', 'orders'] }} />);
    expect(html).toContain('Clear filters');
    expect(html).toContain('3 orders');
    const none = renderToStaticMarkup(<SearchFilterBar search={{ value: '', onChange: noop }} />);
    expect(none).not.toContain('Clear filters');
  });

  it('names each pill remove button with its value, for screen readers', () => {
    const html = renderToStaticMarkup(<SearchFilterBar filters={[{ id: 'm', label: 'Mode', value: 'UPI', options: [{ value: 'UPI', label: 'UPI' }], onChange: noop }]} />);
    expect(html).toContain('aria-label="Remove Mode: UPI"');
  });

  it('says why a list is empty, and offers Clear filters only when filters made it empty', () => {
    const filtered = renderToStaticMarkup(<FilteredEmpty filtered noun="orders" onClear={noop} empty={{ title: 'No orders here yet' }} />);
    expect(filtered).toContain('No orders match these filters');
    expect(filtered).toContain('Clear filters');
    const plain = renderToStaticMarkup(<FilteredEmpty filtered={false} noun="orders" onClear={noop} empty={{ title: 'No orders here yet' }} />);
    expect(plain).toContain('No orders here yet');
    expect(plain).not.toContain('Clear filters');
  });
});

describe('stripKeys (29 Nov 2026: up to three filters in the strip, past that two and More filters)', () => {
  const items = (n: number) => Array.from({ length: n }, (_, i) => ({ key: `f:${i}` }));
  it('shows every filter while three or fewer', () => {
    expect([...stripKeys(items(3))]).toEqual(['f:0', 'f:1', 'f:2']);
  });
  it('keeps the first two and folds the rest from four', () => {
    expect([...stripKeys(items(5))]).toEqual(['f:0', 'f:1']);
  });
  it('always keeps one marked inline, filling the rest in order', () => {
    const keys = stripKeys([{ key: 'f:a' }, { key: 'f:b' }, { key: 'd:due', inline: true }, { key: 't:x' }]);
    expect([...keys].sort()).toEqual(['d:due', 'f:a']);
  });
});

describe('SearchFilterBar folding', () => {
  const facet = (id: string) => ({ id, label: id, value: '', options: [{ value: 'a', label: 'A' }], onChange: () => undefined });
  it('offers More filters only when it folds some away', () => {
    const three = renderToStaticMarkup(<SearchFilterBar filters={[facet('one'), facet('two'), facet('three')]} />);
    expect(three).not.toContain('More filters');
    const four = renderToStaticMarkup(<SearchFilterBar filters={[facet('one'), facet('two'), facet('three'), facet('four')]} />);
    expect(four).toContain('More filters');
  });
});

describe('status chips stay one row (29 Nov 2026: the activity log drew 25 area chips over four rows)', () => {
  const many: ChipFacet = {
    id: 'area',
    label: 'Area',
    value: '',
    onChange: () => undefined,
    options: Array.from({ length: 25 }, (_, i) => ({ value: `A${i}`, label: `Area ${i}`, count: i === 3 ? 0 : 100 - i })),
  };
  it('shows the six busiest, in the screen order', () => {
    expect(visibleChips(many).map((o) => o.value)).toEqual(['A0', 'A1', 'A2', 'A4', 'A5', 'A6']);
  });
  it('three on a phone, and always the one chosen', () => {
    expect(visibleChips({ ...many, value: 'A20' }, 3).map((o) => o.value)).toEqual(['A0', 'A1', 'A2', 'A20']);
  });
  it('puts the rest in a More menu, not back in the row', () => {
    const html = renderToStaticMarkup(<SearchFilterBar chips={many} />);
    expect(html).toContain('More (19)');
    expect(html).toContain('More (22)');
    expect(html.match(/aria-pressed/g)).toHaveLength(7);
  });
  it('is drawn again only when what it shows changes', () => {
    const pick = () => undefined;
    expect(sameChips({ facet: many, onPick: pick }, { facet: { ...many, onChange: () => 1 }, onPick: pick })).toBe(true);
    expect(sameChips({ facet: many, onPick: pick }, { facet: { ...many, value: 'A1' }, onPick: pick })).toBe(false);
    expect(sameChips({ facet: many, onPick: pick }, { facet: { ...many, options: many.options.map((o, i) => (i ? o : { ...o, count: 1 })) }, onPick: pick })).toBe(false);
  });
});

describe('a filter searched on the server (29 Nov 2026)', () => {
  it('names the chosen one in its pill from selectedName, and folds like any filter', () => {
    const customer = { id: 'customer', label: 'Customer', value: 'c9', options: [], onChange: () => undefined, search: { onSearch: () => undefined, selectedName: 'Malabar Caterers' } };
    const html = renderToStaticMarkup(<SearchFilterBar filters={[customer]} />);
    expect(html).toContain('Customer: Malabar Caterers');
    expect(html).toContain('Clear filters');
  });
});
