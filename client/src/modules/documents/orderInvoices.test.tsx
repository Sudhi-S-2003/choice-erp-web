// One order, one tax invoice per godown, on the screens: order detail lists every invoice with its godown, number, value, e-Invoice and
// e-Way Bill and opens each one's own PDF; the invoice dialog switches between them; the driver's stop and the credit-note picker name
// each. An order with one invoice is drawn as before. Rendered on the server (no DOM) with the reads' answers put in the cache.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureClient } from '../../api/client';
import type { ApiInvoicePart } from '../../api/invoiceParts';
import { toTripView } from '../../api/logisticsViews';
import type { ApiTripDetail } from '../../api/logistics';
import { setConfigForTests } from '../../config';
import type { OrderView } from '../../domain/views';
import { LIVE } from '../../hooks/useApi';
import { useLogisticsActions, type LogisticsActions } from '../../hooks/useLogisticsActions';
import { NewCreditNote } from '../billing/CreditNotes';
import { ManifestModal } from '../billing/DispatchBoard';
import { OrderDetailModal } from '../billing/OrderDetail';
import { InvoiceModal } from '../billing/shared';
import { deliveryReview } from '../driver/driverReviews';
import RunSheet from '../driver/RunSheet';
import StopDelivery from '../driver/StopDelivery';
import { whyNoEInvoice, whyNoEwayBill } from './noPaper';
import { einvoiceLookOf } from './StatutoryDialogs';
import { EINVOICES, EWAY_BILLS, INVOICES, invoicesOf, missingLines, papersFor } from './TripDocuments';
import { isNoPaper } from './tripSet';

const session = vi.hoisted(() => ({ state: { me: { id: 'u1', fullName: 'Test', username: 'u1', roles: [] } as unknown, activeCompany: 'CTL' as string | null, permissions: new Set<string>() as ReadonlySet<string> } }));
vi.mock('../../auth/session', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../auth/session')>();
  const useSession = Object.assign(<T,>(select: (s: typeof session.state) => T) => select(session.state), { getState: () => session.state, subscribe: () => () => undefined });
  return { ...real, useSession };
});
const realError = console.error;
const quiet = vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
  if (!String(args[0]).includes('useLayoutEffect does nothing on the server')) realError(...args);
});
afterAll(() => quiet.mockRestore());

let qc: QueryClient;
const cached = (key: unknown[], data: unknown) => qc.setQueryData([LIVE, 'CTL', ...key], data);
const render = (node: ReactNode, at = '/') =>
  renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[at]}>{node}</MemoryRouter>
    </QueryClientProvider>,
  ).replace(/<!-- -->/g, '');
