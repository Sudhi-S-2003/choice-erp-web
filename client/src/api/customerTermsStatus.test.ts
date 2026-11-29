// Release 0.1.0, step 2 (S2 credit terms, M3 customer deactivation, the payment-day e-mail) on the live layer, without a
// server: what each new route is sent, how the new answer fields read, and the refusals said in plain words.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setConfigForTests } from '../config';
import { toReceivableRow } from './billingViews';
import { configureClient } from './client';
import { creditTermsRefusal, deactivateCustomer, reactivateCustomer, setCreditTerms } from './customerMaster';
import { listMessages } from './email';
import { toMessagePage } from './emailViews';
import { ApiError } from './errors';
import { getCustomer, listCustomers, searchCustomers } from './masters';
import { liveMasters, toCustomerView } from './masterViews';
import { customerInactiveMessage, customerInactiveWords } from './orders';
import { listReceivablesPage, receivablesPageQuery } from './receivables';
import { SYSTEM_TEMPLATE_NAMES } from '../domain/email';

let fetchMock: ReturnType<typeof vi.fn>;
const JSON_TYPE = { 'Content-Type': 'application/json' };
const init = (call = 0) => fetchMock.mock.calls[call][1] as RequestInit;
const sent = (call = 0) => JSON.parse(init(call).body as string);
const urlOf = (call = 0) => new URL(fetchMock.mock.calls[call][0] as string, 'http://localhost');
const answer = (data: unknown) => fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ success: true, data, timestamp: '' }), { status: 200, headers: JSON_TYPE }));
const refuse = (code: string, message: string, status: number) =>
  fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ success: false, error: { code, message } }), { status, headers: JSON_TYPE }));
const meta = (totalItems: number) => ({ totalItems, totalPages: 1, currentPage: 1, limit: 25, hasNextPage: false, hasPrevPage: false });

beforeEach(() => {
  setConfigForTests({ apiBaseUrl: '/api' });
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  configureClient({ activeCompany: () => 'CTL' });
});
afterEach(() => vi.unstubAllGlobals());

const customer = {
  id: 'cust-002', companyId: 'CTL', code: 'CUST-002', name: 'ABC Food Services', customerType: 'HORECA', channel: 'INSTITUTIONAL', channelSource: 'DEFAULT', seriesPrefix: 'CW',
  sisterCompany: null, ownerId: null, owner: null, tallyName: null, tallyGroup: null, tallyGroupPending: null, gstin: null, address: 'MG Road', area: 'Pattom', pincode: '695004',
  distanceKm: 4, phone: '0471 2555555', stateCode: '32', creditLimit: 50000, currentOutstanding: 12000, availableCredit: 38000, isOverdue: false, creditDays: 30,
  creditCycle: null, active: true, priceLevelId: null, priceLevelCode: null, email: null, updatedAt: null,
  standing: { stage: 'GOOD', reasons: [], applies: true, limit: 50000, outstanding: 12000, overdueAmount: 0, oldestOverdueDays: 0, available: 38000, orderAmount: 0, projected: 12000, availableAfter: 38000, utilisationPct: 24, bills: [] },
};

describe('the customer’s credit cycle and active flag', () => {
  it('a cycle reads as itself, null as Days, and the active flag as sent', async () => {
    answer({ ...customer, creditCycle: { kind: 'HALF_MONTHLY', firstPayDay: 25, secondPayDay: 10 }, active: false });
    const v = toCustomerView(await getCustomer('cust-002'));
    expect(v.creditCycle).toEqual({ kind: 'HALF_MONTHLY', firstPayDay: 25, secondPayDay: 10 });
    expect(v.active).toBe(false);
    expect(toCustomerView({ ...customer, standing: { ...customer.standing, stage: 'GOOD' as const } }).creditCycle).toBeNull();
  });

  it('a cycle that is not one of the four kinds is refused, as every other field the client parses', async () => {
    answer({ ...customer, creditCycle: { kind: 'FORTNIGHTLY', payDay: 3 } });
    await expect(getCustomer('cust-002')).rejects.toThrow();
  });
});

