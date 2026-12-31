// D2-50: the reviews `confirmFinal` shows before the office cash, counter and trip posts (OfficeCash.tsx, CounterClosing.tsx,
// DispatchBoard.tsx, TripOverrides.tsx). Pure, so the figures each one shows are tested (finalReviewsCash.test.ts).
// Office cash vouchers and a trip's release (its invoices, e-Invoices and e-Way Bills) go to Tally; the counter's opening,
// closing and handovers stay in the ERP (`tally: false`).
import { freightAmounts, round2 } from '../../lib/calc';
import { countOf, formatINR, shortName } from '../../lib/format';
import type { FinalFigure, FinalLine, FinalRequest } from '../../store/confirm';
import { documentsToCome, invoicesToCome, orderLabel, severalInvoices } from '../../domain/orderInvoices';
import type { OrderView, TripView } from '../../domain/views';
import { isInvoiced, namedDoc } from '../../lib/docNo';

type Review = Omit<FinalRequest, 'send'>;

export function cashToMdReview(v: { amount: number; balance: number; note?: string }): Review {
  return {
    title: `Record ${formatINR(v.amount)} cash to the MD?`,
    document: 'Cash to the MD',
    party: 'Cash taken by MD',
    figures: [
      { label: 'Amount', value: formatINR(v.amount) },
      { label: 'Office cash after', value: formatINR(v.balance - v.amount) },
      ...(v.note?.trim() ? [{ label: 'Note', value: v.note.trim() }] : []),
    ],
    confirmLabel: 'Record cash to the MD',
  };
}

export function contraReview(v: { kind: string; amount: number; from?: string | null; to?: string | null; reference?: string }): Review {
  const figures: FinalFigure[] = [
    { label: 'Kind', value: v.kind },
    { label: 'From', value: v.from ?? 'Office cash' },
    { label: 'To', value: v.to ?? 'Office cash' },
    { label: 'Amount', value: formatINR(v.amount) },
  ];
  if (v.reference?.trim()) figures.push({ label: 'Reference', value: v.reference.trim() });
  return { title: `Record a contra of ${formatINR(v.amount)}?`, document: 'Contra', figures, confirmLabel: 'Record contra' };
}

/** A petty cash voucher; above the limit it only waits for the supervisor, so nothing goes to Tally yet. */
export function pettyReview(v: { head: string; paidTo: string; amount: number; note?: string; aboveLimit: boolean }): Review {
  return {
    title: v.aboveLimit ? `Send a petty cash voucher of ${formatINR(v.amount)} to the supervisor?` : `Pay ${formatINR(v.amount)} from office cash?`,
    document: 'Petty cash voucher',
    party: v.paidTo.trim(),
    figures: [
      { label: 'Expense head', value: v.head },
      { label: 'Amount', value: formatINR(v.amount) },
      ...(v.aboveLimit ? [{ label: 'Paid', value: 'After the supervisor approves' }] : []),
      ...(v.note?.trim() ? [{ label: 'Note', value: v.note.trim() }] : []),
    ],
    tally: !v.aboveLimit,
    confirmLabel: v.aboveLimit ? 'Send to the supervisor' : 'Pay voucher',
  };
}

/** The reversal of an office cash voucher: the review under its reason prompt. */
export function reverseVoucherReview(v: { voucherNo: string | null; amount: number; what: string }) {
  return { document: namedDoc('Voucher', v.voucherNo), party: v.what, figures: [{ label: 'Amount', value: formatINR(v.amount) }] };
}

/** `day`: the day's name when it is an earlier one, closed late. */
export function counterOpenReview(v: { counterId: string; float: number; day?: string }): Review {
  return {
    title: v.day ? `Open the counter for ${v.day}?` : 'Open the counter?',
    document: `Counter ${v.counterId}`,
    figures: [{ label: 'Change float counted', value: formatINR(v.float) }],
    tally: false,
    confirmLabel: 'Open counter',
  };
}

export function counterCloseReview(v: { counterId: string; float: number; expected: number; counted: number; variance: number; notes?: string; day?: string }): Review {
  return {
    title: `Close the counter for ${v.day ?? 'today'}?`,
    document: `Counter ${v.counterId}`,
    figures: [
      { label: 'Float set aside', value: formatINR(v.float) },
      { label: 'Expected', value: formatINR(v.expected) },
      { label: 'Counted, to office cash', value: formatINR(v.counted) },
      { label: v.variance === 0 ? 'Variance' : v.variance < 0 ? 'Shortage' : 'Excess', value: v.variance === 0 ? 'Balanced' : formatINR(Math.abs(v.variance)) },
      ...(v.notes?.trim() ? [{ label: 'Note', value: v.notes.trim() }] : []),
    ],
    tally: false,
    confirmLabel: 'Close counter',
  };
}

