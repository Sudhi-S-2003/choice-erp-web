// Web 0.1.0 (26 Nov 2026): the reads of the screens added for the routes the web had no screen for. Each goes through
// useSourced (asked only with the route's permission, keyed under LIVE so writes refresh it by target, liveCache.ts), with
// its filters in the query key and the previous page kept on screen while the next one loads.
import { listDiscrepancies, lookupItem, type ApiDiscrepancy, type ApiItemLookup, type DiscrepancyFilters } from '../api/godownLookups';
import { toOrderInvoices } from '../api/invoiceParts';
import { listOrders, type ApiOrderSummary } from '../api/orders';
import { findBills } from '../api/procurement';
import { totalOf } from '../api/paging';
import { getActivityAreas, listSnapshots, type ApiActivityCatalogue, type ApiSnapshot, type SnapshotFilters } from '../api/snapshots';
import type { SelectOption } from '../components/SearchSelect';
import { formatBusinessDate } from '../lib/time';
import { getStaffAuditPage, type ApiStaffAuditRow, type StaffAuditFilters } from '../api/staffAudit';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { resequenceTrip } from '../api/logistics';
import { resolveVariables, type ApiResolvedValues, type TemplateAudience } from '../api/email';
import { invoiceNos } from '../domain/orderInvoices';
import { sequenceStops } from '../domain/stopOrder';
import { toast } from '../store/toast';
import { invalidateLive } from './liveCache';
import { useSourced } from './useApi';
import type { PageOf } from './usePagedLists';
import { cursorPageOf, type CursorPageOf, type ServerListQuery } from './useServerList';
import { docNoText } from '../lib/docNo';

/** GET /activity/areas (audit:trail_view): the activity log's areas and actions in the service's words. */
export const useActivityCatalogue = () =>
  useSourced<ApiActivityCatalogue, ApiActivityCatalogue>({
    route: 'GET /activity/areas',
    key: ['activity-areas'],
    live: (_b, signal) => getActivityAreas(signal),
    adapt: (r) => r,
  });

/** GET /analytics/snapshots (reports:executive_dashboard): one page of day-end figures with the address bar's filters. */
export const useSnapshotPage = (f: SnapshotFilters, page: number, limit: number) =>
  useSourced<PageOf<ApiSnapshot>, PageOf<ApiSnapshot>>({
    route: 'GET /analytics/snapshots',
    key: ['snapshots', f.reportType ?? '', f.from ?? '', f.to ?? '', page, limit],
    live: (_b, signal) => listSnapshots(f, page, limit, signal),
    adapt: (r) => r,
    keepPrevious: true,
    noRetry: true,
  });

/**
 * GET /staff/audit (audit:trail_view): one page by cursor with the address bar's filters (0.2.0 step 2a-2): page 1 neither a page
 * nor a cursor (it counts), a later page its cursor only; by the time, newest first unless asked.
 */
export const useStaffAuditPage = (f: StaffAuditFilters, q: ServerListQuery<'createdAt'>) =>
  useSourced<CursorPageOf<ApiStaffAuditRow>, Awaited<ReturnType<typeof getStaffAuditPage>>>({
    route: 'GET /staff/audit',
    key: ['staff-audit', f.actorId ?? '', f.action ?? '', f.from ?? '', f.to ?? '', q.sortOrder, q.cursor ?? '', q.limit],
    live: (_b, signal) => getStaffAuditPage(f, { cursor: q.cursor, limit: q.limit, sortOrder: q.sortOrder }, signal),
    adapt: (r) => cursorPageOf(r, (x) => x),
    keepPrevious: true,
    noRetry: true,
  });

/** A record found for a scan to link to: the option, and how many matched in all. */
export interface FoundRecords {
  options: SelectOption[];
  total: number;
  capped: boolean;
}

const orderOption = (o: ApiOrderSummary): SelectOption => ({ value: o.id, label: `${o.orderNo} · ${o.customerName}`, hint: [invoiceNos({ invoiceNo: o.invoiceNo, ...toOrderInvoices(o.invoices) }), o.status.replace(/_/g, ' ').toLowerCase()].filter(Boolean).join(' · ') });

