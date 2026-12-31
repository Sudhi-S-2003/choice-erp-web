// The billing desk's money routes (customer-receivables-service, port 4002): a customer's ledger and credit, collections
// and receipts, the cash counter's day, credit notes and office cash. Shapes are the real answers, read from the staging
// traces (choice-doc/api-integration/services/customer-receivables-service) and the service's DTOs. The schemas
// name only what the app reads. Paths come from ./endpoints.ts.
//
// Where the API differs from 01-BILLING-DESK.md (the service is the truth):
// - Credit check takes only `orderAmount`; stage, reasons, overdue and bills sit under `standing`. A block is 200 with
//   `allowed: false`, never an error.
// - A collection is { customerId, allocation: OLDEST_FIRST | SELECTED, billIds?, components[], cashTendered? }: no per-bill
//   amounts (the server spreads the total oldest bill first), no receipt date. Cheque and bank need `reference`.
// - The counter is opened with the change float counted (POST /counter/open) before it can close. Close sends two
//   denomination maps keyed '500'…'1' (`floatDenominations`, `denominations`) and `notes` when there is a variance; the
//   server works out expected, counted and variance. There is no reopen.
// - Opening and closing the counter, receiving a collector's cash, raising a credit note and raising petty cash need the
//   permission BY NAME: the supervisor's `*` passes the route but the service answers 403 BILLING_ONLY.
// - Credit notes and office-cash writes need an idempotency key, `sourceRequestId` (see newRequestId).
import { z } from 'zod';
import { request, type Query } from './client';
import { ENDPOINTS, pathOf } from './endpoints';
import { PageMetaSchema, totalOf } from './paging';
import { LiveCustomerSchema } from './masters';
import { isApiError, refusesParam } from './errors';
import { TallyRequestShape } from './tallyRequests';

const text = z.string().nullish();

const ListPaginationSchema = z.union([PageMetaSchema, z.object({ limit: z.number(), totalItems: z.null() })]);

/** A new idempotency key (lib/requestId.ts), here for the callers that took it from this module. */
export { newRequestId } from '../lib/requestId';

/** Notes and coins by face value, as the counter counts them. Only counts above zero come back. */
export type DenominationMap = Partial<Record<'500' | '200' | '100' | '50' | '20' | '10' | '5' | '2' | '1', number>>;
const DenominationSchema = z.record(z.number());

// ---------------------------------------------------------------- credit standing

const AgedBillSchema = z.object({
  id: z.string(),
  ref: text,
  billDate: z.string(),
  dueDate: z.string(),
  amount: z.number(),
  pending: z.number(),
  orderId: text,
  overdueDays: z.number(),
});

export const StandingSchema = z.object({
  stage: z.enum(['GOOD', 'WARN', 'BLOCK']),
  reasons: z.array(z.string()),
  applies: z.boolean(),
  limit: z.number(),
  outstanding: z.number(),
  overdueAmount: z.number(),
  oldestOverdueDays: z.number(),
  available: z.number(),
  orderAmount: z.number(),
  projected: z.number(),
  availableAfter: z.number(),
  utilisationPct: z.number().nullable(),
  bills: z.array(AgedBillSchema),
  /** How many open bills the customer has in all; `bills` holds the 20 most overdue of one customer (0.2.0 A4), none on a list row (A1). */
  billsTotal: z.number().optional(),
});

const CreditCheckSchema = z.object({
  customerId: z.string(),
  customerName: z.string(),
  orderAmount: z.number(),
  creditLimit: z.number(),
  currentOutstanding: z.number(),
  projectedOutstanding: z.number(),
  availableCredit: z.number(),
  allowed: z.boolean(),
  standing: StandingSchema,
});
export type ApiCustomerCreditCheck = z.infer<typeof CreditCheckSchema>;

// ---------------------------------------------------------------- ledger

const BucketSchema = z.object({ key: z.string(), label: z.string(), amount: z.number(), bills: z.number() });

const LedgerSchema = z.object({
  customerId: z.string(),
  customerName: z.string(),
  creditLimit: z.number(),
  totalOutstanding: z.number(),
  customer: LiveCustomerSchema,
  openingBalance: z.number(),
  entries: z.array(
    z.object({
      id: z.string(),
      /** A plain date for OPENING_BILL rows, an ISO datetime for every other kind. */
      date: z.string(),
      kind: z.string(),
      ref: text,
      detail: z.string(),
      debit: z.number(),
      credit: z.number(),
      orderId: text,
      receiptId: text,
      creditNoteId: text,
      balance: z.number(),
    }),
  ),
  closingBalance: z.number(),
  nextCursor: z.string().nullable(),
  credits: z.array(z.object({ id: z.string(), cnNo: text, issuedAt: text, total: z.number(), onAccount: z.number() })),
  creditOnAccount: z.number(),
  openBills: z.array(AgedBillSchema.extend({ bucket: z.string() })),
  buckets: z.array(BucketSchema),
  awaitingCollection: z.array(z.object({ orderId: z.string(), invoiceNo: text, amount: z.number(), status: z.string() })),
});
export type ApiLedger = z.infer<typeof LedgerSchema>;
/**
 * A page of the running ledger read by cursor (A3, 0.2.0 step 2a-2): the entries and the balances only. The summary (credits, open
 * bills, ageing, awaiting collection) comes with the first page alone, so a cursor page is never read for it.
 */
const LedgerCursorPageSchema = LedgerSchema.pick({ customerId: true, openingBalance: true, entries: true, closingBalance: true, nextCursor: true });

// ---------------------------------------------------------------- receipts and collections

const ReceiptComponentSchema = z.object({
  mode: z.string(),
  amount: z.number(),
  reference: text,
  bankName: text,
  chequeDate: text,
  photoUrl: text,
});

