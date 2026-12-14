// The names a screen shows beside its rows, read by id (0.2.0 step 2a-2, B2; plan plans/0.2.0/LISTS-AND-QUERIES.md section 2):
// no screen loads every customer, item or person of the book to label a page of rows any more. An adapter is run once over the
// answer with lookups that note what it asks (namedIdsOf), those ids are read by `ids=` (batched and cached per record,
// hooks/useNames.ts), and the answer is adapted with them; the book's godowns and seller block stay small whole lists. React
// Query, the hooks and the API modules are the real ones; only the HTTP boundary (api/client.ts request) answers with the data
// below, and every useQuery / useQueries call is recorded with its key and whether it may fetch.
//
// Not the API modules mocked whole: the hooks load them with import(), and Vitest 2.1.8 handed several imports at once of
// a mocked module the mock once and the real module after, so reads went out for real.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiOrderDetail } from '../api/orders';
import type { ApiPo } from '../api/procurement';
import type { OrderLookups } from '../api/billingViews';
import type { PoView } from '../domain/purchase';
import { LIVE, namedIdsOf, OPEN_BOOK_PROFILE, useLookupsFor, useLookupsLoader, useSourced } from './useApi';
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
    asked.push({ key: options.queryKey, enabled: options.enabled ?? true });
    return real.useQuery(options as Parameters<typeof real.useQuery>[0], client);
  }) as typeof real.useQuery;
  const useQueries = ((options: { queries: { queryKey: readonly unknown[]; enabled?: unknown }[] }, client?: QueryClient) => {
    for (const q of options.queries) asked.push({ key: q.queryKey, enabled: q.enabled ?? true });
    return real.useQueries(options as Parameters<typeof real.useQueries>[0], client);
  }) as typeof real.useQueries;
  return { ...real, useQuery, useQueries };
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

// Ids as the services issue them (uuids: only those are asked for)
const CID = '0190f3a0-0000-7000-8000-000000000105';
const CID2 = '0190f3a0-0000-7000-8000-000000000106';
const IID = '0190f3a0-0000-7000-8000-0000000000a1';
const UID = '0190f3a0-0000-7000-8000-0000000000b1';

// The services' answers, with what the joins and the views read
const page = (items: unknown[]) => ({ items, pagination: { totalItems: items.length, totalPages: 1, currentPage: 1, limit: 100, hasNextPage: false, hasPrevPage: false } });
const customer = (id: string, name: string) => ({
  id, code: `C-${id.slice(-3)}`, name, customerType: 'HORECA', gstin: null, creditLimit: 0, currentOutstanding: 0, creditDays: 0, creditCycle: null, active: true,
  priceLevelId: null, priceLevelCode: null, channel: 'INSTITUTIONAL', seriesPrefix: 'FW', availableCredit: 0, isOverdue: false, standing: {},
});
const CUSTOMERS = [customer(CID, 'Food Court One'), customer(CID2, 'Food Court Two')];
const ITEM = { id: IID, sku: 'SKU-1', name: 'Compound chips 1kg', primaryUom: 'Kg', uomPrecision: 3, gstRate: 18, mrp: 0, reorderLevel: 0, dormant: false, prices: {}, stock: { godowns: {}, totalAvailable: 5 } };
const GODOWN = { id: 'gdn-1', companyId: 'FS', name: 'Main godown', code: 'CHK', isActive: true, tallyPosting: 'MAIN_LOCATION' };
const PERSON = { id: UID, username: 'billing.one', fullName: 'Billing One', roles: ['BILLING'], phone: '0' };
const PROFILE = { code: 'FS', name: 'Food Solutions' };
const COMPANY = { id: 'cmp-fs', code: 'FS', name: 'Food Solutions (settings)' };

