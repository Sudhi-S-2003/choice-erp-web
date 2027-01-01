// The shared History panel (0.2.0 part 5-20b), rendered on the server (no DOM) with the signed-in person's permissions set here
// and a trail's first part put in the query cache as the live read leaves it: shown only with the route's permission, newest
// first as given, the service's wording kept ("[amount hidden]"), the actor named from the row or not at all, Previous and Next while
// the trail goes on, and every trail's key in a refresh scope.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { LIVE } from '../hooks/useApi';
import { LIVE_SCOPES } from '../hooks/liveCache';
import { actionWords, actorWords, detailKeyWords, HISTORY_KEY, HistoryPanel, historyDetail } from './HistoryPanel';

const session = vi.hoisted(() => ({ state: { me: null, activeCompany: 'CTL' as string | null, permissions: new Set<string>() as ReadonlySet<string> } }));
vi.mock('../auth/session', async (importOriginal) => {
  const real = await importOriginal<typeof import('../auth/session')>();
  const useSession = Object.assign(<T,>(select: (s: typeof session.state) => T) => select(session.state), { getState: () => session.state, subscribe: () => () => undefined });
  return { ...real, useSession };
});
const realError = console.error;
const quiet = vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
  if (!String(args[0]).includes('useLayoutEffect does nothing on the server')) realError(...args);
});
afterAll(() => quiet.mockRestore());

const holding = (...permissions: string[]) => {
  session.state = { ...session.state, permissions: new Set(permissions) };
};
let qc: QueryClient;
beforeEach(() => {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  holding();
});
const render = (el: ReactNode) =>
  renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <MemoryRouter>{el}</MemoryRouter>
    </QueryClientProvider>,
  );
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/\s+/g, ' ');
/** One page of a trail as the panel's read leaves it in the cache, under the trail's key with its cursor and size. */
const put = (trail: string, id: string, rows: unknown[], nextCursor: string | null = null) => qc.setQueryData([LIVE, 'CTL', trail, id, '', 20], { rows, total: rows.length, capped: false, nextCursor });

const BILL_ROWS = [
  { id: 'h2', action: 'BILL_POSTED', detail: 'Posted for [amount hidden]', actorId: 'u1', actorName: 'A buyer', at: '2026-12-10T05:00:00.000Z' },
  { id: 'h1', action: 'BILL_ENTERED', detail: 'Entered against GRN/7', actorId: 'system', at: '2026-12-09T05:00:00.000Z' },
];

describe('who sees a trail', () => {
  it('shows nothing without the route\'s permission', () => {
    holding('purchase:po_read');
    expect(render(<HistoryPanel of={{ kind: 'bill', id: 'b1' }} />)).toBe('');
  });

  it('shows the panel, closed, with any of the route\'s permissions', () => {
    holding('purchase:voucher_pay');
    const t = text(render(<HistoryPanel of={{ kind: 'bill', id: 'b1' }} />));
    expect(t).toContain('History');
    expect(t).not.toContain('Posted for');
  });

  it('the book\'s statutory trail needs admin:settings:view', () => {
    holding('compliance:einvoice_view');
    expect(render(<HistoryPanel of={{ kind: 'statutoryBook' }} />)).toBe('');
    holding('admin:settings:view');
    expect(text(render(<HistoryPanel of={{ kind: 'statutoryBook' }} title="Statutory history" />))).toContain('Statutory history');
  });
});

describe('a trail, open', () => {
  it('lists the rows as given, newest first, the wording kept and the actor named', () => {
    holding('purchase:bill_match_3way');
    put('bill-history', 'b1', BILL_ROWS);
    const t = text(render(<HistoryPanel of={{ kind: 'bill', id: 'b1' }} defaultOpen />));
    expect(t).toContain('Posted for [amount hidden]');
    expect(t).toContain('by A buyer');
    expect(t).toContain('by the system');
    expect(t.indexOf('Bill posted')).toBeLessThan(t.indexOf('Bill entered'));
  });

  it('turns to the next page while the trail goes on, never a list that grows', () => {
    holding('customer:ledger_view');
    put('customer-history', 'c1', [{ id: 'x', action: 'CUSTOMER_UPDATED', detail: 'Credit limit changed', reason: 'New terms', at: '2026-12-10T05:00:00.000Z' }], 'next');
    const t = text(render(<HistoryPanel of={{ kind: 'customer', id: 'c1' }} defaultOpen />));
    expect(t).toContain('Credit limit changed · Reason: New terms');
    expect(t).toContain('Next');
    expect(t).not.toContain('Load more');
  });

  it('a compliance row with no name shows the action and the time alone (no staff list permission)', () => {
    holding('compliance:einvoice_view');
    put('einvoice-history', 'e1', [{ id: 'y', action: 'EINVOICE_CANCELLED', actorId: 'u9', details: { docNo: 'INV/1', reasonCode: '2' }, at: '2026-12-10T05:00:00.000Z' }]);
    const t = text(render(<HistoryPanel of={{ kind: 'einvoice', id: 'e1' }} defaultOpen />));
    expect(t).toContain('e-Invoice cancelled');
    expect(t).toContain('Document: INV/1 · Reason code: 2');
    expect(t).not.toContain(' by ');
  });

  it('says so when nothing is recorded yet', () => {
    holding('trip:read');
    put('trip-history', 't1', []);
    expect(text(render(<HistoryPanel of={{ kind: 'trip', id: 't1' }} defaultOpen />))).toContain('Nothing recorded yet.');
  });
});

describe('the words', () => {
  it('turns codes and fields into words', () => {
    expect(actionWords('EINVOICE_CANCELLED')).toBe('e-Invoice cancelled');
    expect(actionWords('PO_APPROVED')).toBe('PO approved');
    expect(actionWords('TRIP_RELEASED')).toBe('Trip released');
    expect(detailKeyWords('vehicleNo')).toBe('Vehicle no');
    expect(detailKeyWords('remainingDistanceKm')).toBe('Distance left (km)');
    expect(historyDetail({ details: { detail: 'Extended', remainingDistanceKm: 40, nested: { a: 1 } } })).toBe('Extended · Distance left (km): 40');
    // The machine's own ids are left out, and a number the line already gives is not said twice
    expect(historyDetail({ details: { detail: 'INV/1: numbered by Tally', docNo: 'INV/1', jobId: '01a2-x', eventId: '01a2-x:NUMBERED', voucherType: 'Sales' } })).toBe('INV/1: numbered by Tally · Voucher type: Sales');
    expect(historyDetail({})).toBeNull();
    expect(actorWords({ actorId: 'u1', actorName: null }, 'A clerk')).toBe('A clerk');
    expect(actorWords({ actorId: 'u1', actorName: null })).toBeNull();
  });

  it('every trail\'s key is refreshed by a scope', () => {
    const named = new Set(Object.values(LIVE_SCOPES).flat() as string[]);
    for (const key of Object.values(HISTORY_KEY)) expect(named.has(key), key).toBe(true);
  });
});
