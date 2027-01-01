// The master data client against a fake fetch, answering with the shapes of the verified staging traces
// (choice-doc/api-integration): the paths, the book header, paging, and the views the desk screens read.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setConfigForTests } from '../config';
import { configureClient } from './client';
import { customersByIds, getNumbering, itemsByIds, listGodowns, LiveCustomerSchema, type LiveCustomer, type LiveItem } from './masters';
import { liveMasters, toCustomerView, toItemView, toNumberingRows } from './masterViews';

const ok = (data: unknown) =>
  new Response(JSON.stringify({ success: true, data, timestamp: '2026-11-12T11:54:37.994Z' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
const page = (items: unknown[], currentPage: number, hasNextPage: boolean) => ({
  items,
  pagination: { totalItems: 3, totalPages: 2, currentPage, limit: 100, hasNextPage, hasPrevPage: currentPage > 1 },
  nextCursor: hasNextPage ? `c${currentPage + 1}` : null,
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

// 0.2.0 step 2a-2 (B2): no directory is read whole; the names beside a page of rows are read by id
describe('customers and items by id', () => {
  it('reads the customers asked for in one read, deactivated ones too, in the open book, with no page number', async () => {
    fetchMock.mockResolvedValueOnce(ok(page([customer('cust-002'), customer('cust-003')], 1, false)));
    const rows = await customersByIds(['cust-002', 'cust-003']);
    expect(rows.map((r) => r.id)).toEqual(['cust-002', 'cust-003']);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(urlOf(0).pathname).toBe('/api/customers');
    expect(urlOf(0).searchParams.get('ids')).toBe('cust-002,cust-003');
    expect(urlOf(0).searchParams.get('includeInactive')).toBe('true');
    expect(urlOf(0).searchParams.get('limit')).toBe('100');
    expect(urlOf(0).searchParams.has('page')).toBe(false);
    expect(headersOf(0)['X-Company-Id']).toBe('CTL');
  });

  it('asks nothing for no ids', async () => {
    expect(await customersByIds([])).toEqual([]);
    expect(await itemsByIds([])).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refuses an answer that is not a customer page', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    fetchMock.mockResolvedValueOnce(ok({ items: [{ id: 1 }], pagination: {} }));
    await expect(customersByIds(['cust-002'])).rejects.toMatchObject({ code: 'BAD_RESPONSE' });
  });
});

describe('a customer who owes money with no credit limit (16 Dec 2026: the whole list failed to load on staging)', () => {
  it('is read with no percentage, beside the others', async () => {
    const base = customer('cust-1');
    const noLimit = customer('cust-2', { creditLimit: 0, availableCredit: -3000, standing: { ...base.standing, applies: false, limit: 0, available: -3000, utilisationPct: null } });
    expect(LiveCustomerSchema.parse(noLimit).standing.utilisationPct).toBeNull();
    expect(toCustomerView(noLimit).standing.utilisationPct).toBeNull();
    expect(LiveCustomerSchema.parse(base).standing.utilisationPct).toBe(98.6);
  });
});

describe('items, godowns and numbering', () => {
  it('asks for dormant items too (by id), and inactive godowns', async () => {
    fetchMock.mockResolvedValueOnce(ok(page([item], 1, false))).mockResolvedValueOnce(ok(page([], 1, false)));
    await itemsByIds([item.id]);
    await listGodowns();
    expect(urlOf(0).pathname).toBe('/api/inventory/items');
    expect(urlOf(0).searchParams.get('ids')).toBe(item.id);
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
    expect(c?.invoicePerGodown).toBeUndefined();
  });

  it('says of the open book whether an order from several godowns takes an invoice for each', async () => {
    const block = { code: 'CTL', name: 'Choice Trade Links' };
    for (const [given, read] of [[true, true], [false, undefined]] as const) {
      fetchMock.mockResolvedValueOnce(ok({ ...block, invoicePerGodown: given }));
      expect((await liveMasters.currentCompany())?.invoicePerGodown).toBe(read);
    }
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

  it('numbering (0.2.0 step 4-1): a series Tally numbers, or not known yet, is read only, with the last number in Tally', () => {
    const rows = toNumberingRows({
      companyId: 'CTL',
      fy: '26-27',
      counters: {},
      series: [
        { ...series('CR', 'CR', 'Retail invoices'), editable: false, numberedBy: 'TALLY', tallyVoucherType: 'Retail Sales', lastInTally: 'CR-00412/26-27', lastInTallyDate: '2026-12-07' },
        { ...series('CN', 'CTL/CN', 'Credit notes'), editable: false, numberedBy: 'UNKNOWN', tallyVoucherType: null, lastInTally: null, lastInTallyDate: null },
        { ...series('DC', 'DC', 'Delivery challans'), editable: true, numberedBy: 'ERP' },
        // Not said: settable
        { ...series('PO', 'PO', 'Purchase orders'), editable: undefined },
      ],
    });
    expect(rows[0]).toMatchObject({ key: 'RET', editable: false, numberedBy: 'TALLY', tallyVoucherType: 'Retail Sales', lastInTally: 'CR-00412/26-27', lastInTallyDate: '2026-12-07' });
    expect(rows[1]).toMatchObject({ key: 'CN', editable: false, numberedBy: 'UNKNOWN', lastInTally: null });
    expect(rows[2]).toMatchObject({ key: 'DC', editable: true, numberedBy: 'ERP' });
    expect(rows[3]).toMatchObject({ key: 'PO', editable: true, numberedBy: null });
  });
});
