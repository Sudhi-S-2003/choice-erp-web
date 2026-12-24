// The counter's cash count: what it says against the float, and a named box for every note and coin.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DENOMINATIONS, countCash, floatBreakdown } from '../../lib/denominations';
import { CashCount, countState, fromRecord, toCounts } from './CashCount';

describe('countState', () => {
  it('shows no fault before the first figure, then what is left, too much, or exact', () => {
    expect(countState(0, 4000).text).toBe('₹4,000.00 to count');
    expect(countState(0, 4000).className).not.toContain('rose');
    expect(countState(3500, 4000).text).toBe('₹500.00 left');
    expect(countState(4100, 4000).text).toBe('₹100.00 too much');
    expect(countState(4000, 4000).text).toBe('Exact');
  });
});

describe('CashCount', () => {
  it('has one named box for each note and coin, largest first', () => {
    const html = renderToStaticMarkup(<CashCount label="Float" counts={{}} setCounts={() => {}} target={4000} />);
    expect([...html.matchAll(/data-face="(\d+)"/g)].map((m) => Number(m[1]))).toEqual([...DENOMINATIONS]);
    for (const d of DENOMINATIONS) expect(html).toContain(`aria-label="Float: count of ₹${d}"`);
  });

  it('adds up what is typed; without a target it shows the total only', () => {
    const html = renderToStaticMarkup(<CashCount label="Cash" counts={{ 500: '13', 2: '1' }} setCounts={() => {}} />);
    expect(html).toContain('₹6,502.00');
    expect(html).not.toContain('to count');
  });

  it('fills the usual make-up to exactly the float', () => {
    expect(countCash(toCounts(fromRecord(floatBreakdown(4000))))).toBe(4000);
  });
});