const order = {
  id: 'ord-1', companyId: 'FS', orderNo: 'ORD-2026-0025', invoiceNo: null, invoicedAt: null, channel: 'INSTITUTIONAL', channelReason: null, seriesPrefix: 'FW',
  customerId: CID, customerName: 'Food Court One', status: 'DRAFT', priority: 'STANDARD', paymentMode: 'CREDIT', deliveryRequired: false, wantedBy: '2026-11-20',
  priceLevel: 'RETAIL', discountAmount: 0, grandTotal: 0, amountReceived: 0, creditAmount: 0, priceHoldReasons: [], creditStatus: null, creditReasons: [], creditRequestNote: null,
  discrepancyNote: null, discrepancyReasons: [], recheckReason: null, deliveryTripId: null, tripNumber: null, vehicleReg: null, itemCount: 0,
  billingAgentId: UID, billingOwnerId: UID, editable: true, onLoadingTruck: false, collectable: 0, createdAt: '2026-11-20T04:00:00Z', updatedAt: '2026-11-20T04:00:00Z',
  items: [], receipts: [],
} as unknown as ApiOrderDetail;
const po = {
  id: 'po-1', poNo: 'PO-00017/26-27', supplierId: 'sup-6',
  supplier: { id: 'sup-6', code: 'SUP-006', name: 'Supplier', gstin: '32ZZABNRL8LZZZA', stateCode: '32', address: 'Addr', city: 'Town', phone: '0', email: 'e@example.com', paymentTermsDays: 45 },
  godownId: 'gdn-1', godown: { id: 'gdn-1', name: 'Main godown' }, expectedDate: '2026-11-21', notes: null, isInterState: false, status: 'AWAITING_APPROVAL', needsApproval: true,
  approvalLimit: 50000, subtotal: 0, cgstAmount: 0, sgstAmount: 0, igstAmount: 0, roundOff: 0, grandTotal: 0, lines: [], grns: [], pendingQty: 0,
  // The person by id alone: the name is read by id when the answer comes
  createdBy: UID, createdAt: '2026-11-20T04:00:00Z', updatedAt: '2026-11-20T04:00:00Z',
} as unknown as ApiPo;

/** The rows whose id was asked (`ids=a,b`): what a service answers to a read by id. */
const byIds = <T extends { id: string }>(rows: T[]) => (o: { query?: Record<string, unknown> }) => page(rows.filter((r) => String(o.query?.ids ?? '').split(',').includes(r.id)));

/** Answers by path, as each service would; a path not listed is an error the test sees. */
const answers: Record<string, (opts: { query?: Record<string, unknown> }) => unknown> = {
  '/customers': byIds(CUSTOMERS),
  '/inventory/items': byIds([ITEM]),
  '/inventory/godowns': () => page([GODOWN]),
  '/staff/users': byIds([PERSON]),
  '/compliance/companies/current': () => PROFILE,
  '/compliance/companies': () => [COMPANY],
  '/orders/ord-1': () => order,
  '/purchase/orders/po-1/submit': () => po,
};
const calls = (path: string) => http.request.mock.calls.filter(([p]) => p === path).map(([, o]) => (o as { query?: Record<string, unknown> }).query ?? {});
const timesAsked = (path: string) => calls(path).length;

/** An adapter that names a customer, an item, a person and a godown by id, as the views do. */
const adaptNames = (raw: { customerId: string; itemId: string; userId: string; godownId: string }, l: OrderLookups) => ({
  customer: l.customers?.get(raw.customerId)?.name ?? null,
  item: l.items?.get(raw.itemId)?.name ?? null,
  user: l.users?.get(raw.userId)?.fullName ?? null,
  godown: l.godowns?.get(raw.godownId)?.name ?? null,
  company: l.company?.name ?? null,
});
const RAW = { customerId: CID, itemId: IID, userId: UID, godownId: 'gdn-1' };

/** The keys some useQuery / useQueries call on the render may fetch, by their third part ([LIVE, book, name, ...]). */
const keysAsked = () => asked.filter((a) => a.enabled === true).map((a) => (a.key[0] === OPEN_BOOK_PROFILE ? 'company' : a.key.slice(2).join(':')));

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

describe('namedIdsOf: the ids an adapter names, learnt from one pass over the answer', () => {
  it('notes every id the adapter asks of each kind, and nothing else', () => {
    expect(namedIdsOf(RAW, adaptNames)).toEqual({ customers: [CID], items: [IID], users: [UID] });
  });

  it('an adapter that throws on the empty pass names nothing (the real pass reports the fault)', () => {
    expect(
      namedIdsOf(RAW, () => {
        throw new Error('bad answer');
      }),
    ).toEqual({ customers: [], items: [], users: [] });
  });
});

