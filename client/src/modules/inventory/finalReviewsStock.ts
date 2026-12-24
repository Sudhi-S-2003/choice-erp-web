// D2-50: what the stock screens show in `confirmFinal` (or a final reason prompt's `review`) before a post goes: the
// document, the party (a godown, a supplier, a customer), the items with their quantities and godowns, and the figures that
// matter. Pure, so the tests read the same words the screens show.
// Which steps reach Tally (choice-tally-sync-service domain/vouchers.ts): a transfer, an approved stock document (a count's
// adjustment is one), a credit note and its return sign-off (an alteration with what came back), petty cash. Goods
// received, damage logged and a document or count waiting for the supervisor make no voucher: `tally: false`.
import { namedDoc } from '../../lib/docNo';
import { countOf, formatINR, formatQty } from '../../lib/format';
import type { FinalLine, FinalRequest } from '../../store/confirm';

export type StockReview = Omit<FinalRequest, 'send'>;

/** "12.5 kg". */
export const qtyText = (qty: number, precision: number, uom: string) => `${formatQty(qty, precision)} ${uom}`;

export interface QtyLine {
  name: string;
  precision: number;
  uom: string;
}

/** GRN inspection: what goes into stock, and what is not accepted. No voucher: the supplier's bill carries it to Tally. */
export function grnInspectionReview(grn: { grnNo: string; supplier: string; godown: string }, rows: readonly (QtyLine & { accepted: number; notAccepted: number })[]): StockReview {
  return {
    title: `Complete inspection of ${grn.grnNo}?`,
    confirmLabel: 'Complete inspection',
    document: `Goods arrival ${grn.grnNo}`,
    party: grn.supplier,
    tally: false,
    figures: [
      { label: 'Godown', value: grn.godown },
      { label: 'Lines into stock', value: String(rows.filter((r) => r.accepted > 0).length) },
      { label: 'Lines with goods not accepted', value: String(rows.filter((r) => r.notAccepted > 0).length) },
    ],
    lines: rows.map((r) => ({ label: r.name, value: `${qtyText(r.accepted, r.precision, r.uom)} into stock`, detail: r.notAccepted > 0 ? `${qtyText(r.notAccepted, r.precision, r.uom)} not accepted` : undefined })),
  };
}

/** Return sign-off: good to stock, damaged to quarantine, not received; the credit note in Tally is altered with it. */
export function returnSignOffReview(ret: { cnNo: string | null; customer: string }, rows: readonly (QtyLine & { good: number; damaged: number; missing: number; godown: string })[]): StockReview {
  const sum = (k: 'good' | 'damaged' | 'missing') => rows.filter((r) => r[k] > 0).length;
  return {
    title: `Sign off the return on ${ret.cnNo ?? namedDoc('credit note', null)}?`,
    confirmLabel: 'Sign off the return',
    document: namedDoc('Return on credit note', ret.cnNo),
    party: ret.customer,
    figures: [
      { label: 'Lines with goods to stock', value: String(sum('good')) },
      { label: 'Lines with damaged goods', value: String(sum('damaged')) },
      { label: 'Lines with goods not received', value: String(sum('missing')) },
    ],
    lines: rows.map((r) => ({
      label: r.name,
      value: `Good ${formatQty(r.good, r.precision)} · Damaged ${formatQty(r.damaged, r.precision)} · Not received ${formatQty(r.missing, r.precision)} ${r.uom}`,
      detail: r.good + r.damaged > 0 ? r.godown : undefined,
    })),
  };
}

export interface TransferLineIn extends QtyLine {
  batch: string;
  qty: number;
}
const transferLines = (lines: readonly TransferLineIn[]): FinalLine[] => lines.map((l) => ({ label: l.name, value: qtyText(l.qty, l.precision, l.uom), detail: `Batch ${l.batch}` }));

/** Transfer dispatch: the challan and the e-Way Bill are made, and the stock leaves the sending godown. */
export function transferDispatchReview(t: { from: string; to: string; vehicle: string; distanceKm: number; value: number | null }, lines: readonly TransferLineIn[]): StockReview {
  return {
    title: `Dispatch ${countOf(lines.length, 'batch', 'batches')} to ${t.to}?`,
    confirmLabel: 'Dispatch with e-Way Bill',
    document: 'Godown transfer with delivery challan and e-Way Bill',
    party: `${t.from} to ${t.to}`,
    figures: [
      { label: 'Vehicle', value: t.vehicle },
      { label: 'Distance', value: `${t.distanceKm} km` },
      { label: 'Batches', value: String(lines.length) },
      ...(t.value != null ? [{ label: 'Value (estimate)', value: formatINR(t.value) }] : []),
    ],
    lines: transferLines(lines),
  };
}

/** Transfer receipt: the stock enters the receiving godown and the vehicle is parked. */
export function transferReceiveReview(t: { challanNo: string; from: string; to: string; yard: string }, lines: readonly TransferLineIn[]): StockReview {
  return {
    title: `Receive ${t.challanNo} at ${t.to}?`,
    confirmLabel: 'Confirm received',
    document: `Godown transfer ${t.challanNo}`,
    party: `${t.from} to ${t.to}`,
    figures: [
      { label: 'Vehicle parked at', value: t.yard },
      { label: 'Batches', value: String(lines.length) },
    ],
    lines: transferLines(lines),
  };
}

