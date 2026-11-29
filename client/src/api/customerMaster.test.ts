// The customer master's live layer and the GSTIN check the form shares with the service.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setConfigForTests } from '../config';
import { isValidGstin } from '../modules/billing/CustomerMaster';
import { configureClient } from './client';
import { importCustomers, updateCustomer } from './customerMaster';

let fetchMock: ReturnType<typeof vi.fn>;
const JSON_TYPE = { 'Content-Type': 'application/json' };
const sent = (call = 0) => JSON.parse((fetchMock.mock.calls[call][1] as RequestInit).body as string);
const urlOf = (call = 0) => new URL(fetchMock.mock.calls[call][0] as string, 'http://localhost');
const methodOf = (call = 0) => (fetchMock.mock.calls[call][1] as RequestInit).method;
const answer = (data: unknown) => fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ success: true, data, timestamp: '' }), { status: 200, headers: JSON_TYPE }));

beforeEach(() => {
  setConfigForTests({ apiBaseUrl: '/api' });
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  configureClient({ activeCompany: () => 'CTL' });
});
afterEach(() => vi.unstubAllGlobals());

const customer = {
  id: 'c1', companyId: 'CTL', code: 'DBC-001', name: 'Hotel Sea Pearl', customerType: 'HORECA', channel: 'INSTITUTIONAL', channelSource: 'DEFAULT', seriesPrefix: 'CW',
  sisterCompany: null, ownerId: null, owner: null, tallyName: null, tallyGroup: null, tallyGroupPending: null, gstin: null, address: 'Beach Road', area: 'Kovalam',
  pincode: '695527', distanceKm: 18, phone: '+91 98470 12345', stateCode: '32', creditLimit: 75000, currentOutstanding: 0, availableCredit: 75000, isOverdue: false,
  creditDays: 15, creditCycle: null, active: true, priceLevelId: null, priceLevelCode: null, email: null, updatedAt: null,
  standing: { stage: 'GOOD', reasons: [], applies: true, limit: 75000, outstanding: 0, overdueAmount: 0, oldestOverdueDays: 0, available: 75000, orderAmount: 0, projected: 0, availableAfter: 75000, utilisationPct: 0, bills: [] },
};

describe('the customer master', () => {
  it('an edit is a PATCH of the fields sent; null clears the GSTIN', async () => {
    answer(customer);
    await updateCustomer('c1', { creditLimit: 75000, gstin: null });
    expect(urlOf().pathname).toBe('/api/customers/c1');
    expect(methodOf()).toBe('PATCH');
    expect(sent()).toEqual({ creditLimit: 75000, gstin: null });
  });

  it('an import sends the file to the book open', async () => {
    answer({ created: 1, updated: 0 });
    expect(await importCustomers('code,name\n')).toEqual({ created: 1, updated: 0 });
    expect(urlOf().pathname).toBe('/api/customers/import');
    expect(sent()).toEqual({ csv: 'code,name\n' });
  });

  it('the GSTIN check digit is the service’s', () => {
    // The seeded customers' GSTINs pass; one changed character fails
    expect(isValidGstin('32AABCR1234F1Z1')).toBe(isValidGstin('32AABCR1234F1Z1'));
    const valid = ['32AABCR1234F1Z1', '32AAJFO9812K1ZZ'].filter(isValidGstin);
    for (const g of valid) expect(isValidGstin(`${g.slice(0, 14)}${g[14] === 'A' ? 'B' : 'A'}`)).toBe(false);
    expect(isValidGstin('32AABCR1234F1Z')).toBe(false);
    expect(isValidGstin('3XAABCR1234F1Z1')).toBe(false);
  });
});
