import { describe, expect, it } from 'vitest';
import { andList, countOf, plural } from './format';
import { daysUntil, formatBusinessDate, isExpired } from './time';

// 0.1.0: a batch is expired from its expiry date itself, by today's date in India, never the PC's own day
describe('daysUntil and isExpired', () => {
  // 22 Nov 2026 00:00 in India is still 21 Nov in UTC and in Los Angeles
  const midnight = new Date('2026-11-21T18:30:00.000Z');
  const lastSecond = new Date('2026-11-21T18:29:59.000Z');
  it('counts the expiry day as 0 days left, and expired; the next day as 1, not expired', () => {
    expect([daysUntil('2026-11-22', midnight), isExpired('2026-11-22', midnight)]).toEqual([0, true]);
    expect([daysUntil('2026-11-23', midnight), isExpired('2026-11-23', midnight)]).toEqual([1, false]);
    expect([daysUntil('2026-11-21', midnight), isExpired('2026-11-21', midnight)]).toEqual([-1, true]);
  });
  it('the last second of the day before still sells it', () => {
    expect([daysUntil('2026-11-22', lastSecond), isExpired('2026-11-22', lastSecond)]).toEqual([1, false]);
  });
  it('reads a timestamp as its day in India, and nothing else as a day', () => {
    // 20:00 UTC on 22 Nov is 01:30 on 23 Nov in India
    expect(daysUntil('2026-11-22T20:00:00Z', midnight)).toBe(1);
    expect(daysUntil('soon', midnight)).toBeNaN();
  });
});

describe('formatBusinessDate', () => {
  it('reads 22 Nov 2026 in every browser, with three-letter months (never "Sept")', () => {
    expect(formatBusinessDate('2026-11-22')).toBe('22 Nov 2026');
    expect(formatBusinessDate('2026-09-05')).toBe('05 Sep 2026');
  });
  it('takes the day in India time', () => {
    // 20:00 UTC on 31 Dec is 01:30 on 1 Jan in India
    expect(formatBusinessDate('2026-12-31T20:00:00Z')).toBe('01 Jan 2027');
  });
  it('shows a dash for nothing or a date it cannot read', () => {
    expect(formatBusinessDate(null)).toBe('—');
    expect(formatBusinessDate('not a date')).toBe('—');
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
