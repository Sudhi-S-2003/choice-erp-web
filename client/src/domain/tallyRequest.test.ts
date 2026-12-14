// 0.2.0 piece 13a: where a document stands with Tally, in words; which operations the screens offer (T0); the refusals in plain
// words, never a code. Pure: the screens only render these.
import { describe, expect, it } from 'vitest';
import {
  canWithdraw,
  mayRequestCancel,
  offersEInvoiceCancel,
  PROVEN_IN_T0,
  reverseOutcomeWords,
  setOffOutcomeWords,
  stopTallyWords,
  tallyAlterWords,
  tallyFieldsOf,
  tallyRequestRefusal,
  tallyRequestState,
  tallyStateBadge,
  tallyStateHeadline,
  withdrawnWords,
  withdrawQuestion,
} from './tallyRequest';

const asked = { tallyRequest: 'CANCEL', tallyRequestedAt: '2026-12-04T05:30:00.000Z', tallyRequestedBy: 'u1', tallyRequestReason: '  Wrong customer ' };

describe('the state of a document with Tally', () => {
  it('a cancel waiting for Tally, with who, when and why', () => {
    const s = tallyRequestState(asked);
    expect(s).toEqual({ kind: 'requested', action: 'CANCEL', at: asked.tallyRequestedAt, by: 'u1', byName: null, reason: 'Wrong customer' });
    expect(tallyStateHeadline(s)).toBe('Cancel requested: waits for Tally');
    expect(tallyStateBadge(s)).toEqual({ label: 'Cancel requested', tone: 'amber' });
  });

  it('a change (a set-off) waiting for Tally', () => {
    expect(tallyStateHeadline(tallyRequestState({ tallyRequest: 'ALTER' }))).toBe('Change requested: waits for Tally');
  });

  it("Tally's refusal, with its reason; final when the cancel had reached Tally", () => {
    const s = tallyRequestState({ tallyRefusal: 'Voucher is locked', tallyRefusedAt: '2026-12-04T06:00:00.000Z' });
    expect(tallyStateHeadline(s)).toBe('Tally refused: Voucher is locked');
    expect(s).toMatchObject({ kind: 'refused', final: false });
    expect(tallyRequestState({ tallyRefusal: 'Locked', tallyCancelFinal: true })).toMatchObject({ kind: 'refused', final: true });
    expect(tallyStateBadge(s)).toEqual({ label: 'Tally refused', tone: 'rose' });
  });

  it('cancelled in Tally: undone with the final flag', () => {
    const s = tallyRequestState({ tallyCancelFinal: true }, true);
    expect(tallyStateHeadline(s)).toBe('Cancelled in Tally');
  });

  it('nothing to say: no request, no refusal, or undone before it reached Tally', () => {
    expect(tallyStateHeadline(tallyRequestState({}))).toBeNull();
    expect(tallyStateHeadline(tallyRequestState({ tallyCancelFinal: false }, true))).toBeNull();
    expect(tallyStateBadge(tallyRequestState({}))).toBeNull();
  });

  it('tallyFieldsOf keeps only the request columns, with defaults', () => {
    expect(tallyFieldsOf({ ...asked, other: 1 } as never)).toEqual({ ...asked, tallyRequestedByName: null, tallyRefusal: null, tallyRefusedAt: null, tallyCancelFinal: false });
  });
});

describe('withdraw and a new request', () => {
  it('withdraw is offered for an open request not handed to Tally', () => {
    expect(canWithdraw(asked)).toBe(true);
    expect(canWithdraw({ tallyRequest: 'ALTER' })).toBe(true);
    expect(canWithdraw(asked, true)).toBe(false);
    expect(canWithdraw({ ...asked, tallyCancelFinal: true })).toBe(false);
    expect(canWithdraw({})).toBe(false);
  });

  it('a new cancel only when none is open and none final', () => {
    expect(mayRequestCancel({})).toBe(true);
    expect(mayRequestCancel(asked)).toBe(false);
    expect(mayRequestCancel({ tallyCancelFinal: true })).toBe(false);
  });

  it("the withdraw's question and answer name the document", () => {
    expect(withdrawQuestion({ noun: 'receipt', number: 'RC-1', action: 'CANCEL' })).toEqual({
      title: 'Withdraw the reversal of receipt RC-1?',
      message: 'The reversal waiting for Tally is taken back: the receipt stands as it is and Tally is not asked. It can be asked again later.',
      confirmLabel: 'Withdraw request',
    });
    expect(withdrawQuestion({ noun: 'bill', number: 'PB-1', action: 'CANCEL' }).title).toBe('Withdraw the cancel of bill PB-1?');
    expect(withdrawQuestion({ noun: 'credit note', number: 'CN-1', action: 'ALTER' }).title).toBe('Withdraw the change of credit note CN-1?');
    expect(withdrawnWords({ noun: 'payment', number: 'PV-1', action: 'CANCEL' })).toBe('PV-1: request withdrawn; the payment stands as it is.');
  });
});