const times = (html: string, words: string) => html.split(words).length - 1;
/** Every request of the test answered here, by its address. */
const answering = (data: (url: string) => unknown) => {
  setConfigForTests({ apiBaseUrl: '/api' });
  configureClient({ activeCompany: () => 'CTL' });
  vi.stubGlobal('fetch', async (url: string) => new Response(JSON.stringify({ success: true, data: data(url), timestamp: '' }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
};
afterEach(() => vi.unstubAllGlobals());

const part = (partNo: number, over: Partial<ApiInvoicePart> = {}): ApiInvoicePart => ({
  docId: partNo === 1 ? 'o1' : 'doc-2',
  partNo,
  partCount: 2,
  godownId: `g${partNo}`,
  godownName: partNo === 1 ? 'Chackai' : 'World Market',
  invoiceNo: `CW-1${partNo}`,
  grandTotal: partNo === 1 ? 7000 : 3000,
  ...over,
});
const order = {
  id: 'o1', companyId: 'CTL', orderNo: 'SO-1', invoiceNo: 'CW-11', customerId: 'c1', customerName: 'ABC Foods', status: 'DELIVERED', priority: 'STANDARD', wantedBy: '2026-12-30', deliveryRequired: true,
  priceLevel: 'RETAIL', channel: 'INSTITUTIONAL', paymentMode: 'CREDIT', placeOfSupply: '32', placeOfSupplyLabel: 'Kerala', isInterState: false, subtotal: 9000, cgstAmount: 500, sgstAmount: 500, igstAmount: 0,
  extraCharges: 0, discountAmount: 0, roundOff: 0, grandTotal: 10000, amountReceived: 0, creditAmount: 10000, creditReasons: [], priceHoldReasons: [], discrepancyReasons: [], items: [], receipts: [],
  invoicedAt: '2026-12-30T05:00:00Z', invoiceDate: '2026-12-30', collectable: 0, editable: false, onLoadingTruck: false, ewayBillRequired: true, creditAllowanceId: null, creditAllowanceAmount: 0, allowance: null,
  createdAt: '2026-12-30T04:00:00Z', updatedAt: '2026-12-30T05:00:00Z',
};
const einvoice = (id: string, partNo: number) => ({ id, orderId: 'o1', partNo, docType: 'INV', docNo: `CW-1${partNo}`, status: 'GENERATED', invoiceDate: '2026-12-30', invoicedAt: '2026-12-30T05:00:00Z', invoiceValue: 1, irn: `irn-of-part-${partNo}`, attempts: 1, isSandbox: true });
const eway = (id: string, partNo: number) => ({ id, orderId: 'o1', partNo, docNo: `CW-1${partNo}`, status: 'ACTIVE', ewbNo: `33100000000${partNo}`, isSandbox: true });
const documents = (einvoices: unknown[], eways: unknown[]) => cached(['statutory-docs', 'o1'], { einvoices, eways, einvoiceError: null, ewayError: null });

beforeEach(() => {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  session.state = { ...session.state, permissions: new Set(['*', 'customer:credit_note_raise']) };
});

describe('order detail with an invoice for each godown', () => {
  const open = (invoices: ApiInvoicePart[] | undefined, over: object = {}) => {
    cached(['order', 'o1'], { ...order, ...over, invoices });
    return render(<OrderDetailModal orderId="o1" onClose={() => undefined} />);
  };

  it('lists both: godown, number, value, e-Invoice and e-Way Bill, each under its own heading', () => {
    documents([einvoice('doc-2', 2), einvoice('e1', 1)], [eway('w2', 2), eway('w1', 1)]);
    const out = open([part(1), part(2)]);
    expect(out).toContain('2 invoices on this order');
    const [first, second] = out.split('<h3').slice(1);
    for (const words of ['Chackai', 'CW-11', '₹7,000.00', 'irn-of-part-1', '331000000001']) expect(first).toContain(words);
    for (const words of ['World Market', 'CW-12', '₹3,000.00', 'irn-of-part-2', '331000000002']) expect(second).toContain(words);
    expect(first).not.toContain('CW-12');
    expect(second).not.toContain('irn-of-part-1');
    // Each its own PDFs, and its own credit note in place of the footer's one
    expect(times(out, 'Tax invoice PDF')).toBe(2);
    expect(times(out, 'e-Way Bill PDF')).toBe(2);
    expect(out).toContain('aria-label="Credit note against CW-12"');
    expect(times(out, 'Credit note</button>')).toBe(2);
    expect(out).toContain('Released with invoices CW-11, CW-12');
    expect(out).toContain('Invoices &amp; receipts');
  });

  it('one still waiting for its number says so, and only its print waits', () => {
    documents([{ ...einvoice('e1', 1) }, { ...einvoice('doc-2', 2), docNo: null, irn: null, status: 'PENDING_RETRY' }], []);
    const [first, second] = open([part(1), part(2, { invoiceNo: null })]).split('<h3').slice(1);
    expect(first).not.toContain('data-number-pending');
    expect(first).not.toContain('data-waits-for');
    expect(second).toContain('data-number-pending');
    expect(second).toContain('data-waits-for');
    expect(second).toContain('e-Invoice of the World Market invoice (number pending from Tally): details and cancel');
  });

  it('someone who may not read the e-Invoices still sees every invoice with its number and value', () => {
    session.state = { ...session.state, permissions: new Set(['order:read', 'billing:invoices:read']) };
    const out = open([part(1), part(2)]);
    for (const words of ['Chackai', 'CW-11', '₹7,000.00', 'World Market', 'CW-12', '₹3,000.00']) expect(out).toContain(words);
    expect(times(out, 'Tax invoice PDF')).toBe(2);
  });

  it('an order with one invoice is drawn the same whether or not the service lists it, with nothing of the new list', () => {
    documents([einvoice('e1', 1)], [eway('w1', 1)]);
    const before = open(undefined);
    expect(open([part(1, { partCount: 1, grandTotal: 10000 })])).toBe(before);
    for (const words of ['CW-11', 'irn-of-part-1', '331000000001', 'Invoice &amp; receipts', 'Released with invoice CW-11']) expect(before).toContain(words);
    expect(before).not.toContain('invoices');
    expect(before).not.toContain('<h3');
    expect(times(before, 'Tax invoice PDF')).toBe(1);
    expect(times(before, 'Credit note</')).toBeGreaterThan(0);
  });
});

describe('the invoice dialog', () => {
  const view = (invoices?: OrderView['invoices']) => ({ id: 'o1', orderNo: 'SO-1', invoiceNo: 'CW-11', invoicedAt: '2026-12-30T05:00:00Z', receipts: [], invoices }) as unknown as OrderView;
  const invoice = (partNo: number, invoiceNo: string | null = `CW-1${partNo}`) => ({ docId: partNo === 1 ? 'o1' : 'doc-2', partNo, partCount: 2, godownId: null, godownName: partNo === 1 ? 'Chackai' : 'World Market', invoiceNo, value: 1, irn: null, ewbNo: null });

  it('offers each invoice by godown and number, the first at the start', () => {
    const out = render(<InvoiceModal order={view([invoice(1), invoice(2)])} onClose={() => undefined} />);
    expect(out).toContain('aria-label="Invoice"');
    expect(out).toContain('Chackai · CW-11');
    expect(out).toContain('World Market · CW-12');
    expect(out).toMatch(/aria-pressed="true"[^>]*>Chackai · CW-11/);
    expect(out).toContain('Preparing the PDF');
  });

  it('with one invoice there is no switch', () => {
    const out = render(<InvoiceModal order={view()} onClose={() => undefined} />);
    expect(out).not.toContain('aria-label="Invoice"');
    expect(out).toContain('CW-11');
  });
});

const stop = (invoices: ApiInvoicePart[] | null) => ({
  stopId: 's1', orderId: 'o1', orderNo: 'SO-1', priority: 1, status: 'PENDING', customer: { id: 'c1', name: 'ABC Foods', phone: '0471', address: 'MG Road' }, paymentMode: 'CREDIT', grandTotal: 10000, extraCharges: 0,
  collectable: 0, invoiceNo: 'CW-11', invoicedAt: '2026-12-30T05:00:00Z', irn: null, ewbNo: null, lines: [], pod: null, invoices,
});
const trip = (invoices: ApiInvoicePart[] | null) => ({
  tripId: 't1', tripNumber: 'TRIP-1', companyId: 'CTL', status: 'OUT_FOR_DELIVERY', vehicle: { id: 'v1', regNumber: 'KL-01', model: 'Ace', payloadCapacity: 1, currentOdometer: 1 }, driverId: 'u1', routeName: 'A',
  startOdometer: 1, endOdometer: null, totalDistance: null, yardMismatch: false, cashCollected: 0, chequeTotal: 0, cheques: [], removedStops: [], stops: [stop(invoices)], createdAt: '2026-12-30T04:00:00Z',
});

describe("a released trip's documents", () => {
  const views = (invoices: ApiInvoicePart[] | null) => toTripView({ ...trip(invoices), status: 'STAGED' } as unknown as ApiTripDetail);

  it('every invoice of a stop is counted and listed with its godown, its IRN and its e-Way Bill', () => {
    const out = render(<ManifestModal trip={views([part(1, { irn: 'x'.repeat(58) + 'abc111', ewbNo: '331000000001' }), part(2, { ewayBillNeeded: true })])} onClose={() => undefined} />);
    expect(out).toContain('for 2 invoices');
    const [first, second] = out.slice(out.indexOf('e-Invoice and e-Way Bill by stop')).split('<li').slice(1);
    for (const words of ['CW-11', 'ABC Foods · Chackai', '…abc111', 'e-Way Bill 331000000001']) expect(first).toContain(words);
    for (const words of ['CW-12', 'ABC Foods · World Market', 'No e-Invoice', 'e-Way Bill needed, not generated']) expect(second).toContain(words);
  });

  it('a stop with one invoice is counted as a stop, with no godown said', () => {
    const out = render(<ManifestModal trip={views(null)} onClose={() => undefined} />);
    expect(out).toContain('for its one invoiced stop');
    expect(out).toContain('>ABC Foods</span>');
  });

  it("the printed set holds each invoice's own papers: its PDF by its own id, its e-Invoice and e-Way Bill by its place on the order", async () => {
    answering((url) => ({ items: url.includes('/eway-bills') ? [eway('w2', 2)] : [einvoice('doc-2', 2), einvoice('e1', 1)], pagination: { limit: 50 }, nextCursor: null }));
    const kinds = [INVOICES, EINVOICES, EWAY_BILLS];
    const papers = papersFor(invoicesOf(views([part(1), part(2)]).orders), kinds);
    expect(papers.map((p) => [p.group, p.label, p.customer])).toEqual([...Array(3).fill(['o1', 'CW-11', 'ABC Foods · Chackai']), ...Array(3).fill(['doc-2', 'CW-12', 'ABC Foods · World Market'])]);
    expect((await Promise.all(papers.map((p) => p.find()))).map((d) => (isNoPaper(d) ? null : d.docKey))).toEqual(['invoice:o1:ALL', 'einvoice:e1', null, 'invoice:doc-2:ALL', 'einvoice:doc-2', 'eway-bill:w2']);
    // One invoice: found by the order, the first row of each, as before
    const one = papersFor(invoicesOf(views(null).orders), kinds);
    expect(one.map((p) => [p.group, p.label, p.customer])).toEqual(Array(3).fill(['o1', 'CW-11', 'ABC Foods']));
    expect(await one[0].find()).toMatchObject({ docKey: 'invoice:o1:ALL' });
  });

  it('a paper there is none of says its own reason: what is due comes first, by invoice number; what is not needed is counted', () => {
    const row = { status: 'NOT_APPLICABLE', errorText: null, lastError: null };
    const none = (label: string, one: string, no: ReturnType<typeof whyNoEInvoice>) => ({ paper: { group: label, label, one, find: async () => no }, no });
    const lines = missingLines(
      [
        none('CW-1', 'e-Invoice', whyNoEInvoice(row)),
        none('CW-2', 'e-Invoice', whyNoEInvoice(row)),
        none('CW-3', 'e-Invoice', whyNoEInvoice({ ...row, status: 'DEAD_LETTER', errorText: 'The pincode is wrong.' })),
        none('CW-1', 'e-Way Bill', whyNoEwayBill(undefined)),
      ],
      'stop',
    );
    expect(lines).toEqual([
      { due: true, text: 'CW-3 has no e-Invoice: the registration failed (The pincode is wrong); try again in e-Invoices & e-Way Bills.' },
      { due: false, text: '2 stops have no e-Invoice: not needed, the customer has no GSTIN.' },
      { due: false, text: '1 stop has no e-Way Bill: not needed (under the value that needs one, or brought in from Tally).' },
    ]);
    expect(whyNoEInvoice({ ...row, status: 'PENDING_RETRY' })).toEqual({ why: 'waiting to register with the GST portal', due: true });
    expect(whyNoEwayBill({ ...row, status: 'PENDING_RETRY', waitingFor: 'IRN' }).due).toBe(true);
    // The register's status gives the same reason; Tally's comes before the GSTIN, which the buyer may well have
    expect(einvoiceLookOf({ origin: 'TALLY' }).NOT_APPLICABLE.label).toBe('Not needed (from Tally)');
    expect(einvoiceLookOf({ billOfSupply: true }).NOT_APPLICABLE.label).toBe('Not needed (bill of supply)');
    expect(einvoiceLookOf({}).NOT_APPLICABLE.label).toBe('Not needed (no buyer GSTIN)');
  });

  it("a release and an added stop answer every invoice of the order, on the order's id", async () => {
    let actions: LogisticsActions | undefined;
    const Probe = () => ((actions = useLogisticsActions()), null);
    render(<Probe />);
    const invoices = [part(1, { irn: 'IRN-1', ewbNo: '1' }), part(2, { invoiceNo: null })];
    answering((url) =>
      url.endsWith('/release')
        ? { tripId: 't1', tripNumber: 'TRIP-1', vehicleReg: 'KL-01', status: 'STAGED', generatedInvoices: [{ orderId: 'o1', invoiceNo: 'CW-11', irn: 'IRN-1', ewbNo: '1', invoices }, { orderId: 'o2', invoiceNo: 'CW-20', irn: null, ewbNo: null }] }
        : { tripNumber: 'TRIP-1', orderNo: 'SO-1', stop: 2, invoiceNo: 'CW-11', irn: 'IRN-1', ewbNo: '1', reused: false, invoices },
    );
    expect((await actions!.releaseTrip('t1', 'u1')).generatedInvoices).toEqual([
      { orderId: 'o1', invoiceNo: 'CW-11', irn: 'IRN-1', ewbNo: '1' },
      { orderId: 'o1', invoiceNo: null, irn: null, ewbNo: null },
      { orderId: 'o2', invoiceNo: 'CW-20', irn: null, ewbNo: null },
    ]);
    expect((await actions!.addStop('t1', { orderId: 'o1', reason: 'r' }, 'u1')).invoices).toHaveLength(2);
  });
});

describe("the driver's stop with two invoices", () => {
  const driver = (invoices: ApiInvoicePart[] | null) => {
    cached(['driver-trips', 'u1'], [trip(invoices)]);
    const at = '/driver/stops/o1';
    return { sheet: render(<RunSheet />), stop: render(<Routes><Route path="/driver/stops/:id" element={<StopDelivery />} /></Routes>, at) };
  };

  it('names both on the run sheet and the stop, and asks for both signed papers in the one photo', () => {
    const out = driver([part(1), part(2)]);
    expect(out.sheet).toContain('CW-11, CW-12');
    expect(out.stop).toContain('aria-label="2 invoices"');
    for (const words of ['CW-11', 'Chackai', 'CW-12', 'World Market', 'Capture all 2 signed &amp; stamped invoices in one photo', 'ake the photo of the signed invoices']) expect(out.stop).toContain(words);
  });

  it('a stop with one reads as before', () => {
    const out = driver(null);
    expect(out.sheet).toContain('CW-11');
    expect(out.stop).toContain('CW-11');
    expect(out.stop).toContain('Photo of signed &amp; stamped invoice');
    expect(out.stop).not.toContain('invoices');
  });

  it('the review before the delivery names each invoice', () => {
    const base = { orderNo: 'SO-1', customer: 'ABC Foods', due: 0, items: 2, receiver: 'Raj', collection: [] };
    const invoices = [part(1), part(2)].map((p) => ({ ...p, godownId: null, godownName: null, invoiceNo: p.invoiceNo!, value: 1, irn: null, ewbNo: null }));
    expect(deliveryReview({ ...base, invoiceNo: 'CW-11', invoices })).toMatchObject({ title: 'Mark CW-11, CW-12 delivered?', document: 'Invoices CW-11, CW-12' });
    expect(deliveryReview({ ...base, invoiceNo: 'CW-11' })).toMatchObject({ title: 'Mark CW-11 delivered?', document: 'Invoice CW-11' });
    expect(deliveryReview({ ...base, invoiceNo: null })).toMatchObject({ title: 'Mark SO-1 delivered?', document: 'Order SO-1' });
  });
});

describe('the credit-note invoice picker', () => {
  const row = (id: string, invoiceNo: string, over: object = {}) => ({ id, orderId: 'o1', invoiceNo, orderNo: 'SO-1', invoicedAt: '2026-12-30T05:00:00Z', grandTotal: 3000, roomLeft: 3000, customer: { id: 'c1', name: 'ABC Foods' }, isCashSale: false, refundable: 0, openOnBill: 3000, discountAmount: 0, lineCount: 1, ...over });

  it('two invoices of one order are two choices, each saying which it is; an only invoice says nothing more', () => {
    cached(['creditable-invoices', ''], [row('o1', 'CW-11', { partNo: 1, partCount: 2 }), row('doc-2', 'CW-12', { partNo: 2, partCount: 2 }), row('o2', 'CW-20', { orderId: 'o2', orderNo: 'SO-2', partNo: 1, partCount: 1 })]);
    const page = render(<NewCreditNote />, '/billing/credit-notes/new');
    const out = page.slice(page.indexOf('aria-label="Invoices to credit"')).split('</ul>')[0];
    expect(times(out, 'role="option"')).toBe(3);
    expect(out).toContain('Invoice 1 of 2 of SO-1');
    expect(out).toContain('Invoice 2 of 2 of SO-1');
    expect(out).not.toContain('of SO-2');
  });

  it("opened on the second invoice, it reads that one's lines and says the note is against it alone", () => {
    cached(['invoice-for-credit', 'doc-2'], { ...row('doc-2', 'CW-12', { partNo: 2, partCount: 2 }), lines: [{ id: 'l1', itemId: 'i1', name: 'Rice', uom: 'Bag', qty: 3, rate: 1000, gstRate: 5, taxable: 3000, qtyLeft: 3, valueLeft: 3000 }] });
    const out = render(<NewCreditNote />, '/billing/credit-notes/new?order=doc-2');
    expect(out).toContain('CW-12');
    expect(out).toContain('Invoice 2 of 2 of SO-1: this credit note is against this invoice only.');
    expect(out).toContain('Rice');
  });
});
