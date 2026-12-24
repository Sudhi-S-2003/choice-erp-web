// A document's number in words (0.2.0 step 4-5). Tally gives the number of the documents it numbers (sales invoices, credit
// notes, receipts, office cash, supplier bills and payments, stock journals), so a document saved in the app has none until
// Tally's number comes back (voucher.numbered, then the owner service fills it). Until then a screen shows the amber chip of
// components/DocNo.tsx, and a title, toast or confirmation says "number pending from Tally": never a blank, "null" or a made-up
// number. A document typed in Tally and brought in carries origin TALLY (D2-40), shown as a "From Tally" badge. The print and
// the e-mail of a document wait for its number; the owner services refuse them meanwhile (409 NUMBER_PENDING).

/** The chip's words, and what stands in place of a number not given yet. */
export const NUMBER_PENDING = 'Number pending from Tally';
/** The same inside a sentence ("Invoice (number pending from Tally)"). */
export const NUMBER_PENDING_IN_TEXT = 'number pending from Tally';
/** What the chip's tooltip says. */
export const NUMBER_PENDING_HINT = 'Tally gives this number. It shows here once Tally has numbered the voucher; nothing needs doing in the app.';

/** Where a document came from (D2-40): made in the app, or typed in Tally and brought in. A fixed list (owner decision), so code. */
export type RecordOrigin = 'CHOICE_ERP' | 'TALLY';
export const isFromTally = (origin: string | null | undefined): boolean => origin === 'TALLY';
export const FROM_TALLY = 'From Tally';
export const FROM_TALLY_HINT = 'Typed in Tally and brought into the app: Tally holds it as it is.';

/** A number, or not yet: null, undefined or a blank value is no number. */
export const hasNumber = (no: string | null | undefined): no is string => typeof no === 'string' && no.trim() !== '';

/**
 * Whether a sale is invoiced: its invoiced moment (piece 13), set with the invoice whether or not Tally has numbered it yet. Never
 * "has an invoice number": an invoiced sale waits for its number from Tally (0.2.0 step 4). The number counts too, for an answer
 * that carries no moment.
 */
export const isInvoiced = (o: { invoiceNo?: string | null; invoicedAt?: string | null }): boolean => !!o.invoicedAt || hasNumber(o.invoiceNo);

/** The number as text, or "Number pending from Tally": where a chip cannot go (a label, a line of a list in words). */
export const docNoText = (no: string | null | undefined): string => (hasNumber(no) ? no : NUMBER_PENDING);

/**
 * A document named in a sentence: `namedDoc('Invoice', 'CW-12')` is "Invoice CW-12", `namedDoc('Invoice', null)` is "Invoice
 * (number pending from Tally)". For titles, toasts and confirmations.
 */
export const namedDoc = (word: string, no: string | null | undefined): string => (hasNumber(no) ? `${word} ${no}` : `${word} (${NUMBER_PENDING_IN_TEXT})`);

/**
 * The number alone where a sentence names the document by it ("PCV-12: paid"), or the document named in words while it is pending:
 * `numberOr(null, 'Voucher')` is "Voucher (number pending from Tally)".
 */
export const numberOr = (no: string | null | undefined, word: string): string => (hasNumber(no) ? no : namedDoc(word, null));

/** A bill's reference in a line of text: the reference, or "Bill (number pending from Tally)" while its invoice's number has not come. */
export const billRefText = (ref: string | null | undefined): string => (hasNumber(ref) ? ref : `Bill (${NUMBER_PENDING_IN_TEXT})`);

/**
 * A document brought in from a Tally voucher that has no number there (0.2.0 step 4-4) never gets one: not "pending", and never
 * printed (the owner service refuses it in its own words).
 */
export const NO_NUMBER_IN_TALLY = 'No number in Tally';
export const NO_NUMBER_IN_TALLY_HINT = 'Brought in from a Tally voucher that has no number there; the app does not give it one.';

/** A document that does not go to Tally (made before the sync start, 0.3.0): it waits for no number. Its chip says why. */
export const NO_NUMBER_NOT_SENT = 'No number';
export const NO_NUMBER_NOT_SENT_HINT = 'Tally gives the numbers, so this one gets none.';
export const PRINT_HAS_NO_NUMBER = 'It is not sent to Tally, so it gets no number and is not printed here.';

/** What a print or an e-mail of a document waits for, in words; null when it may go. */
export const PRINT_WAITS_FOR_NUMBER = 'The print waits for the number from Tally.';
export const PRINT_WAITS_FOR_IRN = 'The print waits for the IRN from the portal.';
export const PRINT_NEEDS_TALLY_NUMBER = 'Brought in from Tally without a number, so it is not printed.';
// The e-mails themselves wait on the server (notification-email-service, step 4-5a): the web only says so
export const EMAIL_WAITS_FOR_NUMBER = 'Any e-mail of it to the customer goes once Tally has given the number.';

/**
 * Why a document's print is not offered yet: its number from Tally, or (an invoice the portal registers) its IRN. Null: it may be
 * printed. The owner service decides for itself too (409 NUMBER_PENDING); this keeps the button from offering what it would refuse.
 * A document brought in from Tally without a number (`origin` TALLY) is never printed.
 */
export function printWaitsText(p: { no: string | null | undefined; origin?: string | null; irnNeeded?: boolean; irn?: string | null }): string | null {
  if (!hasNumber(p.no)) return isFromTally(p.origin) ? PRINT_NEEDS_TALLY_NUMBER : PRINT_WAITS_FOR_NUMBER;
  if (p.irnNeeded && !hasNumber(p.irn)) return PRINT_WAITS_FOR_IRN;
  return null;
}

/**
 * A return's documents left out because their number has not come from Tally (checks.numberPendingExcluded, 0.2.0 step 4-1): they
 * are reported once numbered, so the preparer waits. Null when none.
 */
export function numberPendingLeftOutText(count: number | null | undefined): string | null {
  if (!count || count <= 0) return null;
  return `${count === 1 ? '1 document' : `${count} documents`} waiting for the number from Tally left out until numbered`;
}