export const ReceiptSchema = z.object({
  id: z.string(),
  // Null while the number is pending from Tally (0.2.0 step 4-3); origin TALLY: brought in from Tally (D2-40, the "From Tally" badge)
  receiptNo: text,
  origin: text,
  customerId: z.string(),
  orderId: text,
  tripId: text,
  total: z.number(),
  change: z.number(),
  context: z.string(),
  components: z.array(ReceiptComponentSchema),
  allocations: z.array(z.object({ billId: z.string(), ref: text, amount: z.number() })),
  createdBy: z.string(),
  createdAt: z.string(),
  // 0.2.0 piece 13a: the receipt's undo (ACTIVE or REVERSED, who, when, why; the number kept) and its request waiting for Tally.
  // Optional, so an older answer still reads
  status: text,
  reversedAt: text,
  reversedBy: text,
  reverseReason: text,
  ...TallyRequestShape,
});
export type ApiReceipt = z.infer<typeof ReceiptSchema>;

const ReceiptListItemSchema = ReceiptSchema.extend({
  customer: z.object({ id: z.string(), code: z.string(), name: z.string(), gstin: text, phone: z.string() }),
  order: z.object({ id: z.string(), orderNo: z.string(), invoiceNo: text, grandTotal: z.number() }).nullable(),
  user: z.object({ id: z.string(), fullName: z.string() }).nullable(),
});
export type ApiReceiptListItem = z.infer<typeof ReceiptListItemSchema>;
const ReceiptPageSchema = z.object({ items: z.array(ReceiptListItemSchema), pagination: ListPaginationSchema, nextCursor: z.string().nullable() });

const CollectionResultSchema = z.object({ receipt: ReceiptSchema, standing: StandingSchema, change: z.number() });

export interface TenderBody {
  mode: 'CASH' | 'UPI' | 'CARD' | 'BANK' | 'CHEQUE';
  amount: number;
  /** Required for CHEQUE (its number) and BANK (the UTR). */
  reference?: string;
  bankName?: string;
  chequeDate?: string;
  photoUrl?: string;
}

export interface CollectionBody {
  customerId: string;
  allocation: 'OLDEST_FIRST' | 'SELECTED';
  billIds?: string[];
  components: TenderBody[];
  cashTendered?: number;
}

// ---------------------------------------------------------------- the counter

const StaffRefSchema = z.object({ id: z.string(), fullName: z.string() });

const TripSchema = z.object({
  id: z.string(),
  tripNumber: z.string(),
  status: z.string(),
  routeName: text,
  vehicle: z.object({ regNumber: text }),
  driverId: z.string(),
  driver: StaffRefSchema,
  collectorId: text,
  collector: StaffRefSchema.nullish(),
  cashCollected: z.number(),
  cheques: z.array(
    z.object({ receiptId: z.string(), receiptNo: text, orderId: text, number: z.string(), bankName: z.string(), chequeDate: z.string(), amount: z.number(), photoUrl: z.string() }),
  ),
  chequeTotal: z.number(),
  /** The 19 Nov 2026 update: when the trip closed (null while on the road). An older service leaves it out. */
  closedAt: text,
});
export type ApiTrip = z.infer<typeof TripSchema>;

const HandoverSchema = z.object({
  id: z.string(),
  sourceType: z.string(),
  tripId: text,
  tripNumber: text,
  driverId: text,
  collectorId: text,
  expected: z.number().nullable(),
  amount: z.number(),
  variance: z.number().nullable(),
  note: text,
  receivedBy: z.string(),
  at: z.string(),
  billingAmount: z.number().nullish(),
  billingNote: text,
  billingReceivedBy: text,
  billingAt: text,
});
const HandoverViewSchema = HandoverSchema.extend({ trip: TripSchema.nullish(), driver: StaffRefSchema.nullish(), collector: StaffRefSchema.nullish() });
export type ApiHandover = z.infer<typeof HandoverViewSchema>;

const OpeningSchema = z.object({
  id: z.string(),
  date: z.string(),
  counterId: z.string(),
  changeFloat: z.number(),
  denominations: DenominationSchema,
  openedBy: z.string(),
  openedAt: z.string(),
});

const SupplierCashSchema = z.object({ note: z.string(), amount: z.number(), paymentId: z.string() });

export const ClosingSchema = z.object({
  id: z.string(),
  date: z.string(),
  counterId: z.string(),
  changeFloat: z.number(),
  floatDenominations: DenominationSchema,
  cashSales: z.number(),
  cashCollections: z.number(),
  driverCash: z.number(),
  expenses: z.array(SupplierCashSchema),
  expectedCash: z.number(),
  denominations: DenominationSchema,
  countedCash: z.number(),
  variance: z.number(),
  cashToOffice: z.number(),
  notes: text,
  closedBy: z.string(),
  closedAt: z.string(),
});
export type ApiClosing = z.infer<typeof ClosingSchema>;

const CounterDaySchema = z.object({
  date: z.string(),
  counterId: z.string(),
  isOpen: z.boolean(),
  changeFloat: z.number(),
  opening: OpeningSchema.nullable(),
  cashSales: z.number(),
  cashCollections: z.number(),
  driverCash: z.number(),
  supplierPayments: z.array(SupplierCashSchema),
  supplierCash: z.number(),
  /** Live figures; on a closed day the closing's frozen figure (use `closing` then). */
  expectedCash: z.number(),
  receipts: z.array(
    z.object({
      id: z.string(),
      receiptNo: text,
      context: z.string(),
      total: z.number(),
      change: z.number(),
      cash: z.number(),
      customerId: z.string(),
      customer: z.object({ id: z.string(), name: z.string() }),
      orderId: text,
      invoiceNo: text,
      createdBy: z.string(),
      createdAt: z.string(),
    }),
  ),
  handovers: z.array(HandoverViewSchema),
  pendingHandovers: z.array(TripSchema),
  awaitingCollector: z.array(TripSchema),
  onRoad: z.array(TripSchema),
  fromCollectors: z.array(HandoverViewSchema),
  closed: z.boolean(),
  closing: ClosingSchema.nullable(),
  officeCash: z.number(),
  pettyToday: z.array(z.object({ id: z.string(), ref: text, narration: z.string(), amount: z.number() })),
  history: z.array(ClosingSchema),
  /** Days before today that took cash and no closing counted (28 Dec 2026); absent from a service before that. */
  unclosedDays: z.array(z.object({ date: z.string(), cash: z.number() })).nullish(),
});
export type ApiCounterDay = z.infer<typeof CounterDaySchema>;

