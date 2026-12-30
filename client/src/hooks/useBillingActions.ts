// The billing desk's writes, on the live API (Stage 2). A screen calls `billing.createOrder(body, actorId)`; the person is
// the session's, so `actorId` is not sent. The request bodies need the API's price-level spelling and the counter sale's
// { order, payment } nesting; answers are adapted where a screen reads more than the service's own fields
// (api/billingViews.ts), and each write refreshes the live queries of what it changed (liveCache.ts scopes, 0.2.0 step 5-20a).
// BillingActions is what the live calls answer.
import { useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { toCreditCheck, toOrderView, toReceiptView, type OrderLookups } from '../api/billingViews';
import { toOrderInvoices } from '../api/invoiceParts';
import type { ClaimTagBody, CounterPaymentBody, CreateOrderBody, OrderLineBody, ShipToBody } from '../api/orders';
import type { ApiReceipt, CloseCounterBody, CollectionBody, ContraBody, CreditNoteBody, DenominationMap } from '../api/receivables';
import type { CounterPaymentInput } from '../domain/schemas';
import type { ReceiptView } from '../domain/views';
import type { PriceLevel } from '../types';
import { liveRefresh, type LiveRefresh, type LiveScope } from './liveCache';
import { useLookupsLoader, type NamedLoader } from './useApi';

/** The order form as the billing screens build it, before the API's spelling. */
export interface OrderForm extends Omit<CreateOrderBody, 'priceLevel'> {
  priceLevel: PriceLevel;
}

const loadBilling = () => import('../api/billingLive');

/** The order form as the API takes it. Only the fields it knows: it refuses any other. */
export function orderBody(form: OrderForm): CreateOrderBody {
  return {
    orderId: form.orderId,
    customerId: form.customerId,
    priceLevel: form.priceLevel,
    channel: form.channel,
    channelReason: form.channelReason,
    deliveryRequired: form.deliveryRequired,
    paymentMode: form.paymentMode,
    priority: form.priority,
    wantedBy: form.wantedBy,
    creditRequestNote: form.creditRequestNote,
    submitToInventory: form.submitToInventory,
    discountAmount: form.discountAmount,
    discountReason: form.discountReason ?? null,
    discountNote: form.discountNote ?? null,
    // Ship to (0.2.0 D2-52): the whole form, so none sent means none
    shipTo: form.shipTo ?? null,
    thirdPartyDelivery: !!form.thirdPartyDelivery,
    items: form.items.map(lineBody),
  };
}

/**
 * A line as the API takes it. 0.1.0 (A7): the batch choice always travels (null: earliest expiry), because an edit that leaves
 * it out removes the line's choice; the shelf note only with a chosen batch (the service keeps none without one).
 */
export const lineBody = (l: OrderLineBody): OrderLineBody => ({
  lineId: l.lineId,
  itemId: l.itemId,
  godownId: l.godownId,
  quantity: l.quantity,
  unitPrice: l.unitPrice,
  rateReason: l.rateReason ?? null,
  rateNote: l.rateNote ?? null,
  chosenBatchId: l.chosenBatchId || null,
  shelfNote: l.chosenBatchId ? l.shelfNote?.trim() || null : null,
});

export const paymentBody = (p: CounterPaymentInput): CounterPaymentBody => ({
  components: p.components.map((c) => ({ mode: c.mode, amount: c.amount, ...(c.reference ? { reference: c.reference } : {}) })),
  creditAmount: p.creditAmount,
  cashTendered: p.cashTendered,
});

/**
 * The order a counter sale's failure names (0.2.0 F5): every failure after the receipt carries details.orderId, so the till knows
 * the sale exists and never enters it again, whatever the status.
 */
export function saleOrderOf(e: unknown): string | null {
  const err = e as { details?: { orderId?: unknown } };
  return typeof err?.details?.orderId === 'string' ? err.details.orderId : null;
}

/**
 * A failure that only interrupted the sale: 503 (a document not confirmed) or SALE_IN_PROGRESS (a fault after the receipt, or the
 * sale already being taken). Its order is finished with counter-complete at once. Another refusal naming the order (a blocked
 * allowance, an expired batch) needs its cause fixed first: the till keeps the order (saleOrderOf) for the next Confirm.
 */
export function interruptedSale(e: unknown): string | null {
  const err = e as { status?: number; code?: string };
  const orderId = saleOrderOf(e);
  return orderId && (err?.status === 503 || err?.code === 'SALE_IN_PROGRESS') ? orderId : null;
}

/**
 * The receipt a collection answers with, as the receipt dialog reads it. The answer names only the ids: the customer and
 * the person come from the desk's directories (an empty name: documentCustomer takes the directory's row, the customer's id
 * standing in for a name not loaded), and a collection is against bills, not one order.
 */
const collectionReceipt = (r: ApiReceipt, lookups: OrderLookups): ReceiptView =>
  toReceiptView({ ...r, customer: { id: r.customerId, code: '', name: '', gstin: null, phone: '' }, order: null, user: null }, lookups);

// What each kind of write changes (hooks/liveCache.ts, 0.2.0 step 5-20a C3): never every live query, never a directory
const ORDER: readonly LiveScope[] = ['orders'];
/** An order's lines changed: the batches and stock it holds move with them. */
const ORDER_STOCK: readonly LiveScope[] = ['orders', 'stock'];
/** A sale invoiced and paid at once: the order, its invoice, the stock it took and its receipt. */
const SALE: readonly LiveScope[] = ['orders', 'invoices', 'stock', 'receipts'];
const COLLECTION: readonly LiveScope[] = ['receipts'];
const COUNTER: readonly LiveScope[] = ['counter'];
const HANDOVER: readonly LiveScope[] = ['counter', 'tripCash'];
const CREDIT_NOTE: readonly LiveScope[] = ['creditNotes'];
const OFFICE_CASH: readonly LiveScope[] = ['officeCash'];
const COUNT: readonly LiveScope[] = ['counts'];

function liveActions(named: NamedLoader, refresh: LiveRefresh) {
  /** Runs a live write, then refreshes the live queries of the scopes it changed. */
  const write = async <T>(scopes: readonly LiveScope[], run: (b: Awaited<ReturnType<typeof loadBilling>>) => Promise<T>): Promise<T> => {
    const result = await run(await loadBilling());
    refresh(scopes);
    return result;
  };

  return {
    /** Reads one order now (a receipt's invoice): not a write, so nothing is refreshed. */
    order: async (orderId: string) => {
      return named(await (await loadBilling()).getOrder(orderId), toOrderView);
    },

    createOrder: (form: unknown, _actorId: string) =>
      write(ORDER, async (b) => {
        const r = await b.createOrder(orderBody(form as OrderForm));
        return { ...(await named(r, toOrderView)), creditCheck: r.creditCheck ? toCreditCheck(r.creditCheck) : null, message: r.message, warnings: r.warnings };
      }),

    adjustOrder: (orderId: string, body: unknown, _actorId: string) =>
      write(ORDER_STOCK, (b) => {
        const f = body as { adjustedItems: OrderLineBody[]; resubmitToInventory: boolean; priceLevel?: PriceLevel; creditRequestNote?: string; discountAmount?: number; discountReason?: string | null; discountNote?: string; shipTo?: ShipToBody | null; thirdPartyDelivery?: boolean };
        return b.adjustOrder(orderId, {
          adjustedItems: f.adjustedItems.map(lineBody),
          resubmitToInventory: f.resubmitToInventory,
          priceLevel: f.priceLevel,
          creditRequestNote: f.creditRequestNote,
          discountAmount: f.discountAmount,
          discountReason: f.discountReason ?? null,
          discountNote: f.discountNote ?? null,
          // Ship to (0.2.0 D2-52): absent, as it is; null clears it
          ...(f.shipTo !== undefined ? { shipTo: f.shipTo, thirdPartyDelivery: !!f.thirdPartyDelivery } : {}),
        });
      }),

    counterSale: (form: unknown, payment: CounterPaymentInput, _actorId: string) =>
      write(SALE, async (b) => {
        const o = orderBody({ ...(form as OrderForm), submitToInventory: false });
        const body = {
          order: {
            // A saved draft becomes the sale; a new sale has none
            orderId: o.orderId,
            customerId: o.customerId,
            priceLevel: o.priceLevel,
            channel: o.channel,
            channelReason: o.channelReason,
            paymentMode: o.paymentMode,
            priority: o.priority,
            discountAmount: o.discountAmount,
            discountReason: o.discountReason,
            discountNote: o.discountNote,
            shipTo: o.shipTo,
            thirdPartyDelivery: o.thirdPartyDelivery,
            items: o.items,
          },
          payment: paymentBody(payment),
        };
        // The invoice as the print reads it, with how it was paid and the change to hand back
        try {
          const r = await b.createCounterSale(body);
          return { ...(await named(r, toOrderView)), paymentStatus: r.paymentStatus, changeDue: r.changeDue };
        } catch (e) {
          // The sale is kept with its tenders: finish it, never enter it again
          const orderId = interruptedSale(e);
          if (!orderId) throw e;
          const done = await b.completeCounterSale(orderId, body.payment);
          return { ...(await named(await b.getOrder(orderId), toOrderView)), paymentStatus: done.paymentStatus, changeDue: done.changeDue };
        }
      }),

    /** Settles a verified counter pickup. Answers the invoice, how it was paid and the change due. */
    counterComplete: (orderId: string, payment: CounterPaymentInput, _actorId: string) =>
      write(SALE, async (b) => {
        const r = await b.completeCounterSale(orderId, paymentBody(payment));
        return { id: r.id, invoiceNo: r.invoiceNo ?? null, ...toOrderInvoices(r.invoices), status: r.status, paymentStatus: r.paymentStatus, changeDue: r.changeDue };
      }),

    /**
     * 0.1.0 (A7), the discrepancy queue on a WRONG_BATCH line: take the batch the godown picked (a short one with its shelf
     * note), or have the line picked again. Each resubmits the order as an edit: the order and the stock it holds are refreshed.
     */
    takePickedBatch: (orderId: string, lineId: string, shelfNote?: string) => write(ORDER_STOCK, (b) => b.takePickedBatch(orderId, lineId, shelfNote)),
    pickAgain: (orderId: string, lineId: string) => write(ORDER_STOCK, (b) => b.pickLineAgain(orderId, lineId)),
    /**
     * 0.1.0 (A10): tag the whole sale (lineId null) or one line for a claim, and untag it. Only the order and its trail show a
     * tag, so only they are refreshed (liveCache.ts `claims`).
     */
    tagClaim: async (orderId: string, lineId: string | null, body: ClaimTagBody) => {
      const r = await (await loadBilling()).tagClaim(orderId, lineId, body);
      refresh(['claims']);
      return r;
    },
    untagClaim: async (orderId: string, lineId: string | null) => {
      const r = await (await loadBilling()).untagClaim(orderId, lineId);
      refresh(['claims']);
      return r;
    },
    cancelOrder: (orderId: string, reason: string, _actorId: string) => write(ORDER_STOCK, (b) => b.cancelOrder(orderId, reason)),
    /** Back to the godown for a recheck (from VERIFIED, LOADING or LOAD_CHECKED, before it is invoiced). */
    requestRecheck: (orderId: string, reason: string, _actorId: string) => write(ORDER, (b) => b.recheckOrder(orderId, reason)),
    /** The godown starts a due count (the assignee, on or after its due date): opens the sheet, or returns the open one. */
    startCount: (scheduleId: string, _actorId: string) => write(COUNT, (b) => b.startCount(scheduleId)),
    recordCollection: (body: unknown, _actorId: string, requestKey: string) =>
      write(COLLECTION, async (b) => {
        const r = await b.recordCollection(body as CollectionBody, requestKey);
        return { ...r, receipt: await named(r.receipt, collectionReceipt) };
      }),
    openCounter: (body: unknown, _actorId: string) =>
      write(COUNTER, (b) => b.openCounter(body as { date?: string; denominations: DenominationMap })),
    closeCounter: (body: unknown, _actorId: string) => write(COUNTER, (b) => b.closeCounter(body as CloseCounterBody)),
    receiveHandover: (body: unknown, _actorId: string) =>
      write(HANDOVER, (b) => b.receiveHandover(body as { tripId: string; amount: number; note?: string })),
    receiveFromCollector: (body: unknown, _actorId: string) =>
      write(HANDOVER, (b) => b.receiveFromCollector(body as { tripId?: string; amount: number; note?: string })),
    raiseCreditNote: (body: unknown, _actorId: string, requestKey: string) => write(CREDIT_NOTE, (b) => b.createCreditNote(body as CreditNoteBody, requestKey)),
    setOffCredit: (noteId: string, body: unknown, _actorId: string, requestKey: string) =>
      write(CREDIT_NOTE, (b) => b.setOffCreditNote(noteId, body as { amount?: number; billIds?: string[] }, requestKey)),
    recordContra: (body: unknown, _actorId: string, requestKey: string) => write(OFFICE_CASH, (b) => b.recordContra(body as ContraBody, requestKey)),
    raisePetty: (body: unknown, _actorId: string, requestKey: string) =>
      write(OFFICE_CASH, (b) => b.raisePetty(body as { headId: string; paidTo: string; amount: number; note?: string }, requestKey)),
    cashToMd: (body: unknown, _actorId: string, requestKey: string) => write(OFFICE_CASH, (b) => b.cashToMd(body as { amount: number; note?: string }, requestKey)),
    /** Web 0.1.0: reverse a cash-to-MD, contra or paid petty voucher with a reason (office_cash:reverse). */
    reverseOfficeVoucher: (voucherId: string, reason: string, requestKey: string) => write(OFFICE_CASH, (b) => b.reverseOfficeVoucher(voucherId, reason, requestKey)),
  };
}

export type BillingActions = ReturnType<typeof liveActions>;

/** The billing desk's writes for the desk on screen. */
export function useBillingActions(): BillingActions {
  // The names are read when a write answers, by id for what it names (useLookupsLoader), not when the screen opens
  const named = useLookupsLoader();
  const qc = useQueryClient();
  return useMemo(() => liveActions(named, liveRefresh(qc)), [named, qc]);
}
