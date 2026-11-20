// A3: invoice values as the e-Way Bill portal takes them (discount after tax, freight). The printed e-Way Bill
// sheet reads these.
import type { SalesOrder } from '../types';

type InvoiceTotals = Pick<SalesOrder, 'subtotal' | 'cgstAmount' | 'sgstAmount' | 'igstAmount' | 'extraCharges' | 'discountAmount' | 'roundOff' | 'grandTotal' | 'isInterState'>;

const r2 = (n: number) => Math.round(Number((n * 100).toPrecision(12))) / 100;

/**
 * e-Way Bill values. The taxable value and the tax are the invoice's (the discount is after tax); `otherValue` carries
 * freight − discount + round-off, so `totInvValue` equals the invoice total.
 */
export function ewayValues(o: InvoiceTotals) {
  return {
    totalValue: o.subtotal,
    cgstValue: o.isInterState ? 0 : o.cgstAmount,
    sgstValue: o.isInterState ? 0 : o.sgstAmount,
    igstValue: o.isInterState ? o.igstAmount : 0,
    cessValue: 0,
    otherValue: r2(o.extraCharges - (o.discountAmount ?? 0) + o.roundOff),
    totInvValue: o.grandTotal,
  };
}