export interface CloseCounterBody {
  date?: string;
  /** Must total exactly the day's opening float. */
  floatDenominations: DenominationMap;
  /** The collected cash; all of it moves to office cash. */
  denominations: DenominationMap;
  /** Required when the counted cash differs from the expected. */
  notes?: string;
}

// ---------------------------------------------------------------- credit notes

const CreditNoteLineSchema = z.object({
  id: z.string(),
  lineNo: z.number(),
  itemId: z.string(),
  sku: z.string(),
  itemName: z.string(),
  uom: z.string(),
  hsnCode: text,
  orderItemId: text,
  qty: z.number().nullable(),
  rate: z.number().nullable(),
  gstRate: z.number(),
  taxableAmount: z.number(),
  cgstAmount: z.number(),
  sgstAmount: z.number(),
  igstAmount: z.number(),
  lineTotal: z.number(),
  godownId: text,
  batchId: text,
  goodQty: z.number().nullable(),
  damagedQty: z.number().nullable(),
  notReceivedQty: z.number().nullable(),
});

export const CreditNoteSchema = z.object({
  id: z.string(),
  /** Null until the note is issued, and after it while its number is pending from Tally (0.2.0 step 4-3). */
  cnNo: text,
  // D2-40: CHOICE_ERP made in the app, TALLY typed in Tally and brought in (the "From Tally" badge)
  origin: text,
  kind: z.enum(['GOODS_RETURN', 'PRICE_CORRECTION', 'ON_ACCOUNT']),
  kindLabel: z.string(),
  /** 0.2.0 D2-52: false on a note without reference, with gstNote its words; optional, so an older service's answer still reads */
  withReference: z.boolean().optional(),
  gstNote: text.optional(),
  status: z.enum(['AWAITING_APPROVAL', 'ISSUED', 'REJECTED', 'REVERSED']),
  customerId: z.string(),
  customer: z.object({ id: z.string(), code: z.string(), name: z.string(), gstin: text, address: z.string(), area: z.string(), pincode: z.string(), stateCode: z.string(), sisterCompany: text }),
  orderId: text,
  orderNo: text,
  invoiceNo: text,
  reason: z.string(),
  reasonLabel: z.string(),
  note: text,
  isInterState: z.boolean(),
  placeOfSupply: text,
  lines: z.array(CreditNoteLineSchema),
  subtotal: z.number(),
  cgstAmount: z.number(),
  sgstAmount: z.number(),
  igstAmount: z.number(),
  discountAmount: z.number(),
  roundOff: z.number(),
  total: z.number(),
  allocations: z.array(z.object({ billId: z.string(), ref: text, amount: z.number(), source: z.string(), at: z.string() })),
  onAccount: z.number(),
  refundCash: z.boolean(),
  cashRefunded: z.number(),
  approvalReasons: z.array(z.string()),
  hasGoods: z.boolean(),
  goodsStage: z.string(),
  /** The returned-goods inspection (inventory): its id acknowledges a goods-not-received flag. */
  inspectionId: text,
  inspectedAt: text,
  notReceivedQty: z.number(),
  flagAckAt: text,
  customerHasOpenBills: z.boolean(),
  createdBy: z.string(),
  createdByName: z.string(),
  createdAt: z.string(),
  decidedBy: text,
  decidedByName: z.string(),
  decidedAt: text,
  decisionNote: text,
  issuedAt: text,
  // 0.2.0 piece 13a: a reversal or set-off waiting for Tally (a set-off is a change: ALTER), and the last refusal
  ...TallyRequestShape,
});
export type ApiCreditNote = z.infer<typeof CreditNoteSchema>;
/**
 * A list row of credit notes (0.2.0 A8, read so since step 2a-2): how many lines and allocations the note has, not the lines and
 * allocations themselves; one note's are on GET /receivables/credit-notes/:id.
 */
const CreditNoteRowSchema = CreditNoteSchema.omit({ lines: true, allocations: true }).extend({ lineCount: z.number(), allocationCount: z.number() });
export type ApiCreditNoteRow = z.infer<typeof CreditNoteRowSchema>;
/**
 * A page of credit notes. The 19 Nov 2026 update adds `summary`, how many notes match the filters and what they come to (null on the
 * cursor path): optional, so an older service's answer still reads.
 */
const CreditNotePageSchema = z.object({
  items: z.array(CreditNoteRowSchema),
  pagination: ListPaginationSchema,
  nextCursor: z.string().nullable(),
  summary: z.object({ count: z.number(), total: z.number() }).nullish(),
});

