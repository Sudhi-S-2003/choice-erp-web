// 0.2.0 piece 13a (D2-49 amended): the request columns every document under the Tally rule answers with, the receipt and
// supplier payment undo, and the withdraw of a request not yet handed to Tally. Read from the services' code on 4 Dec 2026:
// customer-receivables (receivables.controller.ts, office-cash.controller.ts, credit-notes.controller.ts; the columns from
// common/utils/tally-request.util.ts tallyRequestView) and procurement-payables (payables.controllers.ts; tally-request.ts,
// with tallyRequestedByName on a payment and tallyRequestedByUser on a bill). Paths come from ./endpoints.ts.
//
// A reverse answers the document as its read does: `tallyRequest` CANCEL when it waits for Tally (nothing else changed yet),
// or `status` REVERSED when it never reached Tally and was reversed at once. Refusals (409): TALLY_REQUEST_OPEN, CANCEL_FINAL,
// RECEIPT_NOT_REVERSIBLE (a counter or delivery receipt), RECEIPT_CASH_IN_DRAWER, COUNTER_CLOSED (a cash payment of a closed
// counter day), and on a withdraw TALLY_REQUEST_SENT and NO_TALLY_REQUEST; 503 TALLY_STATE_UNAVAILABLE when tally-sync cannot be
// read (a withdraw never guesses). The words are in domain/tallyRequest.ts.
import { z } from 'zod';
import { request } from './client';
import { ENDPOINTS, pathOf } from './endpoints';

const text = z.string().nullish();
const byId = (id: string) => ({ id });

/** The request columns, flat, as list and detail answers carry them (all optional: an older answer has none). */
export const TallyRequestShape = {
  tallyRequest: text,
  tallyRequestedAt: text,
  tallyRequestedBy: text,
  tallyRequestedByName: text,
  tallyRequestReason: text,
  tallyRefusal: text,
  tallyRefusedAt: text,
  tallyCancelFinal: z.boolean().nullish(),
};

/** A statutory document's Tally side (compliance's e-Invoice and e-Way Bill rows and details). */
export const TallyAlterShape = {
  tallyAlter: text,
  tallyAlterAt: text,
  tallyAlterBy: text,
  tallyAlterReason: text,
};

/** What a reverse or a withdraw answers: the document, of which the screens read the number and where it stands. */
const ReceiptAnswerSchema = z.object({ id: z.string(), receiptNo: text, status: text, reversedAt: text, ...TallyRequestShape }).passthrough();
const PaymentAnswerSchema = z.object({ id: z.string(), voucherNo: text, status: text, reversedAt: text, ...TallyRequestShape }).passthrough();
const BillAnswerSchema = z.object({ id: z.string(), billRef: text, status: text, ...TallyRequestShape }).passthrough();
const VoucherAnswerSchema = z.object({ id: z.string(), voucherNo: text, reversedAt: text, ...TallyRequestShape }).passthrough();
const CreditNoteAnswerSchema = z.object({ id: z.string(), cnNo: text, status: text, ...TallyRequestShape }).passthrough();
export type ApiReceiptAnswer = z.infer<typeof ReceiptAnswerSchema>;
export type ApiPaymentAnswer = z.infer<typeof PaymentAnswerSchema>;

/** The withdraw's body: an optional note for the audit line, left out when blank. */
const noteBody = (note?: string) => (note?.trim() ? { note: note.trim() } : {});

/** POST /receivables/receipts/:id/reverse (receivables:receipt_reverse): a collection receipt's undo, with a reason (3 to 500). */
export const reverseReceipt = (id: string, reason: string) =>
  request(pathOf(ENDPOINTS.tallyRequests.receiptReverse, byId(id)), { body: { reason: reason.trim() }, schema: ReceiptAnswerSchema });

/** POST /receivables/receipts/:id/tally-request/withdraw (receivables:receipt_reverse). */
export const withdrawReceiptRequest = (id: string, note?: string) =>
  request(pathOf(ENDPOINTS.tallyRequests.receiptWithdraw, byId(id)), { body: noteBody(note), schema: ReceiptAnswerSchema });

/** POST /payables/payments/:id/reverse (purchase:voucher_reverse): a supplier payment's undo, with a reason. */
export const reversePayment = (id: string, reason: string) =>
  request(pathOf(ENDPOINTS.tallyRequests.paymentReverse, byId(id)), { body: { reason: reason.trim() }, schema: PaymentAnswerSchema });

/** POST /payables/payments/:id/tally-request/withdraw (purchase:voucher_reverse). */
export const withdrawPaymentRequest = (id: string, note?: string) =>
  request(pathOf(ENDPOINTS.tallyRequests.paymentWithdraw, byId(id)), { body: noteBody(note), schema: PaymentAnswerSchema });

/** POST /payables/bills/:id/tally-request/withdraw (the cancel's permission, purchase:bill_match_3way). */
export const withdrawBillRequest = (id: string, note?: string) =>
  request(pathOf(ENDPOINTS.tallyRequests.billWithdraw, byId(id)), { body: noteBody(note), schema: BillAnswerSchema });

/** POST /office-cash/:id/tally-request/withdraw (office_cash:reverse): a cash-to-MD, contra or petty voucher's reversal. */
export const withdrawOfficeCashRequest = (id: string, note?: string) =>
  request(pathOf(ENDPOINTS.tallyRequests.officeCashWithdraw, byId(id)), { body: noteBody(note), schema: VoucherAnswerSchema });

/** POST /receivables/credit-notes/:id/tally-request/withdraw (the request's own permission: reverse, or set-off for a set-off). */
export const withdrawCreditNoteRequest = (id: string, note?: string) =>
  request(pathOf(ENDPOINTS.tallyRequests.creditNoteWithdraw, byId(id)), { body: noteBody(note), schema: CreditNoteAnswerSchema });