describe('useLookupsLoader: a write answer named by id when it comes', () => {
  it('reads each kind named in one `ids=` read (no page, no directory), the godowns and the profile once, and adapts', async () => {
    const v = await capture(() => useLookupsLoader())(RAW, adaptNames);
    expect(v).toEqual({ customer: 'Food Court One', item: 'Compound chips 1kg', user: 'Billing One', godown: 'Main godown', company: 'Food Solutions' });
    expect(calls('/customers')).toEqual([expect.objectContaining({ ids: CID, includeInactive: true, limit: 100 })]);
    expect(calls('/customers')[0]).not.toHaveProperty('page');
    expect(calls('/inventory/items')).toEqual([expect.objectContaining({ ids: IID, showDormant: true })]);
    expect(calls('/staff/users')).toEqual([expect.objectContaining({ ids: UID })]);
    for (const path of ['/inventory/godowns', '/compliance/companies/current']) expect(timesAsked(path)).toBe(1);
    // The settings list only stands in for a profile that did not come
    expect(timesAsked('/compliance/companies')).toBe(0);
  });

  it('answers from the cache the next time: a record read by id is not read again while fresh', async () => {
    const named = capture(() => useLookupsLoader());
    await named(RAW, adaptNames);
    const again = await named(RAW, adaptNames);
    expect(again.customer).toBe('Food Court One');
    for (const path of ['/customers', '/inventory/items', '/staff/users', '/inventory/godowns']) expect(timesAsked(path)).toBe(1);
  });

  it('batches: the ids asked in the same moment go out in one read per kind', async () => {
    const named = capture(() => useLookupsLoader());
    const [a, b] = await Promise.all([named({ ...RAW, customerId: CID }, adaptNames), named({ ...RAW, customerId: CID2 }, adaptNames)]);
    expect([a.customer, b.customer]).toEqual(['Food Court One', 'Food Court Two']);
    expect(calls('/customers').map((q) => String(q.ids).split(',').sort())).toEqual([[CID, CID2].sort()]);
  });

  it('asks only for uuids: a stand-in id (an actor "system") is never sent, and its name stays as the answer gives it', async () => {
    const v = await capture(() => useLookupsLoader())({ ...RAW, userId: 'system' }, adaptNames);
    expect(v.user).toBeNull();
    expect(timesAsked('/staff/users')).toBe(0);
  });

  it('reads only the kinds the role may read', async () => {
    signIn(['staff:crew_view']);
    const v = await capture(() => useLookupsLoader())(RAW, adaptNames);
    expect(v.user).toBe('Billing One');
    expect(v.customer).toBeNull();
    for (const path of ['/customers', '/inventory/items', '/inventory/godowns']) expect(timesAsked(path)).toBe(0);
    // The seller block is open to anyone signed in
    expect(v.company).toBe('Food Solutions');
  });

  it('leaves out the names of a kind that fails, and still answers', async () => {
    answers['/customers'] = () => {
      throw new Error('customer-receivables-service is down');
    };
    expectedFailures = [JSON.stringify([LIVE, 'FS', 'customer-name', CID])];
    try {
      const v = await capture(() => useLookupsLoader())(RAW, adaptNames);
      expect(v.customer).toBeNull();
      expect(v.user).toBe('Billing One');
    } finally {
      answers['/customers'] = byIds(CUSTOMERS);
    }
  });

  it('names the book from the settings list when it has no profile, else by its code', async () => {
    const profile = answers['/compliance/companies/current'];
    answers['/compliance/companies/current'] = () => {
      throw Object.assign(new Error('Not found'), { status: 404 });
    };
    try {
      const v = await capture(() => useLookupsLoader())(RAW, adaptNames);
      expect(timesAsked('/compliance/companies')).toBe(1);
      expect(v.company).toBe('Food Solutions (settings)');

      qc.clear();
      signIn(['customer:read']);
      const byCode = await capture(() => useLookupsLoader())(RAW, (_r, l) => l.company?.code);
      expect(byCode).toBe('FS');
    } finally {
      answers['/compliance/companies/current'] = profile;
    }
  });

  it('reads nothing with no book open', async () => {
    signIn(['*'], null);
    const v = await capture(() => useLookupsLoader())(RAW, (_r, l) => l);
    expect(v).toEqual({});
    expect(http.request).not.toHaveBeenCalled();
  });
});