const CreditableInvoiceSchema = z.object({
  // The invoice's own id: the order's, or for the second invoice on of an order invoiced godown by godown, its docId
  id: z.string(),
  // The order it is of, and which of the order's invoices it is; absent from an older service (then `id` is the order's)
  orderId: text,
  partNo: z.number().nullish(),
  partCount: z.number().nullish(),
  invoiceNo: text,
  orderNo: z.string(),
  invoicedAt: text,
  grandTotal: z.number(),
  roomLeft: z.number(),
  customer: z.object({ id: z.string(), name: z.string(), gstin: text, sisterCompany: text }),
  isCashSale: z.boolean(),
  refundable: z.number(),
  openOnBill: z.number(),
  discountAmount: z.number(),
  /** How many lines the invoice has (0.2.0 A8). */
  lineCount: z.number(),
  lines: z.array(
    z.object({ id: z.string(), itemId: z.string(), name: z.string(), uom: z.string(), qty: z.number(), rate: z.number(), gstRate: z.number(), taxable: z.number(), qtyLeft: z.number(), valueLeft: z.number() }),
  ),
});
/** One invoice a note can go against, with what is left on each of its lines (GET /receivables/credit-notes/invoices/:orderId, asked by the row's `id`). */
export type ApiCreditableInvoice = z.infer<typeof CreditableInvoiceSchema>;
/** A row of the creditable invoices: its lineCount, not its lines (0.2.0 A8, since step 2a-2): those come with the invoice chosen. */
const CreditableInvoiceRowSchema = CreditableInvoiceSchema.omit({ lines: true });
export type ApiCreditableInvoiceRow = z.infer<typeof CreditableInvoiceRowSchema>;
const CreditableInvoicePageSchema = z.object({ items: z.array(CreditableInvoiceRowSchema), pagination: ListPaginationSchema, nextCursor: z.string().nullable() });

const CreditNotePreviewSchema = z.object({
  subtotal: z.number(),
  cgstAmount: z.number(),
  sgstAmount: z.number(),
  igstAmount: z.number(),
  discountAmount: z.number(),
  roundOff: z.number(),
  grandTotal: z.number(),
  lines: z.array(CreditNoteLineSchema.omit({ id: true, goodQty: true, damagedQty: true, notReceivedQty: true })),
  approvalReasons: z.array(z.string()),
  isInterState: z.boolean(),
  invoiceNo: text,
  withReference: z.boolean().optional(),
  gstNote: text.optional(),
});
export type ApiCreditNotePreview = z.infer<typeof CreditNotePreviewSchema>;

export interface CreditNoteBody {
  kind: 'GOODS_RETURN' | 'PRICE_CORRECTION' | 'ON_ACCOUNT';
  reason: string;
  note?: string;
  /** The invoice's id (from listCreditableInvoices: the order's, or its docId when the order has several), for a goods return or a price correction. */
  orderId?: string;
  /** For a note without reference (ON_ACCOUNT): the customer, and the amount taken off their balance, with no GST (0.2.0 D2-52). */
  customerId?: string;
  refundCash?: boolean;
  amount?: number;
  /** A note with reference: its invoice's lines. A note without reference has none. */
  lines?: { orderItemId?: string; qty?: number; value?: number }[];
}

// ---------------------------------------------------------------- office cash

const BankSchema = z.object({ id: z.string(), name: z.string(), tallyName: text, active: z.boolean() });
const HeadSchema = z.object({ id: z.string(), name: z.string(), tallyName: text, group: text, sampledCount: z.number(), active: z.boolean() });
// 0.2.0 piece 13a: with the reversal's request waiting for Tally (the voucher stands until Tally confirms the cancel)
const ReversalFields = { reversedBy: text, reversedAt: text, reversalReason: text, ...TallyRequestShape, /* D2-40 (0.2.0 step 4-4): TALLY when brought in from Tally */ origin: text };

const PettySchema = z.object({
  id: z.string(),
  voucherNo: text,
  headId: z.string(),
  paidTo: z.string(),
  amount: z.number(),
  note: text,
  status: z.string(),
  createdBy: z.string(),
  createdAt: z.string(),
  decidedBy: text,
  decidedAt: text,
  decisionNote: text,
  paidAt: text,
  ...ReversalFields,
});
const MdSchema = z.object({ id: z.string(), voucherNo: text, amount: z.number(), note: text, debitLedger: z.string(), creditLedger: z.string(), createdBy: z.string(), createdAt: z.string(), ...ReversalFields });
const ContraSchema = z.object({
  id: z.string(),
  voucherNo: text,
  type: z.enum(['DEPOSIT', 'WITHDRAWAL', 'BANK_TO_BANK']),
  fromBankId: text,
  toBankId: text,
  amount: z.number(),
  reference: text,
  note: text,
  createdBy: z.string(),
  createdAt: z.string(),
  ...ReversalFields,
});

/** One line of the office cash book (GET /office-cash rows, GET /office-cash/entries items). */
const BookRowSchema = z.object({
  id: z.string(),
  at: z.string(),
  date: z.string(),
  kind: z.string(),
  kindLabel: z.string(),
  ref: text,
  cashIn: z.number(),
  cashOut: z.number(),
  balance: z.number(),
  narration: z.string(),
  by: z.string(),
  byName: z.string(),
});
export type ApiBookRow = z.infer<typeof BookRowSchema>;
const BookPageSchema = z.object({ items: z.array(BookRowSchema), pagination: z.object({ limit: z.number(), totalItems: z.number().nullish() }), nextCursor: z.string().nullable() });

const OfficeCashSchema = z.object({
  balance: z.number(),
  today: z.string(),
  inToday: z.number(),
  outToday: z.number(),
  pettyLimit: z.number(),
  ledgers: z.object({ office: z.string(), md: z.string() }),
  rows: z.array(BookRowSchema),
  hasMore: z.boolean(),
  nextCursor: z.string().nullable(),
  petty: z.array(PettySchema.extend({ head: HeadSchema, createdByName: z.string(), decidedByName: z.string(), statusLabel: z.string() })),
  pettyWaiting: z.array(PettySchema.extend({ head: HeadSchema, createdByName: z.string(), decidedByName: z.string(), statusLabel: z.string() })),
  mdVouchers: z.array(MdSchema.extend({ createdByName: z.string() })),
  contras: z.array(ContraSchema.extend({ fromName: z.string(), toName: z.string(), typeLabel: z.string(), createdByName: z.string() })),
  banks: z.array(BankSchema),
  heads: z.array(HeadSchema),
});
export type ApiOfficeCash = z.infer<typeof OfficeCashSchema>;

