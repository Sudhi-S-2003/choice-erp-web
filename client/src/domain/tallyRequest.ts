// 0.2.0 piece 13a (D2-49 amended; choice-doc plans/0.2.0/TALLY-NUMBERS-AND-IDS.md section 6c): a cancel or change of a document
// that may already be in Tally is first recorded as requested, and the ERP document changes only when Tally confirms it. This
// module says, in plain words, where a document stands (cancel or change requested, refused by Tally, cancelled in Tally), and
// which of these operations the screens may offer: only the ones proven on the local Tally in T0 (TALLY-NUMBERS-AND-IDS
// section 7). Pure, so every state and word is tested (tallyRequest.test.ts).
import { hasNumber, namedDoc } from '../lib/docNo';

/**
 * The request columns as the documents' list and detail answers carry them, flat (receipts, supplier payments and bills,
 * office cash vouchers, credit notes). All optional: an older answer simply has none.
 */
export interface TallyRequestFields {
  /** The open request: 'CANCEL' or 'ALTER'; null when none. */
  tallyRequest?: string | null;
  tallyRequestedAt?: string | null;
  /** Who asked: a staff id. */
  tallyRequestedBy?: string | null;
  /** Who asked, by name, where the service gives it (procurement). */
  tallyRequestedByName?: string | null;
  /** Why, in the person's words. */
  tallyRequestReason?: string | null;
  /** The last refusal's reason, from Tally or the person who looked at it. */
  tallyRefusal?: string | null;
  tallyRefusedAt?: string | null;
  /** A cancel of it was confirmed or handed to Tally: never changed again in the ERP (F-c). */
  tallyCancelFinal?: boolean | null;
}

/** A statutory document's Tally side (compliance: e-Invoices and e-Way Bills): the sale's voucher altered after the portal act. */
export interface TallyAlterFields {
  tallyAlter?: string | null;
  tallyAlterAt?: string | null;
  tallyAlterBy?: string | null;
  /** The refusal's reason. */
  tallyAlterReason?: string | null;
}

/** Only the request columns of an answer (the views carry them as they are). */
export function tallyFieldsOf(d: TallyRequestFields): TallyRequestFields {
  return {
    tallyRequest: d.tallyRequest ?? null,
    tallyRequestedAt: d.tallyRequestedAt ?? null,
    tallyRequestedBy: d.tallyRequestedBy ?? null,
    tallyRequestedByName: d.tallyRequestedByName ?? null,
    tallyRequestReason: d.tallyRequestReason ?? null,
    tallyRefusal: d.tallyRefusal ?? null,
    tallyRefusedAt: d.tallyRefusedAt ?? null,
    tallyCancelFinal: d.tallyCancelFinal ?? false,
  };
}

/** Where a document stands with Tally, for the note on the document. */
export type TallyRequestState =
  | { kind: 'none' }
  | { kind: 'requested'; action: 'CANCEL' | 'ALTER'; at: string | null; by: string | null; byName: string | null; reason: string | null }
  | { kind: 'refused'; reason: string; at: string | null; final: boolean }
  | { kind: 'cancelled' };

/**
 * The state, from the request columns and whether the document itself is undone (`undone`: REVERSED or CANCELLED). An open
 * request comes first; then a cancel Tally confirmed; then the last refusal. A document undone before it reached Tally (no
 * final flag) has no Tally state: its own status says it.
 */
export function tallyRequestState(d: TallyRequestFields, undone = false): TallyRequestState {
  const action = d.tallyRequest === 'CANCEL' || d.tallyRequest === 'ALTER' ? d.tallyRequest : null;
  if (action && !undone) {
    return { kind: 'requested', action, at: d.tallyRequestedAt ?? null, by: d.tallyRequestedBy ?? null, byName: d.tallyRequestedByName ?? null, reason: d.tallyRequestReason?.trim() || null };
  }
  if (undone && d.tallyCancelFinal) return { kind: 'cancelled' };
  if (d.tallyRefusal?.trim()) return { kind: 'refused', reason: d.tallyRefusal.trim(), at: d.tallyRefusedAt ?? null, final: !undone && !!d.tallyCancelFinal };
  return { kind: 'none' };
}

/** The headline of each state, as the document shows it. */
export function tallyStateHeadline(s: TallyRequestState): string | null {
  switch (s.kind) {
    case 'requested':
      return s.action === 'CANCEL' ? 'Cancel requested: waits for Tally' : 'Change requested: waits for Tally';
    case 'refused':
      return `Tally refused: ${s.reason}`;
    case 'cancelled':
      return 'Cancelled in Tally';
    default:
      return null;
  }
}