describe('PUT /customers/:id/credit-terms', () => {
  it('sends only the body given, with the reason trimmed', async () => {
    answer({ ...customer, creditCycle: { kind: 'MONTHLY', payDay: 5 }, creditLimit: 75000 });
    const r = await setCreditTerms('cust-002', { creditCycle: { kind: 'MONTHLY', payDay: 5 }, creditLimit: 75000, reason: '  pays on the 5th  ' });
    expect(init().method).toBe('PUT');
    expect(urlOf().pathname).toBe('/api/customers/cust-002/credit-terms');
    expect(sent()).toEqual({ creditCycle: { kind: 'MONTHLY', payDay: 5 }, creditLimit: 75000, reason: 'pays on the 5th' });
    expect(r.creditCycle).toEqual({ kind: 'MONTHLY', payDay: 5 });
  });

  it('back to Days is a null cycle', async () => {
    answer(customer);
    await setCreditTerms('cust-002', { creditCycle: null, creditDays: 21, reason: 'back to days' });
    expect(sent()).toEqual({ creditCycle: null, creditDays: 21, reason: 'back to days' });
  });

  it('says SISTER_TERMS, NO_CHANGES and CREDIT_TERMS_NOT_ALLOWED in plain words; anything else is left to the service’s sentence', async () => {
    const e = (status: number, code: string) => new ApiError({ status, code, message: `${code} from the service` });
    expect(creditTermsRefusal(e(400, 'SISTER_TERMS'))).toBe("This is the sister company's own ledger: it keeps its own credit terms, which cannot be changed here.");
    expect(creditTermsRefusal(e(400, 'NO_CHANGES'))).toBe('Nothing to save: change the terms, the credit days or the credit limit first.');
    expect(creditTermsRefusal(e(403, 'CREDIT_TERMS_NOT_ALLOWED'))).toBe('Only someone allowed to manage credit terms can change them. Ask the supervisor.');
    expect(creditTermsRefusal(e(400, 'Bad Request'))).toBeNull();
    expect(creditTermsRefusal(new Error('offline'))).toBeNull();
    // The code comes through from a real answer
    refuse('SISTER_TERMS', 'Choice Trade Links is the sister company’s own ledger', 400);
    const failed = await setCreditTerms('cust-sis', { creditDays: 10, reason: 'try it' }).catch((x: unknown) => x);
    expect(creditTermsRefusal(failed)).toContain('sister company');
  });
});

describe('deactivate and reactivate (M3)', () => {
  it('POST /customers/:id/deactivate with the reason', async () => {
    answer({ ...customer, active: false });
    const r = await deactivateCustomer('cust-002', '  closed down ');
    expect(init().method).toBe('POST');
    expect(urlOf().pathname).toBe('/api/customers/cust-002/deactivate');
    expect(sent()).toEqual({ reason: 'closed down' });
    expect(r.active).toBe(false);
  });

  it('POST /customers/:id/reactivate with the reason', async () => {
    answer(customer);
    const r = await reactivateCustomer('cust-002', 'reopened under new owner');
    expect(init().method).toBe('POST');
    expect(urlOf().pathname).toBe('/api/customers/cust-002/reactivate');
    expect(sent()).toEqual({ reason: 'reopened under new owner' });
    expect(r.active).toBe(true);
  });

  it('pickers ask as the service answers (inactive left out); the directory that names old documents asks for them too', async () => {
    answer({ items: [customer], pagination: meta(1) });
    await searchCustomers('abc');
    expect(urlOf().searchParams.get('includeInactive')).toBeNull();
    answer({ items: [customer], pagination: meta(1) });
    await listCustomers('');
    expect(urlOf(1).searchParams.get('includeInactive')).toBeNull();
    answer({ items: [{ ...customer, active: false }], pagination: meta(1) });
    const all = await liveMasters.customers('');
    expect(urlOf(2).searchParams.get('includeInactive')).toBe('true');
    expect(all[0].active).toBe(false);
  });
});

