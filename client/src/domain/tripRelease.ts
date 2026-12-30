// The release of a load-checked trip and the revoke of an order on it, in words (0.2.0 step 5-11b, D2-60): an order going out on
// an e-Way Bill that has expired holds the release (Extend inside the window, Revoke past it), an order invoiced by a release that
// did not finish is counted apart from the returned orders, and the services' refusals read as the desk reads them.

import { isApiError } from '../api/errors';
import { formatInstant, now as clock } from '../lib/time';
import { countOf, groupEwb } from '../lib/format';
import { EWB_EXTEND_HOURS_AFTER } from './statutory';
import type { GeneratedInvoice } from './dispatch';
import { invoiceNos, namedInvoices, severalInvoices, type InvoicedOrder } from './orderInvoices';
import type { StopDocuments } from './views';

/** A stop on the loading bay: its order and what the board says of its documents. */
export interface BayStop extends InvoicedOrder {
  id: string;
  orderNo: string;
  invoicedAt?: string | null;
}

/** An expired e-Way Bill on a stop, and the way out: Extend until `extendableUntil`, or (past it) Revoke. */
export interface ExpiredOnStop {
  orderId: string;
  orderNo: string;
  ewayBillId: string | null;
  ewbNo: string | null;
  validUpto: string | null;
  extendableUntil: string | null;
  canExtend: boolean;
}

/** The stops whose e-Way Bill has expired (the board's ewayExpired), each with whether it can still be extended now. */
export function expiredOnStops(orders: readonly BayStop[], docs: Record<string, StopDocuments | undefined>, now: Date = clock()): ExpiredOnStop[] {
  return orders.flatMap((o) => {
    const own = docs[o.id];
    // An order invoiced godown by godown has a bill for each: every one that has expired holds the release
    return (own?.invoices ?? (own ? [own] : [])).flatMap((d) => {
      if (!d.ewayExpired) return [];
      const until = d.ewayExtendableUntil ? new Date(d.ewayExtendableUntil) : null;
      return [{ orderId: o.id, orderNo: o.orderNo, ewayBillId: d.ewayBillId ?? null, ewbNo: d.ewbNo ?? null, validUpto: d.ewayValidUpto ?? null, extendableUntil: d.ewayExtendableUntil ?? null, canExtend: !!until && now.getTime() <= until.getTime() }];
    });
  });
}

/** The badge's second line on a stop: "Extend by <time>", or why it cannot be. */
export function extendWords(x: Pick<ExpiredOnStop, 'canExtend' | 'extendableUntil'>): string {
  if (x.canExtend) return x.extendableUntil ? `Extend by ${formatInstant(x.extendableUntil)}` : 'Extend it now';
  return `Past the ${EWB_EXTEND_HOURS_AFTER}-hour window: revoke it from this trip`;
}

/** Why the Release button is held, or null when it is not: every expired bill named, with its way out. */
export function releaseHeldWords(expired: readonly ExpiredOnStop[]): string | null {
  if (expired.length === 0) return null;
  const each = expired.map((x) => `${x.orderNo}: its e-Way Bill${x.ewbNo ? ` ${groupEwb(x.ewbNo)}` : ''} expired${x.validUpto ? ` on ${formatInstant(x.validUpto)}` : ''}; ${x.canExtend ? `extend it by ${formatInstant(x.extendableUntil!)}, or revoke the order` : 'it can no longer be extended, so revoke the order: it goes back to the depot with its invoice (a new e-Way Bill cannot be made for the same invoice)'}.`);
  return `Release held. ${each.join(' ')}`;
}

/** An order on the bay that keeps an invoice: returned to the depot earlier, or invoiced by a release of this trip that did not finish. */
export function keptInvoices(orders: readonly BayStop[], docs: Record<string, StopDocuments | undefined>, invoiced: (o: BayStop) => boolean) {
  const earlier = orders.filter((o) => !!docs[o.id]?.invoicedByEarlierAttempt);
  const returned = orders.filter((o) => invoiced(o) && !docs[o.id]?.invoicedByEarlierAttempt);
  return { returned: returned.length, earlier: earlier.length };
}

/** The line under a trip on the bay about the invoices it keeps, or '' when none. */
export function keptInvoiceWords(kept: { returned: number; earlier: number }): string {
  const parts: string[] = [];
  if (kept.returned) parts.push(`${countOf(kept.returned, 'returned order')} keep their invoice; their e-Way Bill Part B moves to this vehicle.`);
  if (kept.earlier) parts.push(`${countOf(kept.earlier, 'order')} invoiced by an earlier release attempt keep${kept.earlier === 1 ? 's' : ''} its invoice and e-Way Bill; no new invoice.`);
  return parts.join(' ');
}

