// Request-body schemas for the API contracts in api-specification.md. These are the Zod
// schemas the Express controllers will import once the backend exists.
import { z } from 'zod';
import { badRequest } from './errors';

const qty = z.number().finite().positive('Quantity must be greater than zero');

export const priceLevelSchema = z.enum(['INSTITUTIONAL', 'Cash & Carry', 'Retail', 'Lulu', 'MRP']);
/** A3: preset reasons for a rate other than the price that applies, and for an invoice discount. */
export const rateReasonSchema = z.enum(['CUSTOMER_AGREED', 'COMPETITOR', 'BULK', 'CLEARANCE', 'DAMAGED_PACK', 'LIST_OUTDATED', 'SCHEME', 'NO_LIST_PRICE', 'OTHER']);
export const discountReasonSchema = z.enum(['PROMPT_PAYMENT', 'CUSTOMER_AGREED', 'SHORT_OR_DAMAGED', 'ROUNDING', 'SCHEME', 'OTHER']);
/** Terms chosen when the order is raised; counter sales settle through `counterPaymentSchema`. */
export const paymentModeSchema = z.enum(['CASH', 'UPI', 'CREDIT']);
export const tenderModeSchema = z.enum(['CASH', 'UPI', 'CARD', 'BANK', 'CHEQUE']);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a YYYY-MM-DD date');

export const orderLineInput = z.object({
  /** Existing order line this row edits (C1 edits keep untouched lines' pick and load checks). */
  lineId: z.string().optional(),
  itemId: z.string().min(1),
  godownId: z.string().min(1),
  quantity: qty,
  unitPrice: z.number().finite().nonnegative(),
  /** A3: billing's reason for a rate other than the price that applies (required at submit), with a note. */
  rateReason: rateReasonSchema.nullable().optional(),
  rateNote: z.string().nullable().optional(),
});

/** A3: the invoice discount after tax, with billing's reason (absent = none). */
const discountFields = {
  discountAmount: z.number().finite().nonnegative('The discount cannot be negative').optional(),
  discountReason: discountReasonSchema.nullable().optional(),
  discountNote: z.string().optional(),
};

export const createOrderSchema = z.object({
  orderId: z.string().optional(), // re-saving an existing DRAFT
  customerId: z.string().min(1, 'Select a customer'),
  priceLevel: priceLevelSchema,
  deliveryRequired: z.boolean(),
  paymentMode: paymentModeSchema,
  priority: z.enum(['URGENT', 'STANDARD']).default('STANDARD'),
  wantedBy: isoDate.optional(),
  /** Billing's reason, shown to the supervisor if the order lands on credit hold. */
  creditRequestNote: z.string().optional(),
  /** A2: the order's channel (picks the invoice series); a channel other than the customer's needs `channelReason`. */
  channel: z.enum(['INSTITUTIONAL', 'RETAIL', 'LULU']).optional(),
  channelReason: z.string().optional(),
  ...discountFields,
  submitToInventory: z.boolean(),
  items: z.array(orderLineInput).min(1, 'Add at least one line item'),
});
export type CreateOrderInput = z.infer<typeof createOrderSchema>;

/**
 * PUT /api/orders/:id/adjust — discrepancy resolution and (C1) any edit before release. For a draft,
 * `resubmitToInventory` decides whether it is submitted; a submitted order is always re-routed: changed
 * lines back to the godown, credit re-checked when the total rises.
 */
export const adjustOrderSchema = z.object({
  adjustedItems: z.array(orderLineInput).min(1, 'An order needs at least one line'),
  resubmitToInventory: z.boolean(),
  priceLevel: priceLevelSchema.optional(),
  /** Billing's reason for the supervisor, should a raised total land the order on credit hold. */
  creditRequestNote: z.string().optional(),
  ...discountFields,
});
export type AdjustOrderInput = z.infer<typeof adjustOrderSchema>;

const tenderComponent = z.object({
  mode: tenderModeSchema,
  amount: z.number().finite().positive('Each payment line needs an amount'),
  reference: z.string().optional(),
});

/** Split payment (blueprint Module D): Invoice Total = Cash + UPI + Card + Bank + Credit. */
export const counterPaymentSchema = z.object({
  components: z.array(tenderComponent),
  creditAmount: z.number().finite().nonnegative().default(0),
  /** Notes handed over by the customer; anything above the cash component is change. */
  cashTendered: z.number().finite().nonnegative().optional(),
});
export type CounterPaymentInput = z.input<typeof counterPaymentSchema>;

export const verifySchema = z.object({
  verificationResults: z
    .array(
      z.object({
        orderItemId: z.string(),
        verifiedQty: z.number().finite().nonnegative(),
        isDiscrepancy: z.boolean(),
        reason: z.enum(['DAMAGED', 'SHORTAGE', 'WRONG_BRAND_BATCH', 'EXPIRED']).optional(),
        notes: z.string().optional(),
      }),
    )
    .min(1),
});
export type VerifyInput = z.infer<typeof verifySchema>;

export const damageLogSchema = z.object({
  godownId: z.string().min(1, 'Select a godown'),
  batchId: z.string().min(1, 'Select a batch'),
  quantity: qty,
  category: z.enum(['PEST_DAMAGE', 'CARTON_CRUSHED', 'LEAKING', 'SEAL_BROKEN', 'EXPIRED']),
  remarks: z.string().optional(),
});
export type DamageLogInput = z.infer<typeof damageLogSchema>;

