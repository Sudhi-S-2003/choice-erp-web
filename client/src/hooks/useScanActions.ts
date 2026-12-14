// The scan desks' writes, on document-scan-service (Stage 7). Each answers in the narrow shape the screens read. An
// upload is the original file as it is (the server reads it; shrinking it would only hurt the reading), a conversion's
// body names only what the service takes, and a discard or rejection reason must be at least 3 characters.
import { useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { toOrderView } from '../api/billingViews';
import type { ConvertBillBody, ProductRequestBody } from '../api/scan';
import { convertWithCostRules, costQuestionsOf, type BillCostQuestion, type CostChoices, type CostRuleRound } from '../domain/costRule';
import type { OrderView } from '../domain/views';
import type { PriceLevel, ScanKind } from '../types';
import { liveRefresh, type LiveRefresh, type LiveScope } from './liveCache';
import { deskType, useLookupsLoader, type NamedLoader } from './useApi';

const loadLive = () => import('../api/billingLive');

/** The largest original the service takes. */
export const MAX_SCAN_BYTES = 15 * 1024 * 1024;
export const SCAN_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

export interface OrderConversion {
  customerId: string;
  priceLevel: PriceLevel | null;
  deliveryRequired: boolean;
  paymentMode: string;
  lines: { lineNo: number; itemId: string; godownId: string; quantity: number; unitPrice: number }[];
  skipped: { lineNo: number; reason: string }[];
}

export interface ScanActions {
  /** The upload only; the server reads it within seconds (`lines` is null until then). `duplicate`: the same file was scanned before. */
  upload: (kind: ScanKind, file: File, actorId: string) => Promise<{ id: string; scanNo: string; duplicate: boolean; lines: number | null }>;
  /** Read a document again after a failed read. */
  readAgain: (id: string) => Promise<void>;
  discard: (id: string, reason: string, actorId: string) => Promise<void>;
  toOrder: (id: string, body: OrderConversion, actorId: string) => Promise<{ orderId: string; orderNo: string }>;
  /**
   * S3 A6: procurement's preview of the same bill runs first and names the lines that ask the cost rule; a line not yet shown
   * (or a choice not ready) answers `ask` with the questions and converts nothing; otherwise the bill goes with the answers.
   */
  toBill: (id: string, body: ConvertBillBody, actorId: string, costRules: { shown: readonly BillCostQuestion[]; choices: CostChoices }) => Promise<CostRuleRound<{ billRef: string | null; billStatus: string }>>;
  /** The created draft, to open in order entry. */
  loadOrder: (orderId: string) => Promise<OrderView>;
  requestProduct: (body: Omit<ProductRequestBody, 'source'> & { source: { documentId: string; lineNo: number } }, actorId: string) => Promise<{ requestNo: string; name: string }>;
  approveProduct: (id: string, body: { purchaseRate: number; sellingPrice: number; mrp: number | null; groupId?: string; note: string }, actorId: string) => Promise<{ name: string; sku: string | null }>;
  rejectProduct: (id: string, note: string, actorId: string) => Promise<void>;
  /** The requester's own waiting request: corrected (the scanned line stays), or taken back with an optional note. */
  updateProductRequest: (id: string, body: Omit<ProductRequestBody, 'source'>) => Promise<{ requestNo: string; name: string }>;
  withdrawProductRequest: (id: string, note?: string) => Promise<{ requestNo: string }>;
}

const atLeast3 = (text: string, what: string) => {
  if (text.trim().length < 3) throw new Error(`Give ${what} of at least 3 characters.`);
};

// What each scan write changes (liveCache.ts, 0.2.0 step 5-20a C3): the scan lists and the document, and what a conversion made (an
// order; a supplier bill and the receiving notes it bills) or an approved request made (an item). Never every live query
const SCAN: readonly LiveScope[] = ['scans'];
const SCAN_ORDER: readonly LiveScope[] = ['scans', 'orders'];
const SCAN_BILL: readonly LiveScope[] = ['scans', 'supplierBills', 'purchases'];
const SCAN_ITEM: readonly LiveScope[] = ['scans', 'items'];

function liveActions(refresh: LiveRefresh, named: NamedLoader): ScanActions {
  const after = async <T>(p: Promise<T>, scopes: readonly LiveScope[] = SCAN) => {
    const r = await p;
    refresh(scopes);
    return r;
  };
  return {
    upload: async (kind, file) => {
      if (!SCAN_TYPES.includes(file.type) && !/\.(jpe?g|png|webp|pdf)$/i.test(file.name)) throw new Error('Scan a JPEG, PNG or WebP photo, or a PDF.');
      if (file.size > MAX_SCAN_BYTES) throw new Error('Files up to 15 MB can be scanned: take the photo again at a lower resolution.');
      const r = await after((await loadLive()).uploadDocument(deskType(kind), file, file.name));
      return { id: r.id, scanNo: r.docNo, duplicate: r.duplicate, lines: null };
    },
    readAgain: async (id) => after((await loadLive()).processDocument(id)),
    discard: async (id, reason) => {
      atLeast3(reason, 'a reason');
      await after((await loadLive()).rejectDocument(id, reason));
    },
    toOrder: async (id, body) =>
      after(
        (await loadLive()).convertToOrder(id, {
          customerId: body.customerId,
          ...(body.priceLevel && { priceLevel: body.priceLevel }),
          deliveryRequired: body.deliveryRequired,
          paymentMode: body.paymentMode,
          lines: body.lines,
          skipped: body.skipped,
        }),
        SCAN_ORDER,
      ),
    toBill: async (id, body, _actorId, costRules) => {
      const live = await loadLive();
      return convertWithCostRules(
        body.bill.lines,
        costRules.shown,
        costRules.choices,
        async () => costQuestionsOf((await live.previewBill(body.bill)).lines),
        (lines) => after(live.convertToBill(id, { ...body, bill: { ...body.bill, lines } }), SCAN_BILL),
      );
    },
    loadOrder: async (orderId) => {
      return named(await (await loadLive()).getOrder(orderId), toOrderView);
    },
    requestProduct: async (body) => {
      const r = await after((await loadLive()).requestProduct({ ...body, shortCode: body.shortCode?.trim() ? body.shortCode.trim().toUpperCase() : null }));
      return { requestNo: r.requestNo, name: r.name };
    },
    approveProduct: async (id, body) => {
      const r = await after((await loadLive()).approveProduct(id, { purchaseRate: body.purchaseRate, sellingPrice: body.sellingPrice, mrp: body.mrp, ...(body.groupId && { groupId: body.groupId }), ...(body.note.trim() && { note: body.note.trim() }) }), SCAN_ITEM);
      return { name: r.name, sku: r.sku ?? null };
    },
    rejectProduct: async (id, note) => {
      atLeast3(note, 'a reason');
      await after((await loadLive()).rejectProduct(id, note));
    },
    updateProductRequest: async (id, body) => {
      const r = await after((await loadLive()).updateProductRequest(id, { ...body, shortCode: body.shortCode?.trim() ? body.shortCode.trim().toUpperCase() : null }));
      return { requestNo: r.requestNo, name: r.name };
    },
    withdrawProductRequest: async (id, note) => {
      const r = await after((await loadLive()).withdrawProductRequest(id, note));
      return { requestNo: r.requestNo };
    },
  };
}

export function useScanActions(): ScanActions {
  const qc = useQueryClient();
  // The directories are read when an order is loaded (useLookupsLoader), not when the screen opens
  const named = useLookupsLoader();
  return useMemo(() => liveActions(liveRefresh(qc), named), [qc, named]);
}
