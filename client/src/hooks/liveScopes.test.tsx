// 0.2.0 step 5-20a (CACHING.md C3): a write refreshes what it changed, never every live query. Each write facade is run for real
// (React Query, the hooks and the API modules; only the HTTP boundary, api/client.ts request, answers) over a cache seeded with
// live reads of documents and of directories, and the test reads which were marked stale. A directory (the customers, items,
// staff, suppliers, godowns, units and taxes, and the per-id name reads) refetches only when its own master changes.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OUTBOX_WRITE_SCOPES } from '../store/outbox';
import { invalidateLive, LIVE_SCOPES, scanLinkScopes, CUSTOMER_OWNER_SCOPES, type LiveScope } from './liveCache';
import { LIVE, OPEN_BOOK_PROFILE } from './useApi';
import { useAdminActions } from './useAdminActions';
import { useBillingActions } from './useBillingActions';
import { CREW_SCOPES, useCrewActions } from './useCrewActions';
import { useLogisticsActions } from './useLogisticsActions';
import { usePurchaseActions } from './usePurchaseActions';
import { useScanActions } from './useScanActions';
import { useTripSequence } from './useScreens010';
import { BRING_IN_SCOPES, useTallyActions } from './useTallyActions';

const http = vi.hoisted(() => ({ request: vi.fn() }));
const session = vi.hoisted(() => ({ state: { activeCompany: 'FS' as string | null, permissions: new Set<string>(['*']) as ReadonlySet<string> } }));
vi.mock('../auth/session', async (importOriginal) => {
  const real = await importOriginal<typeof import('../auth/session')>();
  const useSession = Object.assign(<T,>(select: (s: typeof session.state) => T) => select(session.state), { getState: () => session.state, subscribe: () => () => undefined });
  return { ...real, useSession };
});
vi.mock('../api/client', async (importOriginal) => ({ ...(await importOriginal<typeof import('../api/client')>()), request: http.request }));

/**
 * The directories: the masters' lists, pickers, searches and per-id name reads. No document write marks one stale. Not here: the
 * customers' and suppliers' lists with balances (receivables, suppliers-page), which a sale, a receipt, a bill or a payment changes.
 */
const DIRECTORIES = [
  'customer-name',
  'customer-search',
  'customer-picker',
  'items',
  'item-name',
  'item-search',
  'item-picker',
  'item-master',
  'staff-directory',
  'users',
  'staff-name',
  'staff-picker',
  'supplier-search',
  'godowns',
  'units',
  'taxa',
] as const;
/** The masters whose own writes refresh those directories. */
const MASTERS: readonly LiveScope[] = ['customers', 'shelfLife', 'items', 'staff', 'suppliers', 'godowns', 'units', 'taxa', 'bins', 'staffGroups', 'customerGroups', 'listPrices', 'owners'];
const DOCUMENTS = ['orders-page', 'order', 'trips', 'trip', 'receipts-page', 'receivables', 'counter-day', 'purchase-orders-page', 'receiving-page', 'scans', 'stock-docs-page', 'item-stock-page', 'crew-board', 'tally-jobs', 'gstr2b', 'credit-notes-page', 'office-cash-entries'] as const;

let qc: QueryClient;
const keyOf = (name: string) => [LIVE, 'FS', name] as const;
const stale = (name: string) => qc.getQueryState(keyOf(name))?.isInvalidated === true;
/** The names marked stale, of those seeded. */
const marked = () => [...DIRECTORIES, ...DOCUMENTS].filter(stale);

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

beforeEach(() => {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  for (const name of [...DIRECTORIES, ...DOCUMENTS]) qc.setQueryData(keyOf(name), { seeded: true });
  qc.setQueryData([OPEN_BOOK_PROFILE, 'FS'], { seeded: true });
  http.request.mockReset();
});
afterEach(() => qc.clear());

describe('the scopes themselves', () => {
  it('no document scope names a directory; only a master refreshes one', () => {
    const offenders = (Object.keys(LIVE_SCOPES) as LiveScope[])
      .filter((s) => !MASTERS.includes(s))
      .flatMap((s) => (LIVE_SCOPES[s] as readonly string[]).filter((n) => (DIRECTORIES as readonly string[]).includes(n)).map((n) => `${s}: ${n}`));
    expect(offenders).toEqual([]);
  });

  it('the outbox names the scopes of each call, documents only', () => {
    expect(OUTBOX_WRITE_SCOPES.deliverOrder).toEqual(['trips', 'invoices', 'receipts', 'counter']);
    expect(OUTBOX_WRITE_SCOPES.inspectGrn).toEqual(['purchases', 'stock']);
    expect(Object.values(OUTBOX_WRITE_SCOPES).flat().filter((s) => MASTERS.includes(s))).toEqual([]);
  });

  it('the component writes: a customer change, a scan linked', () => {
    void invalidateLive(qc, ...CUSTOMER_OWNER_SCOPES);
    expect(['customer-name', 'customer-search', 'customer-picker', 'receivables'].every(stale)).toBe(true);
    expect(['items', 'item-name', 'staff-name', 'orders-page', 'trips'].some(stale)).toBe(false);
    qc.clear();
    for (const name of [...DIRECTORIES, ...DOCUMENTS]) qc.setQueryData(keyOf(name), { seeded: true });
    void invalidateLive(qc, ...scanLinkScopes('ORDER'));
    expect(marked()).toEqual(['orders-page', 'order', 'scans', 'crew-board']);
  });
});

