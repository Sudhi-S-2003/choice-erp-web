// D2-50: the reviews `confirmFinal` shows before the trip's own posts on the phone desks: the driver's start, delivery with
// its collection, and close (RunSheet.tsx, StopDelivery.tsx, TripEnd.tsx), and the gate's load sign-off (security/LoadCheck.tsx).
// Pure, so the figures each one shows are tested (finalReviewsDriver.test.ts). A delivery's collection becomes a receipt that
// goes to Tally; the start, the close and the sign-off stay in the ERP (`tally: false`).
import { countOf, formatINR, formatKm } from '../../lib/format';
import { invoiceNos, orderLabel, severalInvoices, type InvoicedOrder } from '../../domain/orderInvoices';
import type { FinalFigure, FinalRequest } from '../../store/confirm';

type Review = Omit<FinalRequest, 'send'>;

export function startTripReview(v: { tripNumber: string; regNumber: string; odometer: number; yard: string; stops: number }): Review {
  return {
    title: `Start ${v.tripNumber}?`,
    document: `Trip ${v.tripNumber}`,
    party: v.regNumber,
    figures: [
      { label: 'Starting odometer', value: `${formatKm(v.odometer)} km` },
      { label: 'Taken from', value: v.yard },
      { label: 'Stops', value: String(v.stops) },
    ],
    tally: false,
    confirmLabel: 'Begin delivery run',
  };
}

export interface CollectionPart {
  mode: 'CASH' | 'UPI' | 'CHEQUE';
  amount: number;
  reference?: string;
}

const MODE_WORD = { CASH: 'Cash', UPI: 'UPI', CHEQUE: 'Cheque' } as const;

/** The proof of delivery and what is collected: each mode and its amount, and the total against what was due. */
export function deliveryReview(v: InvoicedOrder & { invoiceNo: string | null; orderNo: string; customer: string; due: number; items: number; receiver: string; collection: readonly CollectionPart[] }): Review {
  const total = v.collection.reduce((s, c) => s + c.amount, 0);
  const figures: FinalFigure[] = [
    { label: 'Items', value: String(v.items) },
    { label: 'Received by', value: v.receiver.trim() },
    ...v.collection.map((c) => ({ label: c.mode === 'CHEQUE' && c.reference ? `Cheque ${c.reference}` : MODE_WORD[c.mode], value: formatINR(c.amount) })),
  ];
  if (v.collection.length > 0) figures.push({ label: 'Total collected', value: formatINR(total) });
  if (v.due > 0) figures.push({ label: 'Due', value: formatINR(v.due) });
  return {
    title: `Mark ${orderLabel(v)} delivered?`,
    document: invoiceNos(v) ? `${severalInvoices(v).length > 0 ? 'Invoices' : 'Invoice'} ${invoiceNos(v)}` : `Order ${v.orderNo}`,
    party: v.customer,
    figures,
    // A collection becomes a receipt in Tally; a delivery with nothing collected stays in the ERP
    tally: total > 0,
    confirmLabel: total > 0 ? 'Deliver and collect' : 'Mark delivered',
  };
}

export function closeTripReview(v: { tripNumber: string; endOdometer: number; distance: number | null; yard: string; delivered: number; stops: number; cash: number; upi: number; cheque: number; collector: string | null }): Review {
  return {
    title: `Close ${v.tripNumber}?`,
    document: `Trip ${v.tripNumber}`,
    figures: [
      { label: 'Ending odometer', value: `${formatKm(v.endOdometer)} km` },
      { label: 'This trip', value: v.distance != null ? `${formatKm(v.distance)} km` : 'Not known' },
      { label: 'Parked at', value: v.yard },
      { label: 'Delivered', value: `${v.delivered} of ${countOf(v.stops, 'stop')}` },
      { label: 'Cash to hand over', value: formatINR(v.cash) },
      ...(v.upi > 0 ? [{ label: 'UPI (in the bank)', value: formatINR(v.upi) }] : []),
      ...(v.cheque > 0 ? [{ label: 'Cheques to hand over', value: formatINR(v.cheque) }] : []),
      ...(v.cash > 0 || v.cheque > 0 ? [{ label: 'Hand to', value: v.collector ?? 'The billing counter' }] : []),
    ],
    tally: false,
    confirmLabel: 'Close trip',
  };
}

export function loadSignOffReview(v: { tripNumber: string; regNumber: string; orders: number; lines: number }): Review {
  return {
    title: `Sign off the load of ${v.tripNumber}?`,
    document: `Trip ${v.tripNumber}`,
    party: v.regNumber,
    figures: [
      { label: 'Orders on the truck', value: String(v.orders) },
      { label: 'Lines ticked', value: String(v.lines) },
    ],
    tally: false,
    confirmLabel: 'Sign off load check',
  };
}
