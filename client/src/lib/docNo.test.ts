// 0.2.0 step 4-5: a document's number in words while Tally has not given it yet, and what its print waits for.
import { describe, expect, it } from 'vitest';
import {
  billRefText,
  docNoText,
  hasNumber,
  isFromTally,
  isInvoiced,
  namedDoc,
  NUMBER_PENDING,
  numberOr,
  numberPendingLeftOutText,
  PRINT_NEEDS_TALLY_NUMBER,
  PRINT_WAITS_FOR_IRN,
  PRINT_WAITS_FOR_NUMBER,
  printWaitsText,
} from './docNo';

describe('a document number', () => {
  it('is a number only when it has text: null, undefined and blanks are not', () => {
    expect(hasNumber('CW-00012/26-27')).toBe(true);
    expect(hasNumber(null)).toBe(false);
    expect(hasNumber(undefined)).toBe(false);
    expect(hasNumber('  ')).toBe(false);
  });

  it('shows as the number, or "Number pending from Tally", never a blank or "null"', () => {
    expect(docNoText('CW-1')).toBe('CW-1');
    expect(docNoText(null)).toBe(NUMBER_PENDING);
    expect(docNoText('')).toBe('Number pending from Tally');
  });

  it('names the document in a sentence while it is pending', () => {
    expect(namedDoc('Invoice', 'CW-12')).toBe('Invoice CW-12');
    expect(namedDoc('Invoice', null)).toBe('Invoice (number pending from Tally)');
    expect(numberOr('PCV-3', 'Voucher')).toBe('PCV-3');
    expect(numberOr(undefined, 'Voucher')).toBe('Voucher (number pending from Tally)');
    expect(billRefText(null)).toBe('Bill (number pending from Tally)');
    expect(billRefText('CW-9')).toBe('CW-9');
  });

  it('a sale is invoiced by its invoiced moment, whether or not the number has come', () => {
    expect(isInvoiced({ invoiceNo: null, invoicedAt: '2026-12-08T05:00:00Z' })).toBe(true);
    expect(isInvoiced({ invoiceNo: 'CW-1', invoicedAt: null })).toBe(true);
    expect(isInvoiced({ invoiceNo: null, invoicedAt: null })).toBe(false);
    expect(isInvoiced({})).toBe(false);
  });

  it('"From Tally" is origin TALLY only', () => {
    expect(isFromTally('TALLY')).toBe(true);
    expect(isFromTally('CHOICE_ERP')).toBe(false);
    expect(isFromTally(null)).toBe(false);
  });
});

describe('what a print waits for', () => {
  it('waits for the number from Tally', () => {
    expect(printWaitsText({ no: null })).toBe(PRINT_WAITS_FOR_NUMBER);
  });

  it('a document from Tally without a number is never printed, so it does not "wait"', () => {
    expect(printWaitsText({ no: null, origin: 'TALLY' })).toBe(PRINT_NEEDS_TALLY_NUMBER);
  });

  it('an invoice the portal registers waits for its IRN as well; nothing waits once both are there', () => {
    expect(printWaitsText({ no: 'CW-1', irnNeeded: true, irn: null })).toBe(PRINT_WAITS_FOR_IRN);
    expect(printWaitsText({ no: 'CW-1', irnNeeded: true, irn: 'abc' })).toBeNull();
    expect(printWaitsText({ no: 'CW-1' })).toBeNull();
  });
});

describe("a GST return's documents left out until numbered", () => {
  it('counts them in words, and says nothing when none', () => {
    expect(numberPendingLeftOutText(1)).toBe('1 document waiting for the number from Tally left out until numbered');
    expect(numberPendingLeftOutText(4)).toBe('4 documents waiting for the number from Tally left out until numbered');
    expect(numberPendingLeftOutText(0)).toBeNull();
    expect(numberPendingLeftOutText(null)).toBeNull();
    expect(numberPendingLeftOutText(undefined)).toBeNull();
  });
});