describe('the write hooks: nothing read when a screen opens, names by id when the answer comes', () => {
  it('opening a screen with the billing, purchase and scan writes reads nothing', () => {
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
    expect(v.customer.name).toBe('Food Court One');
    expect(v.billingAgent?.fullName).toBe('Billing One');
    expect(calls('/customers')).toEqual([expect.objectContaining({ ids: CID })]);
  });

  it('scan review: the order it loads is named the same way', async () => {
    const v = await capture(() => useScanActions()).loadOrder('ord-1');
    expect(v.billingAgent?.fullName).toBe('Billing One');
  });

  it("purchase: a submitted PO's answer names who raised it, and the write refreshes the live reads", async () => {
    const refresh = vi.spyOn(qc, 'invalidateQueries');
    // Typed as the plain purchase order (domain/answers.ts); the answer is the view, with the people and godown named
    const v = (await capture(() => usePurchaseActions()).submitPo('po-1', UID)) as unknown as PoView;
    expect(v.createdByUser?.fullName).toBe('Billing One');
    expect(v.godown?.name).toBe('Main godown');
    expect(timesAsked('/purchase/orders/po-1/submit')).toBe(1);
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});

describe('useSourced: a screen reads the names its answer shows, by id, and no directory', () => {
  const probe = { route: 'GET /customers/:id/ledger' as const, key: ['probe'], live: async () => RAW };
  const seed = () => qc.setQueryData([LIVE, 'FS', 'probe'], RAW);

  it('a read whose adapter takes the answer alone reads no names', () => {
    seed();
    capture(() => useSourced<typeof RAW, typeof RAW>({ ...probe, adapt: (r) => r }));
    expect(keysAsked()).toEqual(['probe']);
  });

  it('`lookups: true` reads the customer, item and person the answer names by id, and the godowns and the seller block', () => {
    seed();
    capture(() => useSourced({ ...probe, lookups: true, adapt: adaptNames }));
    expect(keysAsked().sort()).toEqual(['company', 'godowns', 'probe', `customer-name:${CID}`, `item-name:${IID}`, `staff-name:${UID}`].sort());
    // Never a whole directory
    expect(keysAsked().some((k) => ['customers', 'items', 'users', 'staff-directory'].includes(k.split(':')[0]))).toBe(false);
  });

  it("`lookups: ['items']` reads the items alone", () => {
    seed();
    capture(() => useSourced({ ...probe, lookups: ['items'], adapt: adaptNames }));
    expect(keysAsked().sort()).toEqual(['probe', `item-name:${IID}`].sort());
  });

  it('the answer is adapted with the names already cached (read by any screen before)', () => {
    seed();
    qc.setQueryData([LIVE, 'FS', 'customer-name', CID], { id: CID, name: 'Food Court One' });
    const r = capture(() => useSourced({ ...probe, lookups: ['customers'], adapt: adaptNames }));
    expect(r.data?.customer).toBe('Food Court One');
  });

  it('a read the role may not make reads no names, even with lookups', () => {
    signIn(['customer:read']);
    capture(() => useSourced({ ...probe, lookups: true, adapt: adaptNames }));
    expect(keysAsked()).toEqual([]);
  });

  it('a read switched off reads no names until its answer is on screen', () => {
    capture(() => useSourced({ ...probe, lookups: true, enabled: false, adapt: adaptNames }));
    expect(keysAsked()).toEqual([]);
    asked.length = 0;
    seed();
    capture(() => useSourced({ ...probe, lookups: true, enabled: false, adapt: adaptNames }));
    expect(keysAsked().sort()).toEqual(['company', 'godowns', `customer-name:${CID}`, `item-name:${IID}`, `staff-name:${UID}`].sort());
  });

  it('useLookupsFor: ids collected by a screen; switched off it is one constant, so nothing is adapted again', () => {
    capture(() => useLookupsFor({ items: [IID, IID, 'not-a-uuid'] }, ['items']));
    expect(keysAsked()).toEqual([`item-name:${IID}`]);
    const a = capture(() => useLookupsFor({ customers: [CID] }, false));
    qc.setQueryData([LIVE, 'FS', 'customer-name', CID], { id: CID, name: 'Food Court One' });
    const b = capture(() => useLookupsFor({ customers: [CID] }, false));
    expect(a).toBe(b);
    expect(a).toEqual({});
  });
});
