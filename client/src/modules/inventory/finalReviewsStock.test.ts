// D2-50 on the stock screens: the review each final step shows before it goes (modules/inventory/finalReviewsStock.ts). The
// right figures, the right items and godowns, and the fixed line only where the step reaches Tally.
import { describe, expect, it } from 'vitest';
import {
  countSubmitReview,
  creditNoteApprovalReview,
  damageReview,
  grnInspectionReview,
  pettyApprovalReview,
  returnSignOffReview,
  stockDocApprovalReview,
  stockDocReview,
  stockTakeReview,
  transferDispatchReview,
  transferReceiveReview,
} from './finalReviewsStock';

const figure = (r: { figures?: readonly { label: string; value: unknown }[] }, label: string) => r.figures?.find((f) => f.label === label)?.value;
const kg = { precision: 2, uom: 'kg' };

describe('GRN inspection', () => {
  it('names the arrival, the supplier and the godown; each line into stock and what is not accepted; no Tally voucher', () => {
    const r = grnInspectionReview({ grnNo: 'GRN-0007', supplier: 'Malabar Foods', godown: 'Kannur Main' }, [
      { name: 'Basmati rice', ...kg, accepted: 48, notAccepted: 2 },
      { name: 'Sugar', ...kg, accepted: 0, notAccepted: 10 },
    ]);
    expect(r).toMatchObject({ document: 'Goods arrival GRN-0007', party: 'Malabar Foods', tally: false, confirmLabel: 'Complete inspection' });
    expect(figure(r, 'Godown')).toBe('Kannur Main');
    expect(figure(r, 'Lines into stock')).toBe('1');
    expect(figure(r, 'Lines with goods not accepted')).toBe('2');
    expect(r.lines?.[0]).toEqual({ label: 'Basmati rice', value: '48.00 kg into stock', detail: '2.00 kg not accepted' });
  });
});

describe('return sign-off and transfers', () => {
  it('a return names the credit note and the customer, the split per line and its godown, and goes to Tally', () => {
    const r = returnSignOffReview({ cnNo: 'CN-12', customer: 'ABC Food Services' }, [{ name: 'Ghee', ...kg, good: 3, damaged: 1, missing: 0, godown: 'Kannur Main' }]);
    expect(r).toMatchObject({ document: 'Return on credit note CN-12', party: 'ABC Food Services' });
    expect(r.tally).toBeUndefined();
    expect(r.lines?.[0]).toMatchObject({ label: 'Ghee', detail: 'Kannur Main' });
    expect(String(r.lines?.[0].value)).toContain('Good 3.00 · Damaged 1.00 · Not received 0.00 kg');
  });

  it('a dispatch shows the godowns, vehicle, distance, batches and the estimate only when there is one', () => {
    const lines = [{ name: 'Ghee', ...kg, batch: 'B-1 (lot 2)', qty: 5 }];
    const r = transferDispatchReview({ from: 'Main', to: 'Thalassery', vehicle: 'KL-13-AB-1234', distanceKm: 22, value: 4500 }, lines);
    expect(r).toMatchObject({ party: 'Main to Thalassery', confirmLabel: 'Dispatch with e-Way Bill', title: 'Dispatch 1 batch to Thalassery?' });
    expect(figure(r, 'Vehicle')).toBe('KL-13-AB-1234');
    expect(figure(r, 'Distance')).toBe('22 km');
    expect(figure(r, 'Value (estimate)')).toBe('₹4,500.00');
    expect(r.lines?.[0]).toEqual({ label: 'Ghee', value: '5.00 kg', detail: 'Batch B-1 (lot 2)' });
    expect(figure(transferDispatchReview({ from: 'Main', to: 'T', vehicle: 'V', distanceKm: 1, value: null }, lines), 'Value (estimate)')).toBeUndefined();
  });

  it('a receipt names the challan and the yard', () => {
    const r = transferReceiveReview({ challanNo: 'DC-9', from: 'Main', to: 'Thalassery', yard: 'North yard' }, []);
    expect(r).toMatchObject({ document: 'Godown transfer DC-9', title: 'Receive DC-9 at Thalassery?' });
    expect(figure(r, 'Vehicle parked at')).toBe('North yard');
  });
});

describe('stock documents, damage and counts', () => {
  it('a stock document waiting for the supervisor and a damage entry make no voucher', () => {
    const doc = stockDocReview({ kind: 'WRITE_OFF', godown: 'Kannur Main', item: 'Ghee', batch: 'B-1', qty: '2 kg', reason: 'Expired' });
    expect(doc).toMatchObject({ document: 'Write-off', party: 'Kannur Main', tally: false, confirmLabel: 'Send to the supervisor' });
    expect(figure(doc, 'Reason')).toBe('Expired');
    const dmg = damageReview({ godown: 'Kannur Main', item: 'Ghee', batch: 'B-1', qty: '2 kg', category: 'Leaking', availableAfter: '8 kg' });
    expect(dmg).toMatchObject({ tally: false, confirmLabel: 'Quarantine' });
    expect(figure(dmg, 'Available after')).toBe('8 kg');
  });

  it('a blind count shows only how many batches, never a system quantity', () => {
    const r = countSubmitReview({ countNo: 'CNT-3', godown: 'Kannur Main', lineCount: 40 });
    expect(r.figures).toEqual([{ label: 'Batches on the sheet', value: '40' }]);
    expect(r.tally).toBe(false);
  });
});

describe('approvals that post to Tally', () => {
  it('a stock take lists the variances and the net value; again, the batches held back', () => {
    const c = { countNo: 'CNT-3', godown: 'Kannur Main', varianceLines: 1, heldLines: 4, varianceValue: -120, lines: [{ itemName: 'Ghee', batch: 'B-1', variance: -2, precision: 2, uom: 'kg' }, { itemName: 'Salt', batch: 'B-2', variance: 0, precision: 0, uom: 'pkt' }] };
    const r = stockTakeReview(c, false);
    expect(r.document).toBe('Stock take CNT-3');
    expect(figure(r, 'Net variance at cost (estimate)')).toBe('-₹120.00');
    expect(r.lines).toEqual([{ label: 'Ghee', value: '-2.00 kg', detail: 'Batch B-1' }]);
    expect(figure(stockTakeReview(c, true), 'Batches held back, tried again')).toBe('4');
  });

  it('a credit note, a stock document and petty cash show their total and party', () => {
    const cn = creditNoteApprovalReview({ customer: 'ABC', kindLabel: 'Sales return', invoiceNo: 'CW/25-26/1', total: 900, refundCash: true });
    expect(cn).toMatchObject({ document: 'Sales return against CW/25-26/1', party: 'ABC' });
    expect(figure(cn, 'Refund')).toBe('Cash, from office cash');
    const doc = stockDocApprovalReview({ docNo: 'ADJ-4', kindLabel: 'Adjustment', godownName: 'Main', totalValue: 50, lines: [{ itemName: 'Ghee', batch: 'B-1', qty: 2, precision: 0, uom: 'tin', adjustment: true }] });
    expect(doc.lines[0].value).toBe('+2 tin');
    expect(figure(pettyApprovalReview({ voucherNo: 'PCV-2', head: 'Tea', paidTo: 'Ravi', amount: 2500 }), 'Amount')).toBe('₹2,500.00');
  });
});