export interface ContraBody {
  type: 'DEPOSIT' | 'WITHDRAWAL' | 'BANK_TO_BANK';
  amount: number;
  fromBankId?: string | null;
  toBankId?: string | null;
  reference?: string;
  note?: string;
}

// ---------------------------------------------------------------- customer prices


// ---------------------------------------------------------------- the calls

const byId = (id: string) => ({ id });

/** GET /customers/:id/ledger: statement, open bills, ageing and what is awaiting collection. */
export const getCustomerLedger = (customerId: string, params: Query = {}, signal?: AbortSignal) =>
  request(pathOf(ENDPOINTS.customers.ledger, byId(customerId)), { query: { limit: 100, ...params }, signal, schema: LedgerSchema });

/** A later page of the running ledger, by the cursor the page before gave: its entries and balances only (no summary since 0.2.0 step 2a-2). */
const getLedgerCursorPage = (customerId: string, params: Query & { cursor: string }, signal?: AbortSignal) =>
  request(pathOf(ENDPOINTS.customers.ledger, byId(customerId)), { query: { limit: 100, ...params }, signal, schema: LedgerCursorPageSchema });

/** GET /customers/:id/credit-check: the standing with an order of `orderAmount` added. A block is an answer, not an error. */
export const checkCredit = (customerId: string, orderAmount = 0, signal?: AbortSignal) =>
  request(pathOf(ENDPOINTS.customers.creditCheck, byId(customerId)), { query: { orderAmount }, signal, schema: CreditCheckSchema });

/** POST /receivables/collections: one receipt over split tenders, spread oldest bill first. */
// sourceRequestId (0.2.0 F7): the form's own key, so a repeat after a lost reply answers the receipt already made
export const recordCollection = (body: CollectionBody, sourceRequestId: string) => request(ENDPOINTS.receivables.collections, { body: { ...body, sourceRequestId }, schema: CollectionResultSchema });

/** GET /receivables/receipts: counter, delivery and collection receipts (filter by `context`). */
export const listReceipts = (params: Query = {}, signal?: AbortSignal) =>
  request(ENDPOINTS.receivables.receipts, { query: { limit: 100, ...params }, signal, schema: ReceiptPageSchema });

/** GET /receivables/receipts/:id (customer:ledger_view or receivables:collect, the 19 Nov 2026 update): one receipt, the list's row. 404 RECEIPT_NOT_FOUND. */
export const getReceipt = (id: string, signal?: AbortSignal) => request(pathOf(ENDPOINTS.receivables.receipt, byId(id)), { signal, schema: ReceiptListItemSchema });

/** One receipt, read by id; null when the book has none (404 RECEIPT_NOT_FOUND). */
export async function findReceipt(id: string, signal?: AbortSignal): Promise<ApiReceiptListItem | null> {
  try {
    return await getReceipt(id, signal);
  } catch (e) {
    if (isApiError(e) && e.status === 404 && e.code === 'RECEIPT_NOT_FOUND') return null;
    throw e;
  }
}

/**
 * One period of a customer's running ledger, newest entry first (B7): `entriesOrder=desc`, page after page
 * by cursor (at most `maxPages` of 100), each entry with the balance after it; `openingBalance` is the balance before the
 * oldest entry read (the last page's). `complete` is false when the period has more entries than were read (then its
 * oldest are left out). A service from before 19 Nov 2026 refuses `entriesOrder` (400): the period is read oldest first, as
 * before, and turned round; `newestRead` is false then (an incomplete period lacks its newest entries instead).
 */
export async function readLedgerPeriod(
  customerId: string,
  period: { from?: string; to?: string },
  maxPages: number,
  signal?: AbortSignal,
): Promise<{ ledger: ApiLedger; complete: boolean; newestRead: boolean }> {
  try {
    const first = await getCustomerLedger(customerId, { limit: 100, from: period.from, to: period.to, entriesOrder: 'desc' }, signal);
    const entries = [...first.entries];
    let { nextCursor: cursor, openingBalance } = first;
    for (let i = 1; cursor && i < maxPages; i++) {
      const next = await getLedgerCursorPage(customerId, { limit: 100, cursor, from: period.from, entriesOrder: 'desc' }, signal);
      entries.push(...next.entries);
      cursor = next.nextCursor;
      openingBalance = next.openingBalance;
    }
    return { ledger: { ...first, entries, openingBalance }, complete: !cursor, newestRead: true };
  } catch (e) {
    if (!refusesParam(e, 'entriesOrder')) throw e;
  }
  const first = await getCustomerLedger(customerId, { limit: 100, from: period.from, to: period.to }, signal);
  const entries = [...first.entries];
  let cursor = first.nextCursor;
  for (let i = 1; cursor && i < maxPages; i++) {
    const next = await getLedgerCursorPage(customerId, { limit: 100, cursor, to: period.to }, signal);
    entries.push(...next.entries);
    cursor = next.nextCursor;
  }
  return { ledger: { ...first, entries: entries.reverse() }, complete: !cursor, newestRead: false };
}

/** GET /counter/day: the cash counter's day (today unless `date`). */
export const getCounterDay = (date?: string, signal?: AbortSignal) => request(ENDPOINTS.counter.day, { query: { date }, signal, schema: CounterDaySchema });

