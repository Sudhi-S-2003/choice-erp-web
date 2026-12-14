// D2-50: what the sales desk's final posts show in `confirmFinal` before they go (store/confirm.ts): the document, the
// customer and the figures that matter. Pure, so the tests read the figures (finalReviewsSales.test.ts).
import { billRefText, namedDoc } from '../../lib/docNo';
import { formatINR, formatQty } from '../../lib/format';
import type { FinalFigure, FinalLine, FinalRequest } from '../../store/confirm';
import type { TenderMode } from '../../types';
import { tenderLabel, type CounterPayment } from './shared';

type Review = Omit<FinalRequest, 'send'>;

/** The money of a payment: the total, each mode with its amount (two lines of one mode added up), on account, change. */
export function paymentFigures(total: number, p: CounterPayment): FinalFigure[] {
  const byMode = new Map<TenderMode, number>();
  for (const c of p.components) byMode.set(c.mode, (byMode.get(c.mode) ?? 0) + c.amount);
  const cash = byMode.get('CASH') ?? 0;
  const figures: FinalFigure[] = [{ label: 'Total', value: formatINR(total) }];
  for (const [mode, amount] of byMode) figures.push({ label: tenderLabel(mode), value: formatINR(amount) });
  if (p.creditAmount > 0) figures.push({ label: 'On account', value: formatINR(p.creditAmount) });
  if (p.cashTendered != null && p.cashTendered > cash) figures.push({ label: 'Change to return', value: formatINR(Math.round((p.cashTendered - cash) * 100) / 100) });
  return figures;
}

/** A line of an order: the item, its quantity and the godown it goes from. */
export interface OrderReviewLine {
  name: string;
  qty: number;
  uom: string;
  godown?: string;
  amount?: number;
}

const orderLines = (lines: readonly OrderReviewLine[]): FinalLine[] =>
  lines.map((l) => ({ label: l.name, value: `${formatQty(l.qty, 3)} ${l.uom}`, detail: l.godown }));

/** The instant counter sale: an invoice made and paid at once, which goes to Tally. */
export function counterSaleReview(a: { customer: string; total: number; payment: CounterPayment; lines: readonly OrderReviewLine[] }): Review {
  return { title: 'Finalize this counter sale?', document: 'Counter sale invoice', party: a.customer, figures: paymentFigures(a.total, a.payment), lines: orderLines(a.lines), confirmLabel: 'Finalize sale' };
}

/** Settling a verified counter pickup: its invoice and receipt go to Tally. */
export function counterCompleteReview(a: { orderNo: string; customer: string; total: number; payment: CounterPayment }): Review {
  return { title: `Take payment for ${a.orderNo}?`, document: `Counter pickup ${a.orderNo}`, party: a.customer, figures: paymentFigures(a.total, a.payment), confirmLabel: 'Record payment' };
}

/** A payment against old bills: each bill settled, with what it still owes after. */
export function collectionReview(a: { customer: string; payment: CounterPayment; total: number; bills: readonly { ref: string | null; amount: number; pending: number }[] }): Review {
  return {
    title: 'Record this payment?',
    document: 'Customer receipt',
    party: a.customer,
    figures: paymentFigures(a.total, a.payment),
    lines: a.bills.map((b) => ({ label: billRefText(b.ref), value: formatINR(b.amount), detail: `Balance after ${formatINR(Math.max(0, Math.round((b.pending - b.amount) * 100) / 100))}` })),
    confirmLabel: 'Record payment',
  };
}

/** A credit note's amount on account set against the customer's open bills, oldest first. */
export function setOffReview(a: { cnNo: string | null; customer?: string; onAccount: number }): Review {
  const doc = a.cnNo ? `Credit note ${a.cnNo}` : 'Credit note';
  return {
    title: `Set ${doc} against open bills?`,
    document: doc,
    party: a.customer,
    figures: [{ label: 'On account, to set off', value: formatINR(a.onAccount) }],
    lines: [{ label: 'Against the open bills, oldest first' }],
    confirmLabel: 'Set against bills',
  };
}

/** Raising a credit note: issued at once (to Tally), or sent to the supervisor first. */
export function creditNoteReview(a: { kind: string; customer?: string; invoiceNo?: string | null; total: number; lineCount: number; waits: boolean; refund: boolean; withoutReference?: boolean }): Review {
  // A note without reference (0.2.0 D2-52) has no lines: it says it carries no GST instead
  const figures: FinalFigure[] = [{ label: 'Credit note total', value: formatINR(a.total) }, a.withoutReference ? { label: 'GST', value: 'None: it reduces the balance only' } : { label: 'Lines', value: String(a.lineCount) }];
  if (a.invoiceNo) figures.splice(1, 0, { label: 'Against invoice', value: a.invoiceNo });
  if (a.refund) figures.push({ label: 'Paid back', value: 'In cash, after the supervisor approves' });
  return {
    title: a.waits ? 'Send this credit note to the supervisor?' : 'Issue this credit note?',
    document: a.kind,
    party: a.customer,
    figures,
    // Waiting for the supervisor, it is not in Tally yet; issued, it is
    tally: !a.waits,
    confirmLabel: a.waits ? 'Send to the supervisor' : 'Issue credit note',
  };
}

/** An order submitted to the godown (or a submitted order's changes saved): it goes to inventory, not to Tally. */
export function orderSubmitReview(a: { orderNo?: string | null; customer: string; total: number; lines: readonly OrderReviewLine[]; editing: boolean }): Review {
  const doc = a.orderNo ? `Order ${a.orderNo}` : 'New order';
  return {
    title: a.editing ? `Save the changes to ${doc}?` : 'Submit this order to inventory?',
    document: doc,
    party: a.customer,
    figures: [
      { label: 'Total', value: formatINR(a.total) },
      { label: 'Lines', value: String(a.lines.length) },
    ],
    lines: orderLines(a.lines),
    tally: false,
    confirmLabel: a.editing ? 'Save changes' : 'Submit to inventory',
  };
}

/**
 * 0.2.0 piece 13a: a collection receipt's undo (the receipt and payment wording 9d left for this piece). The receipt, the
 * customer, the amount and its modes, the reason, and each bill it settled that reopens with what goes back on it; the fixed
 * Tally line follows (its Cancel goes to Tally, and the ERP changes only when Tally confirms).
 */
export function reverseReceiptReview(r: {
  receiptNo: string | null;
  customer: string;
  total: number;
  components: readonly { mode: TenderMode; amount: number }[];
  allocations: readonly { ref: string | null; amount: number }[];
  reason: string;
}): Review {
  const byMode = new Map<TenderMode, number>();
  for (const c of r.components) byMode.set(c.mode, (byMode.get(c.mode) ?? 0) + c.amount);
  const figures: FinalFigure[] = [{ label: 'Amount', value: formatINR(r.total) }];
  for (const [mode, amount] of byMode) figures.push({ label: tenderLabel(mode), value: formatINR(amount) });
  figures.push({ label: 'Reason', value: r.reason.trim() });
  return {
    title: `Reverse ${namedDoc('receipt', r.receiptNo)}?`,
    document: namedDoc('Receipt', r.receiptNo),
    party: r.customer,
    figures,
    lines: r.allocations.map((a) => ({ label: billRefText(a.ref), value: formatINR(a.amount), detail: 'Reopens: this goes back on the bill' })),
    confirmLabel: 'Reverse receipt',
  };
}
