// The purchase desk's server pages and searches (review 19 Nov 2026: U5, U7, U10, U11, U14), beside the Stage 8 registers
// in ./usePagedLists.ts. Each reads one page with the service's own filters, keyed by every input of its call, and keeps the
// last answer on screen while the next loads. Pickers search the server by the text typed (SearchSelect passes it on once
// typing pauses), so no screen reads a whole master to fill a dropdown.
import { useEffect, useMemo, useState } from 'react';
import { toast } from '../store/toast';
import type { LiveItem } from '../api/masters';
import type { ApiBill, ApiIncoming, BillDates, ApiReorderRow, ApiSupplier, ApiSupplierLedgerPage, BillFilter, IncomingStageFilter, SupplierFilter } from '../api/procurement';
import { toBillView, toIncomingView, toReorderSuggestion, toSupplierLedger, toSupplierView, type IncomingView } from '../api/procurementViews';
import { toReceiptView } from '../api/billingViews';
import type { ApiReceiptListItem } from '../api/receivables';
import { receiptSearches, type ReceiptLookup } from '../api/receiptLookup';
import type { ReorderList } from '../domain/answers';
import type { BillView, SupplierLedger, SupplierView } from '../domain/payables';
import type { ReceiptView } from '../domain/views';
import { useItemSearch, useSourced } from './useApi';
import type { PageOf } from './usePagedLists';
import { totalOf } from '../api/paging';

const searchKey = (s: string | undefined) => s?.trim().slice(0, 100) ?? '';
/** Bill and due date ranges in a query key. */
const datesKey = (d: BillDates) => `${d.from ?? ''}~${d.to ?? ''}|${d.dueFrom ?? ''}~${d.dueTo ?? ''}`;

// ---------------------------------------------------------------- suppliers

/**
 * GET /purchase/suppliers: one page by code, `search` on name and code (contains) and GSTIN (exact), and a payables filter
 * on the server (the 19 Nov 2026 update: overdue, something payable, inter-state). `unsupported` when an older service refuses the
 * filter: the screen says so instead of showing an empty list.
 */
export const useSupplierPage = (q: { page: number; limit: number; search?: string; filter?: SupplierFilter | null; includeInactive?: boolean; enabled?: boolean }) =>
  useSourced<PageOf<SupplierView> & { unsupported: boolean }, { items: ApiSupplier[]; total: number; capped?: boolean; unsupported: boolean }>({
    route: 'GET /purchase/suppliers',
    key: ['suppliers-page', q.filter ?? 'all', !!q.includeInactive, searchKey(q.search), q.page, q.limit],
    live: (b, signal) => b.listSupplierPageFor({ page: q.page, limit: q.limit, search: q.search, filter: q.filter ?? null, includeInactive: q.includeInactive }, signal),
    adapt: (r) => ({ rows: r.items.map(toSupplierView), total: r.total, capped: r.capped, unsupported: r.unsupported }),
    enabled: q.enabled ?? true,
    keepPrevious: true,
  });

/**
 * A supplier picker: the first 50 suppliers by name matching `text`, and how many match in all; with `includeInactive`
 * deactivated ones too (bills, payments, history: never a new purchase order). Label them with supplierPick.
 */
export function useSupplierSearch(text: string, enabled = true, includeInactive = false) {
  const q = useSourced<{ rows: SupplierView[]; total: number; capped?: boolean }, { rows: ApiSupplier[]; total: number; capped?: boolean }>({
    route: 'GET /purchase/suppliers',
    key: ['supplier-search', searchKey(text), includeInactive],
    live: (b, signal) => b.searchSuppliers(text, signal, includeInactive),
    adapt: (r) => ({ rows: r.rows.map(toSupplierView), total: r.total, capped: r.capped }),
    enabled,
    keepPrevious: true,
  });
  return { rows: q.data?.rows ?? NO_SUPPLIERS, total: q.data?.total ?? 0, capped: q.data?.capped, loading: q.isFetching, error: q.error };
}
const NO_SUPPLIERS: SupplierView[] = [];

/** A supplier as a picker shows it, a deactivated one marked. */
export const supplierPick = (s: Pick<SupplierView, 'id' | 'code' | 'name' | 'city' | 'gstin' | 'active'>) => ({
  value: s.id,
  label: `${s.code} · ${s.name}${s.active ? '' : ' (inactive)'}`,
  hint: [s.city, s.gstin].filter(Boolean).join(' · '),
});

