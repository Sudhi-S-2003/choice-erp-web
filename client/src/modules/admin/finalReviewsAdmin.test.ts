// D2-50 on the admin, Tally and statutory screens: the review each final action shows (the figures that matter, and whether
// the fixed line is the Tally one), and the delete words of each delete or deactivate (a referenced item is deactivated).
import { describe, expect, it } from 'vitest';
import { deleteWords } from '../../store/confirm';
import { retryQueued, statutoryRetryReview } from '../documents/StatutoryDialogs';
import { gstStatusLines } from './GstStatusCard';
import { templateDeleteWords } from '../email/TemplateEditor';
import { holdDecisionReview } from './ApproveCreditDialog';
import { cashEntryDeleteWords } from './CashLists';
import { numberingReview } from './DocumentNumbering';
import { godownDeleteWords } from './Godowns';
import { openingReview } from './OpeningBalances';
import { listPriceReview, priceImportReview } from './PriceLists';
import { customerPriceImportReview } from './prices/CustomerPriceImport';
import { tallyQueueReview } from './TallySync';
import { differenceReview } from './tally/DifferencesPanel';
import { syncStartReview } from './tally/NamesPanel';
import { tallyJobReview } from './tally/parts';

const figure = (r: { figures?: readonly { label: string; value: unknown }[] }, label: string) => r.figures?.find((f) => f.label === label)?.value;

describe('prices: the ERP’s own, never Tally', () => {
  it('a list price shows the price now, the new price and its day', () => {
    const r = listPriceReview({ item: 'Basmati 5 kg', list: 'Cash and carry', now: 450, price: 475.5, from: '2026-12-05', today: '2026-12-02' });
    expect(r).toMatchObject({ document: 'List price for Basmati 5 kg', party: 'Cash and carry', tally: false, confirmLabel: 'Save price' });
    expect(figure(r, 'Price now')).toBe('₹450.00');
    expect(figure(r, 'New price')).toBe('₹475.50');
    expect(figure(r, 'Effective from')).toBe('05 Dec 2026');
    expect(figure(listPriceReview({ item: 'X', list: 'L', now: null, price: 1, from: '2026-12-02', today: '2026-12-02' }), 'Effective from')).toBe('Today');
  });

  it('a price file shows the rows read and the prices it changes', () => {
    const r = priceImportReview('prices.csv', { valid: 120, changes: 37, unchanged: 83 }, ' November revision ');
    expect(r.tally).toBe(false);
    expect(figure(r, 'Prices changed')).toBe('37');
    expect(figure(r, 'Reason')).toBe('November revision');
    const c = customerPriceImportReview('ABC Foods', 'abc.csv', { valid: 10, set: 8, removed: 1, unchanged: 1 }, 'Contract');
    expect(c).toMatchObject({ party: 'ABC Foods', tally: false });
    expect(figure(c, 'Prices set')).toBe('8');
    expect(figure(c, 'Taken off')).toBe('1');
  });
});

describe('price and credit holds', () => {
  it('approving names the order, its value and what the approval covers; rejecting says it goes back to draft', () => {
    const a = holdDecisionReview({ hold: 'credit', decision: 'approve', orderNo: 'CW-0012', customer: 'ABC Foods', amount: 124500, note: ' MD agreed ', covers: 'This bill only' });
    expect(a).toMatchObject({ document: 'Order CW-0012', party: 'ABC Foods', tally: false, confirmLabel: 'Approve credit' });
    expect(figure(a, 'Order value')).toBe('₹1,24,500.00');
    expect(figure(a, 'Approval covers')).toBe('This bill only');
    expect(figure(a, 'Decision note')).toBe('MD agreed');
    const r = holdDecisionReview({ hold: 'price', decision: 'reject', orderNo: 'CW-0013', customer: 'X', amount: 10, note: 'n' });
    expect(r.confirmLabel).toBe('Reject to draft');
    expect(figure(r, 'Effect')).toContain('draft');
    expect(holdDecisionReview({ hold: 'price', decision: 'approve', orderNo: 'CW-1', customer: 'X', amount: 1, note: 'n' }).confirmLabel).toBe('Approve prices');
  });
});

