// One order, one tax invoice per godown: an order's invoices in words, and which of compliance's documents is whose. An order with one
// invoice reads exactly as it did: every helper answers with the order's own number.
import { describe, expect, it } from 'vitest';
import { allNumbered, docIdOfRow, documentsToCome, invoiceChoiceLabel, invoiceNos, invoiceOfOrder, invoicesToCome, namedInvoices, orderLabel, paidWords, papersOf, severalInvoices, type OrderInvoice } from './orderInvoices';

const invoice = (partNo: number, over: Partial<OrderInvoice> = {}): OrderInvoice => ({
  docId: partNo === 1 ? 'o1' : `doc-${partNo}`,
  partNo,
  partCount: 2,
  godownId: `g${partNo}`,
  godownName: partNo === 1 ? 'Godown 1 (Chackai)' : 'World Market',
  invoiceNo: `CW-1${partNo}`,
  value: partNo === 1 ? 7000 : 3000,
  irn: null,
  ewbNo: null,
  ...over,
});
const two = { orderNo: 'SO-1', invoiceNo: 'CW-11', invoices: [invoice(1), invoice(2)] };
const oneLeft = { orderNo: 'SO-1', invoiceNo: 'CW-11', invoices: [invoice(1), invoice(2, { invoiceNo: null })] };
const none = { orderNo: 'SO-1', invoiceNo: null, invoices: [invoice(1, { invoiceNo: null }), invoice(2, { invoiceNo: null })] };
const single = { orderNo: 'SO-1', invoiceNo: 'CW-11' };

describe('the invoices an order not invoiced yet will take', () => {
  it('one for each godown its lines leave from, when the book invoices so; else one', () => {
    expect([1, 2, 3].map((godownCount) => invoicesToCome({ godownCount }, true))).toEqual([1, 2, 3]);
    expect([1, 2, 3].map((godownCount) => invoicesToCome({ godownCount }, false))).toEqual([1, 1, 1]);
  });
  it('one when its godowns are not known (an outage, or an older service)', () => {
    for (const godownCount of [null, undefined, 0]) expect(invoicesToCome({ godownCount }, true)).toBe(1);
  });
  it('an e-Invoice only for a buyer with a GSTIN, as many as the invoices', () => {
    const orders = [
      { godownCount: 2, customer: { gstin: '32AZYPA1891L1ZX' } },
      { godownCount: 2, customer: { gstin: '' } },
      { godownCount: 1, customer: { gstin: '32AZYPA1891L1ZX' } },
    ];
    expect(documentsToCome(orders, true)).toEqual({ invoices: 5, einvoices: 3 });
    expect(documentsToCome(orders, false)).toEqual({ invoices: 3, einvoices: 2 });
    expect(documentsToCome([], true)).toEqual({ invoices: 0, einvoices: 0 });
  });
});

describe('an order with one invoice', () => {
  it('reads as it always did, whether the service lists its one invoice or not', () => {
    for (const o of [single, { ...single, invoices: [invoice(1, { partCount: 1 })] }]) {
      expect(severalInvoices(o)).toEqual([]);
      expect(invoiceNos(o)).toBe('CW-11');
      expect(orderLabel(o)).toBe('CW-11');
      expect(namedInvoices(o)).toBe('invoice CW-11');
      expect(allNumbered(o)).toBe(true);
      expect(paidWords(o, 'payment recorded')).toBe('CW-11: payment recorded; the invoice is ready to print.');
    }
  });

  it('with its number still to come, or none, is named by the order', () => {
    const waiting = { orderNo: 'SO-1', invoiceNo: null };
    expect(invoiceNos(waiting)).toBeNull();
    expect(orderLabel(waiting)).toBe('SO-1');
    expect(namedInvoices(waiting)).toBe('invoice (number pending from Tally)');
    expect(paidWords(waiting, 'counter sale paid')).toBe('SO-1: counter sale paid and invoiced. The invoice opens for printing as soon as Tally gives its number.');
  });
});