describe('Customers & dues: "Show inactive" and the inactive mark', () => {
  const buckets = ['CURRENT', 'D0_7', 'D8_15', 'D16_30', 'D30_PLUS'].map((key) => ({ key, label: key, amount: 0 }));
  const summary = { totalOutstanding: 12000, customersWithOutstanding: 1, overdueTotal: 0, buckets: buckets.map((b) => ({ ...b, bills: 0 })) };

  it('sends includeInactive=true only when asked', async () => {
    expect(receivablesPageQuery({ page: 1, limit: 25 }).includeInactive).toBeUndefined();
    expect(receivablesPageQuery({ page: 1, limit: 25, includeInactive: false }).includeInactive).toBeUndefined();
    answer({ items: [], pagination: meta(0), summary });
    await listReceivablesPage({ page: 1, limit: 25, includeInactive: true });
    expect(urlOf().pathname).toBe('/api/receivables');
    expect(urlOf().searchParams.get('includeInactive')).toBe('true');
    answer({ items: [], pagination: meta(0), summary });
    await listReceivablesPage({ page: 1, limit: 25 });
    expect(urlOf(1).searchParams.has('includeInactive')).toBe(false);
  });

  it('a deactivated customer still owing money comes with active: false, and the row says so', async () => {
    const row = { customer: { ...customer, active: false }, active: false, buckets, overdueAmount: 0, openBills: 1, lastReceiptAt: null };
    answer({ items: [row, { ...row, customer, active: true }], pagination: meta(2), summary });
    const page = await listReceivablesPage({ page: 1, limit: 25 });
    const rows = page.items.map((r) => toReceivableRow(r, toCustomerView(r.customer)));
    expect(rows.map((r) => r.active)).toEqual([false, true]);
  });
});

describe('the payment-day e-mail (the payment.day template since P8)', () => {
  it('its outbox rows filter by the template key and read with the template name', async () => {
    const row = {
      id: 'm9', messageNo: 'MSG-00301/26-27', templateKey: 'payment.day', templateVersion: 1, customerId: 'cust-002', recipientUserId: null, to: 'accounts@abc.example', subject: 'Payment due today: ₹12,000.00',
      attachments: [], status: 'SENT', reason: null, attempts: 1, nextAttemptAt: null, sentAt: '2026-11-22T03:45:02.000Z', deliveredAt: null, bouncedAt: null, deliveryUpdatedAt: null, deliveryDetails: null,
      triggeredBy: 'SYSTEM', createdAt: '2026-11-22T03:45:00.000Z', customerName: 'ABC Food Services', triggeredByName: 'System (scheduled)',
    };
    answer({ items: [row], pagination: { totalItems: 1, totalPages: 1, currentPage: 1, limit: 25, hasNextPage: false, hasPrevPage: false }, nextCursor: null, counts: { SENT: 1 }, allMessages: 1, sender: { name: 'postal', configured: true } });
    const o = toMessagePage(await listMessages({ template: 'payment.day' }, 1, 25));
    expect(urlOf(0).searchParams.get('template')).toBe('payment.day');
    expect(o.rows[0].templateKey).toBe('payment.day');
    expect(o.rows[0].templateName).toBe('Payment-day reminder');
    expect(SYSTEM_TEMPLATE_NAMES['payment.day']).toBe('Payment-day reminder');
  });
});

describe('409 CUSTOMER_INACTIVE where orders are saved', () => {
  it('in plain words, with the customer’s name; null for anything else', () => {
    const inactive = new ApiError({ status: 409, code: 'CUSTOMER_INACTIVE', message: 'ABC Food Services is deactivated: reactivate the customer before billing them.' });
    expect(customerInactiveMessage(inactive, 'ABC Food Services')).toBe(
      "ABC Food Services is deactivated, so no new order or counter sale can be made for them. Someone who manages customers can reactivate them on the customer's page.",
    );
    expect(customerInactiveMessage(inactive)).toMatch(/^This customer is deactivated/);
    expect(customerInactiveMessage(new ApiError({ status: 409, code: 'ORDER_INVALID_STATE', message: 'x' }), 'ABC')).toBeNull();
    expect(customerInactiveMessage(null)).toBeNull();
    expect(customerInactiveWords('  ')).toMatch(/^This customer/);
  });
});
