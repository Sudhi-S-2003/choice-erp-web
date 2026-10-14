// Request-body schemas for the API contracts in api-specification.md. These are the Zod
// schemas the Express controllers will import once the backend exists.
import { z } from 'zod';
import { badRequest } from './errors';

const qty = z.number().finite().positive('Quantity must be greater than zero');

export const priceLevelSchema = z.enum(['INSTITUTIONAL', 'Cash & Carry', 'Retail', 'MRP']);
/** Terms chosen when the order is raised; counter sales settle through `counterPaymentSchema`. */
export const paymentModeSchema = z.enum(['CASH', 'UPI', 'CREDIT']);
export const tenderModeSchema = z.enum(['CASH', 'UPI', 'CARD', 'BANK', 'CHEQUE']);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a YYYY-MM-DD date');

export const orderLineInput = z.object({
  itemId: z.string().min(1),
  godownId: z.string().min(1),
  quantity: qty,
  unitPrice: z.number().finite().nonnegative(),
});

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
  submitToInventory: z.boolean(),
  items: z.array(orderLineInput).min(1, 'Add at least one line item'),
});
export type CreateOrderInput = z.infer<typeof createOrderSchema>;

export const adjustOrderSchema = z.object({
  adjustedItems: z.array(orderLineInput).min(1, 'An order needs at least one line'),
  resubmitToInventory: z.boolean(),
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
  stops: z
    .array(z.object({ orderId: z.string(), priority: z.number().int().positive(), extraCharges: z.number().nonnegative().optional() }))
    .min(1, 'Select at least one order'),
});
export type ManifestInput = z.infer<typeof manifestSchema>;

export const startTripSchema = z.object({ startOdometer: z.number().finite().nonnegative() });
export const completeTripSchema = z.object({ endOdometer: z.number().finite().nonnegative() });

export const deliverSchema = z.object({
  podPhotoUrl: z
    .string()
    .min(1, 'Photo proof of delivery is mandatory')
    .refine((s) => s.startsWith('data:image/') || /^https?:\/\//.test(s), 'POD must be an image'),
  receiverName: z.string().trim().min(1, 'Enter who received the goods'),
  notes: z.string().optional(),
  geo: z.string().optional(),
  /** Cash/UPI collected on delivery; must add up to the amount due. */
  collection: z.array(tenderComponent.extend({ mode: z.enum(['CASH', 'UPI']) })).default([]),
});
export type DeliverInput = z.input<typeof deliverSchema>;

export const settingsSchema = z.object({
  creditWarnPct: z.number().min(1).max(100),
  overdueGraceDays: z.number().int().min(0).max(365),
  ewayThreshold: z.number().min(0),
  nearExpiryDays: z.number().int().min(1).max(365),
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

/** Daily counter closing: Physical Cash = Σ(count × denomination); Variance = Physical − Expected. */
export const counterClosingSchema = z.object({
  date: isoDate.optional(),
  denominations: z.record(z.string(), z.number().int('Counts are whole notes / coins').nonnegative()),
  expenses: z.array(z.object({ note: z.string().trim().min(1, 'Describe each cash expense'), amount: z.number().finite().positive('Expense amount must be above zero') })).default([]),
  cashHandedToMd: z.number().finite().nonnegative(),
  notes: z.string().optional(),
});
export type CounterClosingInput = z.input<typeof counterClosingSchema>;

export const creditDecisionSchema = z.object({ note: z.string().trim().min(1, 'An override reason is required') });

/** Business-day range shared by the reports and the activity log (both ends inclusive). */
const dayRange = { from: isoDate.optional(), to: isoDate.optional() };
const fromBeforeTo = (r: { from?: string; to?: string }) => !r.from || !r.to || r.from <= r.to;

/** GET /api/reports/:id?from=&to= (blueprint Module K). Snapshot reports ignore the range. */
export const reportQuerySchema = z
  .object({
    report: z.enum(['SALES', 'HSN', 'COLLECTIONS', 'AGEING', 'STOCK', 'DAMAGE']),
    from: isoDate,
    to: isoDate,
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
});
export type TransferInput = z.input<typeof transferSchema>;