const STOCK_DOC_LABEL = { WRITE_OFF: 'Write-off', RELEASE: 'Release from quarantine', ADJUSTMENT: 'Stock adjustment' } as const;

/** A stock document sent to the supervisor: stock moves only once it is approved, so nothing goes to Tally yet. */
export function stockDocReview(d: { kind: keyof typeof STOCK_DOC_LABEL; godown: string; item: string; batch: string; qty: string; reason: string }): StockReview {
  return {
    title: `Send this ${STOCK_DOC_LABEL[d.kind].toLowerCase()} to the supervisor?`,
    confirmLabel: 'Send to the supervisor',
    document: STOCK_DOC_LABEL[d.kind],
    party: d.godown,
    tally: false,
    figures: [
      { label: 'Quantity', value: d.qty },
      { label: 'Reason', value: d.reason },
    ],
    lines: [{ label: d.item, detail: `Batch ${d.batch}` }],
  };
}

/** Damage logged: the goods go to quarantine at once. No voucher (Tally has no quarantine). */
export function damageReview(d: { godown: string; item: string; batch: string; qty: string; category: string; availableAfter: string }): StockReview {
  return {
    title: `Quarantine ${d.qty} of ${d.item}?`,
    confirmLabel: 'Quarantine',
    document: 'Damage and expiry log',
    party: d.godown,
    tally: false,
    figures: [
      { label: 'Quantity to quarantine', value: d.qty },
      { label: 'Category', value: d.category },
      { label: 'Available after', value: d.availableAfter },
    ],
    lines: [{ label: d.item, detail: `Batch ${d.batch}` }],
  };
}

/** A blind count submitted: never a system quantity (the counter must not learn it). */
export function countSubmitReview(c: { countNo: string; godown: string; lineCount: number }): StockReview {
  return {
    title: `Submit count ${c.countNo}?`,
    confirmLabel: 'Submit count',
    document: `Count ${c.countNo}`,
    party: c.godown,
    tally: false,
    figures: [{ label: 'Batches on the sheet', value: String(c.lineCount) }],
  };
}

/** A stock take approved: its variances are posted as adjustment documents, which go to Tally. */
export function stockTakeReview(c: {
  countNo: string;
  godown: string;
  varianceLines: number;
  heldLines?: number;
  varianceValue: number | null;
  lines: readonly { itemName: string; batch: string; variance: number | null; precision: number; uom: string }[];
}, again: boolean) {
  return {
    document: `Stock take ${c.countNo}`,
    party: c.godown,
    figures: [
      again ? { label: 'Batches held back, tried again', value: String(c.heldLines ?? 0) } : { label: 'Batches with a variance', value: String(c.varianceLines) },
      ...(c.varianceValue != null ? [{ label: 'Net variance at cost (estimate)', value: formatINR(c.varianceValue) }] : []),
    ],
    lines: again
      ? []
      : c.lines.filter((l) => l.variance).map((l) => ({ label: l.itemName, value: `${(l.variance ?? 0) > 0 ? '+' : ''}${qtyText(l.variance ?? 0, l.precision, l.uom)}`, detail: `Batch ${l.batch}` })),
  };
}

/** Approving a credit note: it takes its number (and its IRN, for a customer with a GSTIN) and goes to Tally (with the cash refund when it has one). */
export function creditNoteApprovalReview(n: { customer: string; kindLabel: string; invoiceNo: string | null; total: number; refundCash: boolean }) {
  return {
    document: `${n.kindLabel}${n.invoiceNo ? ` against ${n.invoiceNo}` : ''}`,
    party: n.customer,
    figures: [{ label: 'Total', value: formatINR(n.total) }, ...(n.refundCash ? [{ label: 'Refund', value: 'Cash, from office cash' }] : [])],
  };
}

/** Approving a stock document: stock moves now and the stock journal goes to Tally. */
export function stockDocApprovalReview(d: { docNo: string | null; kindLabel: string; godownName: string; totalValue: number | null; lines: readonly { itemName: string; batch: string; qty: number; precision: number; uom: string; adjustment: boolean }[] }) {
  return {
    document: namedDoc(d.kindLabel, d.docNo),
    party: d.godownName,
    figures: d.totalValue != null ? [{ label: 'Value at cost', value: formatINR(d.totalValue) }] : [],
    lines: d.lines.map((l) => ({ label: l.itemName, value: `${l.adjustment && l.qty > 0 ? '+' : ''}${qtyText(l.qty, l.precision, l.uom)}`, detail: `Batch ${l.batch}` })),
  };
}

/** Approving petty cash above the limit: the cash is paid from office cash and the voucher goes to Tally. */
export function pettyApprovalReview(v: { voucherNo: string | null; head: string; paidTo: string; amount: number }) {
  return {
    document: namedDoc('Petty cash', v.voucherNo),
    party: v.paidTo,
    figures: [
      { label: 'Amount', value: formatINR(v.amount) },
      { label: 'Expense head', value: v.head },
    ],
  };
}