/** A short badge for a list row: the state in two or three words. */
export function tallyStateBadge(s: TallyRequestState): { label: string; tone: 'amber' | 'rose' | 'slate' } | null {
  switch (s.kind) {
    case 'requested':
      return { label: s.action === 'CANCEL' ? 'Cancel requested' : 'Change requested', tone: 'amber' };
    case 'refused':
      return { label: 'Tally refused', tone: 'rose' };
    case 'cancelled':
      return { label: 'Cancelled in Tally', tone: 'slate' };
    default:
      return null;
  }
}

/**
 * Whether the screen offers Withdraw: an open request, not yet handed to Tally as far as the page knows (`sent`: the service
 * said so on a try), and the cancel not final. The service checks again and refuses a sent one.
 */
export const canWithdraw = (d: TallyRequestFields, sent = false): boolean =>
  (d.tallyRequest === 'CANCEL' || d.tallyRequest === 'ALTER') && !d.tallyCancelFinal && !sent;

/** Whether a new cancel may be asked: none open and none confirmed or sent (F-c). */
export const mayRequestCancel = (d: TallyRequestFields): boolean => !d.tallyRequest && !d.tallyCancelFinal;

/** The document a withdraw is about: its kind in words, its number, and what waits. */
export interface WithdrawTarget {
  id: string;
  /** "receipt", "payment", "voucher", "credit note", "bill". */
  noun: string;
  /** Null while its number is pending from Tally (0.2.0 step 4-5). */
  number: string | null;
  action: 'CANCEL' | 'ALTER';
}

/**
 * The withdraw's question (a plain confirm, D2-50: it takes a request back and posts nothing; Y or Ctrl+A). The document stands
 * as it is, and Tally is not asked.
 */
export function withdrawQuestion(t: Omit<WithdrawTarget, 'id'>) {
  const what = t.action === 'CANCEL' ? (t.noun === 'receipt' || t.noun === 'payment' || t.noun === 'voucher' ? 'reversal' : 'cancel') : 'change';
  return {
    title: `Withdraw the ${what} of ${namedDoc(t.noun, t.number)}?`,
    message: `The ${what} waiting for Tally is taken back: the ${t.noun} stands as it is and Tally is not asked. It can be asked again later.`,
    confirmLabel: 'Withdraw request',
  };
}

/** What a withdraw that went through says. */
export const withdrawnWords = (t: Omit<WithdrawTarget, 'id'>) => `${hasNumber(t.number) ? t.number : namedDoc(t.noun[0].toUpperCase() + t.noun.slice(1), null)}: request withdrawn; the ${t.noun} stands as it is.`;

/**
 * What a reverse that went through says: at once (it never reached Tally) or requested (it waits for Tally's confirmation).
 * `answer` is the document the route answered with.
 */
export function reverseOutcomeWords(no: string | null, answer: TallyRequestFields, reopened: string): string {
  const number = hasNumber(no) ? no : namedDoc('The document', null);
  if (answer.tallyRequest === 'CANCEL') return `${number}: reverse requested, waits for Tally. Nothing changes until Tally confirms the cancel.`;
  return `${number} reversed: ${reopened}`;
}

/** A statutory document's Tally side, in words: null when nothing waits or happened. */
export function tallyAlterWords(d: TallyAlterFields): { label: string; tone: 'amber' | 'rose' | 'emerald'; detail: string | null } | null {
  switch (d.tallyAlter) {
    case 'REQUESTED':
      return { label: 'Change requested: waits for Tally', tone: 'amber', detail: 'The portal change is done; the sale in Tally is changed to match next.' };
    case 'DONE':
      return { label: 'Changed in Tally', tone: 'emerald', detail: null };
    case 'REFUSED':
      return { label: `Tally refused: ${d.tallyAlterReason?.trim() || 'no reason given'}`, tone: 'rose', detail: 'The portal change stands; the accountant corrects the sale in Tally.' };
    default:
      return null;
  }
}

/** What a stop moved or added on the road adds to its message when the e-Way Bill's change waits for Tally. */
export function stopTallyWords(alter: string | null | undefined): string {
  return alter === 'REQUESTED' ? ' The sale in Tally: change requested, waits for Tally.' : '';
}

/**
 * TALLY-NUMBERS-AND-IDS section 7: the Cancel and Alter operations proven on the local Tally in T0. A screen shows the button of
 * an operation only when it is proven here; one not proven stays hidden (and is recorded in the web-client docs) until its own
 * run on the local Tally. Proven: Receipt, Payment (cash to the MD and petty cash are Payment vouchers), Contra, set-off, the
 * sale's IRN and e-Way Bill removal, vehicle change. Not proven: the Purchase, the Credit Note with its refund.
 */