/** GET /orders?search= (order:read): the 20 newest orders matching the words, for scan review's link (SearchSelect waits 250 ms). */
export const useOrderFinder = (text: string, enabled: boolean) =>
  useSourced<FoundRecords, { items: ApiOrderSummary[]; total: number; capped: boolean }>({
    route: 'GET /orders',
    key: ['link-order-search', text.trim()],
    live: async (_b, signal) => {
      const r = await listOrders({ page: 1, limit: 20, search: text.trim() || undefined, sortBy: 'createdAt', sortOrder: 'desc' }, signal);
      return { items: r.items, total: r.pagination.totalItems ?? r.items.length, capped: 'totalCapped' in r.pagination && r.pagination.totalCapped === true };
    },
    adapt: (r) => ({ options: r.items.map(orderOption), total: r.total, capped: r.capped }),
    enabled,
    keepPrevious: true,
  });

/** GET /payables/bills?search= (bill ref, supplier bill no., supplier): the first 20, for scan review's link. */
export const useBillFinder = (text: string, enabled: boolean) =>
  useSourced<FoundRecords, Awaited<ReturnType<typeof findBills>>>({
    route: 'GET /payables/bills',
    key: ['link-bill-search', text.trim()],
    live: (_b, signal) => findBills({ page: 1, limit: 20, search: text.trim() || undefined }, signal),
    adapt: (r) => ({
      options: r.items.map((b) => ({ value: b.id, label: `${docNoText(b.billRef)} · ${b.supplier.name}`, hint: `${b.supplierBillNo} · ${formatBusinessDate(b.billDate)}` })),
      ...totalOf(r.pagination),
    }),
    enabled,
    keepPrevious: true,
  });

/**
 * GET /inventory/discrepancies: one page of the pick discrepancy log with the address bar's filters, by cursor (0.2.0 step
 * 2a-2: page 1 neither a page nor a cursor, a later page its cursor only; by the time checked, newest first unless asked).
 */
export const useDiscrepancyLog = (f: DiscrepancyFilters, q: ServerListQuery<'verifiedAt'>) =>
  useSourced<CursorPageOf<ApiDiscrepancy>, CursorPageOf<ApiDiscrepancy>>({
    route: 'GET /inventory/discrepancies',
    key: ['pick-discrepancies', f.reason ?? '', f.godownId ?? '', f.search ?? '', f.from ?? '', f.to ?? '', q.sortOrder, q.cursor ?? '', q.limit],
    live: (_b, signal) => listDiscrepancies(f, { cursor: q.cursor, limit: q.limit, sortOrder: q.sortOrder }, signal),
    adapt: (r) => r,
    keepPrevious: true,
    noRetry: true,
  });

/** GET /inventory/items/lookup: the item a scanned or typed code names (null: none), asked once per code looked up. */
export const useItemLookup = (code: string, godownId?: string) =>
  useSourced<ApiItemLookup | null, ApiItemLookup | null>({
    route: 'GET /inventory/items/lookup',
    key: ['item-lookup', code, godownId ?? ''],
    live: (_b, signal) => lookupItem(code, godownId, signal),
    adapt: (r) => r,
    enabled: !!code,
    noRetry: true,
  });

/**
 * PUT /dispatch/trips/:id/sequence: the trip's stops in the order given (numbered from 1). Refreshes the trips after
 * (liveCache.ts `trips`: the boards, the trip, the driver's run sheet), as the other trip writes do; a refusal shows the service's sentence.
 */
export function useTripSequence() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { tripId: string; orderIds: readonly string[]; reason?: string }) => resequenceTrip(v.tripId, sequenceStops(v.orderIds), v.reason),
    onSuccess: () => void invalidateLive(qc, 'trips'),
    onError: (e: Error) => toast.error(e),
  });
}

/** POST /email/variables/resolve: a chosen recipient's system values, asked once per recipient chosen (a read, so cached). */
export const useResolvedValues = (audience: TemplateAudience, recipientId: string) =>
  useSourced<ApiResolvedValues, ApiResolvedValues>({
    route: 'POST /email/variables/resolve',
    key: ['email-resolved-values', audience, recipientId],
    live: (_b, signal) => resolveVariables(audience, recipientId, signal),
    adapt: (r) => r,
    enabled: !!recipientId,
    noRetry: true,
  });
