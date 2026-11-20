// One figure with its title: the KPI cards on the dashboards, the summaries over a list, the small figures inside a card.
// It replaces ui.tsx's KpiTile (`variant="tile"`) and Stat (`variant="stat"`) and billing's Figure (`variant="inline"`)
// as screens move onto the API, with the same looks, so nothing shifts when they do.
import type { ReactNode } from 'react';
import { MetricValue } from './MetricValue';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

type Tone = 'default' | 'rose' | 'emerald' | 'amber';
type Accent = 'brand' | 'emerald' | 'amber' | 'rose' | 'teal' | 'violet';

export interface StatMetricProps {
  title: ReactNode;
  value: ReactNode;
  /** A line under the value: a comparison, a count, what the figure covers. */
  subtext?: ReactNode;
  /** The tile's icon (lucide-react, never an emoji). */
  icon?: ReactNode;
  /** `tile`: a card with an icon (dashboards). `stat`: a header summary. `inline`: a small figure inside a card. */
  variant?: 'tile' | 'stat' | 'inline';
  /** The value's colour, for a figure that needs attention. */
  tone?: Tone;
  /** The tile icon's colour. */
  accent?: Accent;
  /** A tile that opens its detail becomes a button. */
  onClick?: () => void;
  className?: string;
}

const VALUE_TONE: Record<Tone, string> = { default: 'text-slate-900', rose: 'text-rose-600', emerald: 'text-emerald-600', amber: 'text-amber-600' };
const CHIP: Record<Accent, string> = {
  brand: 'bg-brand-50 text-brand-600',
  emerald: 'bg-emerald-50 text-emerald-600',
  amber: 'bg-amber-50 text-amber-600',
  rose: 'bg-rose-50 text-rose-600',
  teal: 'bg-teal-50 text-teal-600',
  violet: 'bg-violet-50 text-violet-600',
};

export function StatMetric({ title, value, subtext, icon, variant = 'tile', tone = 'default', accent = 'brand', onClick, className }: StatMetricProps) {
  if (variant === 'inline')
    return (
      <div className={cx('metric min-w-0', className)}>
        <div className="text-[11px] text-slate-500">{title}</div>
        <MetricValue value={value} size="sm" className={cx('font-semibold', VALUE_TONE[tone])} />
        {subtext && <div className="text-[11px] text-slate-500">{subtext}</div>}
      </div>
    );

  if (variant === 'stat')
    return (
      <div className={cx('metric min-w-0', className)}>
        <div className="text-label-sm font-medium uppercase tracking-wider text-slate-500">{title}</div>
        <MetricValue value={value} size="md" className={cx('mt-0.5 font-semibold', VALUE_TONE[tone])} />
        {subtext && <div className="text-label-sm text-slate-500">{subtext}</div>}
      </div>
    );

  const body = (
    <>
      {icon && (
        <span className={cx('metric-icon flex h-10 w-10 shrink-0 items-center justify-center rounded-xl', CHIP[accent])} aria-hidden>
          {icon}
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="block text-label-md font-medium text-slate-500">{title}</span>
        <MetricValue value={value} size="lg" withIcon={!!icon} className={cx('mt-0.5 font-display font-bold', VALUE_TONE[tone])} />
        {subtext && <span className="mt-0.5 block text-xs text-slate-500">{subtext}</span>}
      </span>
    </>
  );
  const tile = 'metric card flex min-w-0 items-start gap-3 p-4 text-left';
  return onClick ? (
    <button
      type="button"
      onClick={onClick}
      className={cx(tile, 'w-full transition hover:-translate-y-0.5 hover:shadow-lift focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500', className)}
    >
      {body}
    </button>
  ) : (
    <div className={cx(tile, className)}>{body}</div>
  );
}

/**
 * A row of tiles that follows the room it has, not the window (index.css .metric-grid): one column, then two, then all
 * `columns` of them once each tile has room, so a sidebar never squeezes four tiles into a laptop's width.
 */
export function StatMetricGrid({ children, columns = 4, className }: { children: ReactNode; columns?: 2 | 3 | 4 | 5 | 6; className?: string }) {
  return (
    <div className={cx('metric-grid-wrap', className)}>
      <div className="metric-grid" data-cols={columns}>
        {children}
      </div>
    </div>
  );
}
