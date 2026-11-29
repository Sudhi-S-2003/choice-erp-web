// The supervisor's credit allowance (release 0.1.0, S2) without a server or a screen: the approve dialog's three choices and
// the `allowance` each sends, the change form's body, the list's filters as the address bar holds them, and the words. Every
// date is given, so nothing depends on the machine's clock or zone (the suite also runs with TZ=America/Los_Angeles).
import { describe, expect, it } from 'vitest';
import {
  allowanceChangeBody,
  allowanceChangeFormOf,
  allowanceChangeProblems,
  allowanceFiltered,
  allowanceFiltersOf,
  allowanceWords,
  approvalAllowance,
  approvalChoicesFor,
  approvalPreview,
  approvalProblems,
  approvalTyped,
  NEW_APPROVAL,
  withAllowanceFilter,
  type AllowanceTerms,
  type ApprovalForm,
} from './creditAllowance';

const TODAY = '2026-11-22';
const form = (patch: Partial<ApprovalForm>): ApprovalForm => ({ ...NEW_APPROVAL, ...patch });

describe('the approve dialog: what each choice sends', () => {
  it('this bill only sends no allowance and checks nothing (an amount typed earlier is left behind)', () => {
    expect(approvalAllowance(form({ choice: 'BILL_ONLY', amount: '5000', endDate: '2026-11-30' }))).toBeUndefined();
    expect(approvalProblems(form({ choice: 'BILL_ONLY', amount: 'abc' }), TODAY)).toEqual({});
  });

  it('allow for today sends TODAY and the amount, never a last day (it ends today)', () => {
    expect(approvalAllowance(form({ choice: 'TODAY', amount: '5000' }))).toEqual({ kind: 'TODAY', amount: 5000 });
    // A day typed while Standing was chosen stays out of it
    expect(approvalAllowance(form({ choice: 'TODAY', amount: '5000', endDate: '2026-11-30' }))).toEqual({ kind: 'TODAY', amount: 5000 });
    expect(approvalProblems(form({ choice: 'TODAY', amount: '5000', endDate: '2026-11-01' }), TODAY)).toEqual({});
  });

  it('a standing allowance sends the amount, and the last day only when one is chosen (none runs until revoked)', () => {
    expect(approvalAllowance(form({ choice: 'STANDING', amount: '3000', endDate: '2026-11-30' }))).toEqual({ kind: 'STANDING', amount: 3000, endDate: '2026-11-30' });
    const open = approvalAllowance(form({ choice: 'STANDING', amount: '3000' }));
    expect(open).toEqual({ kind: 'STANDING', amount: 3000 });
    expect(open).not.toHaveProperty('endDate');
  });

  it('reads an amount typed with ₹, commas and paise', () => {
    expect(approvalAllowance(form({ choice: 'TODAY', amount: '₹1,24,500.50' }))).toEqual({ kind: 'TODAY', amount: 124500.5 });
  });

  it('says in plain words what is wrong with the amount and the last day', () => {
    expect(approvalProblems(form({ choice: 'TODAY', amount: '' }), TODAY).amount).toBe('Give the amount a day, in rupees.');
    expect(approvalProblems(form({ choice: 'TODAY', amount: '0' }), TODAY).amount).toMatch(/more than ₹0\.00/);
    expect(approvalProblems(form({ choice: 'TODAY', amount: '10.555' }), TODAY).amount).toMatch(/at most two decimals/);
    expect(approvalProblems(form({ choice: 'STANDING', amount: '99999999999' }), TODAY).amount).toBe('That is more than an allowance can be.');
    expect(approvalProblems(form({ choice: 'STANDING', amount: '3000', endDate: '2026-11-21' }), TODAY).endDate).toBe('The last day cannot be before today (22 Nov 2026).');
    // Today itself is a last day the service takes
    expect(approvalProblems(form({ choice: 'STANDING', amount: '3000', endDate: TODAY }), TODAY)).toEqual({});
  });

  it('offers a customer without a credit facility this bill only (the service refuses an allowance: NO_CREDIT_FACILITY)', () => {
    expect(approvalChoicesFor(true)).toEqual(['BILL_ONLY', 'TODAY', 'STANDING']);
    expect(approvalChoicesFor(false)).toEqual(['BILL_ONLY']);
  });

  it('counts an amount or a day as typed, so Esc asks first; moving between the choices is not typing', () => {
    expect(approvalTyped(NEW_APPROVAL)).toBe(false);
    expect(approvalTyped(form({ choice: 'STANDING' }))).toBe(false);
    expect(approvalTyped(form({ amount: '5' }))).toBe(true);
    expect(approvalTyped(form({ endDate: '2026-11-30' }))).toBe(true);
  });

  it('previews the allowance in the service’s words', () => {
    expect(approvalPreview(form({ choice: 'TODAY', amount: '5000' }), TODAY)).toBe('up to ₹5,000.00 for 22 Nov 2026');
    expect(approvalPreview(form({ choice: 'STANDING', amount: '3000', endDate: '2026-11-30' }), TODAY)).toBe('₹3,000.00 a day until 30 Nov 2026');
    expect(approvalPreview(form({ choice: 'STANDING', amount: '3000' }), TODAY)).toBe('₹3,000.00 a day until revoked');
    expect(approvalPreview(form({ choice: 'TODAY', amount: '' }), TODAY)).toBeNull();
    expect(approvalPreview(NEW_APPROVAL, TODAY)).toBeNull();
  });
});

