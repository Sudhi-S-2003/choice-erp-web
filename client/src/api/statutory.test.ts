// Web 0.1.0 (26 Nov 2026): the statutory registers, actions and GST extras send what compliance-einvoice-service takes
// (paths, filters, bodies) and their answers pass the zod shapes; a wrong answer is refused, never shown half-read.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setConfigForTests } from '../config';
import { configureClient } from './client';
import { BOM } from '../lib/csv';
import { forgetPages } from './paging';
import { LIST_WORDS } from './errors';
import {
  cancelEInvoice,
  cancelEwayBill,
  downloadGstr1Csv,
  extendEwayBill,
  getEwayBill,
  getGstr2bMatch,
  getGstr3bSummary,
  importGstr2b,
  rematchGstr2b,
  listEInvoiceQueue,
  listEInvoices,
  listEwayBills,
  listEwayQueue,
  updateEwayVehicle,
} from './compliance';

let fetchMock: ReturnType<typeof vi.fn>;
const JSON_TYPE = { 'Content-Type': 'application/json' };
const init = (call = 0) => fetchMock.mock.calls[call][1] as RequestInit;
const sent = (call = 0) => JSON.parse(init(call).body as string);
const urlOf = (call = 0) => new URL(fetchMock.mock.calls[call][0] as string, 'http://localhost');
const answer = (data: unknown, status = 200) => fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ success: true, data, timestamp: '' }), { status, headers: JSON_TYPE }));
const refuse = (status: number, code: string, message: string, details?: unknown) =>
  fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ success: false, error: { code, message, details } }), { status, headers: JSON_TYPE }));

beforeEach(() => {
  setConfigForTests({ apiBaseUrl: '/api' });
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  configureClient({ activeCompany: () => 'CTL' });
  forgetPages();
});
afterEach(() => vi.unstubAllGlobals());

const page = (items: unknown[]) => ({ items, pagination: { totalItems: items.length, totalPages: 1, currentPage: 1, limit: 25, hasNextPage: false, hasPrevPage: false }, nextCursor: null });
const einvoice = { id: 'e1', orderId: 'o1', docType: 'INV', docNo: 'CTL/1/26-27', status: 'GENERATED', channel: 'RETAIL', buyerName: 'Hotel A', buyerGstin: '32ABCDE1234F1Z5', invoiceDate: '2026-11-25', invoicedAt: '2026-11-25T05:00:00.000Z', invoiceValue: 1180, taxableValue: 1000, cgst: 90, sgst: 90, igst: 0, irn: 'a'.repeat(64), ackNo: '1', ackDate: '2026-11-25T05:01:00.000Z', attempts: 1, isSandbox: true };
const eway = {
  id: 'w1',
  orderId: 'o1',
  docType: 'INV',
  docNo: 'CTL/1/26-27',
  status: 'ACTIVE',
  ewbNo: '321000000001',
  invoiceDate: '2026-11-25',
  invoicedAt: '2026-11-25T05:00:00.000Z',
  partA: { buyerName: 'Hotel A', toPincode: '682001', distanceKm: 120, invoiceValue: 60000 },
  partB: { vehicleNo: 'KL07AB1234', updatedAt: '2026-11-25T05:02:00.000Z' },
  generatedAt: '2026-11-25T05:02:00.000Z',
  validUpto: '2026-11-26T18:29:59.000Z',
  attempts: 1,
  isSandbox: true,
};

describe('the registers', () => {
  it('sends the filters as the service names them and reads a page', async () => {
    answer(page([einvoice]));
    const r = await listEInvoices({ search: ' CTL/1 ', status: 'GENERATED,CANCELLED', from: '2026-11-01', to: '2026-11-26', channel: '' }, { page: 1, limit: 500 });
    const q = urlOf().searchParams;
    expect(urlOf().pathname).toBe('/api/compliance/einvoices');
    expect([q.get('search'), q.get('status'), q.get('from'), q.get('to'), q.get('limit'), q.has('channel')]).toEqual(['CTL/1', 'GENERATED,CANCELLED', '2026-11-01', '2026-11-26', '100', false]);
    expect(r.items[0]).toMatchObject({ docNo: 'CTL/1/26-27', taxableValue: 1000 });
  });

  it('reads the queues on their own routes', async () => {
    answer(page([{ ...einvoice, status: 'DEAD_LETTER', irn: null, attempts: 6, lastError: 'IRP down', nextAttemptAt: null }]));
    const r = await listEInvoiceQueue({}, { page: 1, limit: 25 });
    expect(urlOf().pathname).toBe('/api/compliance/einvoices/queue');
    expect(r.items[0].attempts).toBe(6);
  });


  it('never sends a sort on the registers or the queues; a refused pair reads in plain words (0.2.0 step 5-15)', async () => {
    answer(page([]));
    await listEInvoiceQueue({ search: 'CTL', status: 'FAILED', from: '2026-11-01', to: '2026-11-26' }, { page: 1, limit: 25 });
    answer(page([]));
    await listEwayQueue({ search: 'KL07', from: '2026-11-01' }, { page: 1, limit: 25 });
    expect([0, 1].map((c) => [urlOf(c).searchParams.has('sortBy'), urlOf(c).searchParams.has('sortOrder')])).toEqual([
      [false, false],
      [false, false],
    ]);
    refuse(400, 'SORT_NOT_SUPPORTED', 'Sort docNo is not supported with these filters');
    await expect(listEwayQueue({ status: 'FAILED' }, { page: 1, limit: 25 })).rejects.toThrow(LIST_WORDS.SORT_NOT_SUPPORTED);
  });
  it('sends the validity dates of the e-Way Bill register', async () => {
    answer(page([eway]));
    await listEwayBills({ validFrom: '2026-11-26', validTo: '2026-11-27' }, { page: 1, limit: 25 });
    expect([urlOf().searchParams.get('validFrom'), urlOf().searchParams.get('validTo')]).toEqual(['2026-11-26', '2026-11-27']);
  });

  it('refuses a row whose invoice date is a moment', async () => {
    answer(page([{ ...eway, invoiceDate: '2026-11-25T05:00:00.000Z' }]));
    await expect(listEwayBills({}, { page: 1, limit: 25 })).rejects.toThrow();
  });
});

