// 0.2.0 piece 13a: Reverse receipt. A reason first, then the review (`confirmFinal`: the receipt, the customer, the amount, the
// bills that reopen, the fixed Tally line); nothing is sent before its Confirm, and Cancel at either step sends nothing. Only a
// collection receipt that is active, with nothing waiting for Tally, offers it. Rendered on the server, as the dialog tests.
import type { ReactElement } from 'react';
import { renderToStaticMarkup as render } from 'react-dom/server';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { ConfirmBox } from '../../components/ConfirmDialog';
import { FINAL_TALLY_LINE, useConfirm } from '../../store/confirm';
import { useNoteDialog } from '../../store/noteDialog';
import { reverseReceiptReview } from './finalReviews';
import { askReverseReceipt, offersReceiptReverse } from './ReceiptReversal';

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

const receipt = {
  id: 'r1',
  receiptNo: 'RC/26-27/0007',
  total: 1500,
  components: [
    { mode: 'CASH' as const, amount: 500, reference: null },
    { mode: 'UPI' as const, amount: 1000, reference: 'UTR1' },
  ],
  allocations: [
    { billId: 'b1', ref: 'CW/26-27/0101', amount: 1000 },
    { billId: 'b2', ref: 'CW/26-27/0102', amount: 500 },
  ],
  customer: { name: 'Test Customer' },
};

describe('Reverse receipt', () => {
  it('sends nothing before Confirm: the reason, then the review, then once with the reason', async () => {
    const send = vi.fn(() => Promise.resolve({}));
    const done = askReverseReceipt(receipt as never, send);
    expect(useNoteDialog.getState().request?.title).toBe('Reverse receipt RC/26-27/0007?');
    useNoteDialog.getState().close('Paid twice');
    await flush();
    expect(send).not.toHaveBeenCalled();
    expect(useConfirm.getState().request?.kind).toBe('final');
    const html = box();
    expect(html).toContain('Receipt RC/26-27/0007');
    expect(html).toContain('Test Customer');
    expect(html).toContain('CW/26-27/0101');
    expect(html).toContain('Reopens: this goes back on the bill');
    expect(html).toContain('Paid twice');
    expect(html).toContain(FINAL_TALLY_LINE.replace("'", '&#x27;'));
    expect(html).toContain('Reverse receipt');
    useConfirm.getState().settle(true);
    await expect(done).resolves.toBe(true);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith('Paid twice');
  });

  it('Cancel on the reason sends nothing, and no review opens', async () => {
    const send = vi.fn(() => Promise.resolve({}));
    const done = askReverseReceipt(receipt as never, send);
    useNoteDialog.getState().close(null);
    await expect(done).resolves.toBe(false);
    expect(useConfirm.getState().request).toBeNull();
    expect(send).not.toHaveBeenCalled();
  });

  it('Cancel on the review sends nothing', async () => {
    const send = vi.fn(() => Promise.resolve({}));
    const done = askReverseReceipt(receipt as never, send);
    useNoteDialog.getState().close('Paid twice');
    await flush();
    useConfirm.getState().settle(false);
    await expect(done).resolves.toBe(false);
    expect(send).not.toHaveBeenCalled();
  });

  it('the review: amount, each mode, the reason, a line per bill that reopens', () => {
    const r = reverseReceiptReview({ ...receipt, customer: 'Test Customer', reason: ' Paid twice ' });
    expect(r.figures?.map((f) => f.label)).toEqual(['Amount', 'Cash', 'UPI', 'Reason']);
    expect(r.figures?.[3].value).toBe('Paid twice');
    expect(r.lines).toHaveLength(2);
    expect(r.confirmLabel).toBe('Reverse receipt');
    expect(r.tally).not.toBe(false);
  });
});

describe('when Reverse receipt is offered', () => {
  const active = { context: 'COLLECTION' as const, status: 'ACTIVE', tallyRequest: null, tallyCancelFinal: false };

  it('an active collection receipt, to the person who may', () => {
    expect(offersReceiptReverse(active, true)).toBe(true);
  });

  it('hidden without the permission, for a counter or delivery receipt, once reversed, while a request waits, once final', () => {
    expect(offersReceiptReverse(active, false)).toBe(false);
    expect(offersReceiptReverse({ ...active, context: 'COUNTER' as never }, true)).toBe(false);
    expect(offersReceiptReverse({ ...active, status: 'REVERSED' }, true)).toBe(false);
    expect(offersReceiptReverse({ ...active, tallyRequest: 'CANCEL' }, true)).toBe(false);
    expect(offersReceiptReverse({ ...active, tallyCancelFinal: true }, true)).toBe(false);
  });
});
