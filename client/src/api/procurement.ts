// The purchase desk's routes (procurement-payables-service): suppliers, purchase orders, receiving (arrival, then the
// godown's inspection), the sister company's invoices, supplier bills (the 3-way check) and supplier payments. Shapes are
// the real answers, read from the staging traces (choice-doc/api-integration/services/procurement-payables-service)
// and the service's DTOs. The schemas name only what the app reads. Paths come from ./endpoints.ts.
//
// Where the API differs from 02-PURCHASE-DESK.md (the service is the truth):
// - Permissions are purchase:po_read / po_create / po_approve / grn_arrival / grn_inward / supplier_read /
//   supplier_manage / bill_match_3way / bill_accept_difference / voucher_pay (not purchase:read, payables:pay, ...).
// - A PO is saved as DRAFT (POST /purchase/orders, `poId` edits a DRAFT, AWAITING_APPROVAL or APPROVED one and takes it
//   back to DRAFT). Above the limit (strictly more than settings.poApprovalLimit, ₹50,000) it is submitted for approval;
//   at or under it, it is sent straight from DRAFT (submit answers 409 NO_APPROVAL_NEEDED). PO lines carry `progress`, not
//   receivedQty/billedQty. Cost fields are left out for a caller without pricing:cost_view (the godown).
// - Arrival needs the supplier's document number and date, the inspector (`assignedTo`) and the quantities per PO line;
//   there is no driver name. Inspection is by GRN line, every line once, with batch and expiry whenever anything was
//   received; it needs purchase:grn_inward BY NAME (the supervisor's `*` gets 403 GODOWN_ONLY) and only the assignee may
//   do it (403 GRN_NOT_ASSIGNED). Accepted stock reaches the godown through an event (a moment later).
// - A bill is keyed by PO line (`poLineId`), not item or GRN line; its due date is the supplier's terms (never sent).
//   A payment fills bills oldest first or the chosen bills in date order (`allocation` + `billIds`): no per-bill amounts,
//   no payment date, no bank ledger. Bills never become PAID: `pending` falls to 0.
// - Nothing here takes an idempotency key: a replay is refused by a business key (DUPLICATE_DOC, ALREADY_RECEIVED,
//   GRN_ALREADY_INSPECTED, DUPLICATE_BILL), and a payment has none at all, so the screens guard double submits.
import { z } from 'zod';
import { request } from './client';
import { ENDPOINTS, pathOf } from './endpoints';
import { PageMetaSchema, totalOf } from './paging';
import { isApiError, refusesParam } from './errors';
import { TallyRequestShape } from './tallyRequests';

const text = z.string().nullish();
/** A cost figure: absent for a caller without pricing:cost_view. */
const cost = z.number().optional();
const byId = (id: string) => ({ id });
const UserRefSchema = z.object({ id: z.string(), fullName: z.string() });
const userRef = UserRefSchema.nullish();
/** A list page's envelope: numbered on page 1 (the total, capped), `{ limit, totalItems: null }` on a page read by cursor. */
const ListPaginationSchema = z.union([PageMetaSchema, z.object({ limit: z.number(), totalItems: z.null() })]);
const cursorPageSchema = <T extends z.ZodTypeAny>(row: T) => z.object({ items: z.array(row), pagination: ListPaginationSchema, nextCursor: z.string().nullish() });
/**
 * A register's page as useServerList asks for it (0.2.0 step 2a-2): the cursor (none on page 1, and never with `page`: 400), at
 * most 100 rows, and the sort the route serves. Page 1 sends neither `page` nor `cursor`, so the service counts it (capped at 1,000).
 */
export interface CursorListQuery<S extends string = string> {
  cursor?: string;
  limit: number;
  sortBy?: S;
  sortOrder?: 'asc' | 'desc';
}
const cursorQuery = (q: CursorListQuery) => ({ cursor: q.cursor || undefined, limit: Math.min(Math.max(1, q.limit), 100), sortBy: q.sortBy, sortOrder: q.sortOrder });
export type ApiUserRef = z.infer<typeof UserRefSchema>;

/** The company printed on a purchase order or payment voucher. */
const DocCompanySchema = z.object({
  code: z.string(),
  name: z.string(),
  gstin: text,
  pan: text,
  stateCode: text,
  address: text,
  city: text,
  pincode: text,
  phone: text,
  email: text,
  fssai: text,
});
export type ApiDocCompany = z.infer<typeof DocCompanySchema>;

/** Up to `max` pages of 100, for lists the screens show whole. */
async function everyPage<T>(fetchPage: (page: number) => Promise<{ items: T[]; pagination: { hasNextPage: boolean } }>, max = 10): Promise<T[]> {
  const out: T[] = [];
  for (let page = 1; page <= max; page++) {
    const res = await fetchPage(page);
    out.push(...res.items);
    if (!res.pagination.hasNextPage) break;
  }
  return out;
}

// ---------------------------------------------------------------- the company's rules

const RulesSchema = z.object({
  companyStateCode: z.string(),
  nearExpiryDays: z.number(),
  poApprovalLimit: z.number(),
});
export type ApiRules = z.infer<typeof RulesSchema>;

/** GET /compliance/settings (any signed-in person): the approval limit, the company's state and near-expiry days. */
export const getRules = (signal?: AbortSignal) => request(ENDPOINTS.compliance.settings, { signal, schema: RulesSchema });

// ---------------------------------------------------------------- reorder

const ReorderRowSchema = z.object({
  itemId: z.string(),
  sku: z.string(),
  name: z.string(),
  uom: z.string(),
  uomPrecision: z.number().nullish(),
  gstRate: z.number(),
  currentStock: z.number(),
  reorderLevel: z.number(),
  onOrder: z.number(),
  suggestedQty: z.number(),
  supplierId: text,
  supplierName: text,
  lastPurchaseRate: z.number().nullish(),
});
export type ApiReorderRow = z.infer<typeof ReorderRowSchema>;
const ReorderPageSchema = z.object({ items: z.array(ReorderRowSchema), pagination: PageMetaSchema });
const ReorderPreviewSchema = z.object({ items: z.array(ReorderRowSchema), unknownItemIds: z.array(z.string()) });

/** POST /inventory/reorder-preview: the same figures for chosen items (a PO pre-filled from the reorder list). */
export const previewReorder = (itemIds: string[], signal?: AbortSignal) =>
  request(ENDPOINTS.reorder.preview, { body: { itemIds }, signal, schema: ReorderPreviewSchema });

