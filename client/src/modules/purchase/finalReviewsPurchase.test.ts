// D2-50 on the purchase screens: the review each final step shows before it is sent (modules/purchase/finalReviews.ts).
// The right figures: the bill's taxable, GST and total; a payment's mode, amount and each bill's balance after; what a PO
// step, a goods arrival and an incoming invoice name; and which of them go to Tally.
import { describe, expect, it } from 'vitest';
import { arrivalReview, billCancelReview, billEntryReview, incomingBillReview, paymentReview, poStepReview, receiveIncomingReview } from './finalReviews';

const figure = (r: { figures?: readonly { label: string; value: unknown }[] }, label: string) => r.figures?.find((f) => f.label === label)?.value;
const totals = { subtotal: 10000, cgstAmount: 250, sgstAmount: 250, igstAmount: 0 };

describe('supplier bill (Tally Purchase voucher)', () => {
  it('entry names the bill, the supplier, taxable, GST and total, each line, and a 3-way difference', () => {
    const r = billEntryReview({ supplierName: 'Malabar Spices', supplierBillNo: 'KCC/0918', billDate: '2026-12-02', check: { ...totals, total: 10500, flags: [{}] }, grnNos: ['GRN-7'], lines: [{ name: 'Pepper 1 kg', qty: 20, rate: 500, gstRate: 5, precision: 0 }] });
    expect(r).toMatchObject({ document: 'Supplier bill KCC/0918', party: 'Malabar Spices', confirmLabel: 'Enter bill' });
    expect(r.tally).toBeUndefined();
    expect(figure(r, 'Taxable')).toBe('₹10,000.00');
    expect(figure(r, 'GST')).toBe('₹500.00');
    expect(figure(r, 'Total')).toBe('₹10,500.00');
    expect(figure(r, 'Receiving notes')).toBe('GRN-7');
    expect(figure(r, '3-way check')).toBe('1 difference, for the supervisor');
    expect(r.lines?.[0]).toMatchObject({ label: 'Pepper 1 kg', detail: 'GST 5%' });
    expect(String(r.lines?.[0].value)).toContain('20 ×');
  });

  it('cancel and an incoming invoice entered as the bill show the bill figures and go to Tally', () => {
    const c = billCancelReview({ ...totals, billRef: 'PB-12', supplierBillNo: 'KCC/0918', total: 10500, supplier: { name: 'Malabar Spices' } });
    expect(c).toMatchObject({ document: 'Supplier bill PB-12 (KCC/0918)', party: 'Malabar Spices' });
    expect(figure(c, 'Total')).toBe('₹10,500.00');
    const i = incomingBillReview({ ...totals, invoiceNo: 'FS/INV/44', sellerName: 'Choice FS', grandTotal: 10500, lines: [{ name: 'Rice', qty: 2.5, uom: 'kg', rate: 40, gstRate: 5 }] });
    expect(i.tally).toBeUndefined();
    expect(figure(i, 'GST')).toBe('₹500.00');
  });
});

describe('supplier payment', () => {
  it('shows the mode and amount, the reference, and each bill settled with its balance after', () => {
    const pending: Record<string, number> = { b1: 3000, b2: 9000 };
    const r = paymentReview({ supplierName: 'Malabar Spices', amount: 5000, mode: 'BANK', reference: ' UTR77 ', allocations: [{ billId: 'b1', ref: 'PB-1', amount: 3000 }, { billId: 'b2', ref: 'PB-2', amount: 2000 }], pendingOf: (id) => pending[id] });
    expect(r).toMatchObject({ document: 'Supplier payment', party: 'Malabar Spices', title: 'Pay ₹5,000.00 to Malabar Spices?', confirmLabel: 'Pay ₹5,000.00' });
    expect(figure(r, 'Total')).toBe('₹5,000.00');
    expect(figure(r, 'Bank transfer')).toBe('₹5,000.00');
    expect(figure(r, 'Reference')).toBe('UTR77');
    expect(r.lines).toEqual([
      { label: 'PB-1', value: '₹3,000.00', detail: 'Balance after ₹0.00' },
      { label: 'PB-2', value: '₹2,000.00', detail: 'Balance after ₹7,000.00' },
    ]);
  });

  it('cash names no reference', () => {
    const r = paymentReview({ supplierName: 'S', amount: 500, mode: 'CASH', reference: 'x', allocations: [], pendingOf: () => 0 });
    expect(figure(r, 'Cash (from the counter)')).toBe('₹500.00');
    expect(figure(r, 'Reference')).toBeUndefined();
  });
});

describe('final steps that are not Tally vouchers', () => {
  const po = { ...totals, poNo: 'PO-9', grandTotal: 10500, supplier: { name: 'Malabar Spices' }, godown: { name: 'Kannur Main' }, lines: [{ qty: 20, rate: 500, item: { name: 'Pepper 1 kg', uomPrecision: 0, primaryUom: 'pkt' } }] };

  it('a PO sent for approval or marked sent names the godown, total and lines, and says it is not sent to Tally', () => {
    const s = poStepReview(po, 'submit');
    expect(s).toMatchObject({ document: 'Purchase order PO-9', tally: false, confirmLabel: 'Send for approval' });
    expect(figure(s, 'Godown')).toBe('Kannur Main');
    expect(figure(s, 'Total')).toBe('₹10,500.00');
    expect(poStepReview(po, 'send').confirmLabel).toBe('Mark as sent');
  });

  it('a goods arrival lists only the lines that arrived; an incoming invoice names the godown and inspector', () => {
    const a = arrivalReview({ po, supplierDocNo: ' DN-4471 ', inspector: 'Anil', lines: [{ name: 'Pepper', qty: 5, precision: 0, uom: 'pkt' }, { name: 'Clove', qty: 0, precision: 0, uom: 'pkt' }] });
    expect(a).toMatchObject({ document: 'Goods arrival on PO-9 (note DN-4471)', tally: false });
    expect(a.lines).toEqual([{ label: 'Pepper', value: '5 pkt' }]);
    const r = receiveIncomingReview({ ...totals, invoiceNo: 'FS/INV/44', sellerName: 'Choice FS', grandTotal: 10500, lines: [] }, 'Kannur Main', 'Anil');
    expect(r).toMatchObject({ tally: false, party: 'Choice FS' });
    expect(figure(r, 'Arrives at')).toBe('Kannur Main');
    expect(figure(r, 'Inspected by')).toBe('Anil');
  });
});
