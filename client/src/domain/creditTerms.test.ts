// The credit terms in words (the same wording as analytics' Credit terms column) and the credit terms form's checks and body
// (release 0.1.0, S2). "Today" is passed in as the business date, so nothing here reads the PC's clock or zone.
import { describe, expect, it } from 'vitest';
import {
  creditTermsBody,
  creditTermsFormOf,
  creditTermsProblems,
  formTermsLabel,
  latestCustomStart,
  ordinal,
  sameCycle,
  termsLabel,
  termsOf,
  type CreditTermsForm,
  type CurrentTerms,
} from './creditTerms';

const TODAY = '2026-11-22';

describe('termsLabel', () => {
  it('Days: "21 days", and "1 day" for one', () => {
    expect(termsLabel(21, null)).toBe('21 days');
    expect(termsLabel(1, null)).toBe('1 day');
    expect(termsLabel(0, null)).toBe('0 days');
  });

  it('Monthly, Half-monthly and Weekly (0 is Sunday)', () => {
    expect(termsLabel(30, { kind: 'MONTHLY', payDay: 5 })).toBe('Monthly, due 5th');
    expect(termsLabel(30, { kind: 'HALF_MONTHLY', firstPayDay: 25, secondPayDay: 10 })).toBe('Half-monthly, due 25th and 10th');
    expect(termsLabel(30, { kind: 'WEEKLY', periodEndDay: 6, payDay: 1 })).toBe('Weekly to Saturday, due Monday');
    expect(termsLabel(30, { kind: 'WEEKLY', periodEndDay: 0, payDay: 3 })).toBe('Weekly to Sunday, due Wednesday');
  });

  it('Custom: the start as 01 Nov 2026, and "1 day" for one', () => {
    expect(termsLabel(30, { kind: 'CUSTOM', periodDays: 14, payAfterDays: 3, startDate: '2026-11-01' })).toBe('Every 14 days from 01 Nov 2026, due 3 days after');
    expect(termsLabel(30, { kind: 'CUSTOM', periodDays: 1, payAfterDays: 1, startDate: '2026-12-25' })).toBe('Every 1 day from 25 Dec 2026, due 1 day after');
    expect(termsLabel(30, { kind: 'CUSTOM', periodDays: 7, payAfterDays: 0, startDate: '2026-11-22' })).toBe('Every 7 days from 22 Nov 2026, due 0 days after');
  });

  it('the ordinals: 1st 2nd 3rd 4th 11th 12th 13th 21st 22nd 23rd 31st', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 31].map(ordinal)).toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '23rd', '31st']);
    expect(termsLabel(0, { kind: 'MONTHLY', payDay: 22 })).toBe('Monthly, due 22nd');
    expect(termsLabel(0, { kind: 'HALF_MONTHLY', firstPayDay: 31, secondPayDay: 1 })).toBe('Half-monthly, due 31st and 1st');
  });

  it('termsOf reads a customer', () => {
    expect(termsOf({ creditDays: 15, creditCycle: null })).toBe('15 days');
    expect(termsOf({ creditDays: 15, creditCycle: { kind: 'MONTHLY', payDay: 3 } })).toBe('Monthly, due 3rd');
  });
});

const days: CurrentTerms = { creditDays: 30, creditCycle: null, creditLimit: 50000 };
const form = (patch: Partial<CreditTermsForm> = {}, current: CurrentTerms = days): CreditTermsForm => ({ ...creditTermsFormOf(current, TODAY), reason: 'Paid on time all year', ...patch });