/** One supplier by id, in use or deactivated. */
export const useSupplierRecord = (id: string | null | undefined) =>
  useSourced<SupplierView, ApiSupplier>({
    route: 'GET /purchase/suppliers/:id',
    key: ['supplier-record', id],
    live: async (_b, signal) => (await import('../api/suppliers')).getSupplier(id!, signal),
    adapt: toSupplierView,
    enabled: !!id,
  });

/**
 * GET /purchase/suppliers/:id/ledger, one page, newest entries first (each with the running balance over the whole ledger).
 * The supplier, its open bills (the oldest 100) and the ageing come with every page; `total` counts every entry.
 */
export const useSupplierLedgerPage = (id: string | null | undefined, page: number, limit: number, range: { from: string; to: string } = { from: '', to: '' }) =>
  useSourced<SupplierLedger & { total: number; capped?: boolean }, ApiSupplierLedgerPage>({
    route: 'GET /purchase/suppliers/:id/ledger',
    key: ['supplier-ledger-page', id, range.from, range.to, page, limit],
    live: (b, signal) => b.getSupplierLedgerPage(id!, { page, limit, sortOrder: 'desc', from: range.from, to: range.to }, signal),
    adapt: (l) => ({ ...toSupplierLedger(l), ...totalOf(l.pagination) }),
    enabled: !!id,
    keepPrevious: true,
  });

// ---------------------------------------------------------------- supplier bills

/**
 * GET /payables/bills: one page of a filter (api/procurement.ts billFilterQuery: To pay and Overdue are the service's
 * `toPay` and `dueBefore`, the 19 Nov 2026 update), newest first, `search` on bill ref, supplier bill no. and supplier.
 * `unsupported` when an older service refuses those filters: the screen says so instead of showing an empty list.
 */
export const useBillPage = (q: { page: number; limit: number; filter: BillFilter; today: string; search?: string; enabled?: boolean } & BillDates) =>
  useSourced<PageOf<BillView> & { unsupported: boolean }, { items: ApiBill[]; total: number; capped?: boolean; unsupported: boolean }>({
    route: 'GET /payables/bills',
    key: ['supplier-bills-page', q.filter, q.filter === 'OVERDUE' ? q.today : '', searchKey(q.search), datesKey(q), q.page, q.limit],
    live: (b, signal) => b.findBillsFor({ page: q.page, limit: q.limit, filter: q.filter, today: q.today, search: q.search, from: q.from, to: q.to, dueFrom: q.dueFrom, dueTo: q.dueTo }, signal),
    lookups: true,
    adapt: (r, lookups) => ({ rows: r.items.map((x) => toBillView(x, lookups)), total: r.total, capped: r.capped, unsupported: r.unsupported }),
    enabled: q.enabled ?? true,
    keepPrevious: true,
  });

/** How many bills a filter and search hold (one row asked for, its `totalItems` read); null where an older service lacks the filter. */
export const useBillCount = (filter: BillFilter, today: string, search?: string, dates: BillDates = {}) =>
  useSourced<number | null, number | null>({
    route: 'GET /payables/bills',
    key: ['supplier-bills-count', filter, filter === 'OVERDUE' ? today : '', searchKey(search), datesKey(dates)],
    live: async (b, signal) => {
      const r = await b.findBillsFor({ page: 1, limit: 1, filter, today, search, ...dates }, signal);
      return r.unsupported ? null : r.total;
    },
    adapt: (n) => n,
    keepPrevious: true,
  });

// ---------------------------------------------------------------- the sister company's invoices

/** GET /purchase/incoming: one page of one stage, newest invoice first. */
export const useIncomingPage = (q: { page: number; limit: number; stage: IncomingStageFilter; from?: string; to?: string }) =>
  useSourced<PageOf<IncomingView>, { items: ApiIncoming[]; total: number; capped: boolean }>({
    route: 'GET /purchase/incoming',
    key: ['incoming-page', q.stage, q.from ?? '', q.to ?? '', q.page, q.limit],
    live: async (b, signal) => {
      const r = await b.listIncomingPage({ page: q.page, limit: q.limit, stage: q.stage, from: q.from, to: q.to }, signal);
      return { items: r.items, ...totalOf(r.pagination) };
    },
    adapt: (r) => ({ rows: r.items.map(toIncomingView), total: r.total, capped: r.capped }),
    keepPrevious: true,
  });