export const manifestSchema = z.object({
  vehicleId: z.string().min(1, 'Select a vehicle'),
  driverId: z.string().min(1, 'Select a driver'),
  routeName: z.string().trim().min(1, 'Enter a route name'),
  /** C2: who receives the driver's cash at trip close; omitted or null = the billing counter. */
  collectorId: z.string().nullable().optional(),
  stops: z
    .array(z.object({ orderId: z.string(), priority: z.number().int().positive(), extraCharges: z.number().nonnegative().optional() }))
    .min(1, 'Select at least one order'),
});
export type ManifestInput = z.infer<typeof manifestSchema>;

/** C1 recheck: back to the godown to re-verify (godown, billing or security). */
export const recheckSchema = z.object({ reason: z.string().trim().min(1, 'Say why the order needs a recheck') });

/** C1 security load check: tick lines as loaded (or untick them). */
export const markLoadedSchema = z.object({ lineIds: z.array(z.string()).min(1, 'Choose a line'), loaded: z.boolean() });

/** C1 security flag on one line: short (with the count on the truck) or missing. Sends the order to recheck. */
export const loadFlagSchema = z
  .object({
    lineId: z.string().min(1),
    issue: z.enum(['SHORT', 'MISSING']),
    foundQty: z.number().finite().nonnegative().optional(),
    reason: z.string().trim().min(1, 'Enter a reason for the godown'),
  })
  .refine((f) => f.issue === 'MISSING' || f.foundQty != null, { message: 'Enter how many are on the truck' });

/** C1 revoke from truck before release. */
export const revokeSchema = z.object({ reason: z.string().optional() });

/** D: the driver picks the yard the vehicle is taken from at the start, and where it is parked at the close. */
const yardId = (what: string) => z.string({ required_error: `Choose the yard the vehicle is ${what}` }).min(1, `Choose the yard the vehicle is ${what}`);
export const startTripSchema = z.object({ startOdometer: z.number().finite().nonnegative(), takenFromYardId: yardId('taken from') });
export const completeTripSchema = z.object({ endOdometer: z.number().finite().nonnegative(), parkedAtYardId: yardId('parked at') });

/** D: a supervisor override on a trip on the road always carries a reason. */
const overrideReason = z.string({ required_error: 'Give a reason for the override' }).trim().min(1, 'Give a reason for the override');
export const addStopSchema = z.object({ orderId: z.string().min(1, 'Choose an order'), reason: overrideReason, extraCharges: z.number().nonnegative().optional() });
export const removeStopSchema = z.object({ reason: overrideReason });
export const moveStopSchema = z.object({ toTripId: z.string().min(1, 'Choose the trip to move it to'), reason: overrideReason });

/** D: the yard master and the supervisor's correction of a vehicle's yard. */
export const yardNameSchema = z.object({ name: z.string().trim().min(1, 'Enter a yard name').max(40, 'Keep the yard name under 40 characters') });
export const vehicleYardSchema = z.object({ yardId: z.string().min(1, 'Choose a yard'), reason: z.string().trim().min(1, 'Say why the yard is being corrected') });

const imageUrl = (s: string) => s.startsWith('data:image/') || /^https?:\/\//.test(s);

/** Driver collection (C1 adds cheques): a cheque needs its number, bank, date and a photo of it. */
const deliveryTender = tenderComponent
  .extend({
    mode: z.enum(['CASH', 'UPI', 'CHEQUE']),
    bankName: z.string().optional(),
    chequeDate: isoDate.optional(),
    photoUrl: z.string().optional(),
  })
  .superRefine((c, ctx) => {
    if (c.mode !== 'CHEQUE') return;
    const issue = (message: string) => ctx.addIssue({ code: z.ZodIssueCode.custom, message });
    if (!/^\d{6}$/.test(c.reference?.trim() ?? '')) issue('Enter the 6-digit cheque number');
    else if (!c.bankName?.trim()) issue('Enter the bank the cheque is drawn on');
    else if (!c.chequeDate) issue('Enter the date on the cheque');
    else if (!c.photoUrl || !imageUrl(c.photoUrl)) issue('A photo of the cheque is mandatory');
  });

export const deliverSchema = z.object({
  podPhotoUrl: z
    .string()
    .min(1, 'Photo proof of delivery is mandatory')
    .refine(imageUrl, 'POD must be an image'),
  receiverName: z.string().trim().min(1, 'Enter who received the goods'),
  notes: z.string().optional(),
  geo: z.string().optional(),
  /** Cash, UPI or cheque collected on delivery; must add up to the amount due. */
  collection: z.array(deliveryTender).default([]),
});
export type DeliverInput = z.input<typeof deliverSchema>;