// ---------------------------------------------------------------- suppliers

export const SupplierSchema = z.object({
  id: z.string(),
  code: z.string(),
  name: z.string(),
  tallyName: text,
  gstin: z.string(),
  stateCode: z.string(),
  address: z.string(),
  city: z.string(),
  phone: z.string(),
  email: z.string(),
  paymentTermsDays: z.number(),
  openingBalance: z.number(),
  openingAsOf: text,
  bankName: text,
  bankAccountNo: text,
  bankIfsc: text,
  bankBranch: text,
  sisterCompany: z.enum(['CTL', 'FS']).nullish(),
  // 0.1.0 (M4): whether it is in use and, when not, since when and why
  active: z.boolean(),
  deactivatedAt: text,
  deactivateReason: text,
  interState: z.boolean(),
  outstanding: z.number(),
  overdue: z.number(),
  oldestOverdueDays: z.number(),
  openBills: z.number(),
  awaitingAcceptance: z.number(),
  nextDue: text,
  lastPaymentAt: text,
  openPos: z.number(),
  createdAt: z.string(),
});
export type ApiSupplier = z.infer<typeof SupplierSchema>;
const SupplierPageSchema = z.object({ items: z.array(SupplierSchema), pagination: PageMetaSchema });

/** POST /purchase/suppliers and PUT /purchase/suppliers/:id (every required field each time; the state comes from the GSTIN). */
export interface SupplierBody {
  name: string;
  gstin: string;
  address: string;
  city: string;
  phone: string;
  email: string;
  paymentTermsDays: number;
  openingBalance?: number;
  openingAsOf?: string;
  /** Left out: unchanged; null: cleared (M4). */
  tallyName?: string | null;
  bankName?: string | null;
  bankAccountNo?: string | null;
  bankIfsc?: string | null;
  bankBranch?: string | null;
  sisterCompany?: 'CTL' | 'FS' | null;
}

export const BILL_STATUSES = ['OPENING', 'MATCHED', 'NOTED', 'AWAITING_ACCEPTANCE', 'ACCEPTED', 'CANCELLED'] as const;
const BillStatusSchema = z.enum(BILL_STATUSES);

const LedgerEntrySchema = z.object({
  id: z.string(),
  date: z.string(),
  kind: z.enum(['OPENING', 'BILL', 'PAYMENT']),
  ref: text,
  detail: z.string(),
  credit: z.number(),
  debit: z.number(),
  balance: z.number(),
  billId: text,
  paymentId: text,
});
const OpenBillSchema = z.object({
  id: z.string(),
  billRef: text,
  supplierBillNo: z.string(),
  billDate: z.string(),
  dueDate: z.string(),
  status: BillStatusSchema,
  total: z.number(),
  pending: z.number(),
  overdueDays: z.number(),
  bucket: z.string(),
});
export type ApiOpenBill = z.infer<typeof OpenBillSchema>;
const BucketSchema = z.object({ key: z.string(), label: z.string(), amount: z.number(), bills: z.number() });
// The ageing and the open bills come on the first page only (A8, 0.2.0 step 2a-1): null on a page read by cursor
const LedgerPageSchema = z.object({
  supplier: SupplierSchema,
  closingBalance: z.number(),
  buckets: z.array(BucketSchema).nullable(),
  openBills: z.array(OpenBillSchema).nullable(),
  items: z.array(LedgerEntrySchema),
  pagination: ListPaginationSchema,
  nextCursor: z.string().nullish(),
});
export type ApiSupplierLedger = Omit<z.infer<typeof LedgerPageSchema>, 'pagination' | 'nextCursor' | 'buckets' | 'openBills'> & {
  buckets: z.infer<typeof BucketSchema>[];
  openBills: ApiOpenBill[];
};

const UnbilledGrnSchema = z.object({ id: z.string(), grnNo: z.string(), poNo: z.string(), supplierDocNo: z.string(), supplierDocDate: z.string(), inspectedAt: text });
export type ApiUnbilledGrn = z.infer<typeof UnbilledGrnSchema>;
const UnbilledPageSchema = z.object({ items: z.array(UnbilledGrnSchema), pagination: PageMetaSchema });


export const createSupplier = (body: SupplierBody) => request(ENDPOINTS.purchase.suppliers, { body, schema: SupplierSchema });
export const updateSupplier = (id: string, body: SupplierBody) => request(pathOf(ENDPOINTS.purchase.supplier, byId(id)), { method: 'PUT', body, schema: SupplierSchema });

/** GET /purchase/suppliers/:id/unbilled-grns: inspected notes not billed yet with something accepted (headers only). */
export const listUnbilledGrns = (supplierId: string, signal?: AbortSignal) =>
  everyPage((page) => request(pathOf(ENDPOINTS.purchase.unbilledGrns, byId(supplierId)), { query: { page, limit: 100 }, signal, schema: UnbilledPageSchema }), 3);

// ---------------------------------------------------------------- purchase orders

export const PO_STATUSES = ['DRAFT', 'AWAITING_APPROVAL', 'APPROVED', 'SENT', 'PARTLY_RECEIVED', 'RECEIVED', 'CLOSED', 'CANCELLED'] as const;
export type ApiPoStatus = (typeof PO_STATUSES)[number];
const GRN_STATUSES = ['AWAITING_INSPECTION', 'INSPECTED'] as const;

const PoSupplierSchema = z.object({
  id: z.string(),
  code: z.string(),
  name: z.string(),
  gstin: z.string(),
  stateCode: z.string(),
  address: text,
  city: text,
  phone: text,
  email: text,
  paymentTermsDays: z.number(),
});
const PoProgressSchema = z.object({
  poLineId: z.string(),
  ordered: z.number(),
  delivered: z.number(),
  inspecting: z.number(),
  received: z.number(),
  accepted: z.number(),
  notAccepted: z.number(),
  excess: z.number(),
  pending: z.number(),
  shortClosed: z.number(),
});
const PoLineSchema = z.object({
  id: z.string(),
  itemId: z.string(),
  sku: z.string(),
  itemName: z.string(),
  uom: z.string(),
  uomPrecision: z.number().nullish(),
  hsnCode: text,
  qty: z.number(),
  gstRate: z.number(),
  rate: cost,
  taxableAmount: cost,
  cgstAmount: cost,
  sgstAmount: cost,
  igstAmount: cost,
  lineTotal: cost,
  progress: PoProgressSchema,
});
const PoGrnRefSchema = z.object({ id: z.string(), grnNo: z.string(), status: z.enum(GRN_STATUSES), supplierDocNo: z.string(), createdAt: z.string(), billId: text });

