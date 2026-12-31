// One order, several tax invoices: the lines of an order that leaves from two or more godowns are invoiced godown by godown, each
// invoice with its own number, e-Invoice (IRN) and e-Way Bill, all on the same order. Here: an order's invoices, their numbers in one
// line of text, and which of compliance's documents belongs to which invoice.
//
// An order with one invoice has none of this (`severalInvoices` is empty): its screens read the order's own number, as always. The
// first invoice's id (`docId`) is the order's id; the others have an id of their own. Tally, the customer's bill, a credit note and the
// invoice's PDF go by it. An order is opened by its order id, never by a docId.
import { hasNumber, NUMBER_PENDING_IN_TEXT } from '../lib/docNo';
import { countOf } from '../lib/format';
import { shortGodown } from '../lib/godown';

/** One tax invoice of an order that has several. */
export interface OrderInvoice {
  /** What Tally, the bill, a credit note and the PDF know the invoice by. */
  docId: string;
  /** 1 for the first, of `partCount`. */
  partNo: number;
  partCount: number;
  godownId: string | null;
  godownName: string | null;
  /** Null while Tally has not numbered it. */
  invoiceNo: string | null;
  /** The invoice's own value, not the order's. */
  value: number;
  irn: string | null;
  ewbNo: string | null;
}

/** What is asked of an order here: its first invoice's number, and its invoices when there are several. */
export interface InvoicedOrder {
  invoiceNo?: string | null;
  invoices?: readonly OrderInvoice[];
}

const NONE: readonly OrderInvoice[] = [];

/** An order's invoices when it has two or more, the first first; empty for an order with one, or none yet. */
export const severalInvoices = (o: InvoicedOrder): readonly OrderInvoice[] => (o.invoices && o.invoices.length > 1 ? o.invoices : NONE);

/**
 * How many invoices an order not invoiced yet will take: one for each godown its lines leave from when the book invoices so
 * (Company.invoicePerGodown), else one. One too when its godowns are not known: compliance decides, this only words a screen.
 */
export const invoicesToCome = (o: { godownCount?: number | null }, perGodown: boolean): number => (perGodown ? Math.max(1, o.godownCount ?? 1) : 1);

/** The invoices, and the e-Invoices among them (a buyer with a GSTIN), that these orders will take. */
export function documentsToCome(orders: readonly { godownCount?: number | null; customer: { gstin?: string | null } }[], perGodown: boolean): { invoices: number; einvoices: number } {
  const total = (of: typeof orders) => of.reduce((n, o) => n + invoicesToCome(o, perGodown), 0);
  return { invoices: total(orders), einvoices: total(orders.filter((o) => o.customer.gstin)) };
}

/** Whether Tally has numbered every invoice of the order. */
export const allNumbered = (o: InvoicedOrder): boolean => {
  const all = severalInvoices(o);
  return all.length > 0 ? all.every((i) => hasNumber(i.invoiceNo)) : hasNumber(o.invoiceNo);
};

/**
 * Every invoice's number in one line: "CW-12", "CW-12, CW-13", or "CW-12, 1 number pending from Tally" while one has not come. Null
 * when there is no number at all.
 */
export function invoiceNos(o: InvoicedOrder): string | null {
  const all = severalInvoices(o);
  if (all.length === 0) return o.invoiceNo ?? null;
  const numbers = all.flatMap((i) => (hasNumber(i.invoiceNo) ? [i.invoiceNo] : []));
  if (numbers.length === 0) return null;
  const pending = all.length - numbers.length;
  return [...numbers, ...(pending > 0 ? [`${countOf(pending, 'number')} pending from Tally`] : [])].join(', ');
}

/** An order named in a line of text: by its invoice numbers, else by its order number. */
export const orderLabel = (o: InvoicedOrder & { orderNo: string }): string => invoiceNos(o) ?? o.orderNo;

/** The invoices named in a sentence: "invoice CW-12", "invoices CW-12, CW-13", or "2 invoices (numbers pending from Tally)". */
export function namedInvoices(o: InvoicedOrder): string {
  const all = severalInvoices(o);
  const numbers = invoiceNos(o);
  if (all.length === 0) return hasNumber(numbers) ? `invoice ${numbers}` : `invoice (${NUMBER_PENDING_IN_TEXT})`;
  return numbers === null ? `${all.length} invoices (numbers pending from Tally)` : `invoices ${numbers}`;
}