export const settingsSchema = z.object({
  creditWarnPct: z.number().min(1).max(100),
  overdueGraceDays: z.number().int().min(0).max(365),
  ewayThreshold: z.number().min(0),
  nearExpiryDays: z.number().int().min(1).max(365),
  /** C2: the counter's change float, kept out of the books. Optional so older callers keep working. */
  changeFloat: z.number().int('The float is a whole number of rupees').min(0).max(100000).optional(),
  /** E: POs above this total need supervisor approval before they are sent. Optional for older callers. */
  poApprovalLimit: z.number().min(0).max(100000000).optional(),
  /** A4: billing's limits on credit notes and petty cash, and the ledgers cash vouchers post to. Optional for older callers. */
  creditNoteLimit: z.number().min(0).max(100000000).optional(),
  pettyCashLimit: z.number().min(0).max(100000000).optional(),
  officeCashLedger: z.string().trim().min(1, 'Enter the ledger name').optional(),
  mdCashLedger: z.string().trim().min(1, 'Enter the ledger name').optional(),
  /** A3: price guards and the ledgers the discount and freight lines post to. Optional for older callers. */
  rateCutHoldPct: z.number().min(0, 'Use 0–100%').max(100, 'Use 0–100%').optional(),
  minMarginPct: z.number().min(0, 'Use 0–100%').max(100, 'Use 0–100%').optional(),
  discountLimitAmount: z.number().min(0).max(10000000).optional(),
  discountLimitPct: z.number().min(0, 'Use 0–100%').max(100, 'Use 0–100%').optional(),
  discountLedger: z.string().trim().min(2, 'Name the Tally ledger').max(60).optional(),
  freightLedger: z.string().trim().min(2, 'Name the Tally ledger').max(60).optional(),
});

/** Payment against bill-wise outstanding (blueprint Module H collections). Amount = Σ components. */
export const collectionSchema = z.object({
  customerId: z.string().min(1, 'Select a customer'),
  /** OLDEST_FIRST spreads the amount over the oldest open bills; SELECTED settles only the chosen bills, oldest first. */
  allocation: z.enum(['OLDEST_FIRST', 'SELECTED']),
  billIds: z.array(z.string()).default([]),
  components: z.array(tenderComponent).min(1, 'Add at least one payment line'),
  cashTendered: z.number().finite().nonnegative().optional(),
});
export type CollectionInput = z.input<typeof collectionSchema>;

/** Driver cash handed over at the counter after a trip closes. */
export const handoverSchema = z.object({
  tripId: z.string().min(1),
  amount: z.number().finite().nonnegative(),
  note: z.string().optional(),
});
export type HandoverInput = z.input<typeof handoverSchema>;

const denominationCounts = z.record(z.string(), z.number().int('Counts are whole notes / coins').nonnegative());

/** C2: the change float counted at opening; it must total settings.changeFloat. */
export const counterOpeningSchema = z.object({
  date: isoDate.optional(),
  denominations: denominationCounts,
});

/**
 * Daily counter closing (C2): the float set aside by denomination (must total the day's float), the
 * rest counted as collected cash. Counted = Σ(count × denomination); Variance = Counted − Expected.
 * Everything counted goes to the MD.
 */
export const counterClosingSchema = z.object({
  date: isoDate.optional(),
  floatDenominations: denominationCounts,
  denominations: denominationCounts,
  notes: z.string().optional(),
});
export type CounterClosingInput = z.input<typeof counterClosingSchema>;

export const creditDecisionSchema = z.object({ note: z.string().trim().min(1, 'An override reason is required') });

/** C2: Staff & roles — the roles one person holds (at least one). */
export const userRolesSchema = z.object({
  roles: z.array(z.enum(['BILLING', 'INVENTORY', 'DRIVER', 'ADMIN', 'MANAGEMENT', 'SECURITY', 'PURCHASE'])).min(1, 'Give every person at least one role'),
});

/** C2: a responsibility handover request to a named colleague. */
export const handoverRequestSchema = z
  .object({
    kind: z.enum(['ORDER_BILLING', 'PICK', 'LOAD_CHECK', 'TRIP']),
    orderId: z.string().optional(),
    tripId: z.string().optional(),
    toUserId: z.string().min(1, 'Choose who takes over'),
    reason: z.string().trim().min(1, 'Say why you are handing over'),
  })
  .refine((b) => ((b.kind === 'ORDER_BILLING' || b.kind === 'PICK') ? !!b.orderId : !!b.tripId), { message: 'Choose the order or trip to hand over' });
export type HandoverRequestInput = z.input<typeof handoverRequestSchema>;

/** C2: the receiver declines (optional reason) or the supervisor forces (optional note). */
export const handoverDecisionSchema = z.object({ note: z.string().optional() });

/** C2: 3-letter product shorthand, A–Z only (typed in any case, stored uppercase); null clears it. */
export const shortCodeSchema = z.object({
  shortCode: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/, 'A shorthand is exactly 3 letters A–Z')
    .nullable(),
});

/** Business-day range shared by the reports and the activity log (both ends inclusive). */
const dayRange = { from: isoDate.optional(), to: isoDate.optional() };
const fromBeforeTo = (r: { from?: string; to?: string }) => !r.from || !r.to || r.from <= r.to;

/** GET /api/reports/:id?from=&to= (blueprint Module K). Snapshot reports ignore the range. */
export const reportQuerySchema = z
  .object({
    report: z.enum(['SALES', 'HSN', 'COLLECTIONS', 'AGEING', 'STOCK', 'DAMAGE', 'PO_LEDGER', 'PURCHASES', 'PAYABLES', 'SUPPLIER_PAYMENTS', 'STOCK_VARIANCE', 'MARGIN', 'CREDIT_NOTES', 'OFFICE_CASH', 'PETTY_CASH', 'STOCK_DOCS']),
    from: isoDate,
    to: isoDate,
    /** A2: collections register and receivables ageing — one collection owner's customers (an owner id or UNASSIGNED). */
    owner: z.string().optional(),
    /** A3: the margin report's grouping, and who asks (cost is for the supervisor, the MD and purchase only). */
    marginBy: z.enum(['ITEM', 'BRAND', 'CUSTOMER']).optional(),
    actorId: z.string().optional(),
  })
  .refine(fromBeforeTo, { message: 'The start date must be on or before the end date' });