describe('the actions', () => {
  it('cancels an IRN with the reason and a trimmed remark', async () => {
    answer({ ...einvoice, status: 'CANCELLED', cancelReasonCode: '2', cancelRemark: 'Wrong rate' });
    const r = await cancelEInvoice('e1', { reasonCode: '2', remark: '  Wrong rate ' });
    expect([urlOf().pathname, init().method]).toEqual(['/api/compliance/einvoices/e1/cancel', 'POST']);
    expect(sent()).toEqual({ reasonCode: '2', remark: 'Wrong rate' });
    expect(r.status).toBe('CANCELLED');
  });

  it('keeps the refusal code and its details for the words on screen', async () => {
    refuse(409, 'EINVOICE_HAS_ACTIVE_EWAY_BILL', 'Cancel e-Way Bill 321 first', { ewayBillId: 'w1', ewbNo: '321' });
    await expect(cancelEInvoice('e1', { reasonCode: '1', remark: 'x' })).rejects.toMatchObject({ code: 'EINVOICE_HAS_ACTIVE_EWAY_BILL', details: { ewbNo: '321' } });
  });

  it('reads an e-Way Bill with its vehicle history (none when the service sends null)', async () => {
    answer({ ...eway, vehicleHistory: [{ vehicleNo: 'KL07AB1234', previousVehicleNo: null, reasonCode: '4', remark: null, by: 'u1', at: '2026-11-25T05:02:00.000Z' }] });
    expect((await getEwayBill('w1')).vehicleHistory).toHaveLength(1);
    answer({ ...eway, vehicleHistory: null });
    expect((await getEwayBill('w1')).vehicleHistory ?? []).toEqual([]);
  });

  it('sends Part B, an extension and a cancellation as the service takes them', async () => {
    answer({ ...eway, vehicleHistory: [] });
    await updateEwayVehicle('w1', { vehicleNo: ' KL07CD9999 ', reasonCode: '1', remark: '  ' });
    expect([urlOf(0).pathname, init(0).method]).toEqual(['/api/compliance/eway-bills/w1/vehicle', 'PUT']);
    expect(sent(0)).toEqual({ vehicleNo: 'KL07CD9999', reasonCode: '1' });
    answer({ ...eway, vehicleHistory: [] });
    await extendEwayBill('w1', { remainingDistanceKm: 80.5, reasonCode: '99', remark: 'Rain' });
    expect(sent(1)).toEqual({ remainingDistanceKm: 80.5, reasonCode: '99', remark: 'Rain' });
    answer({ ...eway, status: 'CANCELLED', vehicleHistory: [] });
    await cancelEwayBill('w1', { reasonCode: '2', remark: 'Order cancelled' });
    expect(urlOf(2).pathname).toBe('/api/compliance/eway-bills/w1/cancel');
  });

  it('sends where the goods are now with Part B, and reads where they left from', async () => {
    answer({ ...eway, dispatchPlace: { place: 'Thiruvananthapuram', stateCode: '32' }, vehicleHistory: [{ vehicleNo: 'TN01AB1234', previousVehicleNo: 'KL07AB1234', reasonCode: '1', fromPlace: 'Madurai', fromStateCode: '33', at: '2026-11-25T09:00:00.000Z' }] });
    const bill = await updateEwayVehicle('w1', { vehicleNo: 'TN01AB1234', reasonCode: '1', from: { place: ' Madurai ', stateCode: '33' } });
    expect(sent(0)).toEqual({ vehicleNo: 'TN01AB1234', reasonCode: '1', fromPlace: 'Madurai', fromStateCode: '33' });
    expect(bill.dispatchPlace).toEqual({ place: 'Thiruvananthapuram', stateCode: '32' });
    expect(bill.vehicleHistory?.[0]).toMatchObject({ fromPlace: 'Madurai', fromStateCode: '33' });
  });
});