/** How many invoices one stage holds (the chips). */
export const useIncomingCount = (stage: IncomingStageFilter) =>
  useSourced<number | null, number | null>({
    route: 'GET /purchase/incoming',
    key: ['incoming-count', stage],
    live: async (b, signal) => (await b.listIncomingPage({ page: 1, limit: 1, stage }, signal)).pagination.totalItems,
    adapt: (n) => n,
  });

// ---------------------------------------------------------------- reorder

/** Low stock to reorder (up to 500 rows) and how many items are at or below their reorder level in all. */
export const useReorderCounted = () =>
  useSourced<{ rows: ReorderList; total: number; capped?: boolean }, { items: ApiReorderRow[]; total: number; capped?: boolean }>({
    route: 'GET /inventory/reorder-list',
    key: ['reorder-list', 'counted'],
    live: (b, signal) => b.getReorderListCounted(signal),
    adapt: (r) => ({ rows: r.items.map(toReorderSuggestion), total: r.total, capped: r.capped }),
  });

// ---------------------------------------------------------------- the item picker

/** What a purchase line needs to know of an item: from the item search, a saved PO line or the reorder list. */
export interface ItemPick {
  id: string;
  name: string;
  sku: string;
  brand: string;
  shortCode: string | null;
  hsnCode: string;
  primaryUom: string;
  uomPrecision: number;
  gstRate: number;
  lastPurchaseRate: number;
  /** Unknown (null) for an item read from a saved line rather than the catalogue. */
  totalAvailable: number | null;
}

export const itemPickOf = (i: LiveItem): ItemPick => ({
  id: i.id,
  name: i.name,
  sku: i.sku,
  brand: i.brand ?? '',
  shortCode: i.shortCode ?? null,
  hsnCode: i.hsnCode ?? '',
  primaryUom: i.primaryUom,
  uomPrecision: i.uomPrecision,
  gstRate: i.gstRate,
  lastPurchaseRate: i.lastPurchaseRate ?? 0,
  totalAvailable: i.stock.totalAvailable,
});

/** An item picker: the first 50 items matching `text` (name, SKU, brand, HSN or 3-letter code), and how many match in all. */
export function useItemPicker(text: string, enabled = true) {
  const q = useItemSearch(text, enabled);
  const rows = useMemo(() => (q.data?.rows ?? []).map(itemPickOf), [q.data]);
  return { rows, total: q.data?.total ?? 0, capped: q.data?.capped, loading: q.isFetching, error: q.error };
}

// ---------------------------------------------------------------- one receipt

/**
 * A receipt opened from a report row or a log entry: `open` it with what the row knows, `receipt` is the receipt once read.
 * One that cannot be found or read says so and closes, rather than a click that does nothing.
 */
export function useReceiptOpener() {
  const [lookup, setLookup] = useState<ReceiptLookup | null>(null);
  const q = useReceiptById(lookup);
  const failed = !!lookup && !q.isFetching && (q.error != null || (q.isFetched && q.data === null));
  const why = q.error?.message;
  useEffect(() => {
    if (!failed) return;
    toast.warning(why ? `The receipt could not be read. ${why}` : 'That receipt could not be found in this book.');
    setLookup(null);
  }, [failed, why]);
  return { open: setLookup, close: () => setLookup(null), receipt: lookup && q.data?.id === lookup.id ? q.data : null };
}

/**
 * One receipt by id (U11): GET /receivables/receipts/:id; null when the book has none. From an older
 * service (no such route) it is found by its customer and day (api/receiptLookup.ts), as before.
 */
export const useReceiptById = (q: ReceiptLookup | null) =>
  useSourced<ReceiptView | null, ApiReceiptListItem | null>({
    route: 'GET /receivables/receipts/:id',
    key: ['receipt', q?.id ?? '', q?.customerId ?? '', q?.at ?? ''],
    live: (b, signal) => b.findReceipt(q!.id, receiptSearches(q!), signal),
    lookups: true,
    adapt: (r, lookups) => (r ? toReceiptView(r, lookups) : null),
    enabled: !!q?.id,
  });
