// Web 0.1.0 (26 Nov 2026), analytics-reporting-service: the activity log's catalogue and the day-end figures. Read from
// activity.controller.ts / activity-catalog.ts and dashboard.controller.ts / snapshot.service.ts that day.
// - GET /activity/areas (audit:trail_view): the areas and the actions the log can show, with their labels; each action
//   belongs to one area. The log filters on one area and one action (GET /activity `area`, `action`).
// - GET /analytics/snapshots (reports:executive_dashboard): the figures kept at each day's end (23:30 on the business
//   clock), because as-of-now figures cannot be rebuilt later. Newest day first, DONE rows only. Filters: `reportType` (one
//   of KPIS, AGEING, PAYABLES, MARGIN, STOCK_VALUE) and `from`/`to` (business dates). MARGIN and STOCK_VALUE are cost and
//   need pricing:cost_view or reports:margin_view: asked for without it, 400 FILTER_NOT_SUPPORTED; with no type they are
//   simply left out. Each row's `payload` is the day's dashboard figures of that type (the dashboard's own shapes), read
//   here loosely: an older row may lack a newer figure, and a missing figure shows as nothing, never as zero.
// Paths from ./endpoints.ts.
import { z } from 'zod';
import { request } from './client';
import { ENDPOINTS } from './endpoints';
import { PageMetaSchema, totalOf } from './paging';

// ---------------------------------------------------------------- the activity log's catalogue

const AreasSchema = z.object({
  areas: z.array(z.object({ key: z.string(), label: z.string() })),
  actions: z.array(z.object({ action: z.string(), label: z.string(), area: z.string() })),
});
export type ApiActivityCatalogue = z.infer<typeof AreasSchema>;

/** GET /activity/areas: the areas and actions in the service's own words. */
export const getActivityAreas = (signal?: AbortSignal) => request(ENDPOINTS.screens010.activityAreas, { signal, schema: AreasSchema });

/** The actions to offer for an area (every action when no area is chosen), by label. */
export function actionsOf(catalogue: ApiActivityCatalogue | undefined, area: string | undefined): { action: string; label: string }[] {
  if (!catalogue) return [];
  return catalogue.actions.filter((a) => !area || a.area === area).sort((a, b) => a.label.localeCompare(b.label, 'en-IN'));
}

// ---------------------------------------------------------------- day-end figures

export const SNAPSHOT_TYPES = ['KPIS', 'AGEING', 'PAYABLES', 'MARGIN', 'STOCK_VALUE'] as const;
export type SnapshotType = (typeof SNAPSHOT_TYPES)[number];
/** The types built from cost: shown only to a person who may see cost. */
export const COST_SNAPSHOT_TYPES: readonly SnapshotType[] = ['MARGIN', 'STOCK_VALUE'];
export const SNAPSHOT_LABEL: Record<SnapshotType, string> = {
  KPIS: 'Day figures',
  AGEING: 'Customer dues by age',
  PAYABLES: 'Supplier dues',
  MARGIN: 'Margin',
  STOCK_VALUE: 'Stock value',
};

const SnapshotSchema = z.object({
  id: z.string(),
  snapshotDate: z.string(),
  reportType: z.string(),
  /** NET (credit notes taken off) or GROSS (rows from before that), for the types with sales; null for the others. */
  salesBasis: z.enum(['NET', 'GROSS']).nullish(),
  payload: z.unknown(),
  asOf: z.string().nullish(),
});
export type ApiSnapshot = z.infer<typeof SnapshotSchema>;
const SnapshotPageSchema = z.object({ items: z.array(SnapshotSchema), pagination: PageMetaSchema });

export interface SnapshotFilters {
  reportType?: SnapshotType | '';
  from?: string;
  to?: string;
}

/** The query the service takes: only what is set. */
export const snapshotQuery = (f: SnapshotFilters, page: number, limit: number) => ({
  page: Math.max(1, page),
  limit: Math.min(Math.max(1, limit), 100),
  reportType: f.reportType || undefined,
  from: f.from || undefined,
  to: f.to || undefined,
});

/** GET /analytics/snapshots: one page, newest day first. */
export async function listSnapshots(f: SnapshotFilters, page: number, limit: number, signal?: AbortSignal) {
  const r = await request(ENDPOINTS.screens010.snapshots, { query: snapshotQuery(f, page, limit), signal, schema: SnapshotPageSchema });
  return { rows: r.items, ...totalOf(r.pagination) };
}