export type ReportQuery = z.input<typeof reportQuerySchema>;

/** GET /api/activity — read-only audit trail filters (blueprint Module L). */
export const activityQuerySchema = z
  .object({
    ...dayRange,
    userId: z.string().optional(),
    area: z.string().optional(),
    action: z.string().optional(),
    orderId: z.string().optional(),
    /** Free text: order / invoice / receipt / trip / batch number, customer, or detail. */
    q: z.string().optional(),
  })
  .refine(fromBeforeTo, { message: 'The start date must be on or before the end date' });
export type ActivityQuery = z.input<typeof activityQuerySchema>;

/** Parses or throws a 400 ApiError carrying the first Zod message. */
export function parse<S extends z.ZodTypeAny>(schema: S, body: unknown): z.infer<S> {
  const r = schema.safeParse(body);
  if (!r.success) throw badRequest('VALIDATION', r.error.issues[0]?.message ?? 'Invalid request');
  return r.data;
}

/** Godown-to-godown stock transfer under a delivery challan. */
export const transferSchema = z.object({
  fromGodownId: z.string().min(1, 'Select the sending godown'),
  toGodownId: z.string().min(1, 'Select the receiving godown'),
  vehicleId: z.string().min(1, 'Select a vehicle'),
  distanceKm: z.number().finite().positive('Enter the road distance').max(4000),
  notes: z.string().optional(),
  lines: z.array(z.object({ batchId: z.string().min(1), qty })).min(1, 'Add at least one batch'),
  /** D: the yard the dispatching godown person took the vehicle from. */
  takenFromYardId: yardId('taken from'),
});
export type TransferInput = z.input<typeof transferSchema>;
/** D: the receiving godown says where the vehicle is parked. */
export const receiveTransferSchema = z.object({ parkedAtYardId: yardId('parked at') });

// ---------------------------------------------------------------------------
// Company master and document numbering (Rules & settings)
// ---------------------------------------------------------------------------

const GST_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/**
 * GSTIN check digit (15th character), base 36: each of the first 14 characters' value is
 * multiplied by 1 (even index) or 2 (odd index); the quotient and remainder of each product
 * divided by 36 are summed; check = (36 − sum mod 36) mod 36.
 */
export function gstCheckDigit(first14: string): string | null {
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const v = GST_CHARS.indexOf(first14[i] ?? '');
    if (v < 0) return null;
    const p = v * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(p / 36) + (p % 36);
  }
  return GST_CHARS[(36 - (sum % 36)) % 36];
}

export const isValidGstin = (gstin: string) => /^[0-9A-Z]{15}$/.test(gstin) && gstCheckDigit(gstin) === gstin[14];

/** A value with `*` is a masked placeholder: it can only be saved back unchanged. */
export const isMasked = (s: string) => s.includes('*');

const upper = z.string().trim().toUpperCase();
const required = (label: string) => z.string().trim().min(1, `Enter the ${label}`);

/**
 * Company master edit (ADMIN). Built per company because a masked GSTIN / PAN / account number
 * is accepted only when it equals the stored value — the full value is never in the repo.
 */
export function companyInputSchema(current: { gstin: string; pan: string; bankAccount: string }) {
  return z
    .object({
      name: required('company name'),
      gstin: upper.length(15, 'GSTIN must be 15 characters'),
      pan: upper.length(10, 'PAN must be 10 characters'),
      stateCode: z.string().trim().regex(/^\d{2}$/, 'State code is two digits'),
      address: required('address'),
      city: required('city'),
      phone: required('phone number'),
      email: z.string().trim().email('Enter a valid e-mail address'),
      fssai: z.string().trim().regex(/^\d{14}$/, 'FSSAI licence number is 14 digits'),
      bankName: required('bank name'),
      bankBranch: required('bank branch'),
      bankAccount: z.string().trim().min(1, 'Enter the bank account number'),
      bankIfsc: upper.regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, 'IFSC is 4 letters, 0, then 6 letters or digits'),
    })
    .superRefine((c, ctx) => {
      const issue = (path: string, message: string) => ctx.addIssue({ code: z.ZodIssueCode.custom, path: [path], message });
      if (c.gstin.slice(0, 2) !== c.stateCode) issue('gstin', `GSTIN must start with the state code ${c.stateCode}`);
      if (isMasked(c.gstin)) {
        if (c.gstin !== current.gstin) issue('gstin', 'A masked GSTIN (with *) can only be kept as it is — enter the full GSTIN to change it');
      } else if (!isValidGstin(c.gstin)) issue('gstin', 'GSTIN check digit does not match — check for a typo');
      if (isMasked(c.pan)) {
        if (c.pan !== current.pan) issue('pan', 'A masked PAN (with *) can only be kept as it is — enter the full PAN to change it');
      } else if (!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(c.pan)) issue('pan', 'PAN is 5 letters, 4 digits, then a letter');
      else if (!isMasked(c.gstin) && c.gstin.slice(2, 12) !== c.pan) issue('pan', 'PAN must match characters 3–12 of the GSTIN');
      if (isMasked(c.bankAccount)) {
        if (c.bankAccount !== current.bankAccount) issue('bankAccount', 'A masked account number (with *) can only be kept as it is — enter the full number to change it');
      } else if (!/^\d[\d ]{4,20}\d$/.test(c.bankAccount)) issue('bankAccount', 'Account number is 6–18 digits');
    });
}
export type CompanyInput = z.input<ReturnType<typeof companyInputSchema>>;

