// The reports table's column rules: every column the service may send gets a width (so another range never reshuffles the
// columns), figures and dates stay on one line, and other text wraps inside its column.
import { describe, expect, it } from 'vitest';
import { isNumericKind, reportCellLayout, reportColumnWidth } from './reportColumns';

describe('report column widths', () => {
  it('gives figures and dates room for their longest value', () => {
    expect(reportColumnWidth({ key: 'taxable', kind: 'money' })).toBe('9.5rem');
    expect(reportColumnWidth({ key: 'qty', kind: 'qty' })).toBe('8rem');
    expect(reportColumnWidth({ key: 'days', kind: 'int' })).toBe('6rem');
    expect(reportColumnWidth({ key: 'marginPct', kind: 'pct' })).toBe('5.5rem');
    expect(reportColumnWidth({ key: 'date', kind: 'date' })).toBe('7.5rem');
  });

  it('sizes text columns by what they hold', () => {
    expect(reportColumnWidth({ key: 'invoiceNo' })).toBe('10.5rem');
    expect(reportColumnWidth({ key: 'gstin', kind: 'text' })).toBe('11rem');
    expect(reportColumnWidth({ key: 'hsnCode' })).toBe('6.5rem');
    expect(reportColumnWidth({ key: 'status' })).toBe('8.5rem');
    expect(reportColumnWidth({ key: 'customer' })).toBe('14rem');
    expect(reportColumnWidth({ key: 'narration' })).toBe('18rem');
    expect(reportColumnWidth({ key: 'irn' })).toBe('16rem');
  });

  it('gives a new or unknown column a readable width, never one from the object prototype', () => {
    expect(reportColumnWidth({ key: 'somethingNew' })).toBe('10rem');
    expect(reportColumnWidth({ key: 'toString' })).toBe('10rem');
    expect(reportColumnWidth({ key: 'constructor' })).toBe('10rem');
  });
});

describe('report cell layout', () => {
  it('keeps figures and dates on one line and wraps the rest inside the column', () => {
    expect(isNumericKind('money')).toBe(true);
    expect(isNumericKind('date')).toBe(false);
    expect(reportCellLayout({ key: 'amount', kind: 'money' })).toBe('whitespace-nowrap');
    expect(reportCellLayout({ key: 'date', kind: 'date' })).toBe('whitespace-nowrap');
    expect(reportCellLayout({ key: 'invoiceNo' })).toBe('break-words');
    expect(reportCellLayout({ key: 'customer' })).toBe('break-words');
    expect(reportCellLayout({ key: 'irn' })).toContain('[overflow-wrap:anywhere]');
    expect(reportCellLayout({ key: 'description' })).toContain('text-xs');
  });
});
