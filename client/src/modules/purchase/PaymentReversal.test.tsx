// 0.2.0 piece 13a: Reverse supplier payment on the payments register. A reason first, then the review (`confirmFinal`: the
// voucher, the supplier, the amount, the bills that reopen, the fixed Tally line); nothing is sent before its Confirm. A row
// shows where the payment stands (the cancel waiting for Tally with who, when and why, and its Withdraw; a refusal; Reversed)
// and offers Reverse only when it may. Rendered on the server, as the dialog tests.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactElement } from 'react';
import { renderToStaticMarkup as render } from 'react-dom/server';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { ConfirmBox } from '../../components/ConfirmDialog';
import type { PaymentView } from '../../domain/payables';
import { FINAL_TALLY_LINE, useConfirm } from '../../store/confirm';
import { useNoteDialog } from '../../store/noteDialog';
import { reversePaymentReview } from './finalReviews';
import { askReversePayment, offersPaymentReverse, PaymentTallyActions, type usePaymentReverser } from './PaymentReversal';

const realError = console.error;
const quiet = vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
  if (!String(args[0]).includes('useLayoutEffect does nothing on the server')) realError(...args);
});
afterAll(() => quiet.mockRestore());

/** The markup without React's text separators (<!-- -->), so a sentence reads whole. */
const renderToStaticMarkup = (el: ReactElement) => render(el).replace(/<!-- -->/g, '');
const flush = () => new Promise((r) => setTimeout(r, 0));
const box = () => {
  const s = useConfirm.getState();
  return s.request ? renderToStaticMarkup(<ConfirmBox request={s.request} sending={s.sending} failed={s.failed} settle={s.settle} />) : '';
};

afterEach(() => {
  if (useConfirm.getState().request) useConfirm.setState({ sending: false });
  useConfirm.getState().settle(false);
  useNoteDialog.getState().close(null);
});

const payment = {
  id: 'p1',
  voucherNo: 'PV/26-27/0003',
  amount: 2400,
  mode: 'BANK' as const,
  reference: 'NEFT-77',
  fromCounter: false,
  allocations: [{ billId: 'b1', ref: 'PB/26-27/0011', supplierBillNo: 'S-501', billDate: '2026-12-01', amount: 2400 }],
  supplier: { name: 'Test Supplier' },
};

describe('Reverse supplier payment', () => {
  it('sends nothing before Confirm: the reason, then the review, then once with the reason', async () => {
    const send = vi.fn(() => Promise.resolve({}));
    const done = askReversePayment(payment as never, send);
    expect(useNoteDialog.getState().request?.title).toBe('Reverse payment PV/26-27/0003?');
    useNoteDialog.getState().close('Wrong supplier');
    await flush();
    expect(send).not.toHaveBeenCalled();
    const html = box();
    expect(html).toContain('Payment voucher PV/26-27/0003');
    expect(html).toContain('Test Supplier');
    expect(html).toContain('PB/26-27/0011 (S-501)');
    expect(html).toContain('NEFT-77');
    expect(html).toContain(FINAL_TALLY_LINE.replace("'", '&#x27;'));
    useConfirm.getState().settle(true);
    await expect(done).resolves.toBe(true);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith('Wrong supplier');
  });

  it('Cancel at the reason or at the review sends nothing', async () => {
    const send = vi.fn(() => Promise.resolve({}));
    const first = askReversePayment(payment as never, send);
    useNoteDialog.getState().close(null);
    await expect(first).resolves.toBe(false);
    const second = askReversePayment(payment as never, send);
    useNoteDialog.getState().close('Wrong supplier');
    await flush();
    useConfirm.getState().settle(false);
    await expect(second).resolves.toBe(false);
    expect(send).not.toHaveBeenCalled();
  });

  it('a cash payment from the billing counter says so in the review', () => {
    const r = reversePaymentReview({ ...payment, mode: 'CASH', fromCounter: true, supplierName: 'Test Supplier', reason: 'x y z' });
    expect(r.figures?.[1]).toEqual({ label: expect.any(String), value: 'From the billing counter' });
    expect(r.confirmLabel).toBe('Reverse payment');
  });
});

describe('when Reverse is offered', () => {
  const active = { status: 'ACTIVE', tallyRequest: null, tallyCancelFinal: false };
  it('an active payment, to the person who may; hidden otherwise', () => {
    expect(offersPaymentReverse(active, true)).toBe(true);
    expect(offersPaymentReverse(active, false)).toBe(false);
    expect(offersPaymentReverse({ ...active, status: 'REVERSED' }, true)).toBe(false);
    expect(offersPaymentReverse({ ...active, tallyRequest: 'CANCEL' }, true)).toBe(false);
    expect(offersPaymentReverse({ ...active, tallyCancelFinal: true }, true)).toBe(false);
  });
});

describe('the row: where the payment stands', () => {
  const reverser = (over: Partial<ReturnType<typeof usePaymentReverser>> = {}): ReturnType<typeof usePaymentReverser> => ({
    may: true,
    mayWithdraw: true,
    ask: vi.fn(() => Promise.resolve(true)),
    busyId: null,
    withdraw: { ask: vi.fn(() => Promise.resolve(true)), busyId: null, wasSent: () => false },
    ...over,
  });
  const row = (p: Partial<PaymentView>, r = reverser()) =>
    renderToStaticMarkup(
      <QueryClientProvider client={new QueryClient()}>
        <PaymentTallyActions p={{ ...payment, status: 'ACTIVE', ...p } as PaymentView} reverser={r} compact />
      </QueryClientProvider>,
    );

  it('active: Reverse, no state', () => {
    const html = row({});
    expect(html).toContain('Reverse');
    expect(html).not.toContain('data-tally-state');
  });

  it('a cancel waiting for Tally: who, when, why, Withdraw, and no Reverse', () => {
    const html = row({ tallyRequest: 'CANCEL', tallyRequestedAt: '2026-12-04T05:30:00.000Z', tallyRequestedByName: 'Asha', tallyRequestReason: 'Wrong supplier' });
    expect(html).toContain('data-tally-state="requested"');
    expect(html).toContain('Cancel requested: waits for Tally');
    expect(html).toContain('By Asha');
    expect(html).toContain('Why: Wrong supplier');
    expect(html).toContain('Withdraw request');
    expect(html).not.toMatch(/>\s*Reverse<span/);
  });

  it('Withdraw hidden without the permission, or once the page knows the cancel was handed to Tally', () => {
    const waiting = { tallyRequest: 'CANCEL' };
    expect(row(waiting, reverser({ mayWithdraw: false }))).not.toContain('Withdraw request');
    expect(row(waiting, reverser({ withdraw: { ask: vi.fn(), busyId: null, wasSent: () => true } }))).not.toContain('Withdraw request');
  });

  it("Tally's refusal shows its reason; Reverse is offered again", () => {
    const html = row({ tallyRefusal: 'Voucher is locked' });
    expect(html).toContain('Tally refused: Voucher is locked');
    expect(html).toContain('Reverse');
  });

  it('reversed: the badge with who and why, Cancelled in Tally when it was, no Reverse', () => {
    const html = row({ status: 'REVERSED', reversedByName: 'Asha', reverseReason: 'Wrong supplier', tallyCancelFinal: true });
    expect(html).toContain('Reversed');
    expect(html).toContain('by Asha');
    expect(html).toContain('Cancelled in Tally');
    expect(html).not.toMatch(/>\s*Reverse<span/);
  });

  it('nothing to do for a person without the permission', () => {
    expect(row({}, reverser({ may: false }))).toBe('');
  });
});