describe('an allowance in words', () => {
  it('today’s, an earlier day’s, a standing one with and without a last day', () => {
    expect(allowanceWords({ kind: 'TODAY', amountPerDay: 5000, startDate: TODAY, endDate: TODAY }, TODAY)).toBe('Up to ₹5,000.00 for today (22 Nov 2026)');
    expect(allowanceWords({ kind: 'TODAY', amountPerDay: 5000, startDate: '2026-11-21', endDate: '2026-11-21' }, TODAY)).toBe('Up to ₹5,000.00 on 21 Nov 2026');
    expect(allowanceWords({ kind: 'STANDING', amountPerDay: 300000, startDate: TODAY, endDate: '2026-12-05' }, TODAY)).toBe('₹3,00,000.00 a day until 05 Dec 2026');
    expect(allowanceWords({ kind: 'STANDING', amountPerDay: 3000, startDate: TODAY, endDate: null }, TODAY)).toBe('₹3,000.00 a day until revoked');
  });
});

describe('changing an allowance: PUT /orders/credit-allowances/:id', () => {
  const standing: AllowanceTerms = { kind: 'STANDING', amountPerDay: 3000, endDate: '2026-11-30' };
  const today: AllowanceTerms = { kind: 'TODAY', amountPerDay: 5000, endDate: TODAY };

  it('opens on the allowance as it is, with no reason', () => {
    expect(allowanceChangeFormOf(standing)).toEqual({ amount: '3000', endDate: '2026-11-30', reason: '' });
    expect(allowanceChangeFormOf({ ...standing, endDate: null })).toEqual({ amount: '3000', endDate: '', reason: '' });
    // An allowance for today has no last day to change
    expect(allowanceChangeFormOf(today)).toEqual({ amount: '5000', endDate: '', reason: '' });
  });

  it('sends only what differs, with the reason trimmed; an emptied last day is null (until revoked)', () => {
    expect(allowanceChangeBody({ amount: '4000', endDate: '2026-11-30', reason: ' busy week ' }, standing)).toEqual({ amount: 4000, reason: 'busy week' });
    expect(allowanceChangeBody({ amount: '3000', endDate: '2026-12-05', reason: 'extended' }, standing)).toEqual({ endDate: '2026-12-05', reason: 'extended' });
    expect(allowanceChangeBody({ amount: '3000', endDate: '', reason: 'open' }, standing)).toEqual({ endDate: null, reason: 'open' });
    expect(allowanceChangeBody({ amount: '6000', endDate: '', reason: 'more' }, today)).toEqual({ amount: 6000, reason: 'more' });
  });

  it('sends nothing when nothing differs (the service’s NO_CHANGES)', () => {
    expect(allowanceChangeBody({ amount: '3000', endDate: '2026-11-30', reason: 'same' }, standing)).toBeNull();
    expect(allowanceChangeBody({ amount: '5000', endDate: '', reason: 'same' }, today)).toBeNull();
  });

  it('needs a reason, an amount above 0 and a last day not before today', () => {
    const problems = allowanceChangeProblems({ amount: '0', endDate: '2026-11-01', reason: '  ' }, standing, TODAY);
    expect(problems.reason).toBe('Say why the allowance changes.');
    expect(problems.amount).toMatch(/more than ₹0\.00/);
    expect(problems.endDate).toBe('The last day cannot be before today (22 Nov 2026).');
    // An allowance for today: no last day is checked
    expect(allowanceChangeProblems({ amount: '6000', endDate: '2026-11-01', reason: 'ok' }, today, TODAY)).toEqual({});
    expect(allowanceChangeProblems({ amount: '6000', endDate: '', reason: 'x'.repeat(501) }, standing, TODAY).reason).toBe('At most 500 characters.');
  });
});

