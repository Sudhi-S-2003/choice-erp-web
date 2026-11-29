// A list's filters in the address (27 Nov 2026): read safely, written back, counted, cleared without touching other params.
import { describe, expect, it } from 'vitest';
import { activeCount, flag, id, oneOf, range, readFilters, text, writeFilter } from './useListFilters';

const defs = { q: text(), status: oneOf(['OPEN', 'PAID'] as const), placed: range('placedFrom', 'placedTo'), supplier: id(), deactivated: flag('all') };

describe('useListFilters', () => {
  it('reads each kind from the address, refusing what a mistyped or crafted link carries', () => {
    const v = readFilters(defs, new URLSearchParams('q=rice&status=OPEN&placedFrom=2026-11-01&placedTo=2026-11-27&supplier=sup_1&all=1'));
    expect(v).toEqual({ q: 'rice', status: 'OPEN', placed: { from: '2026-11-01', to: '2026-11-27' }, supplier: 'sup_1', deactivated: true });
    const bad = readFilters(defs, new URLSearchParams('status=DROP TABLE&placedFrom=27-11-2026&supplier=a b&all=yes'));
    expect(bad).toEqual({ q: '', status: '', placed: { from: '', to: '' }, supplier: '', deactivated: false });
  });

  it('cuts a pasted page of text to its limit', () => {
    expect(readFilters({ q: text(undefined, 10) }, new URLSearchParams(`q=${'x'.repeat(50)}`)).q).toHaveLength(10);
  });

  it('writes a value, removes an empty one, and keeps params that are not filters', () => {
    const p = new URLSearchParams('report=SALES&status=OPEN');
    expect(writeFilter(p, defs.status, 'status', 'PAID').toString()).toBe('report=SALES&status=PAID');
    expect(writeFilter(p, defs.status, 'status', '').toString()).toBe('report=SALES');
    expect(writeFilter(p, defs.placed, 'placed', { from: '2026-11-01', to: '' }).toString()).toBe('report=SALES&status=OPEN&placedFrom=2026-11-01');
    expect(writeFilter(p, defs.deactivated, 'deactivated', true).get('all')).toBe('1');
  });

  it('counts the filters on: a range once, a switch when on, the search too', () => {
    expect(activeCount(defs, readFilters(defs, new URLSearchParams('')))).toBe(0);
    expect(activeCount(defs, readFilters(defs, new URLSearchParams('q=a&placedFrom=2026-11-01&placedTo=2026-11-02&all=1')))).toBe(3);
  });
});
