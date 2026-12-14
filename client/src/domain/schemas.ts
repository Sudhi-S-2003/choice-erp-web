// Form schemas (zod) and their input types that the live screens and hooks validate with: the counter payment,
// delivery, activity filters, company master, document numbering and the purchase forms.
import { z } from 'zod';

const qty = z.number().finite().positive('Quantity must be greater than zero');

export const tenderModeSchema = z.enum(['CASH', 'UPI', 'CARD', 'BANK', 'CHEQUE']);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a YYYY-MM-DD date');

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

/** Business-day range shared by the reports and the activity log (both ends inclusive). */
const dayRange = { from: isoDate.optional(), to: isoDate.optional() };
const fromBeforeTo = (r: { from?: string; to?: string }) => !r.from || !r.to || r.from <= r.to;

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
export function companyInputSchema(current: { gstin: string; pan: string; bankAccount: string; tallyName?: string; pincode?: string }) {
  return z
    .object({
      name: required('company name'),
      // Empty only while there is none on file: the service clears neither of the two
      tallyName: current.tallyName ? required('name in Tally') : z.string().trim().max(200),
      pincode: z
        .string()
        .trim()
        .refine((v) => /^\d{6}$/.test(v) || (v === '' && !current.pincode), 'PIN code is six digits'),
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

/** The editable invoice / receipt / challan series (Tally keeps billing until cut-over), plus the E purchase series and (0.1.0) scans, new-product requests and customer notices. A1: per company (INST = CW/FW, RET = CR/FR, LULU = CLU/FLU). */
export const EDITABLE_SERIES = ['INST', 'RET', 'LULU', 'CN', 'RCT', 'DC', 'PO', 'GRN', 'PB', 'PAY', 'SCN', 'NPR', 'NTC'] as const;
export type EditableSeries = (typeof EDITABLE_SERIES)[number];

const nextNumber = z.number().int('Use a whole number').min(1, 'Numbers start at 1').max(99999, 'Numbers are at most 5 digits');
export const numberingSchema = z
  .object({ INST: nextNumber, RET: nextNumber, LULU: nextNumber, CN: nextNumber, RCT: nextNumber, DC: nextNumber, PO: nextNumber, GRN: nextNumber, PB: nextNumber, PAY: nextNumber, SCN: nextNumber, NPR: nextNumber, NTC: nextNumber })
  .partial()
  .refine((b) => Object.keys(b).length > 0, 'Change at least one series');

// ---------------------------------------------------------------------------
// E: purchase (suppliers, POs, receiving, supplier bills, payments)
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
    // 0.1.0 (M4): the Tally name, the bank details and the sister company's mark; blank is none
    tallyName: z.string().trim().max(120, 'At most 120 letters').optional(),
    bankName: z.string().trim().max(80, 'At most 80 letters').optional(),
    bankAccountNo: z.string().trim().regex(/^$|^[0-9A-Za-z][0-9A-Za-z -]{3,33}$/, 'Account number: 4 to 34 digits or letters').optional(),
    bankIfsc: upper.regex(/^$|^[A-Z]{4}0[A-Z0-9]{6}$/, 'IFSC must look like HDFC0000043').optional(),
    bankBranch: z.string().trim().max(80, 'At most 80 letters').optional(),
    sisterCompany: z.enum(['CTL', 'FS']).nullish(),
  })
  .superRefine((s, ctx) => {
    if (!/^\d{2}/.test(s.gstin)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['gstin'], message: 'GSTIN starts with the two-digit state code' });
    else if (!isValidGstin(s.gstin)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['gstin'], message: 'GSTIN check digit does not match — check for a typo' });
  });
export type SupplierInput = z.input<typeof supplierSchema>;

// The GST rates an item or a line may carry: GST 2.0 (22 Sep 2025) added 40%; 12% and 28% stay (the owner, 18 Nov 2026); 3% added
// 2 Dec 2026 (the owner, "accept all these GST rates too", 0.2.0 D2-52): no item is blocked for its rate.
// The same list as the services' GST_RATES (inventory, order-sales, procurement, document-scan): change them together.
export const GST_RATES = [0, 3, 5, 12, 18, 28, 40] as const;
const gstRate = z.number().refine((r) => (GST_RATES as readonly number[]).includes(r), 'GST rate is 0, 3, 5, 12, 18, 28 or 40%');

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
