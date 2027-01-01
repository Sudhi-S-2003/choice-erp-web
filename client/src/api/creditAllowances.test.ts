// Release 0.1.0, step 2 round 3b (the supervisor's credit allowance) on the live layer, without a server: what the credit
// approval sends for each of the dialog's choices, what the allowance list, "left today", change and revoke send and read,
// the refusals said in plain words, and an order passed under an allowance.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setConfigForTests } from '../config';
import { allowanceFiltersOf, approvalAllowance, NEW_APPROVAL, type ApprovalForm } from '../domain/creditAllowance';
import { DESK_ACCESS } from '../auth/deskAccess';
import { approveCredit } from './approvals';
import { configureClient } from './client';
import { allowanceChangeRefusal, allowancePageQuery, approvalRefusal, changeCreditAllowance, getAllowanceLeft, listCreditAllowances, revokeCreditAllowance } from './creditAllowances';
import { toOrderView } from './billingViews';
import { ApiError } from './errors';
import { getOrder } from './orders';

let fetchMock: ReturnType<typeof vi.fn>;
const JSON_TYPE = { 'Content-Type': 'application/json' };
const init = (call = 0) => fetchMock.mock.calls[call][1] as RequestInit;
const sent = (call = 0) => JSON.parse(init(call).body as string);
const urlOf = (call = 0) => new URL(fetchMock.mock.calls[call][0] as string, 'http://localhost');
const answer = (data: unknown) => fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ success: true, data, timestamp: '' }), { status: 200, headers: JSON_TYPE }));
const meta = (totalItems: number, currentPage = 1) => ({ totalItems, totalPages: Math.max(1, Math.ceil(totalItems / 25)), currentPage, limit: 25, hasNextPage: false, hasPrevPage: currentPage > 1 });

beforeEach(() => {
  setConfigForTests({ apiBaseUrl: '/api' });
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  configureClient({ activeCompany: () => 'CTL' });
});
afterEach(() => vi.unstubAllGlobals());

/** An allowance as the service's toView sends it. */
const ALLOWANCE = {
  id: 'alw-1',
  companyId: 'CTL',
  customerId: 'cust-002',
  customerName: 'ABC Food Services',
  kind: 'STANDING' as const,
  label: '₹3,000.00 a day until 30 Nov 2026',
  amountPerDay: 3000,
  startDate: '2026-11-22',
  endDate: '2026-11-30',
  status: 'ACTIVE' as const,
  usedToday: 1200,
  leftToday: 1800,
  sourceOrderId: 'ord-1',
  sourceOrderNo: 'ORD-2026-0042',
  grantedBy: 'usr-ravi',
  reason: 'Pays every Friday',
  changedBy: null,
  changedAt: null,
  changeReason: null,
  revokedBy: null,
  revokedAt: null,
  revokeReason: null,
  endedAt: null,
  replacedById: null,
  createdAt: '2026-11-22T05:00:00.000Z',
};
const approved = (creditAllowance: unknown) => ({ id: 'ord-7', orderNo: 'ORD-2026-0050', status: 'PENDING_INVENTORY', creditApprovedAmount: 8400, creditAllowance });
const choice = (patch: Partial<ApprovalForm>) => approvalAllowance({ ...NEW_APPROVAL, ...patch });

