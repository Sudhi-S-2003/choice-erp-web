// The book's directories (every customer, item with its batches, godown and person, and the seller block): which a screen
// loads, and which a write's answer reads when it comes (20 Nov 2026, when screens stopped loading all of them just by
// opening; hooks/useApi.ts useBillingLookups, useSourced, useLookupsLoader). React Query, the hooks and the API modules are
// the real ones; only the HTTP boundary (api/client.ts request) answers with the data below, and every useQuery call is
// recorded with its key and whether it may fetch.
//
// Not the API modules mocked whole: the hooks load them with import(), and Vitest 2.1.8 handed several imports at once of
// a mocked module the mock once and the real module after (seen in this file), so reads went out for real.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiOrderDetail } from '../api/orders';
import type { ApiPo } from '../api/procurement';
import type { PoView } from '../domain/purchase';
import { LIVE, OPEN_BOOK_PROFILE, useBillingLookups, useLookupsLoader, useSourced } from './useApi';
import { useBillingActions } from './useBillingActions';
import { usePurchaseActions } from './usePurchaseActions';
import { useScanActions } from './useScanActions';

const http = vi.hoisted(() => ({ request: vi.fn() }));
const asked = vi.hoisted(() => [] as { key: readonly unknown[]; enabled: unknown }[]);
// The signed-in session as the hooks read it. A server render reads a zustand store's server snapshot (its initial state:
// signed out, no book) whatever setState said, so every hook would see no book and read nothing, and the tests that
// expect nothing would pass for the wrong reason
const session = vi.hoisted(() => ({ state: { activeCompany: 'FS' as string | null, permissions: new Set<string>(['*']) as ReadonlySet<string> } }));

vi.mock('@tanstack/react-query', async (importOriginal) => {
  const real = await importOriginal<typeof import('@tanstack/react-query')>();
  const useQuery = ((options: { queryKey: readonly unknown[]; enabled?: unknown }, client?: QueryClient) => {
    asked.push({ key: options.queryKey, enabled: options.enabled });
    return real.useQuery(options as Parameters<typeof real.useQuery>[0], client);
  }) as typeof real.useQuery;
  return { ...real, useQuery };
});
vi.mock('../auth/session', async (importOriginal) => {
  const real = await importOriginal<typeof import('../auth/session')>();
  const useSession = Object.assign(<T,>(select: (s: typeof session.state) => T) => select(session.state), { getState: () => session.state });
  return { ...real, useSession };
});
vi.mock('../api/client', async (importOriginal) => ({ ...(await importOriginal<typeof import('../api/client')>()), request: http.request }));

let qc: QueryClient;

/** Renders a hook once inside the query client and hands back what it returned. */
function capture<T>(hook: () => T): T {
  let out: { value: T } | null = null;
  function Probe() {
    out = { value: hook() };
    return null;
  }
  renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <Probe />
    </QueryClientProvider>,
  );
  return (out as { value: T } | null)!.value;
}

const signIn = (permissions: string[], company: string | null = 'FS') => {
  session.state = { ...session.state, activeCompany: company, permissions: new Set(permissions) };
};

// The services' answers, with what the joins and the views read
const page = (items: unknown[]) => ({ items, pagination: { totalItems: items.length, totalPages: 1, currentPage: 1, limit: 100, hasNextPage: false, hasPrevPage: false } });
const CUSTOMER = {
  id: 'cust-105', code: 'FSC-105', name: 'Technocity Food Court', customerType: 'HORECA', gstin: null, creditLimit: 0, currentOutstanding: 0, creditDays: 0, creditCycle: null, active: true,
  priceLevelId: null, priceLevelCode: null, channel: 'INSTITUTIONAL', seriesPrefix: 'FW', availableCredit: 0, isOverdue: false, standing: { bills: [] },
};
const ITEM = { id: 'item-1', sku: '2M-WHITE', name: '2M WHITE COMPOUND CHIPS 1KG', primaryUom: 'Kg', uomPrecision: 3, gstRate: 18, mrp: 0, reorderLevel: 0, dormant: false, prices: {}, stock: { godowns: {}, totalAvailable: 5 } };
const BATCH = { id: 'bat-1', item: { id: 'item-1' }, godown: { id: 'gdn-1' }, batchNumber: 'B-1', expiryDate: '2027-01-31', physical: 5, reserved: 0, quarantined: 0 };
const GODOWN = { id: 'gdn-1', companyId: 'FS', name: 'Main (Chackai)', code: 'CHK', isActive: true, tallyPosting: 'MAIN_LOCATION' };
const PERSON = { id: 'usr-anjali', username: 'anjali.billing', fullName: 'Anjali M (Billing)', roles: ['BILLING'], phone: '9847011001' };
const PROFILE = { code: 'FS', name: 'Choice Food Solutions' };
const COMPANY = { id: 'cmp-fs', code: 'FS', name: 'Choice Food Solutions (settings)' };