/** What the toast of a sale just paid says of its invoice: ready to print, or waiting for Tally's number. `paid`: "payment recorded". */
export function paidWords(o: InvoicedOrder & { orderNo: string }, paid: string): string {
  const several = severalInvoices(o).length > 0;
  return allNumbered(o)
    ? `${invoiceNos(o)}: ${paid}; ${several ? 'the invoices are' : 'the invoice is'} ready to print.`
    : `${o.orderNo}: ${paid} and invoiced. ${several ? 'Each invoice' : 'The invoice'} opens for printing as soon as Tally gives its number.`;
}

/** The godown an invoice's goods leave from, as the order's lines name it ("Chackai"); null when it is not known. */
export const invoiceGodown = (i: Pick<OrderInvoice, 'godownName'>): string | null => (i.godownName ? shortGodown(i.godownName) : null);

/** One of several invoices in a choice or an accessible name: "Chackai · CW-12", or "Chackai · number pending from Tally". */
export const invoiceChoiceLabel = (i: Pick<OrderInvoice, 'godownName' | 'invoiceNo' | 'partNo'>): string =>
  `${invoiceGodown(i) ?? `Invoice ${i.partNo}`} · ${hasNumber(i.invoiceNo) ? i.invoiceNo : NUMBER_PENDING_IN_TEXT}`;

/** "Invoice 1 of 2 of SO-12": which of its order's invoices a bill or a credit note is about; null for an order's only one. */
export const invoiceOfOrder = (i: { orderNo: string; partNo?: number | null; partCount?: number | null }): string | null =>
  i.partNo && i.partCount && i.partCount > 1 ? `Invoice ${i.partNo} of ${i.partCount} of ${i.orderNo}` : null;

// ---------------------------------------------------------------- compliance's documents of each invoice

/** An e-Invoice or e-Way Bill row as far as it says which invoice of its order it is of. */
interface DocumentRow {
  id: string;
  docNo?: string | null;
  partNo?: number | null;
}

/** The row of this invoice: by its place among the order's invoices, or by its number where the row does not say. */
export const rowOf = <R extends DocumentRow>(i: OrderInvoice, rows: readonly R[]): R | null =>
  rows.find((r) => (r.partNo ? r.partNo === i.partNo : hasNumber(r.docNo) && r.docNo === i.invoiceNo)) ?? null;

/** The invoice's id (docId) that an e-Invoice row is of: the order's for its first or only invoice, else the row's own. */
export const docIdOfRow = (r: DocumentRow, orderId: string): string => ((r.partNo ?? 1) > 1 ? r.id : orderId);

/** One invoice's papers: the order's own word of it (only when the order has several), its e-Invoice and its e-Way Bill. */
export interface InvoicePapers<E, W> {
  invoice: OrderInvoice | null;
  e: E | null;
  w: W | null;
}

/**
 * An order's papers, one entry per invoice, the first invoice first. An order with one invoice has one entry, whatever is missing from
 * it. When the order does not name every invoice compliance has (it was read before the second was made), the e-Invoice rows
 * themselves are shown, so none is hidden.
 */
export function papersOf<E extends DocumentRow, W extends DocumentRow & { einvoiceId?: string | null }>(o: InvoicedOrder, einvoices: readonly E[], eways: readonly W[]): InvoicePapers<E, W>[] {
  const several = severalInvoices(o);
  if (several.length === 0 && einvoices.length <= 1) return [{ invoice: null, e: einvoices[0] ?? null, w: eways[0] ?? null }];
  const own = several.map((invoice) => ({ invoice, e: rowOf(invoice, einvoices), w: rowOf(invoice, eways) }));
  if (einvoices.every((e) => own.some((p) => p.e === e))) return own;
  return [...einvoices].sort((a, b) => (a.partNo ?? 0) - (b.partNo ?? 0)).map((e) => ({ invoice: own.find((p) => p.e === e)?.invoice ?? null, e, w: eways.find((w) => w.einvoiceId === e.id) ?? null }));
}