describe('POST /orders/:id/credit/approve, for each of the dialog’s choices', () => {
  it('approve this bill only: the note alone, as before', async () => {
    answer(approved(null));
    const r = await approveCredit('ord-7', '  long-standing account  ', choice({ choice: 'BILL_ONLY', amount: '5000' }));
    expect(init().method).toBe('POST');
    expect(urlOf().pathname).toBe('/api/orders/ord-7/credit/approve');
    expect(sent()).toEqual({ note: 'long-standing account' });
    expect(r.creditAllowance).toBeNull();
  });

  it('allow for today: allowance { kind: TODAY, amount }, with no last day', async () => {
    answer(approved({ ...ALLOWANCE, kind: 'TODAY', label: 'up to ₹10,000.00 for 22 Nov 2026', amountPerDay: 10000, endDate: '2026-11-22' }));
    const r = await approveCredit('ord-7', 'pays tomorrow', choice({ choice: 'TODAY', amount: '10000', endDate: '2026-11-30' }));
    expect(sent()).toEqual({ note: 'pays tomorrow', allowance: { kind: 'TODAY', amount: 10000 } });
    expect(r.creditAllowance?.label).toBe('up to ₹10,000.00 for 22 Nov 2026');
  });

  it('a standing allowance: allowance { kind: STANDING, amount, endDate } with a last day, and without one until revoked', async () => {
    answer(approved(ALLOWANCE));
    await approveCredit('ord-7', 'weekly payer', choice({ choice: 'STANDING', amount: '3000', endDate: '2026-11-30' }));
    expect(sent()).toEqual({ note: 'weekly payer', allowance: { kind: 'STANDING', amount: 3000, endDate: '2026-11-30' } });
    answer(approved({ ...ALLOWANCE, endDate: null, label: '₹3,000.00 a day until revoked' }));
    await approveCredit('ord-7', 'weekly payer', choice({ choice: 'STANDING', amount: '3,000' }));
    expect(sent(1)).toEqual({ note: 'weekly payer', allowance: { kind: 'STANDING', amount: 3000 } });
  });

  it('reads the answer’s allowance, which the service always sends (null for this bill only)', async () => {
    answer({ id: 'ord-7', orderNo: 'ORD-2026-0050', status: 'PENDING_INVENTORY' });
    await expect(approveCredit('ord-7', 'ok')).rejects.toThrow();
  });
});

describe('the approval’s refusals in plain words, inside the dialog', () => {
  const e = (status: number, code: string, details?: unknown) => new ApiError({ status, code, message: `${code} from the service`, details });

  it('NO_CREDIT_FACILITY: no allowance without a credit facility; approve this bill only', () => {
    expect(approvalRefusal(e(400, 'NO_CREDIT_FACILITY', { customerId: 'cust-002' }), 'ABC Food Services')).toBe(
      'ABC Food Services has no credit facility, so no allowance can be given. Approve this bill only, or give the customer a credit limit first.',
    );
  });

  it('ALLOWANCE_TOO_SMALL: what it must cover, with the amount when the service names it', () => {
    expect(approvalRefusal(e(400, 'ALLOWANCE_TOO_SMALL', { needed: 8400 }), 'ABC')).toBe(
      'The allowance is too small for this bill: it must cover at least ₹8,400.00, the part of the bill not yet approved. Raise the amount, or approve this bill only.',
    );
    expect(approvalRefusal(e(400, 'ALLOWANCE_TOO_SMALL'), 'ABC')).toBe(
      'The allowance is too small for this bill: it must cover the part of the bill not yet approved. Raise the amount, or approve this bill only.',
    );
  });

  it('anything else is left to the service’s own sentence', () => {
    expect(approvalRefusal(e(400, 'END_IN_PAST'), 'ABC')).toBeNull();
    expect(approvalRefusal(e(409, 'INVALID_STATUS'), 'ABC')).toBeNull();
    expect(approvalRefusal(new Error('offline'), 'ABC')).toBeNull();
  });

  it('a change or revoke of an allowance that has ended, and a change with nothing new', () => {
    expect(allowanceChangeRefusal(e(409, 'ALLOWANCE_ENDED'))).toMatch(/can no longer change/);
    expect(allowanceChangeRefusal(e(400, 'NO_CHANGES'))).toBe('Nothing to save: change the amount a day or the last day first.');
    expect(allowanceChangeRefusal(e(422, 'REASON_REQUIRED'))).toBeNull();
  });
});