describe('Tally', () => {
  it('send next and resume go to Tally, with what waits', () => {
    const q = { company: 'CTL', lanes: { MASTER: 2, VOUCHER: 14 }, oldestAgeMs: 30 * 60_000 };
    const next = tallyQueueReview('next', q);
    expect(next.tally).not.toBe(false);
    expect(figure(next, 'Not yet in Tally')).toBe('2 masters, 14 vouchers');
    expect(figure(next, 'Oldest waiting')).toBe('30 min');
    expect(tallyQueueReview('resume', q)).toMatchObject({ confirmLabel: 'Resume', document: 'Every waiting document (16)' });
    expect(next).toMatchObject({ document: 'The next document in the Tally queue', party: 'CTL' });
  });

  it('send next names the first waiting document of the queue shown (14 Dec 2026), never one in flight or held', () => {
    const row = (docNo: string, state: string, party: string | null = 'ABC Foods') => ({ docNo, state, kindLabel: 'Sales invoice', party }) as never;
    const q = { company: 'CTL', lanes: { MASTER: 0, VOUCHER: 2 }, oldestAgeMs: 60_000, queue: [row('ORD-2026-0330', 'SENDING'), row('ORD-2026-0331', 'QUEUED'), row('ORD-2026-0332', 'QUEUED')] };
    expect(tallyQueueReview('next', q)).toMatchObject({ document: 'Sales invoice ORD-2026-0331', party: 'ABC Foods' });
    expect(tallyQueueReview('next', { ...q, queue: [row('ORD-2026-0331', 'QUEUED', null)] }).party).toBe('CTL');
    expect(tallyQueueReview('next', { ...q, queue: [row('ORD-2026-0330', 'HELD')] }).document).toBe('The next document in the Tally queue');
    // Resume still names everything waiting
    expect(tallyQueueReview('resume', q).document).toBe('Every waiting document (2)');
  });

  it('a job retry names the document, its party and what stopped it', () => {
    const r = tallyJobReview({ docNo: 'CW/26-27/0042', kindLabel: 'Sales invoice', action: 'CREATE', party: 'ABC Foods', errorText: 'Ledger missing' }, 'Retry');
    expect(r).toMatchObject({ document: 'Sales invoice CW/26-27/0042', party: 'ABC Foods', confirmLabel: 'Retry' });
    expect(r.tally).not.toBe(false);
    expect(figure(r, 'In Tally')).toBe('Create');
    expect(figure(r, 'Stopped by')).toBe('Ledger missing');
  });

  it('only a re-send of a difference goes to Tally; bring-in changes the app only', () => {
    const d = { kind: 'EDITED', docNo: 'CR-7', number: null, voucherType: 'Receipt', party: 'ABC', appTotal: 1000, tallyTotal: 900 };
    const resend = differenceReview(d, 'resend', 'Sends the app’s version');
    expect(resend.tally).toBe(true);
    expect(figure(resend, 'In the app')).toBe('₹1,000.00');
    expect(figure(resend, 'In Tally')).toBe('₹900.00');
    expect(differenceReview(d, 'bring-in', 'Brings it in').tally).toBe(false);
    // Deleted in Tally: the review never says Tally still holds the amount
    expect(figure(differenceReview({ ...d, kind: 'DELETED' }, 'accept', 'Keeps it out'), 'In Tally')).toBe('No longer there');
  });

  it('moving the sync start back says which days go to Tally', () => {
    const r = syncStartReview('2026-11-01', '2026-11-20', 'CTL');
    expect(figure(r, 'New sync start')).toBe('01 Nov 2026');
    expect(String(figure(r, 'Sent to Tally'))).toContain('01 Nov 2026 up to 20 Nov 2026');
    // With the service's count (0.2.0 piece 12), and the lists it could not count said
    expect(figure(syncStartReview('2026-11-01', '2026-11-20', 'CTL', 12), 'Documents counted')).toBe('12, each looked up by its number in Tally first');
    expect(String(figure(syncStartReview('2026-11-01', '2026-11-20', 'CTL', 3, 1), 'Documents counted'))).toContain('1 list could not be counted');
    expect(figure(r, 'Documents counted')).toBeUndefined();
  });
});