const order = {
  id: 'ord-1', companyId: 'FS', orderNo: 'ORD-2026-0025', invoiceNo: null, invoicedAt: null, channel: 'INSTITUTIONAL', channelReason: null, seriesPrefix: 'FW',
  customerId: 'cust-105', customerName: 'Technocity Food Court', status: 'DRAFT', priority: 'STANDARD', paymentMode: 'CREDIT', deliveryRequired: false, wantedBy: '2026-11-20',
  priceLevel: 'RETAIL', discountAmount: 0, grandTotal: 0, amountReceived: 0, creditAmount: 0, priceHoldReasons: [], creditStatus: null, creditReasons: [], creditRequestNote: null,
  discrepancyNote: null, discrepancyReasons: [], recheckReason: null, deliveryTripId: null, tripNumber: null, vehicleReg: null, itemCount: 0,
  billingAgentId: 'usr-anjali', billingOwnerId: 'usr-anjali', editable: true, onLoadingTruck: false, collectable: 0, createdAt: '2026-11-20T04:00:00Z', updatedAt: '2026-11-20T04:00:00Z',
  items: [], receipts: [],
} as unknown as ApiOrderDetail;
const po = {
  id: 'po-1', poNo: 'PO-00017/26-27', supplierId: 'sup-6',
  supplier: { id: 'sup-6', code: 'SUP-006', name: 'Supplier', gstin: '32ZZABNRL8LZZZA', stateCode: '32', address: 'Addr', city: 'Town', phone: '0', email: 'e@example.com', paymentTermsDays: 45 },
  godownId: 'gdn-1', godown: { id: 'gdn-1', name: 'Main (Chackai)' }, expectedDate: '2026-11-21', notes: null, isInterState: false, status: 'AWAITING_APPROVAL', needsApproval: true,
  approvalLimit: 50000, subtotal: 0, cgstAmount: 0, sgstAmount: 0, igstAmount: 0, roundOff: 0, grandTotal: 0, lines: [], grns: [], pendingQty: 0,
  // The person by id alone: the name comes from the staff directory read when the answer comes
  createdBy: 'usr-anjali', createdAt: '2026-11-20T04:00:00Z', updatedAt: '2026-11-20T04:00:00Z',
} as unknown as ApiPo;

/** Answers by path, as each service would; a path not listed is an error the test sees. */
const answers: Record<string, (opts: { query?: Record<string, unknown> }) => unknown> = {
  '/customers': () => page([CUSTOMER]),
  '/inventory/items': () => page([ITEM]),
  '/inventory/batches': () => page([BATCH]),
  '/inventory/godowns': () => page([GODOWN]),
  '/staff/users': (o) => page(o.query?.isActive === false ? [] : [PERSON]),
  '/compliance/companies/current': () => PROFILE,
  '/compliance/companies': () => [COMPANY],
  '/orders/ord-1': () => order,
  '/purchase/orders/po-1/submit': () => po,
};
const timesAsked = (path: string) => http.request.mock.calls.filter(([p]) => p === path).length;

const DIRECTORY_KEYS = {
  customers: [LIVE, 'FS', 'customers', ''],
  godowns: [LIVE, 'FS', 'godowns'],
  items: [LIVE, 'FS', 'items', '', true],
  users: [LIVE, 'FS', 'users'],
  company: [OPEN_BOOK_PROFILE, 'FS'],
};
/** The directories some useQuery call on the render may fetch. */
const directoriesAsked = () =>
  Object.entries(DIRECTORY_KEYS)
    .filter(([, key]) => asked.some((a) => JSON.stringify(a.key) === JSON.stringify(key) && a.enabled === true))
    .map(([name]) => name);