describe('GET /orders/credit-allowances: one page, filtered on the server', () => {
  /** A row of the list: the allowance with the people by name, which the service always sends (null where it has none). */
  const ROW = { ...ALLOWANCE, grantedByName: 'Ravi K (Supervisor)', changedByName: null, revokedByName: null };

  it('sends the address bar’s customer and status, the cursor and the size, newest first', async () => {
    answer({ items: [ROW], pagination: meta(31, 2), nextCursor: 'c-2' });
    const p = await listCreditAllowances(allowanceFiltersOf(new URLSearchParams('customer=cust-002&status=ACTIVE')), { cursor: 'c-1', limit: 25 });
    expect(urlOf().pathname).toBe('/api/orders/credit-allowances');
    expect(Object.fromEntries(urlOf().searchParams)).toEqual({ cursor: 'c-1', limit: '25', customerId: 'cust-002', status: 'ACTIVE', sortBy: 'createdAt', sortOrder: 'desc' });
    expect(p.pagination.totalItems).toBe(31);
    expect(p.items[0]).toMatchObject({ id: 'alw-1', leftToday: 1800, usedToday: 1200, status: 'ACTIVE' });
  });

  it('sends the kind and the days it was given on, as the address bar holds them', async () => {
    answer({ items: [ROW], pagination: meta(1), nextCursor: null });
    await listCreditAllowances(allowanceFiltersOf(new URLSearchParams('kind=STANDING&from=2026-11-01&to=2026-11-22')), { limit: 25 });
    expect(Object.fromEntries(urlOf().searchParams)).toEqual({ limit: '25', kind: 'STANDING', from: '2026-11-01', to: '2026-11-22', sortBy: 'createdAt', sortOrder: 'desc' });
    // Both kinds, comma-separated, as the service takes them
    expect(allowancePageQuery({ kind: ['TODAY', 'STANDING'] }, { limit: 25 }).kind).toBe('TODAY,STANDING');
  });

  it('with no filter sends none, and never a text search (the service refuses it) or an unknown value', async () => {
    answer({ items: [], pagination: meta(0), nextCursor: null });
    await listCreditAllowances(allowanceFiltersOf(new URLSearchParams('kind=WEEKLY&status=PAUSED&from=soon&q=abc')), { limit: 25 });
    expect(Object.fromEntries(urlOf().searchParams)).toEqual({ limit: '25', sortBy: 'createdAt', sortOrder: 'desc' });
  });

  it('keeps the size within what the service takes, and sends no page number', () => {
    expect(allowancePageQuery({}, { limit: 500 }).limit).toBe(100);
    expect(allowancePageQuery({}, { cursor: 'c-3', limit: 0 })).toMatchObject({ cursor: 'c-3', limit: 1 });
    expect(allowancePageQuery({}, { limit: 25 })).not.toHaveProperty('page');
  });

  it('refuses a row without a field the service always sends, and a kind or status it does not have', async () => {
    const { reason: _reason, ...noReason } = ROW;
    void _reason;
    answer({ items: [noReason], pagination: meta(1), nextCursor: null });
    await expect(listCreditAllowances({}, { limit: 25 })).rejects.toThrow();
    answer({ items: [{ ...ROW, status: 'PAUSED' }], pagination: meta(1), nextCursor: null });
    await expect(listCreditAllowances({}, { limit: 25 })).rejects.toThrow();
  });

  it('reads who gave, changed and revoked by the names the service sends, null where it has none; a row without them is refused', async () => {
    answer({ items: [{ ...ROW, status: 'REVOKED', revokedBy: 'usr-x', revokedByName: null }], pagination: meta(1), nextCursor: null });
    const p = await listCreditAllowances({}, { limit: 25 });
    expect(p.items[0]).toMatchObject({ grantedByName: 'Ravi K (Supervisor)', changedByName: null, revokedByName: null });
    answer({ items: [ALLOWANCE], pagination: meta(1), nextCursor: null });
    await expect(listCreditAllowances({}, { limit: 25 })).rejects.toThrow();
  });
});