/** POST /counter/open: count the change float to open the day (by name: cash_desk:reconcile). */
export const openCounter = (body: { date?: string; denominations: DenominationMap }) => request(ENDPOINTS.counter.open, { body, schema: OpeningSchema });

/** POST /counter/close: count the float and the collected cash (by name: cash_desk:reconcile; and cash_desk:close). */
export const closeCounter = (body: CloseCounterBody) => request(ENDPOINTS.counter.close, { body, schema: ClosingSchema });

/** POST /counter/handover: a closed trip's driver cash comes to the counter. */
export const receiveHandover = (body: { tripId: string; amount: number; note?: string }) => request(ENDPOINTS.counter.handover, { body, schema: HandoverSchema });

/** POST /counter/receive-collector: cash a collector holds comes to the counter (by name: cash_desk:reconcile). */
export const receiveFromCollector = (body: { tripId?: string; collectorId?: string; amount: number; receiptIds?: string[]; note?: string }) =>
  request(ENDPOINTS.counter.receiveCollector, { body, schema: HandoverSchema });

// counter.service.ts getMyCash (17 Nov 2026): a trip the logistics view no longer finds comes back as null in the lists
/**
 * One of the caller's own trips as the driver (the 19 Nov 2026 update, counter.service.ts DriverTripCash), newest first: what they
 * took on it, what they still hold, and the trip's handover once someone received the cash.
 */
const DriverTripCashSchema = z.object({
  tripId: z.string(),
  tripNumber: text,
  status: text,
  closedAt: text,
  cashCollected: z.number(),
  cashHeld: z.number(),
  chequeCount: z.number(),
  chequeTotal: z.number(),
  handedOver: z.boolean(),
  handover: z
    .object({
      id: z.string(),
      receivedAt: z.string(),
      receivedBy: StaffRefSchema,
      amount: z.number(),
      toCollector: z.boolean(),
      billingAt: text,
      billingReceivedBy: StaffRefSchema.nullish(),
    })
    .nullable(),
});
export type ApiDriverTripCash = z.infer<typeof DriverTripCashSchema>;

const MyCashSchema = z.object({
  /** Closed trips whose driver's cash this person collects. Never null since the 19 Nov 2026 update; an older service may send null. */
  toReceive: z.array(TripSchema.nullable()),
  /** Trips on the road whose cash this person will collect. */
  onRoad: z.array(TripSchema.nullable()),
  /** Drivers' cash this person received and holds until billing receives it. */
  holding: z.array(HandoverViewSchema),
  /** The cash of the caller's own delivery receipts still held (a driver's, until the trip's cash is received). */
  unhandedAmount: z.number().optional(),
  /** The 19 Nov 2026 update: the caller's own trips as the driver, each with its handover state. Absent from an older service. */
  driverTrips: z.array(DriverTripCashSchema).optional(),
});
export type ApiMyCash = z.infer<typeof MyCashSchema>;

/** GET /counter/my-cash (anyone signed in): the caller's own cash as a trip's collector and as a driver. */
export const getMyCash = (signal?: AbortSignal) => request(ENDPOINTS.counter.myCash, { signal, schema: MyCashSchema });

/** GET /receivables/credit-notes. */
export const listCreditNotes = (params: Query = {}, signal?: AbortSignal) =>
  request(ENDPOINTS.receivables.creditNotes, { query: { limit: 100, ...params }, signal, schema: CreditNotePageSchema });

/**
 * The return flag filter: OPEN is goods credited that the godown found not received, not acknowledged yet
 * (reversed notes left out); ACKNOWLEDGED is such goods once acknowledged.
 */
export type CreditNoteFlag = 'OPEN' | 'ACKNOWLEDGED';

export interface CreditNotePageQuery {
  /** A numbered page (the supervisor's queues); a register sends `cursor` instead, and neither on its first page. */
  page?: number;
  /** The page after the one that gave this cursor (0.2.0 step 2a-2); never with `page`. */
  cursor?: string;
  limit: number;
  status?: string;
  flag?: CreditNoteFlag;
  /** Where its voucher is in Tally now; sorted as a status is. */
  tally?: 'IN_TALLY' | 'CANCELLED' | 'REMOVED';
  /** Issued on or after / on or before (business days): the service then sorts by issuedAt. */
  issuedFrom?: string;
  issuedTo?: string;
  /** createdAt (default), issuedAt or total: issuedAt and total only with no other filter, or inside issue dates (issuedAt). */
  sortBy?: 'createdAt' | 'issuedAt' | 'total';
  sortOrder?: 'asc' | 'desc';
}

/** The query of one credit-note page: the cursor or the page (never both: a 400), the filters set, at most 100 rows. */
export const creditNotePageParams = (q: CreditNotePageQuery): Query => ({
  ...(q.cursor ? { cursor: q.cursor } : q.page !== undefined ? { page: q.page } : {}),
  limit: Math.min(Math.max(1, q.limit), 100),
  status: q.status || undefined,
  flag: q.flag,
  tally: q.tally,
  issuedFrom: q.issuedFrom || undefined,
  issuedTo: q.issuedTo || undefined,
  sortBy: q.sortBy,
  sortOrder: q.sortOrder,
});

/**
 * One page of credit notes with the summary, or `unsupported` when the service is older and refuses
 * `flag` (400): the screen then says the list comes with the update instead of an empty one. `summary` is null from an
 * older service (the screen then shows no totals rather than the page's own), and on a page read by cursor, as `pagination.totalItems`.
 */
