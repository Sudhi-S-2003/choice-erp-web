// The master data client against a fake fetch, answering with the shapes of the verified staging traces
// (choice-doc/api-integration): the paths, the book header, paging, and the views the desk screens read.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setConfigForTests } from '../config';
import { configureClient } from './client';
import { getNumbering, listCustomers, listGodowns, listItems, type LiveCustomer, type LiveItem } from './masters';
import { liveMasters, toCustomerView, toItemView, toNumberingRows } from './masterViews';

const ok = (data: unknown) =>
  new Response(JSON.stringify({ success: true, data, timestamp: '2026-11-12T11:54:37.994Z' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
const page = (items: unknown[], currentPage: number, hasNextPage: boolean) => ({
  items,
  pagination: { totalItems: 3, totalPages: 2, currentPage, limit: 100, hasNextPage, hasPrevPage: currentPage > 1 },
});

const customer = (id: string, extra: Partial<LiveCustomer> = {}): LiveCustomer => ({
  id,
  companyId: 'CTL',
  code: 'CUST-002',
  name: 'ABC Food Services',
  customerType: 'HORECA',
  channel: 'INSTITUTIONAL',
  channelSource: 'DEFAULT',
  seriesPrefix: 'CW',
  sisterCompany: null,
  ownerId: 'own-lekha',
  owner: { id: 'own-lekha', name: 'Lekha', title: null, tallyGroup: 'LEKHA', staffUserId: null },
  tallyName: null,
  tallyGroup: 'LEKHA',
  tallyGroupPending: null,
  gstin: '32AAJFO9812K1ZZ',
  address: 'Opp. Technopark Phase 1, Kazhakkoottam',
  area: 'Kazhakkoottam',
  pincode: '695582',
  distanceKm: 18,
  phone: '+91 98470 11223',
  stateCode: '32',
  creditLimit: 500000,
  currentOutstanding: 493023,
  availableCredit: 6977,
  isOverdue: true,
  creditDays: 30, creditCycle: null, active: true,
  priceLevelId: null, priceLevelCode: null,
  email: 'accounts@abcfoods.com',
  standing: {
    stage: 'WARN',
    reasons: ['99% of credit limit used'],
    applies: true,
    limit: 500000,
    outstanding: 493023,
    overdueAmount: 138950,
    oldestOverdueDays: 9,
    available: 6977,
    orderAmount: 0,
    projected: 493023,
    availableAfter: 6977,
    utilisationPct: 98.6,
    bills: [{ id: 'bill-0101', ref: 'CW-05388/26-27', billDate: '2026-10-04', dueDate: '2026-11-03', amount: 140000, pending: 138950, orderId: 'ord-hist-089', overdueDays: 9 }],
  },
  updatedAt: '2026-11-11T04:07:56.452Z',
  ...extra,
});

const item: LiveItem = {
  id: 'item-2mwhite',
  sku: '2M-WHITE',
  barcode: '8901234510080',
  name: '2M WHITE COMPOUND CHIPS 1KG',
  brand: '2 M',
  category: 'COCOA PRODUCTS',
  dormant: false,
  tallyName: '2M WHITE COMPOUND CHIPS 1KG',
  wmTallyName: null,
  wmLink: null,
  wmCheck: false,
  wmNote: null,
  primaryUom: 'Kg',
  uomPrecision: 3,
  hsnCode: '18069010',
  gstRate: 18,
  mrp: 290,
  reorderLevel: 40,
  shortCode: 'WCC',
  group: 'Bakery & confectionery',
  storageZone: 'DRY',
  prices: { MRP: 290, INSTITUTIONAL: 245, CASH_AND_CARRY: 257.14, RETAIL: 275, LULU: 250 },
  stock: {
    totalPhysical: 55,
    totalAvailable: 55,
    godowns: { 'gdn-chk': { godownId: 'gdn-chk', code: 'MAIN', name: 'Main (Chackai)', physical: 35, reserved: 0, quarantined: 0, available: 35 } },
  },
};

const series = (key: string, prefix: string, label: string) => ({
  key,
  prefix,
  label,
  fy: '26-27',
  next: 10189,
  highestIssued: 10188,
  highestUsed: 10188,
  lastUsed: `${prefix}-10188/26-27`,
  lastIssued: `${prefix}-10188/26-27`,
  preview: `${prefix}-10189/26-27`,
  lowestAllowed: 10189,
  mintedHere: true,
  owner: 'compliance-einvoice-service',
  internal: false,
  editable: true,
  updatedBy: 'seed',
  updatedAt: '2026-11-11T05:39:39.767Z',
});

let fetchMock: ReturnType<typeof vi.fn>;
const urlOf = (call: number) => new URL(fetchMock.mock.calls[call][0] as string, 'http://localhost');
const headersOf = (call: number) => (fetchMock.mock.calls[call][1] as RequestInit).headers as Record<string, string>;

beforeEach(() => {
  setConfigForTests({ apiBaseUrl: '/api' });
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  configureClient({ activeCompany: () => 'CTL' });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('listCustomers', () => {
  it('reads every page, in the open book, 100 at a time', async () => {
    fetchMock.mockResolvedValueOnce(ok(page([customer('cust-002'), customer('cust-003')], 1, true))).mockResolvedValueOnce(ok(page([customer('cust-004')], 2, false)));
    const rows = await listCustomers();
    expect(rows.map((r) => r.id)).toEqual(['cust-002', 'cust-003', 'cust-004']);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(urlOf(0).pathname).toBe('/api/customers');
    expect(urlOf(0).searchParams.get('limit')).toBe('100');
    expect(urlOf(1).searchParams.get('page')).toBe('2');
    expect(urlOf(0).searchParams.has('search')).toBe(false);
    expect(headersOf(0)['X-Company-Id']).toBe('CTL');
  });

  it('sends the search, trimmed', async () => {
    fetchMock.mockResolvedValueOnce(ok(page([], 1, false)));
    await listCustomers('  API Test ');
    expect(urlOf(0).searchParams.get('search')).toBe('API Test');
  });

  it('refuses an answer that is not a customer page', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    fetchMock.mockResolvedValueOnce(ok({ items: [{ id: 1 }], pagination: {} }));
    await expect(listCustomers()).rejects.toMatchObject({ code: 'BAD_RESPONSE' });
  });
});

describe('items, godowns and numbering', () => {
  it('asks for dormant items too, and inactive godowns', async () => {
    fetchMock.mockResolvedValueOnce(ok(page([item], 1, false))).mockResolvedValueOnce(ok(page([], 1, false)));
    await listItems();
    await listGodowns();
    expect(urlOf(0).pathname).toBe('/api/inventory/items');
    expect(urlOf(0).searchParams.get('showDormant')).toBe('true');
    expect(urlOf(1).pathname).toBe('/api/inventory/godowns');
    expect(urlOf(1).searchParams.get('includeInactive')).toBe('true');
  });

  it('reads the numbering series of the open book', async () => {
    fetchMock.mockResolvedValueOnce(ok({ companyId: 'CTL', fy: '26-27', counters: { CW: 10189 }, series: [series('CW', 'CW', 'Institutional invoices')] }));
    const n = await getNumbering();
    expect(urlOf(0).pathname).toBe('/api/compliance/numbering');
    expect(n.series[0].preview).toBe('CW-10189/26-27');
  });

  it("reads the open book's seller block for every desk, as a profile the sheets print in full", async () => {
    fetchMock.mockResolvedValueOnce(
      ok({
        code: 'CTL',
        name: 'Choice Trade Links',
        address: 'Chackai Yard',
        city: 'Thiruvananthapuram',
        pincode: '695024',
        state: 'Kerala',
        stateCode: '32',
        gstin: '32AACCC9988L1Z1',
        pan: 'AACCC9988L',
        fssai: '11318007000123',
        phone: '0471 2700000',
        email: null,
        bankName: 'HDFC Bank',
        bankBranch: 'Chackai',
        bankAccount: '50200012345678',
        bankIfsc: 'HDFC0000043',
      }),
    );
    const c = await liveMasters.currentCompany();
    expect(urlOf(0).pathname).toBe('/api/compliance/companies/current');
    expect(headersOf(0)['X-Company-Id']).toBe('CTL');
    expect(c).toEqual({
      id: 'CTL',
      code: 'CTL',
      name: 'Choice Trade Links',
      gstin: '32AACCC9988L1Z1',
      pan: 'AACCC9988L',
      stateCode: '32',
      address: 'Chackai Yard',
      city: 'Thiruvananthapuram',
      phone: '0471 2700000',
      email: '',
      fssai: '11318007000123',
      bankName: 'HDFC Bank',
      bankBranch: 'Chackai',
      bankAccount: '50200012345678',
      bankIfsc: 'HDFC0000043',
    });
  });

  it('takes a 404 for the seller block as no profile (a service not yet released with the route), not as a failure', async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ success: false, error: 'NOT_FOUND', message: 'Cannot GET /compliance/companies/current' }), { status: 404, headers: { 'Content-Type': 'application/json' } }));
    await expect(liveMasters.currentCompany()).resolves.toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('still fails on a refusal that is not a 404', async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ success: false, error: 'COMPANY_NOT_ALLOWED', message: 'You do not have access to FS.' }), { status: 403, headers: { 'Content-Type': 'application/json' } }));
    await expect(liveMasters.currentCompany()).rejects.toMatchObject({ status: 403 });
  });

  it('encodes an id in the path', async () => {
    fetchMock.mockResolvedValueOnce(ok({ ...item, id: 'a/b', batches: [], nextExpiry: null }));
    await liveMasters.item('a/b');
    expect(fetchMock.mock.calls[0][0]).toBe('/api/inventory/items/a%2Fb');
  });

  // U19 (19 Nov 2026): Purchase reads items but not batches, and every load made one refused GET /inventory/batches
  const pathsAsked = () => fetchMock.mock.calls.map((_, i) => urlOf(i).pathname);
  it('asks for no batches for a role that may not read them', async () => {
    fetchMock.mockImplementation(async () => ok(page([item], 1, false)));
    const rows = await liveMasters.items('', undefined, false);
    expect(pathsAsked()).toEqual(['/api/inventory/items']);
    expect(rows.map((r) => [r.id, r.batches])).toEqual([[item.id, []]]);
  });

  it('asks for the batches, and hangs them on their items, for a role that may read them', async () => {
    const batch = { id: 'bat-1', item: { id: item.id }, godown: { id: 'gdn-chk' }, batchNumber: 'B1', expiryDate: '2027-01-31', physical: 5, reserved: 1, quarantined: 0, available: 4 };
    fetchMock.mockImplementation(async (url: string) => (String(url).includes('/inventory/batches') ? ok(page([batch], 1, false)) : ok(page([item], 1, false))));
    const rows = await liveMasters.items('');
    expect(pathsAsked().sort()).toEqual(['/api/inventory/batches', '/api/inventory/items']);
    expect(rows[0].batches.map((b) => b.batchNumber)).toEqual(['B1']);
    expect(rows[0].nextExpiry).toBe('2027-01-31');
  });

  // 0.1.0: a batch is expired from its expiry date (today's date in India), and allocation never takes it
  it('the next expiry skips a batch expiring today and shows the one expiring tomorrow', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    // 22 Nov 2026 00:00 in India, still 21 Nov in UTC
    vi.setSystemTime(new Date('2026-11-21T18:30:00.000Z'));
    try {
      const today = { id: 'bat-t', item: { id: item.id }, godown: { id: 'gdn-chk' }, batchNumber: 'T', expiryDate: '2026-11-22', physical: 5, reserved: 0, quarantined: 0, available: 5 };
      const tomorrow = { ...today, id: 'bat-n', batchNumber: 'N', expiryDate: '2026-11-23' };
      fetchMock.mockImplementation(async (url: string) => (String(url).includes('/inventory/batches') ? ok(page([today, tomorrow], 1, false)) : ok(page([item], 1, false))));
      const rows = await liveMasters.items('');
      expect(rows[0].batches.map((b) => b.batchNumber)).toEqual(['T', 'N']);
      expect(rows[0].nextExpiry).toBe('2026-11-23');
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('the views the desk screens read', () => {
  it('a customer: price level, owner, and the bills its credit standing ages', () => {
    const v = toCustomerView(customer('cust-002'));
    expect(v.priceLevelCode).toBeNull();
    expect(v.channel).toBe('INSTITUTIONAL');
    expect(v.owner?.name).toBe('Lekha');
    expect(v.standing.stage).toBe('WARN');
    expect(v.standing.bills[0]).toMatchObject({ customerId: 'cust-002', ref: 'CW-05388/26-27', overdueDays: 9 });
  });

  it('a customer with an unknown type or level still reads', () => {
    const v = toCustomerView(customer('x', { customerType: 'NEW_KIND', priceLevelId: null, priceLevelCode: null, address: null }));
    expect(v.customerType).toBe('HORECA');
    expect(v.priceLevelCode).toBeNull();
    expect(v.address).toBe('');
  });

  it('an item: prices by the screens’ level names, stock per godown, no cost for billing', () => {
    const v = toItemView(item);
    expect(v.prices).toEqual({ MRP: 290, INSTITUTIONAL: 245, CASH_AND_CARRY: 257.14, RETAIL: 275, LULU: 250 });
    expect(v.stock).toEqual([{ godownId: 'gdn-chk', physical: 35, reserved: 0, quarantined: 0, available: 35 }]);
    expect(v.totalAvailable).toBe(55);
    expect(v.lastPurchaseRate).toBe(0);
    expect(v.batches).toEqual([]);
  });

  it('numbering: the invoice series by channel, the API-only series left out', () => {
    const rows = toNumberingRows({
      companyId: 'FS',
      fy: '26-27',
      counters: {},
      series: [series('FW', 'FW', 'Institutional invoices'), series('FR', 'FR', 'Retail invoices'), series('FLU', 'FLU', 'Lulu invoices'), series('PO', 'PO', 'Purchase orders'), series('CMD', 'CMD', 'Cash to MD')],
    });
    expect(rows.map((r) => r.key)).toEqual(['INST', 'RET', 'LULU', 'PO']);
    expect(rows[0]).toMatchObject({ prefix: 'FW', next: 10189, lastUsed: 'FW-10188/26-27' });
  });
});