describe('GET /orders/credit-allowances/left: what is left today', () => {
  it('asks for the customer, and reads an allowance or none', async () => {
    answer({ customerId: 'cust-002', creditFacility: true, leftToday: 1800, allowance: ALLOWANCE });
    const left = await getAllowanceLeft('cust-002');
    expect(urlOf().pathname).toBe('/api/orders/credit-allowances/left');
    expect(urlOf().searchParams.get('customerId')).toBe('cust-002');
    expect(left.allowance?.leftToday).toBe(1800);
    answer({ customerId: 'cust-009', creditFacility: false, leftToday: 0, allowance: null });
    expect((await getAllowanceLeft('cust-009')).allowance).toBeNull();
  });

  it('is read by those who take orders (order:create), as the route says', () => {
    expect(DESK_ACCESS.creditAllowanceLeft).toEqual(['order:create']);
  });
});

describe('PUT /orders/credit-allowances/:id and POST .../revoke', () => {
  it('a change sends only the body given, with the reason trimmed', async () => {
    answer({ ...ALLOWANCE, amountPerDay: 4000, leftToday: 2800, changedBy: 'usr-ravi', changedAt: '2026-11-22T06:00:00.000Z', changeReason: 'busy week' });
    const r = await changeCreditAllowance('alw-1', { amount: 4000, endDate: null, reason: '  busy week ' });
    expect(init().method).toBe('PUT');
    expect(urlOf().pathname).toBe('/api/orders/credit-allowances/alw-1');
    expect(sent()).toEqual({ amount: 4000, endDate: null, reason: 'busy week' });
    expect(r.changeReason).toBe('busy week');
  });

  it('a revoke sends the reason, trimmed', async () => {
    answer({ ...ALLOWANCE, status: 'REVOKED', leftToday: 0, revokedBy: 'usr-ravi', revokedAt: '2026-11-22T07:00:00.000Z', revokeReason: 'cheque bounced' });
    const r = await revokeCreditAllowance('alw-1', ' cheque bounced ');
    expect(init().method).toBe('POST');
    expect(urlOf().pathname).toBe('/api/orders/credit-allowances/alw-1/revoke');
    expect(sent()).toEqual({ reason: 'cheque bounced' });
    expect(r.status).toBe('REVOKED');
  });
});

describe('GET /orders/:id: passed under the supervisor’s allowance (S2-CREDIT.md 3.8)', () => {
  /** An order as the service's toOrderView sends it, with what GET /orders/:id adds. */
  const detail = (patch: Record<string, unknown> = {}) => ({
    id: 'ord-9', companyId: 'CTL', orderNo: 'ORD-2026-0061', channel: 'INSTITUTIONAL', seriesPrefix: 'CW', customerId: 'cust-002', customerName: 'ABC Food Services',
    billingAgentId: 'usr-anjali', billingOwnerId: 'usr-anjali', priceLevel: 'INSTITUTIONAL', status: 'PENDING_INVENTORY', priority: 'STANDARD', deliveryRequired: true,
    placeOfSupply: '32', placeOfSupplyLabel: 'Kerala (32)', isInterState: false, subtotal: 2500, cgstAmount: 62.5, sgstAmount: 62.5, igstAmount: 0, extraCharges: 0,
    discountAmount: 0, roundOff: 0, grandTotal: 2625, priceHoldReasons: [], paymentMode: 'CREDIT', amountReceived: 0, creditAmount: 2625, creditStatus: 'PASSED',
    creditReasons: [], creditOverrideApproved: false, discrepancyReasons: [], editable: true, onLoadingTruck: false, collectable: 0, items: [],
    createdAt: '2026-11-22T06:00:00.000Z', updatedAt: '2026-11-22T06:00:00.000Z', receipts: [], ewayBillRequired: false, invoiceDate: null,
    creditAllowanceId: 'alw-1', creditAllowanceAmount: 2625,
    allowance: { id: 'alw-1', kind: 'STANDING', label: '₹3,000.00 a day until 30 Nov 2026', status: 'ACTIVE', counted: 2625, coveredUpTo: 2625, leftToday: 375 },
    ...patch,
  });

  it('reads the allowance the order passed under, and the credit it covers', async () => {
    answer(detail());
    const v = toOrderView(await getOrder('ord-9'));
    expect(urlOf().pathname).toBe('/api/orders/ord-9');
    expect(v.passedUnderAllowance).toEqual({
      allowanceId: 'alw-1',
      coveredUpTo: 2625,
      allowance: { kind: 'STANDING', label: '₹3,000.00 a day until 30 Nov 2026', status: 'ACTIVE', counted: 2625, leftToday: 375 },
    });
  });

  it('an order that did not pass under one says so (null), not "absent"', async () => {
    answer(detail({ creditAllowanceId: null, creditAllowanceAmount: 0, allowance: null }));
    expect(toOrderView(await getOrder('ord-9')).passedUnderAllowance).toBeNull();
  });

  it('refuses an order answer without the allowance fields: GET /orders/:id always sends them', async () => {
    for (const gone of ['creditAllowanceId', 'creditAllowanceAmount', 'allowance']) {
      const answerWithout: Record<string, unknown> = detail();
      delete answerWithout[gone];
      answer(answerWithout);
      await expect(getOrder('ord-9')).rejects.toThrow();
    }
  });
});