export const PoSchema = z.object({
  id: z.string(),
  poNo: z.string(),
  supplierId: z.string(),
  supplier: PoSupplierSchema,
  godownId: z.string(),
  godown: z.object({ id: z.string(), name: z.string() }).nullish(),
  company: DocCompanySchema.nullish(),
  expectedDate: z.string(),
  notes: text,
  isInterState: z.boolean(),
  subtotal: cost,
  cgstAmount: cost,
  sgstAmount: cost,
  igstAmount: cost,
  roundOff: cost,
  grandTotal: cost,
  needsApproval: z.boolean().optional(),
  approvalLimit: cost,
  status: z.enum(PO_STATUSES),
  approvalBy: text,
  approvedByUser: userRef,
  approvalAt: text,
  approvalNote: text,
  rejectedBy: text,
  rejectedByUser: userRef,
  rejectedAt: text,
  rejectedNote: text,
  sentBy: text,
  sentByUser: userRef,
  sentAt: text,
  closedReason: text,
  closedBy: text,
  closedAt: text,
  sisterInvoiceId: text,
  lines: z.array(PoLineSchema),
  grns: z.array(PoGrnRefSchema),
  pendingQty: z.number(),
  createdBy: z.string(),
  createdByUser: userRef,
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ApiPo = z.infer<typeof PoSchema>;
/**
 * A purchase order as the list gives it (A7, 0.2.0 step 2a-2): the header with `lineCount` and `grnCount`, never its lines or
 * receiving notes (GET /purchase/orders/:id has them, read when one is opened or picked).
 */
export const PoRowSchema = PoSchema.omit({ lines: true, grns: true }).extend({ lineCount: z.number(), grnCount: z.number() });
export type ApiPoRow = z.infer<typeof PoRowSchema>;
const PoPageSchema = cursorPageSchema(PoRowSchema);
export type ApiPoPage = z.infer<typeof PoPageSchema>;
/** The purchase order register's sorts (the DTO's allow-list); with a status or dates only createdAt and expectedDate (see poSortsServed). */
export type PoSort = 'createdAt' | 'expectedDate' | 'grandTotal' | 'poNo';
export const PO_SORTS = ['createdAt', 'expectedDate', 'grandTotal', 'poNo'] as const satisfies readonly PoSort[];
/**
 * The sorts GET /purchase/orders serves under these filters (purchase-orders.service.ts list, assertSortServed): a status narrows
 * to createdAt or expectedDate; raised dates to createdAt (and expectedDate with expected dates too); expected dates alone to
 * expectedDate. The default is the first.
 */
export function poSortsServed(f: { statuses: boolean; raised: boolean; expected: boolean }): readonly PoSort[] {
  if (f.expected && !f.raised) return ['expectedDate'];
  if (f.raised) return f.expected ? ['createdAt', 'expectedDate'] : ['createdAt'];
  return f.statuses ? ['createdAt', 'expectedDate'] : PO_SORTS;
}

/** POST /purchase/orders: a new DRAFT, or (`poId`) an edit that takes it back to DRAFT. `gstRate` left out = the item's. */
export interface SavePoBody {
  poId?: string;
  supplierId: string;
  godownId: string;
  expectedDate: string;
  notes?: string;
  lines: { itemId: string; qty: number; rate: number; gstRate?: number }[];
}

/** GET /purchase/orders, one page: `search` on PO number and supplier, `status` CSV. */
// `from`, `to`: raised (createdAt); `expectedFrom`, `expectedTo`: the expected delivery day. A register page sends the cursor and the
// sort (CursorListQuery, never `page`); the chips' counts send `page: 1, limit: 1` and read the total.
export const listPoPage = (
  params: (CursorListQuery<PoSort> | { page: 1; limit: number }) & { status?: string; search?: string; from?: string; to?: string; expectedFrom?: string; expectedTo?: string },
  signal?: AbortSignal,
) => {
  const { status, search, from, to, expectedFrom, expectedTo } = params;
  const paging = 'page' in params ? { page: params.page, limit: Math.min(params.limit, 100) } : cursorQuery(params);
  return request(ENDPOINTS.purchase.orders, {
    query: { ...paging, status: status || undefined, search: search?.trim() || undefined, from: from || undefined, to: to || undefined, expectedFrom: expectedFrom || undefined, expectedTo: expectedTo || undefined },
    signal,
    schema: PoPageSchema,
  });
};
export const getPo = (id: string, signal?: AbortSignal) => request(pathOf(ENDPOINTS.purchase.order, byId(id)), { signal, schema: PoSchema });
export const savePo = (body: SavePoBody) => request(ENDPOINTS.purchase.orders, { body, schema: PoSchema });
/** Above the limit only: DRAFT → AWAITING_APPROVAL. */
export const submitPo = (id: string) => request(pathOf(ENDPOINTS.purchase.orderSubmit, byId(id)), { method: 'POST', schema: PoSchema });
export const approvePo = (id: string, note?: string) => request(pathOf(ENDPOINTS.purchase.orderApprove, byId(id)), { body: note?.trim() ? { note: note.trim() } : {}, schema: PoSchema });
/** A note is required (422 PO_APPROVAL_NOTE_REQUIRED). AWAITING_APPROVAL → DRAFT. */
export const rejectPo = (id: string, note: string) => request(pathOf(ENDPOINTS.purchase.orderReject, byId(id)), { body: { note: note.trim() }, schema: PoSchema });
/** DRAFT at or under the limit, or APPROVED → SENT (a status: nothing is e-mailed). */
export const sendPo = (id: string) => request(pathOf(ENDPOINTS.purchase.orderSend, byId(id)), { method: 'POST', schema: PoSchema });
/** Only while no goods have arrived (409 PO_HAS_RECEIPTS: short-close instead). */
export const cancelPo = (id: string, note: string) => request(pathOf(ENDPOINTS.purchase.orderCancel, byId(id)), { body: { note: note.trim() }, schema: PoSchema });
/** PARTLY_RECEIVED → CLOSED, with nothing still waiting for inspection. */
export const shortClosePo = (id: string, note: string) => request(pathOf(ENDPOINTS.purchase.orderShortClose, byId(id)), { body: { note: note.trim() }, schema: PoSchema });

// ---------------------------------------------------------------- receiving

export const REJECT_REASONS = ['DAMAGED', 'WRONG_ITEM', 'SHORT_EXPIRY', 'EXCESS'] as const;
const CONDITIONS = ['GOOD', 'PACKAGING_DAMAGED', 'DAMAGED'] as const;

const GrnLineSchema = z.object({
  id: z.string(),
  poLineId: z.string(),
  itemId: z.string(),
  itemName: z.string(),
  sku: z.string(),
  uom: z.string(),
  uomPrecision: z.number().nullish(),
  ordered: z.number(),
  rate: cost,
  gstRate: z.number(),
  deliveredQty: z.number(),
  receivedQty: z.number().nullable(),
  batchNumber: text,
  expiryDate: text,
  condition: z.enum(CONDITIONS).nullable(),
  acceptedQty: z.number().nullable(),
  excessQty: z.number(),
  notAccepted: z.array(z.object({ reason: z.enum(REJECT_REASONS), qty: z.number(), note: text })),
  /** Still open on the PO before this note's inspection; null once inspected. */
  open: z.number().nullable(),
  existingBatches: z.array(z.object({ batchNumber: z.string(), expiryDate: z.string() })),
});

export const GrnSchema = z.object({
  id: z.string(),
  grnNo: z.string(),
  poId: z.string(),
  po: z.object({ id: z.string(), poNo: z.string(), status: z.enum(PO_STATUSES), expectedDate: z.string() }),
  supplierId: z.string(),
  supplier: z.object({ id: z.string(), code: z.string(), name: z.string() }),
  godownId: z.string(),
  godown: z.object({ id: z.string(), name: z.string() }).nullish(),
  supplierDocNo: z.string(),
  supplierDocDate: z.string(),
  vehicleNo: text,
  notes: text,
  assignedTo: z.string(),
  assignee: userRef,
  status: z.enum(GRN_STATUSES),
  inspectedBy: text,
  inspectedByUser: userRef,
  inspectedAt: text,
  billId: text,
  lines: z.array(GrnLineSchema),
  createdBy: z.string(),
  createdByUser: userRef,
  createdAt: z.string(),
});
export type ApiGrn = z.infer<typeof GrnSchema>;
const GrnPageSchema = cursorPageSchema(GrnSchema);
export type ApiGrnPage = z.infer<typeof GrnPageSchema>;
/** The receiving notes' sorts (the DTO's allow-list); a status or dates narrow to createdAt (receiving.service.ts assertFiltersServed). */
export type GrnSort = 'createdAt' | 'inspectedAt' | 'grnNo';
export const GRN_SORTS = ['createdAt', 'inspectedAt', 'grnNo'] as const satisfies readonly GrnSort[];
const ArrivalResultSchema = GrnSchema.extend({ excess: z.array(z.string()) });

/** POST /purchase/receiving/arrival (purchase:grn_arrival): step 1. The godown is the PO's; lines at 0 are dropped. */
export interface ArrivalBody {
  poId: string;
  supplierDocNo: string;
  supplierDocDate: string;
  vehicleNo?: string;
  notes?: string;
  assignedTo: string;
  lines: { poLineId: string; qty: number }[];
}

/** POST /purchase/receiving/:id/inspect: every GRN line once. Batch and expiry whenever anything was received. */
export interface InspectBody {
  lines: {
    grnLineId: string;
    receivedQty: number;
    acceptedQty: number;
    condition: (typeof CONDITIONS)[number];
    batchNumber?: string;
    expiryDate?: string;
    reason?: 'DAMAGED' | 'WRONG_ITEM' | 'SHORT_EXPIRY';
    note?: string;
  }[];
}

/** GET /purchase/receiving, one page: `status` AWAITING_INSPECTION or INSPECTED. A register page by cursor; a count with `page: 1, limit: 1`. */
// `from`, `to`: business days the note was made (createdAt)
export const listGrnPage = (params: (CursorListQuery<GrnSort> | { page: 1; limit: number }) & { status?: string; search?: string; from?: string; to?: string }, signal?: AbortSignal) => {
  const paging = 'page' in params ? { page: params.page, limit: Math.min(params.limit, 100) } : cursorQuery(params);
  return request(ENDPOINTS.purchase.receiving, { query: { ...paging, status: params.status || undefined, search: params.search?.trim() || undefined, from: params.from || undefined, to: params.to || undefined }, signal, schema: GrnPageSchema });
};
export const getGrn = (id: string, signal?: AbortSignal) => request(pathOf(ENDPOINTS.purchase.receivingNote, byId(id)), { signal, schema: GrnSchema });

/**
 * GET /purchase/receiving/inspection-queue, one page: the notes waiting for inspection, oldest arrival first (the route's
 * default; createdAt is the one sort with `assignedTo`). `assignedTo` narrows to one person's (the godown's "yours"); a count
 * sends `page: 1, limit: 1` and reads the total.
 */
export const listInspectionQueuePage = (params: (CursorListQuery<'createdAt'> | { page: 1; limit: number }) & { assignedTo?: string }, signal?: AbortSignal) => {
  const paging = 'page' in params ? { page: params.page, limit: Math.min(params.limit, 100) } : cursorQuery(params);
  return request(ENDPOINTS.purchase.inspectionQueue, { query: { ...paging, assignedTo: params.assignedTo || undefined }, signal, schema: GrnPageSchema });
};

export const recordArrival = (body: ArrivalBody) => request(ENDPOINTS.purchase.arrival, { body, schema: ArrivalResultSchema });
export const inspectGrn = (id: string, body: InspectBody) => request(pathOf(ENDPOINTS.purchase.inspect, byId(id)), { body, schema: GrnSchema });
/** purchase:po_create (purchase asks; the godown cannot). Same person = nothing changes. */
export const reassignGrn = (id: string, assignedTo: string) => request(pathOf(ENDPOINTS.purchase.reassign, byId(id)), { body: { assignedTo }, schema: GrnSchema });

// ---------------------------------------------------------------- the sister company's invoices

export const INCOMING_STAGES = ['NEW', 'AWAITING_INSPECTION', 'TO_BILL', 'BILLED'] as const;
const IncomingLineSchema = z.object({
  lineId: z.string(),
  itemId: z.string(),
  sku: z.string(),
  name: z.string(),
  uom: z.string(),
  hsnCode: text,
  qty: z.number(),
  rate: cost,
  /** The invoice's own amount for the line; a service that leaves it out gives quantity and rate alone. */
  taxableAmount: cost,
  gstRate: z.number(),
  /** This book's item for the line, or null: the desk chooses it. */
  match: text,
});
export const IncomingSchema = z.object({
  id: z.string(),
  invoiceNo: z.string(),
  fromCompany: z.string(),
  toCompany: z.string(),
  sellerName: z.string(),
  invoiceDate: z.string(),
  isInterState: z.boolean(),
  irn: text,
  ewbNo: text,
  vehicleNo: text,
  subtotal: cost,
  cgstAmount: cost,
  sgstAmount: cost,
  igstAmount: cost,
  grandTotal: cost,
  stage: z.enum(INCOMING_STAGES),
  poId: text,
  poNo: text,
  grnId: text,
  grnNo: text,
  billId: text,
  billRef: text,
  lines: z.array(IncomingLineSchema),
});
export type ApiIncoming = z.infer<typeof IncomingSchema>;
const ReceivedIncomingSchema = z.object({ invoiceNo: z.string(), createdPoId: z.string(), poNo: z.string(), createdGrnId: text, grnNo: text, stage: z.string() });

/** POST /purchase/incoming/:id/receive: the whole invoice arrives (a SENT PO from the sister and a note to inspect). */
export interface ReceiveIncomingBody {
  godownId: string;
  assignedTo: string;
  items?: { lineId: string; itemId: string }[];
}

export const receiveIncoming = (id: string, body: ReceiveIncomingBody) => request(pathOf(ENDPOINTS.purchase.incomingReceive, byId(id)), { body, schema: ReceivedIncomingSchema });

// ---------------------------------------------------------------- supplier bills

/** S3 A6 (D-B1): how a supplier bill's rate applies to the lot its receipts went into (procurement CostRule). */
export const COST_RULES = ['AVERAGE', 'WHOLE_LOT', 'SEPARATE_LOT'] as const;
export type CostRule = (typeof COST_RULES)[number];

const BillFlagSchema = z.object({
  kind: z.enum(['QTY', 'RATE', 'TAX', 'TOTAL']),
  itemId: text,
  itemName: text,
  expected: z.number(),
  billed: z.number(),
  amount: z.number(),
});
export type ApiBillFlag = z.infer<typeof BillFlagSchema>;
const BillLineSchema = z.object({
  poLineId: z.string(),
  itemId: z.string(),
  itemName: z.string(),
  uom: text,
  uomPrecision: z.number().nullish(),
  qty: z.number(),
  rate: z.number(),
  gstRate: z.number(),
  taxableAmount: z.number(),
  cgstAmount: z.number(),
  sgstAmount: z.number(),
  igstAmount: z.number(),
  lineTotal: z.number(),
  expectedQty: z.number(),
  expectedRate: z.number(),
  expectedGstRate: z.number(),
  /**
   * S3 A6 (D-B1), the preview only: the cost-rule question is asked for this line (a lot of its receipts also holds other stock
   * at another cost), and the lots that ask it. Their cost and free quantity only for pricing:cost_view (cost-rule.ts).
   */
  needsCostRule: z.boolean().optional(),
  costRuleLots: z.array(z.object({ batchId: z.string(), batchNumber: z.string(), lot: z.number(), costRate: z.number().optional(), qtyFree: z.number().optional() })).optional(),
  /** A saved bill only: how the rate applied to the lots, and why when not the average (no cost in either). */
  costRule: z.enum(COST_RULES).nullish(),
  costRuleReason: text,
});
export type ApiBillLine = z.infer<typeof BillLineSchema>;

/**
 * A bill's line and difference as GET /payables/bills and /payables/bills/:id give them. The 19 Nov 2026 update lets a payer
 * (purchase:voucher_pay) without the rate permissions read bills: each line then comes without its rate and amounts, and
 * each difference keeps only its kind and item. The preview (BillCheckSchema) always carries them.
 */
const BillRowLineSchema = BillLineSchema.partial({ rate: true, taxableAmount: true, cgstAmount: true, sgstAmount: true, igstAmount: true, lineTotal: true, expectedRate: true }).extend({
  // A bill brought in from Tally (origin TALLY) has no order, so no PO line (M-10, 18 Dec 2026: one such bill made the whole list
  // fail); BillSchema allows the null only on such a bill
  poLineId: z.string().nullable(),
});
const BillRowFlagSchema = BillFlagSchema.partial({ expected: true, billed: true, amount: true });
export type ApiBillRowLine = z.infer<typeof BillRowLineSchema>;
export type ApiBillRowFlag = z.infer<typeof BillRowFlagSchema>;

export const BillSchema = z.object({
  id: z.string(),
  // Null while the number is pending from Tally (0.2.0 step 4-3); origin TALLY: brought in from Tally (D2-40)
  billRef: text,
  origin: text,
  supplierId: z.string(),
  supplier: z.object({ id: z.string(), code: z.string(), name: z.string(), gstin: text }),
  supplierBillNo: z.string(),
  billDate: z.string(),
  dueDate: z.string(),
  grnIds: z.array(z.string()),
  grns: z.array(z.object({ id: z.string(), grnNo: z.string(), poId: z.string(), poNo: z.string(), supplierDocNo: z.string() })),
  isInterState: z.boolean(),
  subtotal: z.number(),
  cgstAmount: z.number(),
  sgstAmount: z.number(),
  igstAmount: z.number(),
  roundOff: z.number(),
  total: z.number(),
  supplierTotal: z.number().nullable(),
  pending: z.number(),
  status: BillStatusSchema,
  flags: z.array(BillRowFlagSchema),
  flagTexts: z.array(z.string()),
  differenceNote: text,
  acceptedBy: text,
  acceptedByUser: userRef,
  acceptedAt: text,
  acceptedNote: text,
  cancelledBy: text,
  cancelledAt: text,
  cancelledNote: text,
  payable: z.boolean(),
  lines: z.array(BillRowLineSchema),
  createdBy: z.string(),
  createdByUser: userRef,
  createdAt: z.string(),
  /** Only on one bill (GET /:id and the writes): what each payment put against this bill. */
  payments: z.array(z.object({ id: z.string(), voucherNo: text, amount: z.number(), createdAt: z.string(), status: text })).optional(),
  // 0.2.0 piece 13a: a cancel waiting for Tally, who asked (by name), and the last refusal
  ...TallyRequestShape,
  tallyRequestedByUser: userRef,
}).superRefine((b, ctx) => {
  // Only a bill brought in from Tally may have a line without a PO line: an app bill is always made against its order
  if (b.origin === 'TALLY') return;
  b.lines.forEach((l, i) => {
    if (l.poLineId === null) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['lines', i, 'poLineId'], message: 'Only a bill brought in from Tally has a line without a PO line' });
  });
});
export type ApiBill = z.infer<typeof BillSchema>;
const BillPageSchema = cursorPageSchema(BillSchema);
/** The supplier bills' sorts (the DTO's allow-list); bill or due dates narrow to their own column (bills.service.ts sortOf: billSortsServed). */
export type BillSort = 'createdAt' | 'billDate' | 'dueDate';
export const BILL_SORTS = ['createdAt', 'billDate', 'dueDate'] as const satisfies readonly BillSort[];
/** The sorts GET /payables/bills serves under these dates (the first is the default): bill dates, due dates, both, or neither. */
export function billSortsServed(f: { billed: boolean; due: boolean }): readonly BillSort[] {
  if (f.billed || f.due) return [...(f.billed ? (['billDate'] as const) : []), ...(f.due ? (['dueDate'] as const) : [])];
  return BILL_SORTS;
}