describe('the list’s filters in the address bar', () => {
  it('reads the customer and the status the address holds', () => {
    expect(allowanceFiltersOf(new URLSearchParams('customer=cust-002&status=REVOKED'))).toEqual({ customerId: 'cust-002', status: 'REVOKED' });
    expect(allowanceFiltersOf(new URLSearchParams('status=ACTIVE'))).toEqual({ status: 'ACTIVE' });
    expect(allowanceFiltersOf(new URLSearchParams(''))).toEqual({});
  });

  it('leaves out a status the list does not know, and an empty customer, rather than send them', () => {
    expect(allowanceFiltersOf(new URLSearchParams('status=PAUSED&customer=%20'))).toEqual({});
    expect(allowanceFiltersOf(new URLSearchParams('status=revoked'))).toEqual({});
  });

  it('reads the kind and the days it was given on (0.1.0: kind, from and to on the service)', () => {
    expect(allowanceFiltersOf(new URLSearchParams('kind=STANDING&from=2026-11-01&to=2026-11-22'))).toEqual({ kind: ['STANDING'], from: '2026-11-01', to: '2026-11-22' });
    expect(allowanceFiltersOf(new URLSearchParams('kind=TODAY'))).toEqual({ kind: ['TODAY'] });
    expect(allowanceFiltersOf(new URLSearchParams('to=2026-11-22'))).toEqual({ to: '2026-11-22' });
  });

  it('drops a kind it does not know, both kinds (the same as none), a day that is not a day, and a last day before the first', () => {
    expect(allowanceFiltersOf(new URLSearchParams('kind=WEEKLY'))).toEqual({});
    expect(allowanceFiltersOf(new URLSearchParams('kind=TODAY,WEEKLY'))).toEqual({ kind: ['TODAY'] });
    expect(allowanceFiltersOf(new URLSearchParams('kind=STANDING,TODAY'))).toEqual({});
    expect(allowanceFiltersOf(new URLSearchParams('from=2026-02-30&to=22/11/2026'))).toEqual({});
    // The service refuses from after to (INVALID_DATE_RANGE): the first day is kept
    expect(allowanceFiltersOf(new URLSearchParams('from=2026-11-20&to=2026-11-10'))).toEqual({ from: '2026-11-20' });
  });

  it('counts any of them as a filter in force', () => {
    expect(allowanceFiltered({})).toBe(false);
    for (const f of [{ customerId: 'c' }, { status: 'ACTIVE' as const }, { kind: ['TODAY' as const] }, { from: '2026-11-01' }, { to: '2026-11-01' }]) expect(allowanceFiltered(f)).toBe(true);
  });

  it('changes one filter and keeps the others; an emptied one leaves the address', () => {
    const now = new URLSearchParams('customer=cust-002&status=ACTIVE');
    expect(withAllowanceFilter(now, 'status', 'ENDED').toString()).toBe('customer=cust-002&status=ENDED');
    expect(withAllowanceFilter(now, 'customer', null).toString()).toBe('status=ACTIVE');
    expect(withAllowanceFilter(now, 'kind', 'TODAY').toString()).toBe('customer=cust-002&status=ACTIVE&kind=TODAY');
    expect(withAllowanceFilter(now, 'from', '2026-11-01').toString()).toBe('customer=cust-002&status=ACTIVE&from=2026-11-01');
    // The address it was given is not changed
    expect(now.toString()).toBe('customer=cust-002&status=ACTIVE');
  });
});