describe('GET /orders/:id: the invoice date (P9)', () => {
  const invoiced = {
    id: 'ord-9', companyId: 'CTL', orderNo: 'ORD-2026-0061', invoiceNo: 'CW-00412/26-27', channel: 'INSTITUTIONAL', seriesPrefix: 'CW', customerId: 'cust-002', customerName: 'ABC Food Services',
    billingAgentId: 'usr-anjali', billingOwnerId: 'usr-anjali', priceLevel: 'INSTITUTIONAL', status: 'DELIVERED', priority: 'STANDARD', deliveryRequired: true,
    placeOfSupply: '32', placeOfSupplyLabel: 'Kerala (32)', isInterState: false, subtotal: 2500, cgstAmount: 62.5, sgstAmount: 62.5, igstAmount: 0, extraCharges: 0,
    discountAmount: 0, roundOff: 0, grandTotal: 2625, priceHoldReasons: [], paymentMode: 'CREDIT', amountReceived: 0, creditAmount: 2625, creditReasons: [],
    creditOverrideApproved: false, discrepancyReasons: [], editable: false, onLoadingTruck: false, collectable: 0, items: [],
    createdAt: '2026-11-17T12:00:00.000Z', updatedAt: '2026-11-17T18:40:00.000Z', receipts: [], ewayBillRequired: false,
    creditAllowanceId: null, creditAllowanceAmount: 0, allowance: null,
    // 18:40 UTC on 17 Nov is 00:10 on 18 Nov in India: the service stores the invoice's day with the moment
    invoicedAt: '2026-11-17T18:40:00.000Z', invoiceDate: '2026-11-18',
  };

  it('reads the stored business date beside the moment, never working it out again', async () => {
    answer(invoiced);
    const v = toOrderView(await getOrder('ord-9'));
    expect([v.invoiceDate, v.invoicedAt]).toEqual(['2026-11-18', '2026-11-17T18:40:00.000Z']);
  });

  it('is null before invoicing, and refused when missing or not a business date', async () => {
    answer({ ...invoiced, invoiceNo: null, invoicedAt: null, invoiceDate: null });
    expect(toOrderView(await getOrder('ord-9')).invoiceDate).toBeNull();
    const { invoiceDate: _gone, ...older } = invoiced;
    void _gone;
    answer(older);
    await expect(getOrder('ord-9')).rejects.toThrow();
    answer({ ...invoiced, invoiceDate: '2026-11-17T18:40:00.000Z' });
    await expect(getOrder('ord-9')).rejects.toThrow();
  });
});