const ExpectedLineSchema = z.object({ poLineId: z.string(), poNo: z.string(), itemId: z.string(), itemName: z.string(), expectedQty: z.number(), expectedRate: z.number(), expectedGstRate: z.number() });
export type ApiExpectedLine = z.infer<typeof ExpectedLineSchema>;

const BillCheckSchema = z.object({
  isInterState: z.boolean(),
  subtotal: z.number(),
  cgstAmount: z.number(),
  sgstAmount: z.number(),
  igstAmount: z.number(),
  roundOff: z.number(),
  total: z.number(),
  expectedTotal: z.number(),
  flags: z.array(BillFlagSchema),
  flagTexts: z.array(z.string()),
  lines: z.array(BillLineSchema),
});
export type ApiBillCheck = z.infer<typeof BillCheckSchema>;

/** POST /payables/bills and /payables/bills/preview: lines by PO line; a line left out is billed as 0 (a quantity flag). */
export interface BillBody {
  supplierId: string;
  supplierBillNo: string;
  billDate: string;
  grnIds: string[];
  /**
   * S3 A6: `costRule` only on a line the preview marks needsCostRule (AVERAGE pre-selected); `costRuleReason` (at least 3
   * characters) with any rule but AVERAGE. A line that needs no question sends neither (the service stores AVERAGE).
   */
  lines: { poLineId: string; qty: number; rate: number; gstRate: number; costRule?: CostRule; costRuleReason?: string }[];
  /** The total printed on the paper bill; when sent it becomes the bill's total. */
  supplierTotal?: number;
  /** Explains the differences: the bill is NOTED (payable) instead of waiting for the supervisor. */
  note?: string;
}

