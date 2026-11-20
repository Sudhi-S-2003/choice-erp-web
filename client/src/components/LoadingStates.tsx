// What a screen shows while its data is on the way (Stage 8): the shape of what is coming, never a blank page or a
// spinner in the middle of nothing, so nothing jumps when the rows land.
// - SkeletonTable: below 768 px the cards a list shows on phones; from 768 px a table card with its header band and rows,
//   columns in the table's own proportions (`widths`, as fr units).
// - SkeletonMetricGrid: the KPI tiles' boxes. SkeletonForm: a dialog's fields and buttons.
// - PageLoadingIndicator: a thin line along the top while a query reads again behind rows already shown (a page turn, a
//   refresh), after a short pause so a quick answer never flickers.
import { useIsFetching } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

/** A steady, uneven length per cell (55–95 %), so rows look like text rather than a grid of bars. */
const spread = (r: number, c: number) => 55 + ((r * 37 + c * 53) % 41);

function Bar({ className, width }: { className?: string; width?: string }) {
  return <span className={cx('block animate-pulse rounded bg-slate-200/80 motion-reduce:animate-none', className)} style={width ? { width } : undefined} />;
}

function Loading({ label }: { label: string }) {
  return <span className="sr-only">{label}</span>;
}

export interface SkeletonTableProps {
  columns: number;
  rows?: number;
  /** Each column's share of the width (fr units); default: the first column twice the others. */
  widths?: readonly number[];
  /** No phone cards (a table that stays a table on phones). */
  tableOnly?: boolean;
  label?: string;
  className?: string;
}

export function SkeletonTable({ columns, rows = 8, widths, tableOnly = false, label = 'Loading the list…', className }: SkeletonTableProps) {
  const cols = Array.from({ length: columns }, (_, c) => widths?.[c] ?? (c === 0 ? 2 : 1));
  const template = cols.map((w) => `minmax(0, ${w}fr)`).join(' ');
  return (
    <div role="status" aria-busy="true" className={className}>
      <Loading label={label} />
      {!tableOnly && (
        <ul aria-hidden className="space-y-2 md:hidden">
          {Array.from({ length: Math.min(rows, 5) }, (_, r) => (
            <li key={r} className="card p-4">
              <div className="flex items-center justify-between gap-3">
                <Bar className="h-4" width={`${30 + (r % 3) * 8}%`} />
                <Bar className="h-5 w-20 rounded-full" />
              </div>
              <Bar className="mt-3 h-3.5" width={`${spread(r, 1)}%`} />
              <div className="mt-3 flex items-center justify-between gap-3">
                <Bar className="h-3" width="40%" />
                <Bar className="h-4 w-16" />
              </div>
            </li>
          ))}
        </ul>
      )}
      <div aria-hidden className={cx('card overflow-hidden', !tableOnly && 'hidden md:block')}>
        <div className="table-head grid items-center gap-4 px-4 py-3" style={{ gridTemplateColumns: template }}>
          {cols.map((_, c) => (
            <Bar key={c} className="h-2.5 bg-slate-300/60" width={`${40 + ((c * 29) % 35)}%`} />
          ))}
        </div>
        {Array.from({ length: rows }, (_, r) => (
          <div key={r} className="grid min-h-[3.25rem] items-center gap-4 border-t border-slate-100 px-4 py-3" style={{ gridTemplateColumns: template }}>
            {cols.map((_, c) => (
              <div key={c} className="space-y-1.5">
                <Bar className="h-3" width={`${spread(r, c)}%`} />
                {c === 0 && <Bar className="h-2.5" width="45%" />}
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export function SkeletonMetricGrid({ count = 4, className }: { count?: number; className?: string }) {
  return (
    <div role="status" aria-busy="true" className={cx('grid gap-4 sm:grid-cols-2 xl:grid-cols-4', className)}>
      <Loading label="Loading the figures…" />
      {Array.from({ length: count }, (_, i) => (
        <div key={i} aria-hidden className="card flex items-start gap-3 p-4">
          <Bar className="h-10 w-10 shrink-0 rounded-xl" />
          <div className="min-w-0 flex-1 space-y-2 pt-0.5">
            <Bar className="h-3" width="55%" />
            <Bar className="h-6" width={`${50 + (i % 3) * 12}%`} />
            <Bar className="h-2.5" width="70%" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function SkeletonForm({ fields = 4, className }: { fields?: number; className?: string }) {
  return (
    <div role="status" aria-busy="true" className={cx('space-y-4', className)}>
      <Loading label="Loading the form…" />
      {Array.from({ length: fields }, (_, i) => (
        <div key={i} aria-hidden className="space-y-1.5">
          <Bar className="h-2.5" width={`${18 + (i % 3) * 7}%`} />
          <Bar className="h-9 rounded-xl" />
        </div>
      ))}
      <div aria-hidden className="flex justify-end gap-2 pt-2">
        <Bar className="h-9 w-24 rounded-xl" />
        <Bar className="h-9 w-32 rounded-xl" />
      </div>
    </div>
  );
}

/** Shown only after `delay` ms of `active`, so a quick answer never flashes the line. */
function useDelayed(active: boolean, delay: number) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!active) {
      setShown(false);
      return;
    }
    const t = setTimeout(() => setShown(true), delay);
    return () => clearTimeout(t);
  }, [active, delay]);
  return active && shown;
}

/**
 * A thin line at the top while data reads again behind what is shown.
 * `active` given: that query's own refetch, the line along the top of the box it sits in (the box needs `relative`).
 * `active` left out: any query reading again for data already on screen, fixed along the top of the window.
 */
export function PageLoadingIndicator({ active, delay = 250, className }: { active?: boolean; delay?: number; className?: string }) {
  // Only queries refreshing data already on screen; a first read shows its skeleton instead
  // Queries that poll on their own (a scan being read, the Tally queue, unread notices) would flash it all day: not those
  const refreshing = useIsFetching({ predicate: (q) => q.state.data !== undefined && !q.observers.some((o) => !!o.options.refetchInterval) }) > 0;
  const on = useDelayed(active ?? refreshing, delay);
  return (
    <div
      role="progressbar"
      aria-label="Updating"
      aria-hidden={!on}
      className={cx(
        'pointer-events-none overflow-hidden transition-opacity duration-200',
        active === undefined ? 'fixed inset-x-0 top-0 z-[90] h-0.5' : 'absolute inset-x-0 top-0 z-10 h-0.5 rounded-t-2xl',
        on ? 'opacity-100' : 'opacity-0',
        className,
      )}
    >
      <span className="block h-full w-1/3 animate-[page-loading_1.1s_ease-in-out_infinite] rounded-full bg-brand-500 motion-reduce:w-full motion-reduce:animate-none motion-reduce:opacity-60" />
    </div>
  );
}
