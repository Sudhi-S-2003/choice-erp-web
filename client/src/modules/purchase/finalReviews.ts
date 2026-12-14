// The reviews the purchase screens show before a final or Tally-bound step (D2-50, store/confirm.ts `confirmFinal`, and a
// reason prompt's `review`). Pure, so the tests read the figures without a screen. What goes to Tally from purchase
// (choice-tally-sync-service events.consumer.ts, 2 Dec 2026): a supplier bill entered or cancelled (PURCHASE) and a supplier
// payment (found by the scan). A goods arrival, a PO sent for approval or marked sent, and an incoming invoice received
// are final here but not Tally vouchers: their review says so (`tally: false`).
import { billRefText, namedDoc } from '../../lib/docNo';
import type { FinalFigure, FinalLine, FinalRequest, FinalReview } from '../../store/confirm';
import { PAY_MODE_LABEL, payModeText } from '../../domain/payables';
import { round2 } from '../../lib/calc';
import { countOf, formatINR, formatQty } from '../../lib/format';
import { formatRate } from '../../lib/rate';
import { formatBusinessDate } from '../../lib/time';
import type { SupplierPayMode } from '../../types';
import { paymentConfirmation } from './purchaseRules';

export type ReviewRequest = Omit<FinalRequest, 'send'>;

interface Totals {
  subtotal: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
}

const gstOf = (t: Totals) => round2(t.cgstAmount + t.sgstAmount + t.igstAmount);

/** Taxable, GST and the total: the figures every bill shows. */
const billFigures = (t: Totals, total: number): FinalFigure[] => [
  { label: 'Taxable', value: formatINR(t.subtotal) },
  { label: 'GST', value: formatINR(gstOf(t)) },
  { label: 'Total', value: formatINR(total) },
];

export interface BillLineInput {
  name: string;
  qty: number;
  rate: number;
  gstRate: number;
  precision?: number;
}

const billLine = (l: BillLineInput): FinalLine => ({ label: l.name, value: `${formatQty(l.qty, l.precision ?? 3)} × ${formatRate(l.rate)}`, detail: `GST ${l.gstRate}%` });

/** Entering a supplier bill (typed, or confirmed from a scan): it goes to Tally as a Purchase voucher. */
export function billEntryReview(p: { supplierName: string; supplierBillNo: string; billDate: string; check: Totals & { total: number; flags: readonly unknown[] }; lines: readonly BillLineInput[]; grnNos?: readonly string[] }): ReviewRequest {
  const figures: FinalFigure[] = [{ label: 'Bill date', value: formatBusinessDate(p.billDate) }];
  if (p.grnNos?.length) figures.push({ label: 'Receiving notes', value: p.grnNos.join(', ') });
  figures.push(...billFigures(p.check, p.check.total));
  if (p.check.flags.length) figures.push({ label: '3-way check', value: `${countOf(p.check.flags.length, 'difference')}, for the supervisor` });
  return {
    title: `Enter supplier bill ${p.supplierBillNo}?`,
    document: `Supplier bill ${p.supplierBillNo}`,
    party: p.supplierName,
    figures,
    lines: p.lines.map(billLine),
    confirmLabel: 'Enter bill',
  };
}

/** Cancelling an entered bill: the cancel goes to Tally too (the reason prompt's review). */
export function billCancelReview(b: Totals & { billRef: string | null; supplierBillNo: string; total: number; supplier: { name: string } }): FinalReview {
  return { document: `${namedDoc('Supplier bill', b.billRef)} (${b.supplierBillNo})`, party: b.supplier.name, figures: billFigures(b, b.total) };
}

/** A supplier payment: the mode and amount, and each bill it settles with its balance after. */
export function paymentReview(p: {
  supplierName: string;
  amount: number;
  mode: SupplierPayMode;
  reference?: string;
  allocations: readonly { billId: string; ref: string | null; amount: number }[];
  /** What each bill owes now, by id. */
  pendingOf: (billId: string) => number;
}): ReviewRequest {
  const words = paymentConfirmation({ amount: p.amount, supplierName: p.supplierName, mode: p.mode, reference: p.reference, billCount: p.allocations.length });
  const figures: FinalFigure[] = [
    { label: 'Total', value: formatINR(p.amount) },
    { label: PAY_MODE_LABEL[p.mode], value: formatINR(p.amount) },
  ];
  if (p.mode !== 'CASH' && p.reference?.trim()) figures.push({ label: p.mode === 'CHEQUE' ? 'Cheque no.' : 'Reference', value: p.reference.trim() });
  return {
    title: words.title,
    document: 'Supplier payment',
    party: p.supplierName,
    figures,
    lines: p.allocations.map((a) => ({ label: billRefText(a.ref), value: formatINR(a.amount), detail: `Balance after ${formatINR(Math.max(0, round2(p.pendingOf(a.billId) - a.amount)))}` })),
    confirmLabel: words.confirmLabel,
  };
}