/** GET /payables/bills, one page: `status` CSV (OPENING is always left out by the service); a queue by cursor, a count with `page: 1, limit: 1`. */
export const listBillPage = (params: (CursorListQuery<BillSort> | { page: 1; limit: number }) & { status?: string }, signal?: AbortSignal) => {
  const paging = 'page' in params ? { page: params.page, limit: Math.min(params.limit, 100) } : cursorQuery(params);
  return request(ENDPOINTS.payables.bills, { query: { ...paging, status: params.status || undefined }, signal, schema: BillPageSchema });
};

export const getBill = (id: string, signal?: AbortSignal) => request(pathOf(ENDPOINTS.payables.bill, byId(id)), { signal, schema: BillSchema });
export const getExpectedLines = (supplierId: string, grnIds: string[], signal?: AbortSignal) =>
  request(ENDPOINTS.payables.expectedLines, { body: { supplierId, grnIds }, signal, schema: z.array(ExpectedLineSchema) });
/** Nothing is saved; the duplicate bill number, future date and empty bill checks run only on the real save. */
export const previewBill = (body: BillBody, signal?: AbortSignal) => request(ENDPOINTS.payables.preview, { body, signal, schema: BillCheckSchema });
export const createBill = (body: BillBody) => request(ENDPOINTS.payables.bills, { body, schema: BillSchema });
/** purchase:bill_accept_difference (the supervisor). AWAITING_ACCEPTANCE or NOTED → ACCEPTED. */
export const acceptBillDifference = (id: string, note: string) => request(pathOf(ENDPOINTS.payables.billAcceptDifference, byId(id)), { body: { note: note.trim() }, schema: BillSchema });
/** Only an unpaid bill; its notes can be billed again. */
export const cancelBill = (id: string, note: string) => request(pathOf(ENDPOINTS.payables.billCancel, byId(id)), { body: { note: note.trim() }, schema: BillSchema });
/** POST /purchase/incoming/:id/bill: the sister's invoice as the supplier bill, once the godown has inspected it. */
export const billIncoming = (id: string, note?: string) => request(pathOf(ENDPOINTS.purchase.incomingBill, byId(id)), { body: note?.trim() ? { note: note.trim() } : {}, schema: BillSchema });