describe('GST', () => {
  it('reads the 3B summary', async () => {
    const block = { invoiceCount: 1, taxable: 1000, cgst: 90, sgst: 90, igst: 0, tax: 180, invoiceValue: 1180 };
    answer({
      period: '2026-11',
      outwardTaxable: block,
      outwardBeforeCreditNotes: block,
      creditNotes: { noteCount: 0, taxable: 0, cgst: 0, sgst: 0, igst: 0, tax: 0, noteValue: 0 },
      interStateToUnregistered: [{ placeOfSupply: '29-Karnataka', taxable: 10, igst: 1.8 }],
      itcAsPerBooks: { billCount: 2, igst: 0, cgst: 40, sgst: 40, total: 80 },
      itcAsPer2b: { imported: false, rowCount: 0, igst: 0, cgst: 0, sgst: 0, total: 0 },
      indicativeCash: { igst: 0, cgst: 50, sgst: 50 },
      checks: { cancelledInvoicesExcluded: 0 },
      notCovered: ['Tables 3.1(b) to (e)'],
    });
    const g = await getGstr3bSummary('2026-11');
    expect(urlOf().searchParams.get('period')).toBe('2026-11');
    expect(g.indicativeCash.cgst).toBe(50);
  });

  it('filters the 2B match on the server', async () => {
    answer({ items: [], pagination: page([]).pagination, period: '2026-11', imported: true, importedAt: null, summary: {}, notCovered: [] });
    await getGstr2bMatch('2026-11', undefined, { page: 1, limit: 25 }, { status: 'VALUE_MISMATCH' });
    expect(urlOf().searchParams.get('status')).toBe('VALUE_MISMATCH');
  });


  it('reads the match line ids, matchedAt and the cursor (0.2.0 step 5-15)', async () => {
    const line = { id: 'l1', status: 'MATCHED', supplierGstin: '32ABCDE1234F1Z5', supplierName: 'S', invoiceNo: 'S1', invoiceDate: '2026-11-02', billRef: 'PB/1', portal: { taxable: 100, tax: 18 }, books: { taxable: 100, tax: 18 }, difference: { taxable: 0, tax: 0 } };
    answer({ items: [line], pagination: page([line]).pagination, nextCursor: 'c1', period: '2026-11', imported: true, importedAt: '2026-11-26T05:00:00.000Z', matchedAt: '2026-11-27T05:00:00.000Z', summary: {}, notCovered: [] });
    const m = await getGstr2bMatch('2026-11', undefined, { page: 1, limit: 25 });
    expect([m.items[0].id, m.matchedAt, m.nextCursor]).toEqual(['l1', '2026-11-27T05:00:00.000Z', 'c1']);
  });

  it('matches a month again, and says plainly when it has no import or was imported again', async () => {
    answer({ companyId: 'CTL', period: '2026-11', matchedAt: '2026-11-28T05:00:00.000Z', summary: { MATCHED: { count: 1, taxable: 100, tax: 18 } } });
    const r = await rematchGstr2b('2026-11');
    expect([urlOf().pathname, init().method, sent()]).toEqual(['/api/compliance/gst/gstr-2b/rematch', 'POST', { period: '2026-11' }]);
    expect(r.matchedAt).toBe('2026-11-28T05:00:00.000Z');
    refuse(404, 'GSTR2B_NOT_IMPORTED', 'No GSTR-2B is imported for 2026-10');
    await expect(rematchGstr2b('2026-10')).rejects.toMatchObject({ code: 'GSTR2B_NOT_IMPORTED', status: 404 });
    refuse(409, 'GSTR2B_IMPORT_REPLACED', 'GSTR-2B for 2026-11 was imported again meanwhile');
    await expect(rematchGstr2b('2026-11')).rejects.toMatchObject({ code: 'GSTR2B_IMPORT_REPLACED', status: 409 });
  });
  it('downloads a GSTR-1 section and imports the 2B rows', async () => {
    fetchMock.mockResolvedValueOnce(new Response(`${BOM}a,b\n`, { status: 200, headers: { 'Content-Type': 'text/csv', 'Content-Disposition': 'attachment; filename="GSTR1-B2B-CTL-2026-11.csv"' } }));
    const file = await downloadGstr1Csv('2026-11', 'B2B');
    expect([urlOf(0).searchParams.get('section'), file.fileName]).toEqual(['B2B', 'GSTR1-B2B-CTL-2026-11.csv']);
    answer({ importId: 'i1', companyId: 'CTL', period: '2026-11', receivedRows: 1, storedInvoices: 1, importedBy: 'u1', importedAt: '2026-11-26T05:00:00.000Z' }, 201);
    const row = { supplierGstin: '32ABCDE1234F1Z5', invoiceNo: 'S1', invoiceDate: '2026-11-02', taxableValue: 100, igst: 0, cgst: 9, sgst: 9, invoiceValue: 118 };
    const r = await importGstr2b('2026-11', [row]);
    expect(sent(1)).toEqual({ period: '2026-11', rows: [row] });
    expect(r.storedInvoices).toBe(1);
  });
});