/** The orders these invoices are of, each once: an order invoiced godown by godown has several. */
const ordersOf = (invoices: readonly GeneratedInvoice[]) => new Set(invoices.map((g) => g.orderId)).size;

/** What a release did, for its one toast: new invoices, and apart, the returned orders and those an earlier attempt invoiced. */
export function releasedWords(r: { tripNumber: string; vehicleReg: string; generatedInvoices: readonly GeneratedInvoice[] }): string {
  const minted = r.generatedInvoices.filter((g) => !g.reused && !g.earlierAttempt);
  const returned = ordersOf(r.generatedInvoices.filter((g) => g.reused));
  const earlier = ordersOf(r.generatedInvoices.filter((g) => g.earlierAttempt));
  const irns = minted.filter((g) => g.irn).length;
  const ewb = minted.filter((g) => g.ewbNo).length;
  const extra = [
    returned ? `${countOf(returned, 'returned order')} keep their invoice, e-Way Bill Part B updated` : '',
    earlier ? `${countOf(earlier, 'order')} invoiced by an earlier release attempt went out on that invoice` : '',
  ].filter(Boolean);
  return `${r.tripNumber} released on ${r.vehicleReg}: ${countOf(minted.length, 'invoice')}, ${countOf(irns, 'e-Invoice')}, ${countOf(ewb, 'e-Way Bill')}${extra.length ? `; ${extra.join('; ')}` : ''}. The driver can start.`;
}

const detailOf = (e: { details: unknown }) => (typeof e.details === 'object' && e.details !== null ? (e.details as Record<string, unknown>) : {});

/**
 * The release's refusals as the desk reads them (useAction's `explain`); null leaves the service's own sentence. The release never
 * says the trip started: a refused release changed nothing.
 */
export function tripReleaseWords(e: Error): string | null {
  if (!isApiError(e)) return null;
  switch (e.code) {
    case 'EWAY_BILL_EXPIRED_ON_STOP': {
      const stops = Array.isArray(detailOf(e).stops) ? (detailOf(e).stops as Record<string, unknown>[]) : [];
      const held = stops.map((s) => ({
        orderId: String(s.orderId ?? ''),
        orderNo: String(s.orderNo ?? 'An order'),
        ewayBillId: typeof s.ewayBillId === 'string' ? s.ewayBillId : null,
        ewbNo: typeof s.ewbNo === 'string' ? s.ewbNo : null,
        validUpto: typeof s.validUpto === 'string' ? s.validUpto : null,
        extendableUntil: typeof s.extendableUntil === 'string' ? s.extendableUntil : null,
        canExtend: s.canExtend === true,
      }));
      return held.length ? `${releaseHeldWords(held)!.replace('Release held.', 'Not released; nothing new was invoiced.')}` : e.message;
    }
    case 'TRIP_RELEASING':
      return 'This trip is being released already: its invoices are being issued. Wait a moment; the board shows it released when it is done.';
    case 'TRIP_NOT_LOAD_CHECKED':
      return e.message || 'Security has not signed the load off yet: release it after the load check.';
    case 'TRIP_INVALID_STATE':
      return `${e.message} Nothing was released by this click.`;
    default:
      return null;
  }
}

/** The revoke's question and its answer, by whether the order keeps an invoice (returned, or invoiced by an unfinished release). */
export function revokeWords(o: BayStop & { customerName: string }, invoiced: boolean) {
  const several = severalInvoices(o).length > 0;
  const invoice = invoiceNos(o) ?? (several ? namedInvoices(o) : 'its invoice (number pending from Tally)');
  return invoiced
    ? {
        message: `${o.customerName}. It is invoiced as ${invoice}: it goes back to the depot with ${several ? 'those invoices' : 'that invoice'}, never deleted or used again. Send it out again later, or settle it with a credit note.`,
        done: `${o.orderNo} revoked from the truck; back at the depot, still invoiced as ${invoice}.`,
      }
    : { message: `${o.customerName}. It goes back to dispatch staging.`, done: `${o.orderNo} revoked from the truck; back in dispatch staging.` };
}

/** The revoke's refusals in words; null leaves the service's sentence (already in words). Never "the trip has started" for a trip at the gate. */
export function revokeRefusalWords(e: Error): string | null {
  if (!isApiError(e)) return null;
  switch (e.code) {
    case 'TRIP_RELEASING':
      return 'Its trip is being released: its invoices are being issued. Try again in a moment; once it is released, ask the supervisor to take the order off the truck.';
    case 'ORDER_INVALID_STATE':
      return `${e.message} The board reloads; look at the order again.`;
    default:
      return null;
  }
}