/** The editable invoice / receipt / challan series (Tally keeps billing until cut-over), plus the E purchase series. A1: per company (INST = CW/FW, RET = CR/FR, LULU = CLU/FLU). */
export const EDITABLE_SERIES = ['INST', 'RET', 'LULU', 'CN', 'RCT', 'DC', 'PO', 'GRN', 'PB', 'PAY'] as const;
export type EditableSeries = (typeof EDITABLE_SERIES)[number];

const nextNumber = z.number().int('Use a whole number').min(1, 'Numbers start at 1').max(99999, 'Numbers are at most 5 digits');
export const numberingSchema = z
  .object({ INST: nextNumber, RET: nextNumber, LULU: nextNumber, CN: nextNumber, RCT: nextNumber, DC: nextNumber, PO: nextNumber, GRN: nextNumber, PB: nextNumber, PAY: nextNumber })
  .partial()
  .refine((b) => Object.keys(b).length > 0, 'Change at least one series');
export type NumberingInput = z.input<typeof numberingSchema>;

// ---------------------------------------------------------------------------
// E: purchase (suppliers, POs, receiving, supplier bills, payments) and stock-take
// ---------------------------------------------------------------------------

const money = z.number().finite().nonnegative();

/** Supplier master: GSTIN with a valid check digit that starts with the state code. */
export const supplierSchema = z
  .object({
    name: required('supplier name'),
    gstin: upper.length(15, 'GSTIN must be 15 characters'),
    address: required('address'),
    city: required('city'),
    phone: z.string().trim().regex(/^[0-9 +-]{6,20}$/, 'Enter a phone number'),
    email: z.string().trim().email('Enter a valid e-mail address'),
    paymentTermsDays: z.number().int('Payment terms are whole days').min(0).max(365),
    openingBalance: money.default(0),
    openingAsOf: isoDate.optional(),
  })
  .superRefine((s, ctx) => {
    if (!/^\d{2}/.test(s.gstin)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['gstin'], message: 'GSTIN starts with the two-digit state code' });
    else if (!isValidGstin(s.gstin)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['gstin'], message: 'GSTIN check digit does not match — check for a typo' });
  });
export type SupplierInput = z.input<typeof supplierSchema>;

export const GST_RATES = [0, 5, 12, 18, 28] as const;
const gstRate = z.number().refine((r) => (GST_RATES as readonly number[]).includes(r), 'GST rate is 0, 5, 12, 18 or 28%');

/** Create or edit a purchase order (DRAFT, or back to DRAFT from awaiting approval / approved). */
export const poSchema = z.object({
  poId: z.string().optional(),
  supplierId: z.string().min(1, 'Select a supplier'),
  godownId: z.string().min(1, 'Select the godown to receive into'),
  expectedDate: isoDate,
  notes: z.string().optional(),
  lines: z
    .array(z.object({ itemId: z.string().min(1), qty, rate: z.number().finite().positive('Enter the purchase rate'), gstRate: gstRate.optional() }))
    .min(1, 'Add at least one item'),
});
export type PoInput = z.input<typeof poSchema>;

/** A note is needed to reject, short-close or cancel; approval notes are optional. */
export const noteSchema = z.object({ note: z.string().trim().min(1, 'Add a note') });
export const optionalNoteSchema = z.object({ note: z.string().optional() });

/** Step 1 of receiving: goods arrive against a sent PO; the note is assigned to a godown person. */
export const grnArrivalSchema = z.object({
  poId: z.string().min(1),
  supplierDocNo: z.string().trim().min(1, "Enter the supplier's delivery note or invoice number"),
  supplierDocDate: isoDate,
  vehicleNo: z.string().optional(),
  notes: z.string().optional(),
  assignedTo: z.string().min(1, 'Assign the inspection to a godown person'),
  lines: z.array(z.object({ poLineId: z.string().min(1), qty: z.number().finite().nonnegative() })).min(1, 'Enter what arrived'),
});
export type GrnArrivalInput = z.input<typeof grnArrivalSchema>;

/** Step 2: the assigned godown person inspects every line. Only the accepted quantity enters stock. */
export const grnInspectSchema = z.object({
  lines: z
    .array(
      z.object({
        grnLineId: z.string().min(1),
        receivedQty: z.number().finite().nonnegative(),
        batchNumber: z.string().trim().default(''),
        expiryDate: z.string().default(''),
        condition: z.enum(['GOOD', 'PACKAGING_DAMAGED', 'DAMAGED']),
        acceptedQty: z.number().finite().nonnegative(),
        /** Reason for the not-accepted quantity that is not excess (excess is flagged automatically). */
        reason: z.enum(['DAMAGED', 'WRONG_ITEM', 'SHORT_EXPIRY']).optional(),
        note: z.string().optional(),
      }),
    )
    .min(1),
});
export type GrnInspectInput = z.input<typeof grnInspectSchema>;