describe('an order with an invoice for each godown', () => {
  it('names every number', () => {
    expect(severalInvoices(two)).toHaveLength(2);
    expect(invoiceNos(two)).toBe('CW-11, CW-12');
    expect(orderLabel(two)).toBe('CW-11, CW-12');
    expect(namedInvoices(two)).toBe('invoices CW-11, CW-12');
    expect(paidWords(two, 'counter sale paid')).toBe('CW-11, CW-12: counter sale paid; the invoices are ready to print.');
  });

  it('says when one is still pending, and is not ready to print until each has its number', () => {
    expect(allNumbered(oneLeft)).toBe(false);
    expect(invoiceNos(oneLeft)).toBe('CW-11, 1 number pending from Tally');
    expect(paidWords(oneLeft, 'counter sale paid')).toBe('SO-1: counter sale paid and invoiced. Each invoice opens for printing as soon as Tally gives its number.');
    expect(invoiceNos(none)).toBeNull();
    expect(orderLabel(none)).toBe('SO-1');
    expect(namedInvoices(none)).toBe('2 invoices (numbers pending from Tally)');
  });

  it('labels each by its godown, as the order lines do, and by number', () => {
    expect(two.invoices.map(invoiceChoiceLabel)).toEqual(['Chackai · CW-11', 'World Market · CW-12']);
    expect(invoiceChoiceLabel(invoice(2, { invoiceNo: null, godownName: null }))).toBe('Invoice 2 · number pending from Tally');
  });

  it('says which of its order a credit note is against, and nothing for the only one', () => {
    expect(invoiceOfOrder({ orderNo: 'SO-1', partNo: 2, partCount: 2 })).toBe('Invoice 2 of 2 of SO-1');
    expect(invoiceOfOrder({ orderNo: 'SO-1', partNo: 1, partCount: 1 })).toBeNull();
    expect(invoiceOfOrder({ orderNo: 'SO-1' })).toBeNull();
  });
});

describe("each invoice's e-Invoice and e-Way Bill", () => {
  const e = (id: string, partNo: number | null, docNo: string | null = null) => ({ id, partNo, docNo });
  const w = (id: string, partNo: number | null, einvoiceId: string | null = null, docNo: string | null = null) => ({ id, partNo, einvoiceId, docNo });

  it('one invoice has one entry: what there is, or nothing', () => {
    expect(papersOf(single, [e('e1', 1)], [w('w1', 1)])).toEqual([{ invoice: null, e: e('e1', 1), w: w('w1', 1) }]);
    expect(papersOf(single, [], [])).toEqual([{ invoice: null, e: null, w: null }]);
    // An older service says no place: the first row, as before
    expect(papersOf(single, [e('e1', null, 'CW-11')], [w('w1', null)])).toEqual([{ invoice: null, e: e('e1', null, 'CW-11'), w: w('w1', null) }]);
  });

  it('several: each gets its own, whatever order the service lists them in, with no number needed', () => {
    const papers = papersOf(none, [e('doc-2', 2), e('e1', 1)], [w('w2', 2)]);
    expect(papers.map((p) => [p.invoice?.docId, p.e?.id, p.w?.id ?? null])).toEqual([
      ['o1', 'e1', null],
      ['doc-2', 'doc-2', 'w2'],
    ]);
  });

  it('an invoice whose documents may not be read is still listed', () => {
    expect(papersOf(two, [], []).map((p) => [p.invoice?.invoiceNo, p.e, p.w])).toEqual([
      ['CW-11', null, null],
      ['CW-12', null, null],
    ]);
  });

  it('an order that does not name its second invoice hides no document: the rows are shown, the first first', () => {
    const papers = papersOf(single, [e('doc-2', 2), e('e1', 1)], [w('w1', 1, 'e1'), w('w2', 2, 'doc-2')]);
    expect(papers.map((p) => [p.invoice, p.e?.id, p.w?.id])).toEqual([
      [null, 'e1', 'w1'],
      [null, 'doc-2', 'w2'],
    ]);
  });

  it("the PDF is asked for by the order's id for the first or only invoice, and by its own for another", () => {
    expect(docIdOfRow(e('e1', 1), 'o1')).toBe('o1');
    expect(docIdOfRow(e('e1', null), 'o1')).toBe('o1');
    expect(docIdOfRow(e('doc-2', 2), 'o1')).toBe('doc-2');
  });
});
