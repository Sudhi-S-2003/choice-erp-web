// 0.2.0 step 4-5: Tally sync → Numbers: the number gaps with "Look again", and the opening-bills read at cut-over. What is offered
// and what it says; the buttons themselves show only to tally:manage (canRun), as the routes allow.
import { describe, expect, it } from 'vitest';
import type { ApiNumberGap, ApiOpeningBills } from '../../../api/tallyAdmin';
import { fyText, lookAgainText, mayAskOpeningBills, mayLookAgain, openingBillsReview } from './NumbersPanel';

type Look = NonNullable<ApiNumberGap['lookAgain']>;
const look = (l: Partial<Look>): Look => ({ askedAt: null, askedBy: null, afterChange: null, waiting: false, lookedAt: null, result: null, found: null, ...l }) as Look;
type Run = NonNullable<ApiOpeningBills['run']>;
const run = (state: string): Run => ({ id: 'r1', state, epoch: 1, askedBy: 'u1', askedAt: '2026-12-08T05:00:00Z', asks: 1, rows: 0, skipped: 0, released: 0, doneAt: null, error: null, read: null }) as Run;

describe('a number gap', () => {
  it("names its financial year as Tally's books do", () => {
    expect(fyText(2026)).toBe('2026-27');
    expect(fyText(2099)).toBe('2099-00');
  });

  it('offers Look again while open, never when filled or while a look already waits', () => {
    expect(mayLookAgain({ state: 'OPEN', lookAgain: null })).toBe(true);
    expect(mayLookAgain({ state: 'LOOKING_AGAIN', lookAgain: look({ waiting: false, result: 'STILL_MISSING' }) })).toBe(true);
    expect(mayLookAgain({ state: 'LOOKING_AGAIN', lookAgain: look({ waiting: true }) })).toBe(false);
    expect(mayLookAgain({ state: 'FILLED', lookAgain: null })).toBe(false);
  });

  it('says where a look again stands', () => {
    expect(lookAgainText({ lookAgain: null })).toBeNull();
    expect(lookAgainText({ lookAgain: look({ waiting: true }) })).toContain('next change read from Tally');
    const done = lookAgainText({ lookAgain: look({ result: 'PARTLY_FILLED', found: 2 }) });
    expect(done).toContain('Some numbers of the gap are now in Tally');
    expect(done).toContain('2 numbers found');
  });
});

describe('the opening-bills read', () => {
  it('may be asked once, again only after it failed, and only when the connector has the read', () => {
    expect(mayAskOpeningBills({ run: null, connectorHasIt: true })).toBe(true);
    expect(mayAskOpeningBills({ run: run('FAILED'), connectorHasIt: true })).toBe(true);
    expect(mayAskOpeningBills({ run: run('WAITING'), connectorHasIt: true })).toBe(false);
    expect(mayAskOpeningBills({ run: run('DONE'), connectorHasIt: true })).toBe(false);
    expect(mayAskOpeningBills({ run: null, connectorHasIt: false })).toBe(false);
  });

  it('is reviewed first: it reads Tally, writes nothing, and waits for the end of office hours', () => {
    const r = openingBillsReview({ run: null, inOfficeHours: true });
    expect(r.title).toBe("Read Tally's open bills?");
    expect(r.tally).toBe(false);
    expect(r.confirmLabel).toBe('Ask for the read');
    expect(r.figures?.find((f) => f.label === 'When')?.value).toContain('office hours end');
    expect(openingBillsReview({ run: run('FAILED'), inOfficeHours: false }).title).toBe("Read Tally's open bills again?");
  });
});