/** Supplier bill against one or more inspected receiving notes, checked 3 ways (PO, receipt, bill). */
export const purchaseBillSchema = z.object({
  supplierId: z.string().min(1, 'Select a supplier'),
  supplierBillNo: z.string().trim().min(1, "Enter the supplier's bill number"),
  billDate: isoDate,
  grnIds: z.array(z.string()).min(1, 'Choose the receiving notes this bill covers'),
  lines: z.array(z.object({ poLineId: z.string().min(1), qty: z.number().finite().nonnegative(), rate: money, gstRate })).min(1, 'Enter the billed lines'),
  /** Total printed on the supplier's bill (optional; compared with the computed total). */
  supplierTotal: money.optional(),
  /** Explains the differences the 3-way check flags; without it they wait for the supervisor. */
  note: z.string().optional(),
});
export type PurchaseBillInput = z.input<typeof purchaseBillSchema>;

/** Payment to a supplier: full or part, oldest-first or against chosen bills (as customer collections). */
export const supplierPaymentSchema = z
  .object({
    supplierId: z.string().min(1, 'Select a supplier'),
    mode: z.enum(['CASH', 'BANK', 'CHEQUE']),
    amount: z.number().finite().positive('Enter the amount to pay'),
    reference: z.string().optional(),
    bankName: z.string().optional(),
    chequeDate: isoDate.optional(),
    allocation: z.enum(['OLDEST_FIRST', 'SELECTED']),
    billIds: z.array(z.string()).default([]),
    note: z.string().optional(),
  })
  .superRefine((p, ctx) => {
    const issue = (message: string) => ctx.addIssue({ code: z.ZodIssueCode.custom, message });
    if (p.mode === 'CHEQUE' && !/^\d{6}$/.test(p.reference?.trim() ?? '')) issue('Enter the 6-digit cheque number');
    if (p.mode === 'BANK' && !p.reference?.trim()) issue('Enter the bank transfer reference (UTR)');
  });
export type SupplierPaymentInput = z.input<typeof supplierPaymentSchema>;

/** Stock-take schedule (point 11): scope, frequency, start date and the godown person who counts. */
export const countScheduleSchema = z
  .object({
    name: z.string().trim().min(1, 'Name the count'),
    godownId: z.string().min(1, 'Select a godown'),
    scope: z.enum(['ITEMS', 'GROUP', 'GODOWN']),
    itemIds: z.array(z.string()).default([]),
    group: z.string().optional(),
    frequency: z.enum(['WEEKLY', 'BIWEEKLY', 'FOURWEEKLY']),
    startDate: isoDate,
    assignedTo: z.string().min(1, 'Choose who counts'),
  })
  .superRefine((s, ctx) => {
    if (s.scope === 'ITEMS' && s.itemIds.length === 0) ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Choose at least one item' });
    if (s.scope === 'GROUP' && !s.group) ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Choose a product group' });
  });
export type CountScheduleInput = z.input<typeof countScheduleSchema>;

/** The blind count: a counted quantity for every batch line. */
export const countSubmitSchema = z.object({
  lines: z.array(z.object({ lineId: z.string().min(1), countedQty: z.number().finite().nonnegative('Counts cannot be negative') })).min(1),
});

// ---------------------------------------------------------------------------
// F: customer e-mail (point 12) and scan & identify (point 13)
// ---------------------------------------------------------------------------

const emailAddress = (what: string) => z.string().trim().toLowerCase().max(120, 'Keep the e-mail address under 120 characters').email(`Enter a valid ${what} e-mail address`);

/** A customer's e-mail address; blank clears it. */
export const customerEmailSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(120, 'Keep the e-mail address under 120 characters')
    .nullable()
    .transform((e) => e || null)
    .refine((e) => e === null || z.string().email().safeParse(e).success, 'Enter a valid e-mail address, or leave it blank'),
});

export const EMAIL_EVENT_KEYS = ['INVOICE', 'RECEIPT', 'CREDIT_WARNING', 'CREDIT_HOLD', 'OVERDUE', 'STATEMENT', 'DELIVERY', 'NOTICE'] as const;
export const emailEventSchema = z.enum(EMAIL_EVENT_KEYS);

/** Supervisor: sender, footer, one switch per event, and the thresholds. */
export const emailSettingsSchema = z.object({
  senderName: z.string().trim().min(1, 'Enter the sender name').max(60, 'Keep the sender name under 60 characters'),
  senderAddress: emailAddress('sender'),
  replyTo: emailAddress('reply-to'),
  footer: z.string().trim().max(500, 'Keep the footer under 500 characters'),
  events: z.object(Object.fromEntries(EMAIL_EVENT_KEYS.map((k) => [k, z.boolean()])) as Record<(typeof EMAIL_EVENT_KEYS)[number], z.ZodBoolean>),
  creditWarnPct: z.number().int('Use a whole percentage').min(1, 'The warning is between 1 and 100%').max(100, 'The warning is between 1 and 100%'),
  overdueDays: z
    .array(z.number().int('Reminder days are whole days').min(1, 'Reminders start at 1 day past due').max(365, 'Reminders stop at 365 days'))
    .min(1, 'Keep at least one reminder stage')
    .max(3, 'At most three reminder stages')
    .refine((d) => d.every((x, i) => i === 0 || x > d[i - 1]), 'Reminder days must go up: e.g. 7, 15, 30'),
});
export type EmailSettingsInput = z.input<typeof emailSettingsSchema>;

/** A template's subject and body; merge fields are checked against the event by the e-mail service. */
export const emailTemplateSchema = z.object({
  subject: z.string().trim().min(1, 'Enter a subject').max(150, 'Keep the subject under 150 characters'),
  body: z.string().trim().min(1, 'Enter the message').max(5000, 'Keep the message under 5,000 characters'),
});