interface PoLike extends Totals {
  poNo: string;
  grandTotal: number;
  supplier: { name: string };
  godown: { name: string };
  lines: readonly { qty: number; rate: number; item: { name: string; uomPrecision: number; primaryUom: string } }[];
}

/** Sending a PO for approval, or marking it sent to the supplier: final here, not a Tally voucher. */
export function poStepReview(po: PoLike, step: 'submit' | 'send'): ReviewRequest {
  return {
    title: step === 'submit' ? `Send ${po.poNo} for approval?` : `Mark ${po.poNo} as sent to the supplier?`,
    document: `Purchase order ${po.poNo}`,
    party: po.supplier.name,
    figures: [{ label: 'Godown', value: po.godown.name }, ...billFigures(po, po.grandTotal)],
    lines: po.lines.map((l) => ({ label: l.item.name, value: `${formatQty(l.qty, l.item.uomPrecision)} ${l.item.primaryUom} × ${formatRate(l.rate)}` })),
    tally: false,
    confirmLabel: step === 'submit' ? 'Send for approval' : 'Mark as sent',
  };
}

/** Goods arrived against a PO: a receiving note for the godown to inspect. Final here, not a Tally voucher. */
export function arrivalReview(p: { po: Pick<PoLike, 'poNo' | 'supplier' | 'godown'>; supplierDocNo: string; inspector: string; lines: readonly { name: string; qty: number; precision: number; uom: string }[] }): ReviewRequest {
  const arriving = p.lines.filter((l) => l.qty > 0);
  return {
    title: `Record the arrival on ${p.po.poNo}?`,
    document: `Goods arrival on ${p.po.poNo} (note ${p.supplierDocNo.trim()})`,
    party: p.po.supplier.name,
    figures: [
      { label: 'Godown', value: p.po.godown.name },
      { label: 'Inspection by', value: p.inspector },
    ],
    lines: arriving.map((l) => ({ label: l.name, value: `${formatQty(l.qty, l.precision)} ${l.uom}` })),
    tally: false,
    confirmLabel: 'Record arrival',
  };
}

interface IncomingLike extends Totals {
  invoiceNo: string;
  sellerName: string;
  grandTotal: number;
  lines: readonly { name: string; qty: number; uom: string; rate: number; gstRate: number }[];
}

/** Receiving a sister company's invoice into a godown: final here, not a Tally voucher (the bill is, later). */
export function receiveIncomingReview(row: IncomingLike, godown: string, inspector: string): ReviewRequest {
  return {
    title: `Receive ${row.invoiceNo}?`,
    document: `Incoming invoice ${row.invoiceNo}`,
    party: row.sellerName,
    figures: [
      { label: 'Arrives at', value: godown },
      { label: 'Inspected by', value: inspector },
      { label: 'Total', value: formatINR(row.grandTotal) },
    ],
    lines: row.lines.map((l) => ({ label: l.name, value: `${formatQty(l.qty, Number.isInteger(l.qty) ? 0 : 3)} ${l.uom}` })),
    tally: false,
    confirmLabel: 'Receive',
  };
}

/** Entering a sister company's invoice as the supplier bill: it goes to Tally (the reason prompt's review). */
export function incomingBillReview(row: IncomingLike): FinalReview {
  return { document: `Supplier bill from ${row.invoiceNo}`, party: row.sellerName, figures: billFigures(row, row.grandTotal), lines: row.lines.map((l) => billLine({ ...l, precision: Number.isInteger(l.qty) ? 0 : 3 })) };
}

/**
 * 0.2.0 piece 13a: a supplier payment's undo (the receipt and payment wording 9d left for this piece). The voucher, the supplier,
 * the amount and how it was paid, the reason, and each bill it settled that reopens with what goes back on it; the fixed Tally
 * line follows.
 */
export function reversePaymentReview(p: {
  voucherNo: string | null;
  supplierName: string;
  amount: number;
  mode: SupplierPayMode;
  reference?: string | null;
  fromCounter?: boolean;
  allocations: readonly { ref: string | null; supplierBillNo?: string; amount: number }[];
  reason: string;
}): ReviewRequest {
  const figures: FinalFigure[] = [
    { label: 'Amount', value: formatINR(p.amount) },
    { label: payModeText({ mode: p.mode, fromCounter: !!p.fromCounter }), value: p.mode === 'CASH' && p.fromCounter ? 'From the billing counter' : p.reference?.trim() || formatINR(p.amount) },
    { label: 'Reason', value: p.reason.trim() },
  ];
  return {
    title: `Reverse ${namedDoc('payment', p.voucherNo)}?`,
    document: namedDoc('Payment voucher', p.voucherNo),
    party: p.supplierName,
    figures,
    lines: p.allocations.map((a) => ({ label: a.supplierBillNo ? `${billRefText(a.ref)} (${a.supplierBillNo})` : billRefText(a.ref), value: formatINR(a.amount), detail: 'Reopens: this goes back on the bill' })),
    confirmLabel: 'Reverse payment',
  };
}