// ---------------------------------------------------------------- a day's figures in words
// Each type's payload is the dashboard's part of that day (snapshot.service.ts payload()). Only the figures named here are
// shown; each is read on its own, so one missing figure never hides the rest.

/** One figure of a day: an amount (₹), a count, or a percentage. */
export interface SnapshotFigure {
  label: string;
  value: number;
  kind: 'amount' | 'count' | 'pct';
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const obj = (v: unknown): Record<string, unknown> | null => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const at = (v: unknown, ...path: string[]): unknown => path.reduce<unknown>((o, k) => obj(o)?.[k], v);

function figures(spec: readonly [string, SnapshotFigure['kind'], ...string[]][], payload: unknown): SnapshotFigure[] {
  const out: SnapshotFigure[] = [];
  for (const [label, kind, ...path] of spec) {
    const value = num(at(payload, ...path));
    if (value !== null) out.push({ label, value, kind });
  }
  return out;
}

/** A list in the payload (ageing buckets, godowns): label and amount of each, the ones that read. */
function listFigures(list: unknown, label: (o: Record<string, unknown>) => unknown, value: (o: Record<string, unknown>) => unknown): SnapshotFigure[] {
  if (!Array.isArray(list)) return [];
  return list.flatMap((o) => {
    const row = obj(o);
    const l = row ? label(row) : null;
    const v = row ? num(value(row)) : null;
    return typeof l === 'string' && v !== null ? [{ label: l, value: v, kind: 'amount' as const }] : [];
  });
}

/** The headline figures of one day-end row, by its type. */
export function snapshotFigures(type: string, payload: unknown): SnapshotFigure[] {
  switch (type) {
    case 'KPIS':
      return figures(
        [
          ['Sales', 'amount', 'kpis', 'salesToday'],
          ['Invoices', 'count', 'kpis', 'invoicesToday'],
          ['Returns', 'amount', 'kpis', 'returnsToday'],
          ['Collected', 'amount', 'kpis', 'collectionsToday'],
          ['Receipts', 'count', 'kpis', 'receiptsToday'],
          ['Sales this month', 'amount', 'kpis', 'salesMtd'],
          ['Customers owe', 'amount', 'kpis', 'receivables'],
          ['Overdue', 'amount', 'kpis', 'overdue'],
          ['Customers overdue', 'count', 'kpis', 'overdueCustomers'],
          ['Office cash', 'amount', 'cash', 'officeBalance'],
          ['Cash in the drawer', 'amount', 'cash', 'inDrawer'],
          ['Paid to the MD', 'amount', 'cash', 'toMd'],
          ['Cash with drivers', 'amount', 'fleet', 'cashWithDrivers'],
          ['Cash with collectors', 'amount', 'fleet', 'cashWithCollectors'],
          ['Trips closed', 'count', 'fleet', 'tripsClosedToday'],
          ['Km driven', 'count', 'fleet', 'kmToday'],
        ],
        payload,
      );
    case 'AGEING':
      return listFigures(at(payload, 'ageing'), (o) => o.label, (o) => o.amount);
    case 'PAYABLES':
      return [
        ...figures(
          [
            ['Owed to suppliers', 'amount', 'payables'],
            ['Overdue', 'amount', 'payablesOverdue'],
            ['Suppliers overdue', 'count', 'overdueSuppliers'],
          ],
          payload,
        ),
        ...listFigures(at(payload, 'payablesAgeing'), (o) => o.label, (o) => o.amount),
      ];
    case 'MARGIN':
      return figures(
        [
          ['Sales', 'amount', 'marginToday', 'revenue'],
          ['Cost', 'amount', 'marginToday', 'cost'],
          ['Margin', 'amount', 'marginToday', 'margin'],
          ['Margin %', 'pct', 'marginToday', 'pct'],
          ['Margin this month', 'amount', 'marginMtd', 'margin'],
          ['Margin % this month', 'pct', 'marginMtd', 'pct'],
        ],
        payload,
      );
    case 'STOCK_VALUE':
      return listFigures(at(payload, 'godowns'), (o) => obj(o.godown)?.name, (o) => o.stockValue);
    default:
      return [];
  }
}
