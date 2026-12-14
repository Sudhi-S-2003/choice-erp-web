// 0.2.0 step 4-5: every Tally sync hold, error and result code in plain words, Retry only where it can help, and the refusals
// about Tally's numbers in the words of the people using the screens.
import { describe, expect, it } from 'vitest';
import { ApiError, errorFromResponse, papersPendingText } from '../api/errors';
import {
  gapStateOf,
  howToFixOf,
  lookAgainResultText,
  offersRetry,
  openingRunStateOf,
  TALLY_CODE_LIST,
  TALLY_CODES,
  tallyCodeWords,
  tallyRefusalText,
} from './tallyCodes';

describe('the Tally codes', () => {
  // tally-sync-service's TallyErrorCode, step 3 and 4 included (src/modules/tally/domain/types.ts there)
  const SERVER_CODES = [
    'TALLY_DOWN', 'COMPANY_NOT_OPEN', 'NO_REPLY', 'UNKNOWN_LEDGER', 'UNKNOWN_ITEM', 'DATE_LOCKED', 'DUPLICATE_NUMBER', 'DUPLICATE_LEFT_OUT',
    'NO_TALLY_NAME', 'UNKNOWN_UNIT', 'AMOUNT_MISMATCH', 'BUILD_FAILED', 'VOUCHER_MISSING', 'REFUSED_BY_CONNECTOR', 'TALLY_ERROR', 'WRONG_COMPANY',
    'EXPORT_TOO_LARGE', 'TALLY_STOPPED_ON_IT', 'CHANGED_IN_TALLY', 'VOUCHER_TYPE_UNSAFE', 'IDENTITY_MISMATCH', 'EXPORT_SHAPE', 'WRONG_ACTION',
    'NOT_APPLIED', 'MASTER_CHANGED', 'MASTER_DIFFERS', 'PERIOD_NOT_SHOWN', 'MOVED', 'CANCEL_FINAL', 'CANCEL_NOT_CONFIRMED', 'SET_AGAINST',
    'MASTER_NAME_TAKEN', 'BILL_NOT_IN_TALLY', 'VOUCHER_TYPE_NOT_READ', 'TALLY_EXCEPTION', 'DIRECT_ENTRY_NOT_PROVED', 'MASTER_RENAMED_IN_TALLY',
    'MASTER_NOT_IN_TALLY', 'VOUCHER_TYPE_INACTIVE',
  ];

  it('covers every code the service gives, and no other', () => {
    expect([...TALLY_CODE_LIST].sort()).toEqual([...SERVER_CODES].sort());
  });

  it('gives each a short label and plain words on what to do', () => {
    for (const code of TALLY_CODE_LIST) {
      const w = TALLY_CODES[code];
      expect(w.label.length, code).toBeGreaterThan(0);
      expect(w.label.length, code).toBeLessThanOrEqual(36);
      expect(w.todo, code).toMatch(/[.]$/);
      expect(w.todo, code).not.toMatch(/undefined|null/);
    }
  });

  it('labels the hold codes step 3 added', () => {
    expect(tallyCodeWords('VOUCHER_TYPE_NOT_READ').label).toBe('Voucher type not read');
    expect(tallyCodeWords('MASTER_NAME_TAKEN').label).toBe('Name taken in Tally');
    expect(tallyCodeWords('BILL_NOT_IN_TALLY').todo).toContain('opening-bills read');
    expect(tallyCodeWords('MASTER_RENAMED_IN_TALLY').label).toBe('Renamed in Tally');
    expect(tallyCodeWords('MASTER_NOT_IN_TALLY').label).toBe('No longer in Tally');
    expect(tallyCodeWords('TALLY_EXCEPTION').label).toBe('Data exception in Tally');
    expect(tallyCodeWords('DIRECT_ENTRY_NOT_PROVED').todo).toContain('in Tally by hand');
    expect(tallyCodeWords('VOUCHER_TYPE_INACTIVE').label).toBe('Voucher type not active');
    expect(tallyCodeWords('VOUCHER_TYPE_INACTIVE').todo).toContain('activate the type in Tally');
  });

  it('offers Retry except where it cannot help: a cancellation final in Tally, a change only Tally can make', () => {
    expect(TALLY_CODE_LIST.filter((c) => !TALLY_CODES[c].retry).sort()).toEqual(['CANCEL_FINAL', 'DIRECT_ENTRY_NOT_PROVED']);
    expect(offersRetry({ errorCode: 'DIRECT_ENTRY_NOT_PROVED' })).toBe(false);
    expect(offersRetry({ errorCode: 'BILL_NOT_IN_TALLY' })).toBe(true);
    // An unknown code or none: the service decides, so Retry stays
    expect(offersRetry({ errorCode: 'SOMETHING_NEW' })).toBe(true);
    expect(offersRetry({ errorCode: null })).toBe(true);
  });

  it("an unknown code still shows, as 'Stopped'", () => {
    expect(tallyCodeWords('SOMETHING_NEW').label).toBe('Stopped');
    expect(tallyCodeWords(undefined).label).toBe('Stopped');
  });

  it("what to do: the job's own words first, else the code's", () => {
    expect(howToFixOf({ errorCode: 'DATE_LOCKED', howToFix: 'Open April in Tally.' })).toBe('Open April in Tally.');
    expect(howToFixOf({ errorCode: 'DATE_LOCKED', howToFix: null })).toBe(TALLY_CODES.DATE_LOCKED.todo);
    expect(howToFixOf({ errorCode: null, howToFix: null })).toBeNull();
  });
});