export const noticeSchema = z.object({
  title: z.string().trim().min(3, 'Give the notice a title').max(120, 'Keep the title under 120 characters'),
  body: z.string().trim().min(1, 'Write the notice').max(3000, 'Keep the notice under 3,000 characters'),
  audience: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('ALL') }),
    z.object({ kind: z.literal('TYPES'), types: z.array(z.enum(['HORECA', 'RETAIL', 'SUPERMARKET', 'WALKIN'])).min(1, 'Choose at least one customer type') }),
    z.object({ kind: z.literal('CUSTOMERS'), customerIds: z.array(z.string()).min(1, 'Choose at least one customer') }),
  ]),
});
export type NoticeInput = z.input<typeof noticeSchema>;

export const requeueSchema = z.object({ ids: z.array(z.string()).min(1, 'Choose the e-mails to queue again') });

/** Units a new product can be kept in, and the decimals each allows. */
export const PRODUCT_UOMS = { Kg: 3, Ltr: 3, Nos: 0, Pack: 0 } as const;

/** A new product asked for from an unmatched scanned line. */
export const productRequestSchema = z.object({
  name: z.string().trim().min(3, 'Enter the product name').max(80, 'Keep the name under 80 characters'),
  primaryUom: z.enum(['Kg', 'Ltr', 'Nos', 'Pack'], { errorMap: () => ({ message: 'Choose the unit: Kg, Ltr, Nos or Pack' }) }),
  gstRate,
  hsnCode: z.string().trim().regex(/^(\d{4}|\d{6}|\d{8})$/, 'HSN is 4, 6 or 8 digits'),
  /** Optional; blank = no shorthand. */
  shortCode: z.preprocess(
    (v) => (v == null || (typeof v === 'string' && !v.trim()) ? null : v),
    z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, 'A shorthand is exactly 3 letters A–Z').nullable(),
  ),
  group: z.string().trim().min(1, 'Choose or type a product group').max(40, 'Keep the group under 40 characters'),
  purchaseRate: z.number().finite().positive('Rates must be above zero').nullable().optional(),
  sellingPrice: z.number().finite().positive('Rates must be above zero').nullable().optional(),
  mrp: z.number().finite().positive('MRP must be above zero').nullable().optional(),
  source: z.object({ scanId: z.string().min(1), lineNo: z.number().int().positive() }),
});
export type ProductRequestInput = z.input<typeof productRequestSchema>;

/** The approver settles the cost and the Cash & Carry selling price before the product exists. */
export const productApprovalSchema = z
  .object({
    purchaseRate: z.number({ required_error: 'Enter the purchase rate', invalid_type_error: 'Enter the purchase rate' }).finite().positive('Enter the purchase rate'),
    sellingPrice: z.number({ required_error: 'Enter the Cash & Carry selling price', invalid_type_error: 'Enter the Cash & Carry selling price' }).finite().positive('Enter the Cash & Carry selling price'),
    mrp: z.number().finite().positive('MRP must be above zero').nullable().optional(),
    note: z.string().optional(),
  })
  .refine((a) => a.mrp == null || a.mrp >= a.sellingPrice, { message: 'The MRP cannot be below the selling price' })
  .refine((a) => a.sellingPrice >= a.purchaseRate, { message: 'The selling price is below the purchase rate — check both' });
export type ProductApprovalInput = z.input<typeof productApprovalSchema>;

const extractedLine = z.object({
  lineNo: z.number().int().positive(),
  raw: z.string().max(300),
  description: z.string().max(200),
  code: z.string().nullable(),
  qty: z.number().finite().nullable(),
  unit: z.string().nullable(),
  rate: z.number().finite().nullable(),
  gstRate: z.number().nullable(),
  hsn: z.string().nullable(),
  amount: z.number().finite().nullable(),
  legibility: z.number().min(0).max(1),
});

/** What a reader produced, registered as a scanned document (nothing else is saved yet). */
export const scanRegisterSchema = z.object({
  file: z.object({
    name: z.string().trim().min(1, 'The file has no name').max(160),
    mimeType: z.string().regex(/^(image\/(png|jpeg|webp)|application\/pdf)$/, 'Scan a photo (JPEG, PNG or WebP) or a PDF'),
    url: z.string().refine((u) => u.startsWith('data:image/') || u.startsWith('data:application/pdf') || /^\/samples\/[\w-]+\.png$/.test(u), 'The scanned file is missing'),
    sampleId: z.string().nullable(),
  }),
  extraction: z.object({
    kind: z.enum(['CUSTOMER_ORDER', 'SUPPLIER_BILL']),
    reader: z.object({ name: z.string(), simulated: z.boolean() }),
    sampleId: z.string().nullable(),
    party: z.object({ name: z.string().nullable(), phone: z.string().nullable(), gstin: z.string().nullable(), address: z.string().nullable() }),
    docNo: z.string().nullable(),
    docDate: isoDate.nullable(),
    lines: z.array(extractedLine).min(1, 'Nothing readable was found on the document').max(60, 'A scanned document can carry at most 60 lines'),
    totals: z.object({ taxable: z.number().nullable(), tax: z.number().nullable(), total: z.number().nullable() }).nullable(),
    notes: z.array(z.string()),
  }),
});
export type ScanRegisterInput = z.input<typeof scanRegisterSchema>;

const scanSkip = z.object({ lineNo: z.number().int().positive(), reason: z.string().trim().min(1, 'Say why a line is left off') });