describe('the credit terms form', () => {
  it('opens on the customer’s terms', () => {
    expect(creditTermsFormOf(days, TODAY)).toMatchObject({ kind: 'DAYS', creditDays: '30', creditLimit: '50000', reason: '' });
    const custom = creditTermsFormOf({ creditDays: 0, creditCycle: { kind: 'CUSTOM', periodDays: 10, payAfterDays: 2, startDate: '2026-11-05' }, creditLimit: 0 }, TODAY);
    expect(custom).toMatchObject({ kind: 'CUSTOM', periodDays: '10', payAfterDays: '2', startDate: '2026-11-05' });
  });

  it('a reason is required: at least 3 characters', () => {
    expect(creditTermsProblems(form({ reason: '' }), TODAY).reason).toBeTruthy();
    expect(creditTermsProblems(form({ reason: ' ab ' }), TODAY).reason).toBeTruthy();
    expect(creditTermsProblems(form({ reason: 'abc' }), TODAY)).toEqual({});
  });

  it('each kind checks exactly its own fields, with the contract’s limits', () => {
    const cases: [Partial<CreditTermsForm>, string, string[], string[]][] = [
      [{ kind: 'DAYS' }, 'creditDays', ['0', '365'], ['366', '-1', '2.5', '']],
      [{ kind: 'MONTHLY' }, 'payDay', ['1', '31'], ['0', '32']],
      [{ kind: 'HALF_MONTHLY' }, 'firstPayDay', ['16', '31'], ['15', '32']],
      [{ kind: 'HALF_MONTHLY' }, 'secondPayDay', ['1', '15'], ['0', '16']],
      [{ kind: 'WEEKLY' }, 'periodEndDay', ['0', '6'], ['7', '']],
      [{ kind: 'WEEKLY' }, 'weeklyPayDay', ['0', '6'], ['7']],
      [{ kind: 'CUSTOM' }, 'periodDays', ['1', '92'], ['0', '93']],
      [{ kind: 'CUSTOM' }, 'payAfterDays', ['0', '120'], ['121']],
    ];
    for (const [kind, field, good, bad] of cases) {
      for (const v of good) expect(creditTermsProblems(form({ ...kind, [field]: v }), TODAY), `${field} ${v}`).toEqual({});
      for (const v of bad) expect(Object.keys(creditTermsProblems(form({ ...kind, [field]: v }), TODAY)), `${field} ${v}`).toEqual([field]);
    }
    // A field of another kind is not checked: Monthly ignores a credit days box left wrong
    expect(creditTermsProblems(form({ kind: 'MONTHLY', creditDays: '999' }), TODAY)).toEqual({});
  });

  it('the credit limit: rupees, 0 for cash only', () => {
    expect(creditTermsProblems(form({ creditLimit: '0' }), TODAY)).toEqual({});
    expect(creditTermsProblems(form({ creditLimit: '₹1,24,500.50' }), TODAY)).toEqual({});
    expect(Object.keys(creditTermsProblems(form({ creditLimit: '-5' }), TODAY))).toEqual(['creditLimit']);
    expect(Object.keys(creditTermsProblems(form({ creditLimit: '10.123' }), TODAY))).toEqual(['creditLimit']);
  });

  it('a Custom start not more than one period after today (in India): 14 days from 22 Nov is 06 Dec at the latest', () => {
    expect(latestCustomStart('14', TODAY)).toBe('2026-12-06');
    expect(latestCustomStart('93', TODAY)).toBeNull();
    const custom = { kind: 'CUSTOM' as const, periodDays: '14', payAfterDays: '3' };
    expect(creditTermsProblems(form({ ...custom, startDate: '2026-12-06' }), TODAY)).toEqual({});
    expect(creditTermsProblems(form({ ...custom, startDate: '2026-01-01' }), TODAY)).toEqual({});
    expect(creditTermsProblems(form({ ...custom, startDate: '2026-12-07' }), TODAY).startDate).toBe('At most one period after today: 06 Dec 2026 at the latest.');
    expect(creditTermsProblems(form({ ...custom, startDate: '' }), TODAY).startDate).toBeTruthy();
  });

  it('sends only what changes, with the reason; nothing when nothing changes', () => {
    expect(creditTermsBody(form(), days)).toBeNull();
    expect(creditTermsBody(form({ creditDays: '45' }), days)).toEqual({ creditDays: 45, reason: 'Paid on time all year' });
    expect(creditTermsBody(form({ creditLimit: '75000' }), days)).toEqual({ creditLimit: 75000, reason: 'Paid on time all year' });
    expect(creditTermsBody(form({ kind: 'MONTHLY', payDay: '5' }), days)).toEqual({ creditCycle: { kind: 'MONTHLY', payDay: 5 }, reason: 'Paid on time all year' });
    expect(creditTermsBody(form({ kind: 'WEEKLY', periodEndDay: '6', weeklyPayDay: '1' }), days)).toEqual({ creditCycle: { kind: 'WEEKLY', periodEndDay: 6, payDay: 1 }, reason: 'Paid on time all year' });
    expect(creditTermsBody(form({ kind: 'CUSTOM', periodDays: '14', payAfterDays: '3', startDate: '2026-11-01' }), days)).toEqual({
      creditCycle: { kind: 'CUSTOM', periodDays: 14, payAfterDays: 3, startDate: '2026-11-01' },
      reason: 'Paid on time all year',
    });
  });

  it('back to Days sends a null cycle; the same cycle again is no change', () => {
    const monthly: CurrentTerms = { creditDays: 30, creditCycle: { kind: 'MONTHLY', payDay: 5 }, creditLimit: 50000 };
    expect(creditTermsBody(form({}, monthly), monthly)).toBeNull();
    expect(creditTermsBody(form({ kind: 'DAYS' }, monthly), monthly)).toEqual({ creditCycle: null, reason: 'Paid on time all year' });
    expect(creditTermsBody(form({ kind: 'DAYS', creditDays: '21' }, monthly), monthly)).toEqual({ creditCycle: null, creditDays: 21, reason: 'Paid on time all year' });
    expect(sameCycle({ kind: 'WEEKLY', periodEndDay: 6, payDay: 1 }, { payDay: 1, kind: 'WEEKLY', periodEndDay: 6 } as never)).toBe(true);
    expect(sameCycle(null, null)).toBe(true);
  });

  it('previews the new terms in words while the kind’s fields are right', () => {
    expect(formTermsLabel(form({ kind: 'HALF_MONTHLY', firstPayDay: '25', secondPayDay: '10' }), TODAY)).toBe('Half-monthly, due 25th and 10th');
    expect(formTermsLabel(form({ kind: 'MONTHLY', payDay: '40' }), TODAY)).toBeNull();
    // The reason and the limit do not hold the preview back
    expect(formTermsLabel(form({ reason: '', creditLimit: 'x' }), TODAY)).toBe('30 days');
  });
});