// ---------------------------------------------------------------- supplier payments

export const PaymentSchema = z.object({
  id: z.string(),
  company: DocCompanySchema.nullish(),
  // Null while the number is pending from Tally (0.2.0 step 4-3); origin TALLY: brought in from Tally (D2-40)
  voucherNo: text,
  origin: text,
  supplierId: z.string(),
  supplier: z.object({ id: z.string(), code: z.string(), name: z.string() }),
  amount: z.number(),
  mode: z.enum(['CASH', 'BANK', 'CHEQUE']),
  reference: text,
  bankName: text,
  chequeDate: text,
  fromCounter: z.boolean(),
  allocations: z.array(z.object({ ref: text, amount: z.number(), billId: z.string(), supplierBillNo: z.string(), billDate: text })),
  note: text,
  paidBy: z.string(),
  paidById: z.string(),
  createdAt: z.string(),
  // 0.2.0 piece 13a: the undo (ACTIVE or REVERSED, who by name, when, why; the number kept) and its request waiting for Tally
  status: text,
  reversedAt: text,
  reversedByName: text,
  reverseReason: text,
  ...TallyRequestShape,
});
export type ApiPayment = z.infer<typeof PaymentSchema>;
const PaymentPageSchema = cursorPageSchema(PaymentSchema);
export type ApiPaymentPage = z.infer<typeof PaymentPageSchema>;
/** The supplier payments' sorts (the DTO's allow-list); paid dates narrow to createdAt (payments.service.ts list). */
export type PaymentSort = 'createdAt' | 'amount' | 'voucherNo';
export const PAYMENT_SORTS = ['createdAt', 'amount', 'voucherNo'] as const satisfies readonly PaymentSort[];