/** Confirm a scanned customer order as a DRAFT sales order: order entry's own contract plus the line mapping. */
export const scanToOrderSchema = z.object({
  customerId: z.string().min(1, 'Choose the customer'),
  priceLevel: priceLevelSchema,
  deliveryRequired: z.boolean(),
  paymentMode: paymentModeSchema,
  priority: z.enum(['URGENT', 'STANDARD']).default('STANDARD'),
  wantedBy: isoDate.optional(),
  lines: z.array(orderLineInput.omit({ lineId: true }).extend({ lineNo: z.number().int().positive() })).min(1, 'Keep at least one line on the order'),
  skipped: z.array(scanSkip).default([]),
});
export type ScanToOrderInput = z.input<typeof scanToOrderSchema>;

/** Confirm a scanned supplier bill: the supplier-bill contract plus which scanned line is which PO line. */
export const scanToBillSchema = z.object({
  bill: purchaseBillSchema,
  lineMap: z.array(z.object({ lineNo: z.number().int().positive(), poLineId: z.string().min(1) })).min(1, 'Match at least one line to the purchase order'),
  skipped: z.array(scanSkip).default([]),
});
export type ScanToBillInput = z.input<typeof scanToBillSchema>;

// ---------------------------------------------------------------------------
// A4: credit notes, returns, stock documents, office cash, petty cash
// ---------------------------------------------------------------------------

export const creditNoteReasonSchema = z.enum(['GOODS_RETURNED', 'DAMAGED_IN_TRANSIT', 'NEAR_EXPIRY', 'WRONG_ITEM', 'RATE_CORRECTION', 'SCHEME', 'SHORT_SUPPLY', 'OTHER']);

/**
 * POST /api/credit-notes. Goods returned: lines of `orderItemId` + `qty`. Price correction: `orderItemId` + `value` (taxable,
 * no stock). On account: `customerId`, lines of `itemId` + either `qty` + `rate` (goods) or `value`.
 */
export const creditNoteSchema = z.object({
  kind: z.enum(['GOODS_RETURN', 'PRICE_CORRECTION', 'ON_ACCOUNT']),
  orderId: z.string().optional(),
  customerId: z.string().optional(),
  reason: creditNoteReasonSchema,
  note: z.string().optional(),
  /** Pay the credit back from office cash (a cash sale only; the supervisor always approves). */
  refundCash: z.boolean().optional(),
  lines: z
    .array(
      z.object({
        orderItemId: z.string().optional(),
        itemId: z.string().optional(),
        qty: z.number().finite().nullable().optional(),
        rate: z.number().finite().nullable().optional(),
        value: z.number().finite().nullable().optional(),
      }),
    )
    .min(1, 'Add at least one line'),
});
export type CreditNoteInput = z.infer<typeof creditNoteSchema>;

export const creditSetOffSchema = z.object({ amount: z.number().finite().positive().optional(), billIds: z.array(z.string()).optional() });

/** POST /api/returns/:id/inspect: per line what came back, and where the goods went (a batch, or a new batch number and expiry). */
export const returnInspectionSchema = z.object({
  lines: z
    .array(
      z.object({
        lineId: z.string().min(1),
        goodQty: z.number().finite().nonnegative(),
        damagedQty: z.number().finite().nonnegative(),
        notReceivedQty: z.number().finite().nonnegative(),
        godownId: z.string().optional(),
        batchId: z.string().optional(),
        batchNumber: z.string().optional(),
        expiryDate: isoDate.optional(),
        note: z.string().optional(),
      }),
    )
    .min(1, 'Record what came back'),
});
export type ReturnInspectionInput = z.infer<typeof returnInspectionSchema>;

/** POST /api/stock-docs. An adjustment's `qty` is signed; a write-off's or release's is the quantity leaving quarantine. */
export const stockDocSchema = z.object({
  kind: z.enum(['ADJUSTMENT', 'WRITE_OFF', 'RELEASE']),
  reason: z.enum(['SHORT_FOUND', 'EXCESS_FOUND', 'BATCH_CORRECTION', 'DAMAGED', 'EXPIRED', 'PEST', 'WRONGLY_QUARANTINED', 'REPACKED', 'OTHER']),
  note: z.string().optional(),
  lines: z.array(z.object({ batchId: z.string().min(1), qty: z.number().finite() })).min(1, 'Add at least one batch'),
});
export type StockDocInput = z.infer<typeof stockDocSchema>;

const cashAmount = z.number().finite().positive('Enter an amount above zero');
export const cashToMdSchema = z.object({ amount: cashAmount, note: z.string().optional() });
export const contraSchema = z.object({
  type: z.enum(['DEPOSIT', 'WITHDRAWAL', 'BANK_TO_BANK']),
  amount: cashAmount,
  fromBankId: z.string().nullable().optional(),
  toBankId: z.string().nullable().optional(),
  reference: z.string().optional(),
  note: z.string().optional(),
});
export const pettyVoucherSchema = z.object({
  headId: z.string().min(1, 'Choose an expense head'),
  paidTo: z.string().trim().min(1, 'Enter who was paid'),
  amount: cashAmount,
  note: z.string().optional(),
});
export const bankAccountSchema = z.object({ id: z.string().optional(), name: z.string().trim().min(1, 'Enter the bank name'), active: z.boolean().optional() });
export const expenseHeadSchema = z.object({ id: z.string().optional(), name: z.string().trim().min(1, 'Enter the expense head'), active: z.boolean().optional() });