export async function listCreditNotePage(
  q: CreditNotePageQuery,
  signal?: AbortSignal,
): Promise<{
  items: ApiCreditNoteRow[];
  total: number;
  capped: boolean;
  pagination: { totalItems: number | null; totalCapped?: boolean } | null;
  nextCursor: string | null;
  summary: { count: number; total: number } | null;
  unsupported: boolean;
}> {
  try {
    const r = await listCreditNotes(creditNotePageParams(q), signal);
    return { items: r.items, ...totalOf(r.pagination), pagination: r.pagination, nextCursor: r.nextCursor ?? null, summary: r.summary ?? null, unsupported: false };
  } catch (e) {
    if (q.flag && refusesParam(e, 'flag')) return { items: [], total: 0, capped: false, pagination: null, nextCursor: null, summary: null, unsupported: true };
    throw e;
  }
}

export const getCreditNote = (noteId: string, signal?: AbortSignal) => request(pathOf(ENDPOINTS.receivables.creditNote, byId(noteId)), { signal, schema: CreditNoteSchema });

/** GET /receivables/credit-notes/invoices: delivered invoices and counter sales a note can be raised against. */
export const listCreditableInvoices = (search = '', signal?: AbortSignal) =>
  request(ENDPOINTS.receivables.creditNoteInvoices, { query: { search: search.trim() || undefined, limit: 50 }, signal, schema: CreditableInvoicePageSchema });

/**
 * GET /receivables/credit-notes/invoices/:orderId (0.2.0 A8), by the row's `id`: the invoice chosen, with what is left on each of its lines. 404
 * ORDER_NOT_FOUND when the book has no such order; 409 when a note cannot go against it (not invoiced, not delivered).
 */
export const getCreditableInvoice = (orderId: string, signal?: AbortSignal) =>
  request(pathOf(ENDPOINTS.receivables.creditNoteInvoice, { orderId }), { signal, schema: CreditableInvoiceSchema });

/** POST /receivables/credit-notes/preview: the figures and whether it would wait for the supervisor. Writes nothing. */
export const previewCreditNote = (body: CreditNoteBody, signal?: AbortSignal) => request(ENDPOINTS.receivables.creditNotePreview, { body, signal, schema: CreditNotePreviewSchema });

/** POST /receivables/credit-notes: raise a note (by name: customer:credit_note_raise). Issued at once up to the limit. */
export const createCreditNote = (body: CreditNoteBody, sourceRequestId: string) =>
  request(ENDPOINTS.receivables.creditNotes, { body: { ...body, sourceRequestId }, schema: CreditNoteSchema });

/** POST /receivables/credit-notes/:id/set-off: credit on account against open bills (oldest first unless billIds). */
export const setOffCreditNote = (noteId: string, body: { amount?: number; billIds?: string[] }, sourceRequestId: string) =>
  request(pathOf(ENDPOINTS.receivables.creditNoteSetOff, byId(noteId)), { body: { ...body, sourceRequestId }, schema: CreditNoteSchema });

/** GET /office-cash: the balance, the book and the vouchers. */
export const getOfficeCashSummary = (signal?: AbortSignal) => request(ENDPOINTS.officeCash.summary, { signal, schema: OfficeCashSchema });

/** GET /office-cash/entries (office_cash:view): older book lines after the summary's, by cursor only (no `page`). */
// `from`, `to`: business days on when the line was posted; a cursor goes with the same dates it was made for
export const listOfficeCashEntries = (params: { limit: number; cursor?: string; from?: string; to?: string }, signal?: AbortSignal) =>
  request(ENDPOINTS.officeCash.entries, { query: { limit: Math.min(params.limit, 100), cursor: params.cursor, from: params.from || undefined, to: params.to || undefined }, signal, schema: BookPageSchema });

/** POST /office-cash/contra: cash to or from the bank, or bank to bank. */
export const recordContra = (body: ContraBody, sourceRequestId: string) =>
  request(ENDPOINTS.officeCash.contra, { body: { ...body, sourceRequestId }, schema: ContraSchema });

/** POST /office-cash/petty: a petty cash voucher (by name: petty_cash:raise). Paid at once up to the limit. */
export const raisePetty = (body: { headId: string; paidTo: string; amount: number; note?: string }, sourceRequestId: string) =>
  request(ENDPOINTS.officeCash.petty, { body: { ...body, sourceRequestId }, schema: PettySchema });

/** POST /office-cash/cash-to-md. */
export const cashToMd = (body: { amount: number; note?: string }, sourceRequestId: string) =>
  request(ENDPOINTS.officeCash.cashToMd, { body: { ...body, sourceRequestId }, schema: MdSchema });

/**
 * Web 0.1.0: POST /office-cash/:id/reverse (office_cash:reverse), office-cash.service.ts reverseVoucher. A cash-to-MD, contra or
 * petty voucher (a petty one once PAID) is reversed with a reason: the book gets the opposite line under the same voucher
 * number, and the voucher keeps who reversed it, when and why. `sourceRequestId` makes a repeat of the same click harmless.
 * Refusals: 404 VOUCHER_NOT_FOUND, 409 ALREADY_REVERSED, 409 INVALID_STATE (petty not paid), 409 OFFICE_CASH_SHORT (undoing a
 * withdrawal would take the cash below zero).
 */
export const reverseOfficeVoucher = (voucherId: string, reason: string, sourceRequestId: string) =>
  request(pathOf(ENDPOINTS.screens010.officeCashReverse, byId(voucherId)), {
    body: { reason: reason.trim(), sourceRequestId },
    schema: z.object({ voucherType: z.enum(['MD', 'CONTRA', 'PETTY']), id: z.string(), voucherNo: text, ...ReversalFields }).passthrough(),
  });

// ---------------------------------------------------------------- who owes what (GET /receivables)

const AGE_BUCKET_KEYS = ['CURRENT', 'D0_7', 'D8_15', 'D16_30', 'D30_PLUS'] as const;

