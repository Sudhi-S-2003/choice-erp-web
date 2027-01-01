// Web 0.1.0 (26 Nov 2026): day-end figures, GET /analytics/snapshots (reports:executive_dashboard). The figures analytics
// keeps at each day's end (23:30 on the business clock), because as-of-now figures (what customers owed, the stock's value)
// cannot be worked out again later: the day's sales and cash, customer dues by age, supplier dues, and, for a person who may
// see cost (pricing:cost_view or reports:margin_view), the margin and the stock value. Newest day first.
// Filters go to the service and live in the address (?type=&from=&to=). Each day is a card with its figures; a figure the
// row does not hold shows as nothing, never as zero (api/snapshots.ts snapshotFigures).
// Renders: a filter change re-renders this page and the new page's cards; each card is memoized on its row, and its figures
// are worked out once per row (useMemo), so a refetch that brings the same rows redraws nothing.
import { CalendarClock, Info } from 'lucide-react';
import { memo, useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { COST_SNAPSHOT_TYPES, SNAPSHOT_LABEL, SNAPSHOT_TYPES, snapshotFigures, type ApiSnapshot, type SnapshotFigure, type SnapshotType } from '../../api/snapshots';
import { DESK_ACCESS } from '../../auth/deskAccess';
import type { DateRange } from '../../components/DateRangeField';
import { LoadFailed } from '../../components/messages';
import { SearchFilterBar } from '../../components/SearchFilterBar';
import { Badge, EmptyState, PageHeader, PageLoadingIndicator, Pagination, ResultsRegion, SkeletonTable } from '../../components/ui';
import { oneOf, rangeParam, withParam, withRange } from '../../domain/listParams';
import { useActor } from '../../hooks/useActor';
import { useKeysetPages, useLearnNext } from '../../hooks/useKeysetPages';
import { useSnapshotPage } from '../../hooks/useScreens010';
import { countText, formatINR } from '../../lib/format';
import { businessToday, formatBusinessDate, formatInstant } from '../../lib/time';

const PAGE_SIZES = [10, 25, 50] as const;

export default function DayEndFigures() {
  const [params, setParams] = useSearchParams();
  const actor = useActor();
  const seesCost = actor.can(DESK_ACCESS.snapshotCost);
  // The types this person may ask for: the cost ones only with cost (the service refuses them otherwise)
  const types = useMemo(() => SNAPSHOT_TYPES.filter((t) => seesCost || !COST_SNAPSHOT_TYPES.includes(t)), [seesCost]);
  // The bar puts "Every kind" first
  const typeOptions = useMemo(() => types.map((t) => ({ value: t, label: SNAPSHOT_LABEL[t] })), [types]);
  const reportType = oneOf(params, 'type', types);
  const { from, to } = rangeParam(params);
  const filters = useMemo(() => ({ reportType, from, to }), [reportType, from, to]);
  const pager = useKeysetPages(JSON.stringify(filters), 10);
  const { data, error, isLoading, isFetching, isPlaceholderData, refetch } = useSnapshotPage(filters, { cursor: pager.cursor, limit: pager.pageSize });
  useLearnNext(pager, data, !isPlaceholderData);
  const { total, capped } = pager.count(data);
  const refreshing = isFetching && !isLoading;

  const setType = useCallback((v: string) => setParams((p) => withParam(p, 'type', v), { replace: true }), [setParams]);
  const setRange = useCallback((r: DateRange) => setParams((p) => withRange(p, r), { replace: true }), [setParams]);
  const clear = useCallback(() => setParams({}, { replace: true }), [setParams]);
  const rangeValue = useMemo(() => ({ from, to }), [from, to]);
  const filtered = !!(reportType || from || to);
  const rows = data?.rows ?? [];

  return (
    <div className="space-y-4">
      <PageHeader eyebrow="Management" title="Day-end figures" subtitle="The figures kept at the end of each day, as they stood then. Newest day first." />
      <div className="flex items-start gap-2.5 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
        <span>
          Kept at 23:30 each day, because what customers owed or what the stock was worth on a past day cannot be worked out again later. The dashboard shows today; these show the days gone.
          {!seesCost && ' Margin and stock value are kept too, for those who may see cost.'}
        </span>
      </div>

      {/* The shared filter bar (27 Nov 2026; a card of its own before), with the count and "Clear filters" under it */}
      <SearchFilterBar
        filters={[{ id: 'type', label: 'Kind of figures', value: reportType, onChange: setType, allLabel: 'Every kind', options: typeOptions }]}
        dates={[{ id: 'day', label: 'Day', value: rangeValue, onChange: setRange, max: businessToday() }]}
        count={data ? { total, capped, noun: ['day-end record', 'day-end records'] } : undefined}
        onClear={clear}
        keysName="Day-end figures"
      />

      <ResultsRegion aria-busy={refreshing || undefined}>
        {error && !data ? (
          <LoadFailed error={error} onRetry={refetch} what="the day-end figures" />
        ) : !data ? (
          <SkeletonTable columns={4} rows={6} tableOnly label="Loading the day-end figures…" />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={CalendarClock}
            title={filtered ? 'No day-end figures for these filters' : 'No day-end figures yet'}
            description={filtered ? 'Nothing was kept for this kind or these days. Try a wider range, or clear the filters.' : 'The first are kept tonight at 23:30, and every night after.'}
            {...(filtered ? { actionLabel: 'Clear filters', onAction: clear } : {})}
          />
        ) : (
          <div className="relative space-y-3">
            <PageLoadingIndicator active={refreshing} />
            {error && <LoadFailed error={error} onRetry={refetch} what="the latest figures" />}
            <p className="text-xs text-slate-600">
              <b className="text-slate-800">{countText(total ?? data.rows.length, capped)}</b> kept, newest day first
            </p>
            <ul className="grid grid-cols-[minmax(0,1fr)] gap-3 xl:grid-cols-2" aria-label="Day-end figures">
              {rows.map((r) => (
                <SnapshotCard key={r.id} row={r} />
              ))}
            </ul>
            <Pagination {...pager.bar(data, refreshing)} pageSizeOptions={PAGE_SIZES} noun="days" />
          </div>
        )}
      </ResultsRegion>
    </div>
  );
}

const figureText = (f: SnapshotFigure) => (f.kind === 'amount' ? formatINR(f.value) : f.kind === 'pct' ? `${f.value.toLocaleString('en-IN', { maximumFractionDigits: 1 })}%` : f.value.toLocaleString('en-IN'));
const typeLabel = (t: string) => SNAPSHOT_LABEL[t as SnapshotType] ?? t;

const SnapshotCard = memo(function SnapshotCard({ row }: { row: ApiSnapshot }) {
  const figures = useMemo(() => snapshotFigures(row.reportType, row.payload), [row.reportType, row.payload]);
  return (
    <li className="card space-y-3 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="font-display text-base font-semibold text-slate-900">{formatBusinessDate(row.snapshotDate)}</div>
          <div className="text-xs text-slate-500">{row.asOf ? `Kept ${formatInstant(row.asOf)}` : 'Kept at the day’s end'}</div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Badge tone="indigo">{typeLabel(row.reportType)}</Badge>
          {row.salesBasis === 'GROSS' && <Badge tone="amber">Sales before credit notes</Badge>}
        </div>
      </div>
      {figures.length === 0 ? (
        <p className="text-sm text-slate-600">This day holds no figure this screen can show.</p>
      ) : (
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3">
          {figures.map((f) => (
            <div key={f.label} className="min-w-0">
              <dt className="text-xs text-slate-500">{f.label}</dt>
              <dd className="break-words text-sm font-semibold tabular-nums text-slate-900">{figureText(f)}</dd>
            </div>
          ))}
        </dl>
      )}
    </li>
  );
});