/** Reads that failed at some attempt, even if a retry then answered: none may, unless the test makes one fail. */
let failedReads: string[] = [];
let expectedFailures: string[] = [];

beforeEach(() => {
  qc = new QueryClient();
  failedReads = [];
  expectedFailures = [];
  qc.getQueryCache().subscribe((e) => {
    if (e.type === 'updated' && (e.action.type === 'failed' || e.action.type === 'error')) failedReads.push(JSON.stringify(e.query.queryKey));
  });
  asked.length = 0;
  http.request.mockImplementation(async (path: string, opts: { query?: Record<string, unknown> } = {}) => {
    const answer = answers[path];
    if (!answer) throw new Error(`no answer for ${path}`);
    return answer(opts);
  });
  signIn(['*']);
  // No real request may leave a test
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('a real request was sent'))));
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  expect(failedReads.filter((k) => !expectedFailures.includes(k))).toEqual([]);
  vi.unstubAllGlobals();
  vi.resetAllMocks();
  qc.clear();
});

describe('useLookupsLoader: the directories a write answer is named from, read when it comes', () => {
  it('reads each directory once, joins them by id, and names the book from its profile', async () => {
    const l = await capture(() => useLookupsLoader())();
    expect(l.customers?.get('cust-105')?.name).toBe('Technocity Food Court');
    expect(l.items?.get('item-1')?.name).toBe('2M WHITE COMPOUND CHIPS 1KG');
    // Items with their batches, as the role may read batches
    expect(l.items?.get('item-1')?.batches.map((b) => b.batchNumber)).toEqual(['B-1']);
    expect(l.godowns?.get('gdn-1')?.name).toBe('Main (Chackai)');
    expect(l.users?.get('usr-anjali')?.fullName).toBe('Anjali M (Billing)');
    expect(l.company?.name).toBe('Choice Food Solutions');
    for (const path of ['/customers', '/inventory/items', '/inventory/batches', '/inventory/godowns', '/compliance/companies/current']) expect(timesAsked(path)).toBe(1);
    // Active and inactive staff, once each
    expect(timesAsked('/staff/users')).toBe(2);
    // The settings list only stands in for a profile that did not come
    expect(timesAsked('/compliance/companies')).toBe(0);
  });

  it('answers from the cache the next time, and from what a screen already loaded', async () => {
    qc.setQueryData(DIRECTORY_KEYS.customers, [{ id: 'cust-105', name: 'Technocity Food Court' }]);
    const load = capture(() => useLookupsLoader());
    await load();
    const again = await load();
    expect(again.customers?.get('cust-105')?.name).toBe('Technocity Food Court');
    expect(timesAsked('/customers')).toBe(0);
    expect(timesAsked('/inventory/godowns')).toBe(1);
    expect(timesAsked('/staff/users')).toBe(2);
  });

  it('reads only the directories the role may read', async () => {
    signIn(['staff:crew_view']);
    const l = await capture(() => useLookupsLoader())();
    expect(l.users?.get('usr-anjali')?.fullName).toBe('Anjali M (Billing)');
    expect(l.customers?.size).toBe(0);
    for (const path of ['/customers', '/inventory/items', '/inventory/batches', '/inventory/godowns']) expect(timesAsked(path)).toBe(0);
    // The seller block is open to anyone signed in
    expect(l.company?.name).toBe('Choice Food Solutions');
  });

  it('leaves out the names of a directory that fails, and still answers', async () => {
    answers['/customers'] = () => {
      throw new Error('customer-receivables-service is down');
    };
    expectedFailures = [JSON.stringify(DIRECTORY_KEYS.customers)];
    try {
      const l = await capture(() => useLookupsLoader())();
      expect(l.customers?.size).toBe(0);
      expect(l.users?.get('usr-anjali')?.fullName).toBe('Anjali M (Billing)');
    } finally {
      answers['/customers'] = () => page([CUSTOMER]);
    }
  });

  it('names the book from the settings list when it has no profile, else by its code', async () => {
    const profile = answers['/compliance/companies/current'];
    answers['/compliance/companies/current'] = () => {
      throw Object.assign(new Error('Not found'), { status: 404 });
    };
    try {
      const l = await capture(() => useLookupsLoader())();
      expect(timesAsked('/compliance/companies')).toBe(1);
      expect(l.company?.name).toBe('Choice Food Solutions (settings)');

      qc.clear();
      signIn(['customer:read']);
      const byCode = await capture(() => useLookupsLoader())();
      expect(byCode.company?.code).toBe('FS');
    } finally {
      answers['/compliance/companies/current'] = profile;
    }
  });

  it('reads nothing with no book open', async () => {
    signIn(['*'], null);
    const l = await capture(() => useLookupsLoader())();
    expect(l).toEqual({});
    expect(http.request).not.toHaveBeenCalled();
  });
});

