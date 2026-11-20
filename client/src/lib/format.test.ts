import { describe, expect, it } from 'vitest';
import { andList, countOf, formatDate, plural } from './format';

describe('formatDate', () => {
  it('reads 22 Nov 2026 in every browser, with three-letter months (never "Sept")', () => {
    expect(formatDate('2026-11-22')).toBe('22 Nov 2026');
    expect(formatDate('2026-09-05')).toBe('05 Sep 2026');
  });
  it('takes the day in India time', () => {
    // 20:00 UTC on 31 Dec is 01:30 on 1 Jan in India
    expect(formatDate('2026-12-31T20:00:00Z')).toBe('01 Jan 2027');
  });
  it('shows a dash for nothing or a date it cannot read', () => {
    expect(formatDate(null)).toBe('—');
    expect(formatDate('not a date')).toBe('—');
  });
});

describe('countOf', () => {
  it('puts the noun in the right number, never "(s)"', () => {
    expect(countOf(0, 'order')).toBe('0 orders');
    expect(countOf(1, 'order')).toBe('1 order');
    expect(countOf(2, 'e-Way Bill')).toBe('2 e-Way Bills');
    expect(countOf(1, 'tax invoice')).toBe('1 tax invoice');
  });
  it('takes a plural that is not the noun plus "s"', () => {
    expect(countOf(3, 'box', 'boxes')).toBe('3 boxes');
    expect(countOf(1, 'box', 'boxes')).toBe('1 box');
  });
  it('groups digits the Indian way', () => {
    expect(countOf(123456, 'row')).toBe('1,23,456 rows');
  });
});

describe('plural', () => {
  it('gives the word alone, for verbs too', () => {
    expect(plural(1, 'trip')).toBe('trip');
    expect(plural(4, 'trip')).toBe('trips');
    expect(plural(1, 'is', 'are')).toBe('is');
    expect(plural(2, 'is', 'are')).toBe('are');
  });
});

describe('andList', () => {
  it('joins the parts that are set as a sentence does', () => {
    expect(andList([])).toBe('');
    expect(andList(['tick every item', false])).toBe('tick every item');
    expect(andList(['a', null, 'b'])).toBe('a and b');
    expect(andList(['a', 'b', undefined, 'c'])).toBe('a, b and c');
  });
});