describe('the results step 4-4 added', () => {
  it('names each number gap state and look-again result', () => {
    expect(gapStateOf('OPEN')).toEqual({ label: 'Missing in Tally', tone: 'amber' });
    expect(gapStateOf('LOOKING_AGAIN').label).toBe('Looking again');
    expect(gapStateOf('FILLED').tone).toBe('emerald');
    expect(gapStateOf('NEW_STATE').label).toBe('NEW_STATE');
    expect(lookAgainResultText('PARTLY_FILLED')).toContain('Some numbers');
    expect(lookAgainResultText('STILL_MISSING')).toContain('still missing');
    expect(lookAgainResultText(null)).toBeNull();
  });

  it("names the opening-bills read's state", () => {
    expect(openingRunStateOf('WAITING').label).toBe('Waiting for the read');
    expect(openingRunStateOf('DONE')).toEqual({ label: 'Read', tone: 'emerald' });
    expect(openingRunStateOf('FAILED').tone).toBe('rose');
  });
});

describe("refusals about Tally's numbers", () => {
  const refusal = (code: string, message = 'service words') => new ApiError({ status: 409, code, message });

  it('says them in plain words', () => {
    expect(tallyRefusalText(refusal('NUMBER_PENDING'))).toContain('waits for its number from Tally');
    expect(tallyRefusalText(refusal('SERIES_NUMBERED_BY_TALLY'))).toContain('Tally gives the numbers of this series');
    expect(tallyRefusalText(refusal('NUMBER_GAP_NOT_FOUND'))).toContain('Refresh the list');
  });

  it("keeps the connector's own sentence (which says not paired or too old), and the service's for any other code", () => {
    expect(tallyRefusalText(refusal('CONNECTOR_TOO_OLD', 'The connector is 0.1.9; this needs 0.2.0.'))).toBe('The connector is 0.1.9; this needs 0.2.0.');
    expect(tallyRefusalText(refusal('SOMETHING_ELSE'))).toBeNull();
    expect(tallyRefusalText(new Error('x'))).toBeNull();
  });
});

describe("dispatch's PAPERS_PENDING names where each paper is followed up", () => {
  const sentence = 'Stop 2 waits for its papers; billing sees why on the e-Invoice and e-Way Bill queues.';

  it("an invoice number still to come points to the Tally sync's numbers-waiting list", () => {
    const out = papersPendingText(sentence, { stops: [{ missing: ['INVOICE'] }] });
    expect(out).toContain('Stop 2 waits for its papers;');
    expect(out).toContain('"Waiting for Tally\'s number"');
    expect(out).not.toContain('billing sees why');
  });

  it("an IRN or e-Way Bill points to billing's queues; both name both", () => {
    expect(papersPendingText(sentence, { stops: [{ missing: ['EWAY_BILL'] }] })).toContain('e-Invoices & e-Way Bills queues');
    const both = papersPendingText(sentence, { stops: [{ missing: ['INVOICE'] }, { missing: ['IRN'] }] });
    expect(both).toContain("Waiting for Tally's number");
    expect(both).toContain('e-Invoices & e-Way Bills queues');
  });

  it("without details, the service's sentence is kept", () => {
    expect(papersPendingText(sentence, null)).toBe(sentence);
    expect(papersPendingText(sentence, { stops: 'x' })).toBe(sentence);
  });

  it('is applied to the refusal itself', () => {
    const e = errorFromResponse(409, { success: false, error: { code: 'PAPERS_PENDING', message: sentence, details: { stops: [{ missing: ['INVOICE'] }] } } }, new Headers());
    expect(e.code).toBe('PAPERS_PENDING');
    expect(e.message).toContain("Waiting for Tally's number");
  });
});