export const PROVEN_IN_T0: Readonly<Record<
  | 'receiptReverse'
  | 'supplierPaymentReverse'
  | 'officeCashReverse'
  | 'creditNoteSetOff'
  | 'saleEInvoiceCancel'
  | 'ewayBillCancel'
  | 'ewayBillVehicle'
  | 'stopMoves'
  | 'supplierBillCancel'
  | 'creditNoteReverse'
  | 'creditNoteEInvoiceCancel',
  boolean
>> = {
  receiptReverse: true,
  supplierPaymentReverse: true,
  officeCashReverse: true,
  creditNoteSetOff: true,
  saleEInvoiceCancel: true,
  ewayBillCancel: true,
  ewayBillVehicle: true,
  stopMoves: true,
  // The Purchase voucher's Cancel is not proven yet
  supplierBillCancel: false,
  // The Credit Note voucher (with its refund) is not proven yet: its reverse and its e-Invoice cancel stay hidden
  creditNoteReverse: false,
  creditNoteEInvoiceCancel: false,
};

/** The refusals of piece 13a's routes in plain words, for a refusal the service sent without a sentence of its own. */
export const TALLY_REQUEST_WORDS: Readonly<Record<string, string>> = {
  TALLY_REQUEST_OPEN: 'A cancel or change of this document already waits for Tally. Wait for Tally, or withdraw that request first.',
  TALLY_REQUEST_SENT: 'The cancel was already handed to Tally, so it can no longer be withdrawn.',
  NO_TALLY_REQUEST: 'Nothing waits for Tally on this document any more. Read it again to see where it stands.',
  CANCEL_FINAL: 'This document was cancelled, or its cancel was handed to Tally: it cannot be changed again here.',
  SET_AGAINST: 'Something is set against this document. Reverse that first.',
  IRN_ACTIVE: "The credit note's e-Invoice is still live: cancel the IRN first.",
  RECEIPT_NOT_REVERSIBLE: 'This receipt settles a sale directly, with no bill to reopen: correct the sale with a credit note.',
  RECEIPT_CASH_IN_DRAWER: "This receipt's cash is in a counter day still open. Reverse it after that day's closing.",
  BILL_CANCEL_REQUESTED: 'A cancel of this bill waits for Tally, so it cannot be paid now.',
  COUNTER_CLOSED: "That day's counter is already closed, so this cash payment can no longer be reversed here.",
  PAYMENT_CONFLICT: 'The payment changed while this was being done. Read it again and retry.',
  TALLY_STATE_UNAVAILABLE: "Tally's side of this document cannot be read just now, so nothing was changed. Try again shortly.",
  DOWNSTREAM_UNAVAILABLE: 'Another part of the system did not answer just now, so nothing was changed. Try again shortly.',
};

/** A sentence that names a service or an HTTP status is not shown to a person. */
const TECHNICAL = /-service\b|\bHTTP\b|\b[45]\d\d\b|\b[A-Z]{3,}_[A-Z_]+\b/;

/**
 * A refusal of a reverse or a withdraw in words: the service's own sentence when it is plain (it names the document), else the
 * words above; null for any other error (the caller's default handling).
 */
export function tallyRequestRefusal(e: unknown): string | null {
  const err = e as { code?: unknown; message?: unknown };
  const code = typeof err?.code === 'string' ? err.code : '';
  const words = TALLY_REQUEST_WORDS[code];
  if (!words) return null;
  const said = typeof err.message === 'string' ? err.message.trim() : '';
  return said && !TECHNICAL.test(said) ? said : words;
}

/**
 * What a credit note's set-off that went through says: at once (the note never reached Tally) or requested (an ALTER that waits
 * for Tally: nothing is set against the bills until Tally confirms it). `left` is the credit left on account, in rupees words.
 */
export function setOffOutcomeWords(no: string | null, answer: TallyRequestFields, left: string): string {
  const cnNo = hasNumber(no) ? no : namedDoc('The credit note', null);
  if (answer.tallyRequest === 'ALTER') return `${cnNo}: set-off requested, waits for Tally. Nothing is set against the bills until Tally confirms the change.`;
  return `${cnNo}: credit set against open bills; ${left} left on account.`;
}

/**
 * Whether an e-Invoice's Cancel IRN may be offered (T0): a sale's (tax invoice) is proven; a credit note's is not (the Credit
 * Note voucher is not proven in T0), and no other kind is offered.
 */
export const offersEInvoiceCancel = (docType: string | null | undefined): boolean =>
  docType === 'INV' ? PROVEN_IN_T0.saleEInvoiceCancel : docType === 'CRN' ? PROVEN_IN_T0.creditNoteEInvoiceCancel : false;