describe('each write facade refreshes what it changed and leaves the directories alone', () => {
  it('billing: a cancelled order (orders and stock), an opened counter, a contra entry', async () => {
    http.request.mockResolvedValue({});
    const billing = capture(() => useBillingActions());
    await billing.cancelOrder('o1', 'Customer cancelled', 'u1');
    expect(marked()).toEqual(['orders-page', 'order', 'item-stock-page', 'crew-board']);
    for (const name of [...DIRECTORIES, ...DOCUMENTS]) qc.setQueryData(keyOf(name), { seeded: true });
    await billing.openCounter({ denominations: {} }, 'u1');
    expect(marked()).toEqual(['counter-day', 'office-cash-entries']);
    for (const name of [...DIRECTORIES, ...DOCUMENTS]) qc.setQueryData(keyOf(name), { seeded: true });
    await billing.recordContra({}, 'u1', 'k1');
    expect(marked()).toEqual(['office-cash-entries']);
  });

  it('crew: a claim refreshes the duty boards only', async () => {
    http.request.mockResolvedValue({});
    await capture(() => useCrewActions()).claim('PICK', 'o1');
    expect(CREW_SCOPES).toEqual(['crew']);
    expect(marked()).toEqual(['orders-page', 'order', 'trips', 'trip', 'crew-board']);
  });

  it('logistics: an order taken off a trip refreshes the trips, the invoices and the stock', async () => {
    http.request.mockResolvedValue({});
    await capture(() => useLogisticsActions()).revokeFromTrip('o1', 'Wrong stop', 'u1');
    expect(marked().filter((n) => (DIRECTORIES as readonly string[]).includes(n))).toEqual([]);
    expect(['trips', 'trip', 'order', 'orders-page', 'receivables', 'item-stock-page'].every(stale)).toBe(true);
  });

  it('logistics: a trip resequenced refreshes the trips', async () => {
    http.request.mockResolvedValue({});
    await capture(() => useTripSequence()).mutateAsync({ tripId: 't1', orderIds: ['o1', 'o2'] });
    expect(marked().filter((n) => (DIRECTORIES as readonly string[]).includes(n))).toEqual([]);
    expect(['trips', 'trip'].every(stale)).toBe(true);
    expect(['receivables', 'scans', 'purchase-orders-page'].some(stale)).toBe(false);
  });

  it('purchase: goods received refresh the purchase lists, not the supplier directory', async () => {
    http.request.mockResolvedValue({ createdPoId: 'p1', createdGrnId: 'g1', grnNo: 'GRN/1' });
    await capture(() => usePurchaseActions()).receiveIncoming('i1', { godownId: 'g', assignedTo: 'u2', items: [] }, 'u1');
    expect(marked()).toEqual(['purchase-orders-page', 'receiving-page']);
  });

  it('scan: a document read again refreshes the scans only', async () => {
    http.request.mockResolvedValue({});
    await capture(() => useScanActions()).readAgain('d1');
    expect(marked()).toEqual(['scans']);
  });

  it('supervisor: a petty voucher approved refreshes office cash; the company saved refreshes the seller block too', async () => {
    http.request.mockResolvedValue({});
    const admin = capture(() => useAdminActions());
    await admin.approvePetty('v1', 'ok', 'u1');
    expect(marked()).toEqual(['office-cash-entries']);
    expect(qc.getQueryState([OPEN_BOOK_PROFILE, 'FS'])?.isInvalidated).toBe(false);
    await admin.updateCompany('c1', { name: 'Book' }, 'u1');
    expect(qc.getQueryState([OPEN_BOOK_PROFILE, 'FS'])?.isInvalidated).toBe(true);
    expect(marked().filter((n) => (DIRECTORIES as readonly string[]).includes(n))).toEqual([]);
  });

  it('tally: an entry brought in refreshes the documents it can make, never a directory (after a refusal too)', async () => {
    http.request.mockRejectedValue(new Error('refused'));
    await expect(capture(() => useTallyActions()).bringIn('d1', null)).rejects.toThrow('refused');
    expect(BRING_IN_SCOPES.filter((s) => MASTERS.includes(s))).toEqual([]);
    expect(marked().filter((n) => (DIRECTORIES as readonly string[]).includes(n))).toEqual([]);
    expect(['tally-jobs', 'orders-page', 'receivables', 'purchase-orders-page', 'stock-docs-page'].every(stale)).toBe(true);
    expect(['scans', 'gstr2b', 'item-name', 'customer-picker'].some(stale)).toBe(false);
  });
});