describe('statutory, numbering and opening balances: final, not Tally', () => {
  it('an e-Invoice or e-Way Bill retry goes to the portal, not Tally', () => {
    const r = statutoryRetryReview('einvoice', 'CW/26-27/0042', 'IRP timeout');
    expect(r).toMatchObject({ document: 'e-Invoice for CW/26-27/0042', tally: false, confirmLabel: 'Try registering again' });
    expect(figure(r, 'Last attempt')).toBe('IRP timeout');
    expect(statutoryRetryReview('eway', 'X', null).figures).toHaveLength(1);
  });

  it('a refused one says it uses the details as they are now, and the answer names what was corrected (0.3.0 D3-11)', () => {
    const r = statutoryRetryReview('einvoice', 'CW/26-27/0042', 'A PIN code does not exist', 'DEAD_LETTER');
    expect(r.confirmLabel).toBe('Correct and try again');
    expect(String(figure(r, 'Uses'))).toContain('as they are now');
    expect(retryQueued('einvoice', 'X', null)).toBe('e-Invoice for X queued again.');
    expect(retryQueued('eway', 'X', ["the customer's address", 'HSN codes'])).toBe("e-Way Bill for X queued again, with the customer's address, HSN codes corrected.");
    expect(retryQueued('eway', 'X', [])).toContain('may be refused again');
  });

  it('the government portal status puts what needs a person first (0.3.0 E11)', () => {
    const calm = { connection: 'LIVE' as const, today: { calls: 12, failed: 0, limit: 1500 }, monthCalls: 300, lastOkAt: '2026-12-23T05:00:00.000Z', lastFailedAt: '2026-12-22T05:00:00.000Z', lastFailure: 'x', waiting: { count: 0, oldestAt: null }, refused: 0 };
    expect(gstStatusLines(calm).some((l) => l.alert)).toBe(false);
    const lines = gstStatusLines({ ...calm, today: { calls: 1500, failed: 3, limit: 1500 }, lastFailedAt: '2026-12-23T06:00:00.000Z', lastFailure: 'The GST service cannot be reached', waiting: { count: 2, oldestAt: null }, refused: 1 });
    expect(lines.filter((l) => l.alert).map((l) => l.text)).toEqual([
      "Today's limit is reached: new documents wait for tomorrow.",
      expect.stringContaining('The GST service cannot be reached.'),
      '2 documents waiting for the portal.',
      '1 document refused: correct and try again from e-Invoices & e-Way Bills.',
    ]);
  });

  it('numbering lists each series moved, from and to', () => {
    const r = numberingReview('Choice Traders', [{ series: 'CW · Invoices', from: 41, to: 120 }]);
    expect(r.lines).toEqual([{ label: 'CW · Invoices', value: '41 → 120' }]);
    expect(r.tally).toBe(false);
  });

  it('opening balances show the rows, the total and what they replace', () => {
    const r = openingReview('Customer bills', 'open.csv', { valid: 12, total: 50000, replaces: 3 });
    expect(figure(r, 'Total')).toBe('₹50,000.00');
    expect(figure(r, 'Replaces')).toBe('3 earlier entries');
    expect(r).toMatchObject({ tally: false, confirmLabel: 'Post 12 rows' });
  });
});

describe('deletes and deactivations', () => {
  it('a godown, a bank and an expense head are referenced: Deactivate', () => {
    expect(deleteWords(godownDeleteWords('Kannur Main')).confirmLabel).toBe('Deactivate');
    expect(deleteWords(cashEntryDeleteWords('bank', 'SBI')).title).toBe('Deactivate bank SBI?');
    expect(deleteWords(cashEntryDeleteWords('head', 'Tea')).title).toBe('Deactivate expense head Tea?');
  });

  it('an e-mail template is deactivated once published, deleted when never published', () => {
    expect(deleteWords(templateDeleteWords('Invoice mail', true)).confirmLabel).toBe('Deactivate');
    expect(deleteWords(templateDeleteWords('Draft mail', false)).confirmLabel).toBe('Delete');
  });
});
