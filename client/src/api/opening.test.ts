// The supervisor's opening balances, banks and heads and an item's movements, without a server: each
// kind reaches its owner's route with the body that service takes, and the answers (shaped as the staging traces) parse.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setConfigForTests } from '../config';
import { configureClient } from './client';
import { getItemMovements } from './inventory';
import { getOpeningStatus, postOpening, previewOpening } from './opening';
import { saveBank } from './settings';

let fetchMock: ReturnType<typeof vi.fn>;
const sent = (call = 0) => JSON.parse((fetchMock.mock.calls[call][1] as RequestInit).body as string);
const urlOf = (call = 0) => new URL(fetchMock.mock.calls[call][0] as string, 'http://localhost');
const answer = (data: unknown) => fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ success: true, data }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
const page = (n: number, pages: number, total: number) => ({ totalItems: total, totalPages: pages, currentPage: n, limit: 100, hasNextPage: n < pages, hasPrevPage: n > 1 });

beforeEach(() => {
  setConfigForTests({ apiBaseUrl: '/api' });
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  configureClient({ activeCompany: () => 'CTL' });
});
afterEach(() => vi.unstubAllGlobals());

const preview = (importId?: string) => ({
  ...(importId ? { importId } : {}),
  kind: 'X',
  columns: ['customer', 'bill_ref'],
  valid: 1,
  invalid: 0,
  total: 1500,
  replaces: 1,
  blocked: null,
  items: [{ line: 2, ok: true, error: null, cells: ['API Test Customer Three', 'API-OPEN-1'], amount: 1500 }],
  pagination: page(1, 1, 1),
});

describe('opening balances', () => {
  it('each kind is checked by the service that owns it', async () => {
    answer(preview('imp-1'));
    const stock = await previewOpening('STOCK', 'item,godown,qty,rate\n');
    expect(urlOf().pathname).toBe('/api/inventory/opening/import');
    expect(sent()).toEqual({ kind: 'STOCK', csv: 'item,godown,qty,rate\n' });
    expect(stock.importId).toBe('imp-1');
    const routes = [
      ['CUSTOMER_BILLS', '/api/customers/opening/preview'],
      ['CASH_BANK', '/api/customers/opening/cash-bank/preview'],
      ['SUPPLIER_BILLS', '/api/purchase/suppliers/opening/preview'],
    ] as const;
    for (const [i, [kind, path]] of routes.entries()) {
      answer(preview());
      const p = await previewOpening(kind, 'a,b\n');
      expect(urlOf(i + 1).pathname).toBe(path);
      expect(sent(i + 1)).toEqual({ csv: 'a,b\n' });
      expect(p.items[0].cells).toEqual(['API Test Customer Three', 'API-OPEN-1']);
    }
  });

  it('stock posts the saved import by id; the other kinds send the file again', async () => {
    answer({ importId: 'imp-1', status: 'CONFIRMED', posted: 10, total: 500, replaced: 9, confirmedAt: '2026-11-11T05:07:26.945Z' });
    expect((await postOpening('STOCK', 'ignored', 'imp-1', true)).posted).toBe(10);
    expect(urlOf().pathname).toBe('/api/inventory/opening/confirm');
    expect(sent()).toEqual({ importId: 'imp-1', replace: true });
    answer({ importId: 'log-1', kind: 'SUPPLIER_BILLS', posted: 1, valid: 1, total: 1500, replaced: 0, postedAt: '2026-11-12T12:01:42.755Z' });
    await postOpening('SUPPLIER_BILLS', 'a,b\n', null, false);
    expect(urlOf(1).pathname).toBe('/api/purchase/suppliers/opening/post');
    expect(sent(1)).toEqual({ csv: 'a,b\n', replace: false });
  });

  it('reads one status for every kind, stock without its cost for those who may not see it', async () => {
    const counts = { entries: 1, total: 1600 };
    answer({
      companyId: 'FS',
      goLiveAt: null,
      goLiveBy: null,
      goLive: [{ kind: 'CUSTOMER_BILLS', label: 'Customer outstandings', goLiveAt: '2026-11-11T04:37:29.117Z', goLiveBy: 'Arun Varma (Supervisor)' }],
      stockEstimated: false,
      estimatedBatches: 0,
      counts: { STOCK: { entries: 10, total: null }, CUSTOMER_BILLS: counts, SUPPLIER_BILLS: counts, CASH_BANK: counts },
      cashBank: [{ account: 'API TEST BANK', kind: 'BANK', amount: 11500, asOf: '2026-11-11' }],
      imports: [{ id: 'i1', kind: 'STOCK', rows: 10, total: null, replaced: true, at: '2026-11-11T05:07:26.945Z', by: 'usr-arun', byName: 'Arun Varma (Supervisor)', label: 'Opening stock' }],
    });
    const s = await getOpeningStatus();
    expect(urlOf().pathname).toBe('/api/inventory/opening/status');
    expect(s.counts.STOCK.total).toBeNull();
    expect(s.goLive[0].goLiveAt).toBe('2026-11-11T04:37:29.117Z');
  });
});

describe('banks, World Market links and movements', () => {
  it('a new bank carries a request key and the trimmed name, and no id', async () => {
    answer({ id: 'b1', name: 'HDFC Bank', tallyName: null, active: true });
    await saveBank({ name: '  HDFC Bank ' });
    expect(urlOf().pathname).toBe('/api/office-cash/banks');
    const body = sent();
    expect(body.name).toBe('HDFC Bank');
    expect(body.sourceRequestId).toMatch(/^bank-/);
    expect('id' in body).toBe(false);
  });

  it('a movement history reads one page, newest first, the balance before it worked back', async () => {
    const item = { id: 'it1', sku: 'CTL1006', name: 'Item', uom: 'Tin', uomPrecision: 0 };
    const mv = (id: string, delta: number, balanceAfter: number) => ({ id, timestamp: '2026-11-11T05:37:28.724Z', type: 'INWARD', label: 'Received (purchase)', ref: 'GRN-1', godownId: 'g1', batchNumber: 'B1', delta, quarantinedDelta: 0, batchBalanceAfter: balanceAfter, balanceAfter, note: null, createdBy: 'u', createdByName: 'Manoj' });
    answer({ item, godownId: null, openingBalance: 0, closingBalance: 70, items: [mv('m7', 10, 70), mv('m6', 10, 60)], pagination: { ...page(1, 500, 1000), totalCapped: true }, nextCursor: 'c2' });
    const m = await getItemMovements('it1', null, { limit: 2 });
    expect(Object.fromEntries(urlOf(0).searchParams)).toEqual({ limit: '2', sortOrder: 'desc' });
    expect(m.rows.map((r) => r.id)).toEqual(['m7', 'm6']);
    expect(m.opening).toBe(50);
    expect(m.total).toBe(1000);
    expect(m.capped).toBe(true);
    expect(m.nextCursor).toBe('c2');
  });
});
