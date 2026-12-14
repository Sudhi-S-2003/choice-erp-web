// 0.2.0 step 2a-2, A1, A3 and Q3: what only a first page carries. A customer list row has no bills (its standing's figures and
// billsTotal only); a cursor page of the running ledger has its entries and balances, never the summary, which is read from the
// first page; a later page of GET /receivables has no summary or filtered figures (null), and the screen keeps page 1's.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setConfigForTests } from '../config';
import { configureClient } from './client';
import { searchCustomers } from './masters';
import { toCustomerView } from './masterViews';
import { listReceivablesPageFor, readLedgerPeriod } from './receivables';

let fetchMock: ReturnType<typeof vi.fn>;
const JSON_TYPE = { 'Content-Type': 'application/json' };
const answer = (data: unknown) => fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ success: true, data, timestamp: '' }), { status: 200, headers: JSON_TYPE }));
const queryOf = (call = 0) => Object.fromEntries(new URL(fetchMock.mock.calls[call][0] as string, 'http://localhost').searchParams);

beforeEach(() => {
  setConfigForTests({ apiBaseUrl: '/api' });
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  configureClient({ activeCompany: () => 'CTL' });
});
afterEach(() => vi.unstubAllGlobals());

const figures = { stage: 'WARN', reasons: ['overdue'], applies: true, limit: 50000, outstanding: 300, overdueAmount: 100, oldestOverdueDays: 5, available: 49700, orderAmount: 0, projected: 300, availableAfter: 49700, utilisationPct: 1 };
const bill = { id: 'b1', ref: 'INV-1', billDate: '2026-11-01', dueDate: '2026-11-30', amount: 100, pending: 100, orderId: null, overdueDays: 5 };
const customer = (standing: object) => ({
  id: 'cust-1', companyId: 'CTL', code: 'CUST-1', name: 'Test Customer', customerType: 'HORECA', channel: 'INSTITUTIONAL', channelSource: 'DEFAULT', seriesPrefix: 'CW',
  sisterCompany: null, ownerId: null, owner: null, tallyName: null, tallyGroup: null, tallyGroupPending: null, gstin: null, address: null, area: null, pincode: null, distanceKm: null,
  phone: null, stateCode: '32', creditLimit: 50000, currentOutstanding: 300, availableCredit: 49700, isOverdue: true, creditDays: 30, creditCycle: null, active: true, priceLevelId: null, priceLevelCode: null, email: null,
  standing,
  updatedAt: null,
});
const pageMeta = (page: number, totalItems: number) => ({ totalItems, totalPages: 2, currentPage: page, limit: 1, hasNextPage: page < 2, hasPrevPage: page > 1 });

describe('a customer list row (A1)', () => {
  it('has no bills, only the figures and how many are open: the view reads an empty list', async () => {
    answer({ items: [customer({ ...figures, billsTotal: 3 })], pagination: pageMeta(1, 1), nextCursor: null });
    const page = await searchCustomers('test');
    const view = toCustomerView(page.rows[0]);
    expect(view.standing.bills).toEqual([]);
    expect(view.standing.billsTotal).toBe(3);
    expect(view.standing.overdueAmount).toBe(100);
  });
});

describe('the running ledger (A3)', () => {
  const entry = (id: string, debit: number, balance: number) => ({ id, date: '2026-11-10T06:00:00Z', kind: 'INVOICE', ref: id, detail: '', debit, credit: 0, orderId: null, receiptId: null, creditNoteId: null, balance });

  it('a cursor page with no summary is read for its entries; the summary is the first page’s', async () => {
    answer({
      customerId: 'cust-1', customerName: 'Test Customer', creditLimit: 50000, totalOutstanding: 300, customer: customer({ ...figures, bills: [bill], billsTotal: 1 }),
      openingBalance: 200, entries: [entry('e2', 100, 300)], closingBalance: 300, nextCursor: 'cur-1', summaryIncluded: true,
      credits: [], creditOnAccount: 0, openBills: [{ ...bill, bucket: 'CURRENT' }], openBillsTotal: 1, buckets: [{ key: 'CURRENT', label: 'Not yet due', amount: 100, bills: 1 }], awaitingCollection: [],
    });
    // Since 2a-2 the service leaves the summary out of a cursor page, and its customer has no bills
    answer({ customerId: 'cust-1', customerName: 'Test Customer', creditLimit: 50000, totalOutstanding: 300, customer: customer(figures), openingBalance: 0, entries: [entry('e1', 200, 200)], closingBalance: 300, nextCursor: null, summaryIncluded: false });
    const r = await readLedgerPeriod('cust-1', { from: '2026-11-01', to: '2026-11-30' }, 20);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(queryOf(1).cursor).toBe('cur-1');
    expect(r.ledger.entries.map((e) => e.id)).toEqual(['e2', 'e1']);
    expect(r.ledger.openingBalance).toBe(0);
    expect(r.ledger.openBills.map((b) => b.id)).toEqual(['b1']);
    expect(r.ledger.buckets).toHaveLength(1);
    expect(r.ledger.customer.standing.bills?.map((b) => b.id)).toEqual(['b1']);
    expect(r.complete).toBe(true);
  });

  // 16 Dec 2026: a credit sale released while Tally was paused closed the customer's ledger page until its number came
  it('opens while a bill still waits for its number from Tally: the bill has no ref, wherever it is listed', async () => {
    const unnumbered = { ...bill, id: 'b2', ref: null, orderId: 'o-1' };
    answer({
      customerId: 'cust-1', customerName: 'Test Customer', creditLimit: 0, totalOutstanding: 100, customer: customer({ ...figures, utilisationPct: null, bills: [unnumbered], billsTotal: 1 }),
      openingBalance: 0, entries: [{ ...entry('e1', 100, 100), ref: null }], closingBalance: 100, nextCursor: null, summaryIncluded: true,
      credits: [{ id: 'cn-1', cnNo: null, issuedAt: '2026-11-10T06:00:00Z', total: 10, onAccount: 10 }], creditOnAccount: 10, openBills: [{ ...unnumbered, bucket: 'CURRENT' }], openBillsTotal: 1,
      buckets: [{ key: 'CURRENT', label: 'Not yet due', amount: 100, bills: 1 }], awaitingCollection: [{ orderId: 'o-2', invoiceNo: null, amount: 5, status: 'DISPATCHED' }],
    });
    const r = await readLedgerPeriod('cust-1', { from: '2026-11-01', to: '2026-11-30' }, 20);
    expect(toCustomerView(r.ledger.customer).standing.bills.map((b) => b.ref)).toEqual([null]);
    expect(r.ledger.openBills[0].ref).toBeNull();
  });
});

describe('customers and dues (Q3)', () => {
  it('a later page has no summary or filtered figures: null, not an error', async () => {
    const summary = { totalOutstanding: 300, customersWithOutstanding: 1, overdueTotal: 100, buckets: [{ key: 'CURRENT', label: 'Not yet due', amount: 200, bills: 2 }] };
    answer({ items: [], pagination: pageMeta(1, 2), summary, filtered: null, nextCursor: 'c2' });
    const first = await listReceivablesPageFor({ page: 1, limit: 1 });
    answer({ items: [], pagination: { ...pageMeta(2, 2), totalCapped: false }, summary: null, filtered: null, nextCursor: null });
    const second = await listReceivablesPageFor({ page: 2, limit: 1 });
    expect(first.unsupported || first.summary?.totalOutstanding).toBe(300);
    // The numbered paging keeps page 1's summary on a later page of the same list (api/paging.ts)
    expect(second.unsupported || second.summary?.totalOutstanding).toBe(300);
  });
});