/** POST /payables/payments: no per-bill amounts (the amount fills bills in date order); CASH comes out of the counter drawer. */
export interface PaymentBody {
  supplierId: string;
  mode: 'CASH' | 'BANK' | 'CHEQUE';
  amount: number;
  /** BANK: the UTR (required). CHEQUE: the 6-digit cheque number. CASH: not sent. */
  reference?: string;
  bankName?: string;
  chequeDate?: string;
  allocation: 'OLDEST_FIRST' | 'SELECTED';
  billIds?: string[];
  note?: string;
}

/** GET /payables/payments, one page by cursor: `search` on voucher, reference and supplier. */
// `from`, `to`: business days the voucher was made (createdAt, the one sort with dates)
export const listPaymentPage = (params: CursorListQuery<PaymentSort> & { search?: string; tally?: string; from?: string; to?: string }, signal?: AbortSignal) =>
  request(ENDPOINTS.payables.payments, { query: { ...cursorQuery(params), search: params.search?.trim() || undefined, tally: params.tally || undefined, from: params.from || undefined, to: params.to || undefined }, signal, schema: PaymentPageSchema });
// sourceRequestId (0.2.0 F7): the form's own key, so a repeat after a lost reply answers the payment already made
export const recordPayment = (body: PaymentBody, sourceRequestId: string) => request(ENDPOINTS.payables.payments, { body: { ...body, sourceRequestId }, schema: PaymentSchema });

/** GET /payables/payments/:id (purchase:voucher_pay or reports:purchase_view, the 19 Nov 2026 update): one payment, the list's row. 404 PAYMENT_NOT_FOUND. */
export const getPayment = (id: string, signal?: AbortSignal) => request(pathOf(ENDPOINTS.payables.payment, byId(id)), { signal, schema: PaymentSchema });

/** One payment for a `?pay=` link, read by id; null when this book has no such payment (404 PAYMENT_NOT_FOUND). */
export async function findPayment(id: string, signal?: AbortSignal): Promise<ApiPayment | null> {
  try {
    return await getPayment(id, signal);
  } catch (e) {
    if (isApiError(e) && e.status === 404 && e.code === 'PAYMENT_NOT_FOUND') return null;
    throw e;
  }
}

// ---------------------------------------------------------------- one page at a time (review 19 Nov 2026: U5, U7, U10)
// The registers and pickers read one page from the server with its filters, never every page into the browser.

/** A search sent as the service takes it: trimmed, at most 100 characters, left out when empty. */
const searchText = (s: string | undefined) => s?.trim().slice(0, 100) || undefined;
const pageLimit = (n: number) => Math.min(Math.max(1, n), 100);

/** GET /purchase/suppliers, one page: `search` on name and code (contains) and GSTIN (exact); by code unless `sortBy`. */
export const listSupplierPage = (
  params: { page: number; limit: number; search?: string; sortBy?: 'code' | 'name' | 'createdAt'; sortOrder?: 'asc' | 'desc'; hasPayables?: boolean; overdue?: boolean; interState?: boolean; includeInactive?: boolean },
  signal?: AbortSignal,
) => request(ENDPOINTS.purchase.suppliers, { query: { ...params, limit: pageLimit(params.limit), search: searchText(params.search) }, signal, schema: SupplierPageSchema });

/** The suppliers screen's payables filters: a bill past due, something outstanding, an inter-state (IGST) supplier. */
export type SupplierFilter = 'OVERDUE' | 'PAYABLE' | 'IGST';

/** What each payables filter sends (the 19 Nov 2026 update: `overdue`, `hasPayables`, `interState` on GET /purchase/suppliers). */
export function supplierFilterQuery(filter: SupplierFilter | null): { hasPayables?: boolean; overdue?: boolean; interState?: boolean } {
  if (filter === 'OVERDUE') return { overdue: true };
  if (filter === 'PAYABLE') return { hasPayables: true };
  if (filter === 'IGST') return { interState: true };
  return {};
}

/**
 * One page of suppliers by code with a payables filter, or `unsupported` when the service is from before 19 Nov 2026 and refuses
 * the filter (400): the screen then says the filter comes with the update instead of showing an empty list.
 */
export async function listSupplierPageFor(
  q: { page: number; limit: number; search?: string; filter: SupplierFilter | null; includeInactive?: boolean },
  signal?: AbortSignal,
): Promise<{ items: ApiSupplier[]; total: number; capped?: boolean; unsupported: boolean }> {
  try {
    const r = await listSupplierPage({ page: q.page, limit: q.limit, search: q.search, includeInactive: q.includeInactive || undefined, ...supplierFilterQuery(q.filter) }, signal);
    return { items: r.items, ...totalOf(r.pagination), unsupported: false };
  } catch (e) {
    if (q.filter && refusesParam(e, 'hasPayables', 'overdue', 'interState')) return { items: [], total: 0, unsupported: true };
    throw e;
  }
}

/** How many matches a supplier picker shows for a term. */
export const SUPPLIER_PICKER_PAGE = 50;

/**
 * A supplier picker's term: the first SUPPLIER_PICKER_PAGE suppliers by name, and how many match in all. Deactivated ones too
 * where history, bills or payments are chosen (`includeInactive`), never for a new purchase order.
 */
export async function searchSuppliers(query: string, signal?: AbortSignal, includeInactive?: boolean): Promise<{ rows: ApiSupplier[]; total: number; capped?: boolean }> {
  const res = await listSupplierPage({ page: 1, limit: SUPPLIER_PICKER_PAGE, search: query, sortBy: 'name', sortOrder: 'asc', includeInactive: includeInactive || undefined }, signal);
  return { rows: res.items, ...totalOf(res.pagination) };
}

export type ApiSupplierLedgerPage = z.infer<typeof LedgerPageSchema>;

