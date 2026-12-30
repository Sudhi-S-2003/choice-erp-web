// The invoices of one order, one per godown its goods leave from, as order-sales (GET /orders, GET /orders/:id, the counter sale) and
// logistics (a trip's stops, the staging rows) answer them. Both send the same fields under the same names, each with some the other
// leaves out; an older service sends none of it, and logistics says nothing of an order with one invoice. The screens read
// domain/orderInvoices.ts OrderInvoice.
import { z } from 'zod';
import type { OrderInvoice } from '../domain/orderInvoices';
import type { OrderLookups } from './billingViews';

const text = z.string().nullish();

const InvoicePartSchema = z.object({
  docId: z.string(),
  partNo: z.number(),
  partCount: z.number(),
  godownId: text,
  godownName: text,
  /** Null while Tally has not numbered it. */
  invoiceNo: text,
  grandTotal: z.number(),
  irn: text,
  ewbNo: text,
  // Its e-Way Bill as a trip's stop says it (logistics.ts StopSchema): needed, its state, and for an issued one its validity
  ewayBillNeeded: z.boolean().nullish(),
  ewayStatus: text,
  ewayBillId: text,
  ewayValidUpto: text,
  ewayExtendableUntil: text,
  ewayExpired: z.boolean().nullish(),
});
export type ApiInvoicePart = z.infer<typeof InvoicePartSchema>;

/** An order's (or a stop's) `invoices`: absent from an older service, one entry for an order with one invoice. */
export const InvoicePartsSchema = z.array(InvoicePartSchema).nullish();

/**
 * `{ invoices }` for an order with several, the first invoice first; nothing for an order with one, whose screens read the order's own
 * number. A godown has the book's own name for it, as the order's lines do, else the answer's.
 */
export function toOrderInvoices(parts: readonly ApiInvoicePart[] | null | undefined, lookups: Pick<OrderLookups, 'godowns'> = {}): { invoices?: OrderInvoice[] } {
  if (!parts || parts.length < 2) return {};
  return {
    invoices: [...parts]
      .sort((a, b) => a.partNo - b.partNo)
      .map((p) => ({
        docId: p.docId,
        partNo: p.partNo,
        partCount: p.partCount,
        godownId: p.godownId ?? null,
        godownName: lookups.godowns?.get(p.godownId ?? '')?.name ?? p.godownName ?? null,
        invoiceNo: p.invoiceNo ?? null,
        value: p.grandTotal,
        irn: p.irn ?? null,
        ewbNo: p.ewbNo ?? null,
      })),
  };
}
