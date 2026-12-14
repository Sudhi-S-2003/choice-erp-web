// A supplier bill brought in from Tally (origin TALLY) has no order or receiving note in the app (19 Dec 2026, M-10): its 3-way
// check reads "No order to check" instead of "Difference noted", and it has no difference to accept; its cash payment reads "Cash",
// not "from the counter". Rendered on the server.
import { renderToStaticMarkup as render } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { isFromTally, payModeText, TALLY_BILL_CHECK_LABEL } from '../../domain/payables';
import { BillStatusBadge } from './shared';

describe('a supplier bill brought in from Tally', () => {
  it('reads "No order to check" when noted; an app bill still reads "Difference noted"', () => {
    expect(render(<BillStatusBadge status="NOTED" origin="TALLY" />)).toContain(TALLY_BILL_CHECK_LABEL);
    expect(render(<BillStatusBadge status="NOTED" origin="CHOICE_ERP" />)).toContain('Difference noted');
    expect(render(<BillStatusBadge status="NOTED" />)).toContain('Difference noted');
    expect(render(<BillStatusBadge status="CANCELLED" origin="TALLY" />)).toContain('Cancelled');
  });

  it('its cash payment typed in Tally reads "Cash": only the counter drawer\'s cash is "from the counter"', () => {
    expect(payModeText({ mode: 'CASH', fromCounter: false })).toBe('Cash');
    expect(payModeText({ mode: 'CASH', fromCounter: true })).toBe('Cash (from the counter)');
    expect(payModeText({ mode: 'BANK', fromCounter: false })).toBe('Bank transfer');
  });

  it('is known by its origin alone', () => {
    expect([isFromTally({ origin: 'TALLY' }), isFromTally({ origin: 'CHOICE_ERP' }), isFromTally({ origin: null }), isFromTally({})]).toEqual([true, false, false, false]);
  });
});