/** One customer of GET /receivables: the customer as GET /customers gives it, and their open bills by days past due. */
const ReceivableRowSchema = z.object({
  customer: LiveCustomerSchema,
  /** 0.1.0 (M3): false for a deactivated customer, listed because it still owes money (or asked for with includeInactive). */
  active: z.boolean(),
  /** All five buckets, in order, each with its pending amount. */
  buckets: z.array(z.object({ key: z.enum(AGE_BUCKET_KEYS), label: z.string(), amount: z.number() })),
  overdueAmount: z.number(),
  openBills: z.number(),
  lastReceiptAt: text,
});
export type ApiReceivableRow = z.infer<typeof ReceivableRowSchema>;
const ReceivablePageSchema = z.object({ items: z.array(ReceivableRowSchema), pagination: PageMetaSchema });

/**
 * The book's receivables as GET /receivables sums them (receivables.service.ts getOverview): the whole book, whatever page or
 * filter was asked for. Buckets are in order (not yet due, then days past due), each with its pending amount and bills.
 */
const ReceivablesSummarySchema = z.object({
  totalOutstanding: z.number(),
  customersWithOutstanding: z.number(),
  overdueTotal: z.number(),
  buckets: z.array(z.object({ key: z.enum(AGE_BUCKET_KEYS), label: z.string(), amount: z.number(), bills: z.number() })),
});
/**
 * The 19 Nov 2026 update: the same figures for the customers the filters select (`customers` is the page's total), with customers
 * per bucket. Optional: an older service leaves it out.
 */
const ReceivablesFilteredSchema = z.object({
  customers: z.number(),
  totalOutstanding: z.number(),
  customersWithOutstanding: z.number(),
  overdueCustomers: z.number(),
  overdueTotal: z.number(),
  buckets: z.array(z.object({ key: z.enum(AGE_BUCKET_KEYS), label: z.string(), amount: z.number(), bills: z.number(), customers: z.number() })),
});
// summary and filtered come with page 1 only (Q3, 0.2.0 step 2a-2): null on any later page (api/paging.ts keeps page 1's)
const ReceivablesOverviewSchema = ReceivablePageSchema.extend({ summary: ReceivablesSummarySchema.nullish(), filtered: ReceivablesFilteredSchema.nullish() });

export interface ReceivablesPageParams {
  page: number;
  /** 1 to 100. */
  limit: number;
  /** Customer name or code. */
  search?: string;
  /** A collection owner's id, or UNASSIGNED for customers with none (the sister company's ledger is left out then). */
  ownerId?: string;
  customerType?: string;
  /** The 19 Nov 2026 update: customers with an open bill in any of these age buckets. */
  bucket?: readonly (typeof AGE_BUCKET_KEYS)[number][];
  /** The 19 Nov 2026 update: customers with (true) or without (false) a bill past its due date. */
  overdue?: boolean;
  /**
   * 0.1.0 (M3): deactivated customers that owe nothing too. Without it the service still lists a deactivated customer while
   * it owes money (row `active: false`).
   */
  includeInactive?: boolean;
}

/** The query one customers-and-dues page sends: empty filters left out, so an older service sees only what it knows. */
export const receivablesPageQuery = (params: ReceivablesPageParams): Query => ({
  page: params.page,
  limit: Math.min(Math.max(1, params.limit), 100),
  search: params.search?.trim() || undefined,
  ownerId: params.ownerId || undefined,
  customerType: params.customerType || undefined,
  bucket: params.bucket?.length ? params.bucket.join(',') : undefined,
  overdue: params.overdue,
  includeInactive: params.includeInactive || undefined,
});

/** GET /receivables (customer:read): one page, largest outstanding first, with the book's summary (and the filtered one, the 19 Nov 2026 update). */
export const listReceivablesPage = (params: ReceivablesPageParams, signal?: AbortSignal) =>
  request(ENDPOINTS.receivables.outstanding, { query: receivablesPageQuery(params), signal, schema: ReceivablesOverviewSchema });

/**
 * listReceivablesPage, or `unsupported` when the service is from before 19 Nov 2026 and refuses the age-bucket or overdue filter
 * (400): the screen then says the filter comes with the update instead of filtering one page in the browser.
 */
export async function listReceivablesPageFor(params: ReceivablesPageParams, signal?: AbortSignal) {
  try {
    return { ...(await listReceivablesPage(params, signal)), unsupported: false as const };
  } catch (e) {
    if ((params.bucket?.length || params.overdue !== undefined) && refusesParam(e, 'bucket', 'overdue')) return { unsupported: true as const };
    throw e;
  }
}

// ---------------------------------------------------------------- the customer's channel and collection owner (A2)

/** PUT /customers/:id/channel (customer:manage): the default channel, which picks the invoice series. Answers the customer. */
export const setCustomerChannel = (customerId: string, channel: 'INSTITUTIONAL' | 'RETAIL' | 'LULU', reason: string) =>
  request(pathOf(ENDPOINTS.customers.channel, byId(customerId)), {
    method: 'PUT',
    body: { channel, reason: reason.trim() },
    schema: z.object({ id: z.string(), name: z.string(), channel: z.string(), seriesPrefix: z.string() }),
  });

const OwnerAssignedSchema = z.object({
  changed: z.number(),
  unchanged: z.number(),
  owner: z.object({ id: z.string(), name: z.string(), title: z.string().nullable() }).nullable(),
});

/**
 * PUT /customers/owner (customer:owner_assign): one customer or many (at most 500) to a collection owner, or to Unassigned
 * (null). All or nothing; the sister company's ledger is refused. The Tally group follows at the next sync.
 */
export const assignCustomerOwner = (customerIds: string[], ownerId: string | null, reason: string) =>
  request(ENDPOINTS.customers.owner, { method: 'PUT', body: { customerIds, ownerId, reason: reason.trim() }, schema: OwnerAssignedSchema });
