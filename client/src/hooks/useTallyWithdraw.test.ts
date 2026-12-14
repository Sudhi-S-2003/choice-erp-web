// 0.2.0 piece 13a: Withdraw a request waiting for Tally. A plain confirm first (D2-50: it posts nothing): nothing is sent before
// its yes; the yes sends once; a refusal is said in words, and "already handed to Tally" hides that document's Withdraw. And the
// writes refresh only the queries of what they changed.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setConfigForTests } from '../config';
import { configureClient } from '../api/client';
import { useConfirm } from '../store/confirm';
import { useToasts } from '../store/toast';
import { tallyRequestActions } from './useTallyRequestActions';
import { askWithdraw } from './useTallyWithdraw';

const flush = () => new Promise((r) => setTimeout(r, 0));
const lastToast = () => useToasts.getState().toasts[useToasts.getState().toasts.length - 1];
const target = { id: 'r1', noun: 'receipt', number: 'RC-7', action: 'CANCEL' as const };

beforeEach(() => useToasts.setState({ toasts: [], paused: false }));
afterEach(() => useConfirm.getState().settle(false));

describe('askWithdraw', () => {
  it('sends nothing before the yes; a plain confirm naming the document; then once', async () => {
    const run = vi.fn(() => Promise.resolve({}));
    const done = askWithdraw(target, run);
    await flush();
    expect(run).not.toHaveBeenCalled();
    const req = useConfirm.getState().request;
    expect(req?.kind).toBe('plain');
    expect(req?.title).toBe('Withdraw the reversal of receipt RC-7?');
    expect(req?.confirmLabel).toBe('Withdraw request');
    useConfirm.getState().settle(true);
    await expect(done).resolves.toBe(true);
    expect(run).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledWith('r1');
    expect(lastToast()?.message).toBe('RC-7: request withdrawn; the receipt stands as it is.');
  });

  it('No sends nothing', async () => {
    const run = vi.fn(() => Promise.resolve({}));
    const done = askWithdraw(target, run);
    useConfirm.getState().settle(false);
    await expect(done).resolves.toBe(false);
    expect(run).not.toHaveBeenCalled();
  });

  it('already handed to Tally: said in words, no code, and the page marks it sent', async () => {
    const run = vi.fn(() => Promise.reject(Object.assign(new Error('409 TALLY_REQUEST_SENT'), { code: 'TALLY_REQUEST_SENT', status: 409 })));
    const markSent = vi.fn();
    const done = askWithdraw(target, run, markSent);
    useConfirm.getState().settle(true);
    await expect(done).resolves.toBe(false);
    expect(markSent).toHaveBeenCalledWith('r1');
    const shown = lastToast();
    expect(shown?.tone).toBe('error');
    expect(shown?.message).toBe('The cancel was already handed to Tally, so it can no longer be withdrawn.');
  });

  it('another refusal does not mark it sent', async () => {
    const run = vi.fn(() => Promise.reject(Object.assign(new Error('409 NO_TALLY_REQUEST'), { code: 'NO_TALLY_REQUEST', status: 409 })));
    const markSent = vi.fn();
    const done = askWithdraw(target, run, markSent);
    useConfirm.getState().settle(true);
    await done;
    expect(markSent).not.toHaveBeenCalled();
    expect(lastToast()?.message).toBe('Nothing waits for Tally on this document any more. Read it again to see where it stands.');
  });
});

describe('tallyRequestActions: the live routes, each refreshing only its own scope', () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  const JSON_TYPE = { 'Content-Type': 'application/json' };
  const answer = (data: unknown) => fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ success: true, data, timestamp: '' }), { status: 200, headers: JSON_TYPE }));
  const urlOf = (call = 0) => new URL(fetchMock.mock.calls[call][0] as string, 'http://localhost').pathname;
  const sent = (call = 0) => JSON.parse((fetchMock.mock.calls[call][1] as RequestInit).body as string);

  beforeEach(() => {
    setConfigForTests({ apiBaseUrl: '/api' });
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    configureClient({ activeCompany: () => 'CTL' });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('reverse a receipt: the reason, trimmed; the receipts scope', async () => {
    const refresh = vi.fn();
    answer({ id: 'r1', receiptNo: 'RC-7', status: 'ACTIVE', tallyRequest: 'CANCEL' });
    const a = await tallyRequestActions(refresh).reverseReceipt('r1', '  Paid twice ');
    expect(urlOf()).toBe('/api/receivables/receipts/r1/reverse');
    expect(sent()).toEqual({ reason: 'Paid twice' });
    expect(a.tallyRequest).toBe('CANCEL');
    expect(refresh).toHaveBeenCalledWith('receipts');
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('reverse a supplier payment; the supplierPayments scope', async () => {
    const refresh = vi.fn();
    answer({ id: 'p1', voucherNo: 'PV-3', status: 'REVERSED' });
    await tallyRequestActions(refresh).reversePayment('p1', 'Wrong supplier');
    expect(urlOf()).toBe('/api/payables/payments/p1/reverse');
    expect(refresh).toHaveBeenCalledWith('supplierPayments');
  });

  it('each withdraw: its own path, an empty body, its own scope', async () => {
    const cases = [
      ['withdrawReceipt', '/api/receivables/receipts/x/tally-request/withdraw', 'receipts', { id: 'x', receiptNo: 'RC' }],
      ['withdrawPayment', '/api/payables/payments/x/tally-request/withdraw', 'supplierPayments', { id: 'x', voucherNo: 'PV' }],
      ['withdrawBill', '/api/payables/bills/x/tally-request/withdraw', 'supplierBills', { id: 'x', billRef: 'PB' }],
      ['withdrawOfficeCash', '/api/office-cash/x/tally-request/withdraw', 'officeCash', { id: 'x', voucherNo: 'OC' }],
      ['withdrawCreditNote', '/api/receivables/credit-notes/x/tally-request/withdraw', 'creditNotes', { id: 'x', cnNo: 'CN' }],
    ] as const;
    for (const [i, [name, path, scope, data]] of cases.entries()) {
      const refresh = vi.fn();
      answer(data);
      await tallyRequestActions(refresh)[name]('x');
      expect(urlOf(i)).toBe(path);
      expect(sent(i)).toEqual({});
      expect(refresh).toHaveBeenCalledWith(scope);
    }
  });

  it('a refusal refreshes nothing', async () => {
    const refresh = vi.fn();
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ success: false, error: { code: 'TALLY_REQUEST_SENT', message: 'Sent.' } }), { status: 409, headers: JSON_TYPE }));
    await expect(tallyRequestActions(refresh).withdrawReceipt('x')).rejects.toMatchObject({ code: 'TALLY_REQUEST_SENT' });
    expect(refresh).not.toHaveBeenCalled();
  });
});