/**
 * GET /purchase/suppliers/:id/ledger, one page by cursor (the DTO has no sortBy: the entry date, `sortOrder` desc reads the
 * newest first); each entry keeps the running balance worked out over the whole ledger. The open bills (the oldest 100) and the
 * ageing come on the first page only (null on a cursor page). The supplier alone is GET /purchase/suppliers/:id (api/suppliers.ts).
 */
// `from`, `to`: the entries' business days, both included
export const getSupplierLedgerPage = (id: string, params: Omit<CursorListQuery, 'sortBy'> & { from?: string; to?: string }, signal?: AbortSignal) =>
  request(pathOf(ENDPOINTS.purchase.supplierLedger, byId(id)), {
    query: { cursor: params.cursor || undefined, limit: pageLimit(params.limit), sortOrder: params.sortOrder, from: params.from || undefined, to: params.to || undefined },
    signal,
    schema: LedgerPageSchema,
  });

/**
 * GET /payables/bills, one page with the service's filters: `search` (bill ref, supplier bill no., supplier), `status` CSV,
 * and `toPay` (a voucher can pay it now: accepted with something pending) and `dueBefore` (due strictly
 * before that day; today gives the overdue ones).
 */
export const findBills = (params: (CursorListQuery<BillSort> | { page: 1; limit: number }) & { status?: string; search?: string; toPay?: boolean; dueBefore?: string } & BillDates, signal?: AbortSignal) => {
  const { status, search, toPay, dueBefore, tally, from, to, dueFrom, dueTo } = params;
  const paging = 'page' in params ? { page: params.page, limit: pageLimit(params.limit) } : cursorQuery(params);
  return request(ENDPOINTS.payables.bills, {
    query: { ...paging, status: status || undefined, search: searchText(search), tally: tally || undefined, toPay, dueBefore: dueBefore || undefined, from: from || undefined, to: to || undefined, dueFrom: dueFrom || undefined, dueTo: dueTo || undefined },
    signal,
    schema: BillPageSchema,
  });
};
export type ApiBillPage = Awaited<ReturnType<typeof findBills>>;

/** The supplier bills screen's filters. */
export type BillFilter = 'TO_PAY' | 'OVERDUE' | 'AWAITING_SUPERVISOR' | 'ALL';

/** What each bills filter sends: To pay and Overdue are the service's own `toPay` and `dueBefore`. */
/** Bill date (`from`, `to`) and due date (`dueFrom`, `dueTo`) ranges, business days or empty. */
export interface BillDates {
  /** Where its voucher is in Tally now (?tally=), counted in every chip as the dates are. */
  tally?: string;
  from?: string;
  to?: string;
  dueFrom?: string;
  dueTo?: string;
}

export function billFilterQuery(filter: BillFilter, today: string): { status?: string; toPay?: boolean; dueBefore?: string } {
  if (filter === 'TO_PAY') return { toPay: true };
  if (filter === 'OVERDUE') return { toPay: true, dueBefore: today };
  if (filter === 'AWAITING_SUPERVISOR') return { status: 'AWAITING_ACCEPTANCE' };
  return {};
}

/**
 * One page of bills for a filter, or `unsupported` when the service is from before 19 Nov 2026 and refuses `toPay` /
 * `dueBefore` (400): the screen then says the filter comes with the update instead of showing an empty list.
 */
export async function findBillsFor(
  q: (CursorListQuery<BillSort> | { page: 1; limit: number }) & { filter: BillFilter; today: string; search?: string } & BillDates,
  signal?: AbortSignal,
): Promise<ApiBillPage & { unsupported: boolean }> {
  const { filter, today, ...rest } = q;
  try {
    // The register sends the sort it shows (billSortsServed: dates choose their own column); a count sends none
    const r = await findBills({ ...rest, ...billFilterQuery(filter, today) }, signal);
    return { ...r, unsupported: false };
  } catch (e) {
    if (refusesParam(e, 'toPay', 'dueBefore')) return { items: [], pagination: { limit: q.limit, totalItems: null }, nextCursor: null, unsupported: true };
    throw e;
  }
}

export type IncomingStageFilter = (typeof INCOMING_STAGES)[number] | 'ALL';
const IncomingOnePageSchema = cursorPageSchema(IncomingSchema);
export type ApiIncomingPage = z.infer<typeof IncomingOnePageSchema>;

/** GET /purchase/incoming, one page of one stage (ALL: every invoice with where it stands), newest invoice first. */
// `from`, `to`: the invoice date (business days, both included)
// The one sort is the invoice date (the DTO's allow-list); a register page by cursor, a count with `page: 1, limit: 1`
export const listIncomingPage = (params: (CursorListQuery<'invoiceDate'> | { page: 1; limit: number }) & { stage?: IncomingStageFilter; search?: string; from?: string; to?: string }, signal?: AbortSignal) => {
  const paging = 'page' in params ? { page: params.page, limit: pageLimit(params.limit) } : cursorQuery(params);
  return request(ENDPOINTS.purchase.incoming, { query: { ...paging, stage: params.stage, search: searchText(params.search), from: params.from || undefined, to: params.to || undefined }, signal, schema: IncomingOnePageSchema });
};

/** GET /inventory/reorder-list: up to 5 pages of 100, and how many items are at or below their reorder level in all. */
export async function getReorderListCounted(signal?: AbortSignal): Promise<{ items: ApiReorderRow[]; total: number; capped?: boolean }> {
  const first = await request(ENDPOINTS.reorder.list, { query: { page: 1, limit: 100 }, signal, schema: ReorderPageSchema });
  const items = [...first.items];
  for (let page = 2, more = first.pagination.hasNextPage; more && page <= 5; page++) {
    const res = await request(ENDPOINTS.reorder.list, { query: { page, limit: 100 }, signal, schema: ReorderPageSchema });
    items.push(...res.items);
    more = res.pagination.hasNextPage;
  }
  return { items, ...totalOf(first.pagination) };
}

/** The reference a supplier payment needs, by the service's rule (payments.service.ts): null when it is fine. */
export function paymentReferenceProblem(mode: PaymentBody['mode'], reference: string | null | undefined): string | null {
  const ref = reference?.trim() ?? '';
  if (mode === 'CHEQUE' && !/^\d{6}$/.test(ref)) return 'Enter the 6-digit cheque number';
  if (mode === 'BANK' && !ref) return 'Enter the bank transfer reference (UTR)';
  return null;
}
