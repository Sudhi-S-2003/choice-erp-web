// The reading guide: closed on the upload card, open where a scan could not be read, and each desk sees its own examples.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { BILL_EXAMPLES, ORDER_EXAMPLES, ScanTips } from './ScanTips';

describe('ScanTips', () => {
  it('starts closed, and opens where the screen asks for it', () => {
    expect(renderToStaticMarkup(<ScanTips kind="CUSTOMER_ORDER" />)).toContain('aria-expanded="false"');
    expect(renderToStaticMarkup(<ScanTips kind="CUSTOMER_ORDER" defaultOpen />)).toContain('aria-expanded="true"');
  });

  it('shows each desk its own examples, and says good or avoid in words too', () => {
    const order = renderToStaticMarkup(<ScanTips kind="CUSTOMER_ORDER" />);
    const bill = renderToStaticMarkup(<ScanTips kind="SUPPLIER_BILL" />);
    for (const e of ORDER_EXAMPLES) expect(order).toContain(e.written);
    for (const e of BILL_EXAMPLES) expect(bill).toContain(e.written);
    expect(order).not.toContain('HSN');
    expect(bill).not.toContain('Mayonnaise');
    expect(order.match(/Avoid: /g)).toHaveLength(ORDER_EXAMPLES.filter((e) => !e.good).length);
  });
});