export function handoverReview(v: { tripNumber: string; from: string; expected: number; amount: number; cheques: number; chequeTotal: number; note?: string }): Review {
  const diff = Math.round((v.amount - v.expected) * 100) / 100;
  return {
    title: `Receive ${formatINR(v.amount)} from ${v.from}?`,
    document: `Trip ${v.tripNumber}`,
    party: v.from,
    figures: [
      { label: 'Cash received', value: formatINR(v.amount) },
      ...(diff !== 0 ? [{ label: diff < 0 ? 'Short' : 'Over', value: formatINR(Math.abs(diff)) }] : []),
      ...(v.cheques > 0 ? [{ label: countOf(v.cheques, 'cheque'), value: formatINR(v.chequeTotal) }] : []),
      ...(diff !== 0 && v.note?.trim() ? [{ label: 'Note', value: v.note.trim() }] : []),
    ],
    tally: false,
    confirmLabel: 'Receive',
  };
}

const stopLine = (o: OrderView, toCome: number): FinalLine => ({
  label: `${o.tripStopPriority}. ${orderLabel(o)} · ${o.customer.name}`,
  value: formatINR(o.grandTotal),
  detail: !isInvoiced(o) && toCome > 1 ? `${toCome} invoices, one for each godown${o.paymentMode === 'CREDIT' ? '; credit: charged to account' : ''}` : severalInvoices(o).length > 0 ? 'Keeps its invoices; the Part B of each e-Way Bill moves to this vehicle' : isInvoiced(o) ? 'Keeps its invoice; e-Way Bill Part B moves to this vehicle' : o.paymentMode === 'CREDIT' ? 'Credit: charged to account' : undefined,
});

/**
 * A trip's release: it mints the invoices, e-Invoices and e-Way Bills of the orders not invoiced yet. `perGodown`: an order from several
 * godowns takes an invoice for each (Company.invoicePerGodown).
 */
export function tripReleaseReview(t: Pick<TripView, 'tripNumber' | 'routeName' | 'orders'> & { vehicle: { regNumber: string }; driver: { fullName: string } }, perGodown: boolean): Review {
  const fresh = t.orders.filter((o) => !isInvoiced(o));
  const toCome = documentsToCome(fresh, perGodown);
  return {
    title: `Release ${t.tripNumber}?`,
    document: `Trip ${t.tripNumber}`,
    party: `${t.vehicle.regNumber} · ${shortName(t.driver.fullName)}`,
    figures: [
      { label: 'Stops', value: String(t.orders.length) },
      { label: 'New tax invoices', value: String(toCome.invoices) },
      { label: 'e-Invoices', value: String(toCome.einvoices) },
      { label: 'Invoice total', value: formatINR(fresh.reduce((s, o) => s + o.grandTotal, 0)) },
    ],
    lines: t.orders.map((o) => stopLine(o, invoicesToCome(o, perGodown))),
    confirmLabel: 'Release trip',
  };
}

/** A stop added to a trip on the road: a new order is invoiced at once, a returned one keeps its invoice. */
export function addStopReview(v: { tripNumber: string; order: Pick<OrderView, 'orderNo' | 'invoiceNo' | 'invoices' | 'grandTotal' | 'paymentMode' | 'status' | 'godownCount'> & { isInterState?: boolean; customer: { name: string } }; freight: number; reason: string; perGodown: boolean }): Review {
  const returned = v.order.status === 'RETURNED_TO_DEPOT';
  const toCome = invoicesToCome(v.order, v.perGodown);
  // Freight is taxed at 18%, SAC 9965 (D2-52, piece 9e): its GST is shown beside it; compliance decides the invoice's value
  const f = freightAmounts(v.freight, !!v.order.isInterState);
  const freightTax = round2(f.cgstAmount + f.sgstAmount + f.igstAmount);
  return {
    title: `Add ${orderLabel(v.order)} to ${v.tripNumber}?`,
    document: `Trip ${v.tripNumber}`,
    party: v.order.customer.name,
    figures: [
      { label: 'Order', value: orderLabel(v.order) },
      { label: 'Invoice', value: !returned ? (toCome > 1 ? `${toCome} minted now, one for each godown` : 'Minted now') : severalInvoices(v.order).length > 0 ? 'Keeps its invoices' : 'Keeps its invoice' },
      { label: 'Value', value: formatINR(v.order.grandTotal) },
      ...(!returned && v.freight > 0 ? [{ label: 'Freight', value: formatINR(v.freight) }, { label: 'GST on freight (18%)', value: formatINR(freightTax) }] : []),
      { label: 'Payment', value: v.order.paymentMode === 'CREDIT' ? 'Credit' : `COD ${v.order.paymentMode}` },
      { label: 'Reason', value: v.reason.trim() },
    ],
    confirmLabel: 'Add stop',
  };
}