describe('what a write that went through says', () => {
  it('a reverse: at once, or requested and waiting for Tally', () => {
    expect(reverseOutcomeWords('RC-1', { tallyRequest: 'CANCEL' }, 'x')).toBe('RC-1: reverse requested, waits for Tally. Nothing changes until Tally confirms the cancel.');
    expect(reverseOutcomeWords('RC-1', {}, 'its bills are open again.')).toBe('RC-1 reversed: its bills are open again.');
  });

  it('a set-off: at once, or a change waiting for Tally', () => {
    expect(setOffOutcomeWords('CN-1', { tallyRequest: 'ALTER' }, '₹0.00')).toMatch(/^CN-1: set-off requested, waits for Tally/);
    expect(setOffOutcomeWords('CN-1', {}, '₹100.00')).toBe('CN-1: credit set against open bills; ₹100.00 left on account.');
  });

  it("a statutory document's Tally side", () => {
    expect(tallyAlterWords({ tallyAlter: 'REQUESTED' })?.label).toBe('Change requested: waits for Tally');
    expect(tallyAlterWords({ tallyAlter: 'DONE' })?.label).toBe('Changed in Tally');
    expect(tallyAlterWords({ tallyAlter: 'REFUSED', tallyAlterReason: 'Period locked' })?.label).toBe('Tally refused: Period locked');
    expect(tallyAlterWords({ tallyAlter: null })).toBeNull();
  });

  it('a stop moved or added says when the sale in Tally waits', () => {
    expect(stopTallyWords('REQUESTED')).toBe(' The sale in Tally: change requested, waits for Tally.');
    expect(stopTallyWords(null)).toBe('');
    expect(stopTallyWords('DONE')).toBe('');
  });
});

describe('only what T0 proved is offered', () => {
  it('shown: receipt, supplier payment and office cash reverse, set-off, the sale IRN and e-Way Bill acts, stop moves', () => {
    for (const k of ['receiptReverse', 'supplierPaymentReverse', 'officeCashReverse', 'creditNoteSetOff', 'saleEInvoiceCancel', 'ewayBillCancel', 'ewayBillVehicle', 'stopMoves'] as const) {
      expect(PROVEN_IN_T0[k], k).toBe(true);
    }
  });

  it('hidden: supplier bill cancel (Purchase), credit-note reverse and its e-Invoice cancel (Credit Note)', () => {
    expect(PROVEN_IN_T0.supplierBillCancel).toBe(false);
    expect(PROVEN_IN_T0.creditNoteReverse).toBe(false);
    expect(PROVEN_IN_T0.creditNoteEInvoiceCancel).toBe(false);
  });

  it("an e-Invoice's cancel: a tax invoice's yes, a credit note's no, nothing else", () => {
    expect(offersEInvoiceCancel('INV')).toBe(true);
    expect(offersEInvoiceCancel('CRN')).toBe(false);
    expect(offersEInvoiceCancel('CHL')).toBe(false);
    expect(offersEInvoiceCancel(null)).toBe(false);
  });
});

describe('refusals in plain words, never a code', () => {
  const NO_CODE = /\b[A-Z]{3,}_[A-Z_]+\b|\b[45]\d\d\b|-service\b/;

  it("the service's own plain sentence is kept", () => {
    expect(tallyRequestRefusal({ code: 'TALLY_REQUEST_OPEN', message: 'A cancel of RC-1 already waits for Tally.' })).toBe('A cancel of RC-1 already waits for Tally.');
  });

  it('a sentence naming a code, a status or a service is replaced by the words', () => {
    for (const message of ['409 TALLY_REQUEST_SENT', 'tally-sync-service did not answer', 'HTTP 503', '']) {
      const w = tallyRequestRefusal({ code: 'TALLY_REQUEST_SENT', message });
      expect(w).toBe('The cancel was already handed to Tally, so it can no longer be withdrawn.');
      expect(w).not.toMatch(NO_CODE);
    }
  });

  it('every new code has words without a code in them', () => {
    for (const code of ['TALLY_REQUEST_OPEN', 'TALLY_REQUEST_SENT', 'NO_TALLY_REQUEST', 'CANCEL_FINAL', 'SET_AGAINST', 'IRN_ACTIVE', 'RECEIPT_NOT_REVERSIBLE', 'RECEIPT_CASH_IN_DRAWER', 'BILL_CANCEL_REQUESTED', 'COUNTER_CLOSED', 'PAYMENT_CONFLICT', 'TALLY_STATE_UNAVAILABLE', 'DOWNSTREAM_UNAVAILABLE']) {
      const w = tallyRequestRefusal({ code, message: `${code}` });
      expect(w, code).toBeTruthy();
      expect(w, code).not.toMatch(NO_CODE);
    }
  });

  it('any other error is left to the caller', () => {
    expect(tallyRequestRefusal({ code: 'SOMETHING_ELSE', message: 'x' })).toBeNull();
    expect(tallyRequestRefusal(new Error('boom'))).toBeNull();
    expect(tallyRequestRefusal(null)).toBeNull();
  });
});
