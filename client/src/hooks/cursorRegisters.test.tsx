// The purchase and inventory registers paged by cursor (0.2.0 step 2a-2): what each page hook sends. Page 1 sends neither a
// page nor a cursor (the service counts it), a later page its cursor alone, and the sort goes with both where the route
// takes one. React Query and the hooks are the real ones; useQuery is watched for each hook's query function, which is then
// run by hand, and only the HTTP boundary (api/client.ts request) is a stand-in that records what was asked.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useGodownStockDocPage, useDamagePage, usePickedPage } from './useGodownPages';
import { useInspectionQueuePage, usePaymentPage, usePurchaseOrderPage, useReceivingPage, useReturnPage, useTransferPage } from './usePagedLists';
import { useBillPage, useIncomingPage, useSupplierLedgerPage } from './usePurchaseLists';
import { useStockDocPage, useSupplierBillPage } from './useSupervisorPages';

const http = vi.hoisted(() => ({ request: vi.fn() }));
const fns = vi.hoisted(() => [] as { key: readonly unknown[]; queryFn: (ctx: { signal: AbortSignal }) => Promise<unknown> }[]);
const session = vi.hoisted(() => ({ state: { activeCompany: 'FS' as string | null, permissions: new Set<string>(['*']) as ReadonlySet<string> } }));

vi.mock('@tanstack/react-query', async (importOriginal) => {
  const real = await importOriginal<typeof import('@tanstack/react-query')>();
  const useQuery = ((options: { queryKey: readonly unknown[]; queryFn: (ctx: { signal: AbortSignal }) => Promise<unknown> }, client?: QueryClient) => {
    fns.push({ key: options.queryKey, queryFn: options.queryFn });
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

const EMPTY = { items: [], pagination: { limit: 25, totalItems: null }, nextCursor: null };
const LEDGER = { supplier: { id: 's1' }, closingBalance: 0, buckets: null, openBills: null, ...EMPTY };

/** Renders the hook once, runs the query function of the read named `name`, and hands back the query it sent (unset keys dropped). */
async function sent(name: string, hook: () => unknown): Promise<Record<string, unknown>> {
  fns.length = 0;
  http.request.mockReset();
  http.request.mockResolvedValue(name === 'supplier-ledger-page' ? LEDGER : EMPTY);
  function Probe() {
    hook();
    return null;
  }
  renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <Probe />
    </QueryClientProvider>,
  );
  const read = fns.find((f) => f.key[2] === name);
  if (!read) throw new Error(`no read named ${name}`);
  await read.queryFn({ signal: new AbortController().signal });
  expect(http.request).toHaveBeenCalledTimes(1);
  const query = (http.request.mock.calls[0][1] as { query: Record<string, unknown> }).query;
  return Object.fromEntries(Object.entries(query).filter(([, v]) => v !== undefined && v !== ''));
}

const FIRST = { limit: 25, sortOrder: 'desc' as const };
const LATER = { cursor: 'c2', limit: 25, sortOrder: 'desc' as const };

beforeEach(() => {
  session.state = { activeCompany: 'FS', permissions: new Set(['*']) };
});

describe('page 1 sends no page and no cursor; a later page its cursor alone; the sort goes with both', () => {
  // [read name, hook on page 1, hook on a later page, the sort it sends ({} where the route takes none)]
  const cases: [string, (q: { cursor?: string; limit: number; sortOrder: 'asc' | 'desc' }) => unknown, Record<string, string>][] = [
    ['purchase-orders-page', (q) => usePurchaseOrderPage({ ...q, sortBy: 'expectedDate', statuses: ['SENT'] }), { sortBy: 'expectedDate', sortOrder: 'desc' }],
    ['receiving-page', (q) => useReceivingPage({ ...q, sortBy: 'inspectedAt' }), { sortBy: 'inspectedAt', sortOrder: 'desc' }],
    ['inspection-queue', (q) => useInspectionQueuePage({ ...q, sortBy: 'createdAt', assignedTo: 'usr-1' }), { sortBy: 'createdAt', sortOrder: 'desc', assignedTo: 'usr-1' }],
    ['supplier-bills-page', (q) => useBillPage({ ...q, sortBy: 'dueDate', filter: 'ALL', today: '2026-12-05', dueFrom: '2026-12-01', dueTo: '2026-12-31' }), { sortBy: 'dueDate', sortOrder: 'desc', dueFrom: '2026-12-01', dueTo: '2026-12-31' }],
    ['supplier-payments-page', (q) => usePaymentPage({ ...q, sortBy: 'amount' }), { sortBy: 'amount', sortOrder: 'desc' }],
    ['incoming-page', (q) => useIncomingPage({ ...q, sortBy: 'invoiceDate', stage: 'NEW' }), { sortBy: 'invoiceDate', sortOrder: 'desc', stage: 'NEW' }],
    ['transfers-page', (q) => useTransferPage({ ...q, sortBy: 'createdAt', status: 'IN_TRANSIT' }), { sortBy: 'createdAt', sortOrder: 'desc', status: 'IN_TRANSIT' }],
    // The returns route takes the order only (no sortBy)
    ['returns-page', (q) => useReturnPage({ ...q, sortBy: 'createdAt', status: 'INSPECTED' }), { sortOrder: 'desc', status: 'INSPECTED' }],
    ['damage-page', (q) => useDamagePage({ ...q, sortBy: 'loggedAt' }), { sortBy: 'loggedAt', sortOrder: 'desc' }],
    ['stock-docs-latest', (q) => useGodownStockDocPage({ ...q, sortBy: 'createdAt', actorId: 'usr-1' }), { sortBy: 'createdAt', sortOrder: 'desc' }],
    // The picked route has one order and takes no sort at all
    ['picked-page', (q) => usePickedPage({ cursor: q.cursor, limit: q.limit }), {}],
    // The supplier's ledger takes the order only
    ['supplier-ledger-page', (q) => useSupplierLedgerPage('s1', q), { sortOrder: 'desc' }],
  ];

  it.each(cases)('%s', async (name, hook, sort) => {
    const first = await sent(name, () => hook(FIRST));
    expect(first).not.toHaveProperty('page');
    expect(first).not.toHaveProperty('cursor');
    expect(first).toMatchObject({ limit: 25, ...sort });
    if (!('sortBy' in sort)) expect(first).not.toHaveProperty('sortBy');
    const later = await sent(name, () => hook(LATER));
    expect(later).not.toHaveProperty('page');
    expect(later).toMatchObject({ cursor: 'c2', limit: 25, ...sort });
  });

  it("the supervisor's queues: bills waiting for acceptance and stock documents waiting for approval", async () => {
    const bills = await sent('supplier-bills-page', () => useSupplierBillPage({ ...FIRST, sortBy: 'createdAt', status: 'AWAITING_ACCEPTANCE' }));
    expect(bills).toEqual({ limit: 25, sortBy: 'createdAt', sortOrder: 'desc', status: 'AWAITING_ACCEPTANCE' });
    const docs = await sent('stock-docs-page', () => useStockDocPage({ ...LATER, sortBy: 'createdAt', status: 'AWAITING_APPROVAL', actorId: 'usr-1' }));
    expect(docs).toEqual({ cursor: 'c2', limit: 25, sortBy: 'createdAt', sortOrder: 'desc', status: 'AWAITING_APPROVAL' });
  });
});
