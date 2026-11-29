// How the reports table lays out a column the service sends (its key and kind): its width, and how its cells wrap. The
// widths make a <colgroup> with a fixed layout (components/Table.tsx), so the columns stay where they are whatever report
// range, collection owner, grouping or page is shown: another range no longer reshuffles them.
import type { ColumnKind } from '../../domain/reports';

/** Amounts, rates, quantities, counts and percentages: right-aligned figures. */
export const isNumericKind = (k?: ColumnKind) => k === 'money' || k === 'rate' || k === 'qty' || k === 'int' || k === 'pct';

/** Document numbers: a column wide enough to keep them on one line. */
const DOC_NUMBERS = new Set(['invoiceNo', 'orderNo', 'receiptNo', 'cnNo', 'poNo', 'grnNo', 'countNo', 'voucherNo', 'supplierBillNo', 'billRef', 'docNo', 'ref', 'batchNumber']);
/** Short codes, each with the room its longest value needs. */
const CODE_WIDTH: ReadonlyMap<string, string> = new Map([
  ['sku', '8.5rem'],
  ['hsnCode', '6.5rem'],
  ['gstin', '11rem'],
  ['uom', '5rem'],
]);
/** Statuses and kinds (a word or two, or a badge). */
const STATUS_LIKE = new Set(['mode', 'paymentMode', 'status', 'expiryState', 'supply', 'channel', 'salesChannel', 'customerType', 'direction', 'fromCounter']);
/** Parties, items and places: the name column of a row. */
const NAMES = new Set(['customer', 'supplier', 'item', 'seller', 'buyer', 'godown', 'owner', 'head', 'tallyItem', 'tallyName', 'against']);
/** Long free text: notes, reasons, details. */
const LONG_TEXT = new Set(['description', 'narration', 'note', 'reason', 'costNote', 'receivingNotes', 'goods', 'reference', 'chequeDetails']);
/** Long codes with no spaces (the e-invoice IRN): broken anywhere rather than one very wide line. */
const BREAK_ANYWHERE = new Set(['irn']);

interface ColumnShape {
  key: string;
  kind?: ColumnKind;
}

/**
 * A column's width by what it holds. Figures and dates get room for their longest value (₹12,34,56,789.00 in a money
 * column), document numbers, codes and statuses room to stay on one line, names and notes the most, and a new or unknown
 * text column a readable width. A table wider than its card scrolls sideways (TableScroll).
 */
export function reportColumnWidth(c: ColumnShape): string {
  switch (c.kind) {
    case 'money':
      return '9.5rem';
    case 'rate':
    case 'qty':
      return '8rem';
    case 'int':
      return '6rem';
    case 'pct':
      return '5.5rem';
    case 'date':
      return '7.5rem';
  }
  const code = CODE_WIDTH.get(c.key);
  if (code) return code;
  if (DOC_NUMBERS.has(c.key)) return '10.5rem';
  if (STATUS_LIKE.has(c.key)) return '8.5rem';
  if (BREAK_ANYWHERE.has(c.key)) return '16rem';
  if (LONG_TEXT.has(c.key)) return '18rem';
  if (NAMES.has(c.key)) return '14rem';
  return '10rem';
}

/**
 * How a cell lays out, so every value shows in full. Figures and dates stay on one line (their columns have the room);
 * every other text wraps inside its column, so a value longer than its column never runs into the next one: document
 * numbers, codes and statuses fit their column on one line, the IRN breaks anywhere, a description is small and grey.
 */
export function reportCellLayout(c: ColumnShape): string {
  if (isNumericKind(c.kind) || c.kind === 'date') return 'whitespace-nowrap';
  if (BREAK_ANYWHERE.has(c.key)) return 'font-mono text-xs [overflow-wrap:anywhere]';
  if (c.key === 'description') return 'break-words text-xs text-slate-600';
  return 'break-words';
}