describe('the write hooks: no directory when a screen opens, names when the answer comes', () => {
  it('opening a screen with the billing, purchase and scan writes reads no directory', () => {
    capture(() => {
      useBillingActions();
      usePurchaseActions();
      useScanActions();
    });
    expect(asked).toEqual([]);
    expect(http.request).not.toHaveBeenCalled();
  });

  it('billing: an order read through the writes carries the customer and the person who billed it', async () => {
    const v = await capture(() => useBillingActions()).order('ord-1');
    expect(v.customer.name).toBe('Technocity Food Court');
    expect(v.customer.code).toBe('FSC-105');
    expect(v.billingAgent?.fullName).toBe('Anjali M (Billing)');
  });

  it('scan review: the order it loads is named the same way', async () => {
    const v = await capture(() => useScanActions()).loadOrder('ord-1');
    expect(v.billingAgent?.fullName).toBe('Anjali M (Billing)');
  });

  it("purchase: a submitted PO's answer names who raised it, and the write refreshes the live reads", async () => {
    const refresh = vi.spyOn(qc, 'invalidateQueries');
    // Typed as the plain purchase order (domain/answers.ts); the answer is the view, with the people and godown named
    const v = (await capture(() => usePurchaseActions()).submitPo('po-1', 'usr-anjali')) as unknown as PoView;
    expect(v.createdByUser?.fullName).toBe('Anjali M (Billing)');
    expect(v.godown?.name).toBe('Main (Chackai)');
    expect(timesAsked('/purchase/orders/po-1/submit')).toBe(1);
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});

describe('a screen loads the directories only for reads that name things', () => {
  const ledgerRead = { route: 'GET /customers/:id/ledger' as const, key: ['probe'], live: async () => 1 };

  it('a read whose adapter takes the answer alone loads none', () => {
    capture(() => useSourced<number, number>({ ...ledgerRead, adapt: (n) => n }));
    expect(directoriesAsked()).toEqual([]);
  });

  it('`lookups: true` loads every directory', () => {
    capture(() => useSourced<number, number>({ ...ledgerRead, lookups: true, adapt: (n) => n }));
    expect(directoriesAsked()).toEqual(['customers', 'godowns', 'items', 'users', 'company']);
  });

  it("`lookups: ['items']` loads the items alone", () => {
    capture(() => useSourced<number, number>({ ...ledgerRead, lookups: ['items'], adapt: (n: number) => n }));
    expect(directoriesAsked()).toEqual(['items']);
  });

  it('a read the role may not make loads none, even with lookups', () => {
    signIn(['customer:read']);
    capture(() => useSourced<number, number>({ ...ledgerRead, lookups: true, adapt: (n) => n }));
    expect(directoriesAsked()).toEqual([]);
  });

  it('a read switched off loads none until its answer is on screen', () => {
    capture(() => useSourced<number, number>({ ...ledgerRead, lookups: true, enabled: false, adapt: (n) => n }));
    expect(directoriesAsked()).toEqual([]);
    asked.length = 0;
    qc.setQueryData([LIVE, 'FS', 'probe'], 1);
    capture(() => useSourced<number, number>({ ...ledgerRead, lookups: true, enabled: false, adapt: (n) => n }));
    expect(directoriesAsked()).toEqual(['customers', 'godowns', 'items', 'users', 'company']);
  });

  it('switched off, the lookups are one constant, so nothing is adapted again as directories arrive', () => {
    const a = capture(() => useBillingLookups(false));
    qc.setQueryData(DIRECTORY_KEYS.customers, [{ id: 'cust-105', name: 'Technocity Food Court' }]);
    const b = capture(() => useBillingLookups(false));
    expect(a).toBe(b);
    expect(a).toEqual({});
  });
});
