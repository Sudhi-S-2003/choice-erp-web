// The frame of every Godown page (0.5.0), so the ten look and behave alike at every size:
// - GodownPage: the header with the open godown, the title and one figure, over a sheet that grows to two columns on a computer.
// - WorkPane: a page with a form and a list. Side by side from 1024 px; one under the other on a phone, where the form may wait
//   behind a button so the day's list comes first (`collapsed`).
// - ListTabs: a page with more than one list shows one at a time. Equal tabs on one row at every width, each with its count.
// - Facts: a card's small facts, each kept whole when the line turns (a date never breaks in two).
// - PageBar: Previous and Next, only where there is a page to turn to.
// - CARDS: a list of cards, in two columns from 1024 px. Read across, so the first two are the first two to do.
import { Plus, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { GodownSwitch } from '../../components/GodownSwitch';
import { Pagination, type PaginationProps } from '../../components/Pagination';
import { Button, HeroStat, cx } from '../../components/ui';
import { MobileHeader, MobileSheet } from '../../layouts/Layouts';

export function GodownPage({ title, stat, children }: { title: string; stat?: { label: string; value: ReactNode }; children: ReactNode }) {
  return (
    <>
      <MobileHeader width="desk" subtitle={<GodownSwitch />} title={title} right={stat && <HeroStat label={stat.label} value={stat.value} />} />
      <MobileSheet desk>{children}</MobileSheet>
    </>
  );
}

export const CARDS = 'grid grid-cols-[minmax(0,1fr)] items-start gap-3 lg:grid-cols-2';

export interface ListTab<T extends string> {
  value: T;
  label: string;
  /** How many wait in it, in words ("12", "1,000+"); left out while it is not known. */
  count?: string | null;
}

/** `help`: one line under the tabs, on the list that is open. */
export function ListTabs<T extends string>({ label, tabs, value, onChange, help }: { label: string; tabs: readonly ListTab<T>[]; value: T; onChange: (v: T) => void; help?: ReactNode }) {
  return (
    <div className="mb-3 rounded-2xl bg-white p-1.5 shadow-card">
      <div role="group" aria-label={label} className="grid gap-1 sm:max-w-2xl" style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}>
        {tabs.map((t) => {
          const on = t.value === value;
          return (
            <button
              key={t.value}
              type="button"
              aria-pressed={on}
              onClick={() => onChange(t.value)}
              className={cx(
                'flex min-h-[52px] min-w-0 flex-col items-center justify-center rounded-xl px-1 py-1.5 text-center text-[13px] font-semibold leading-tight transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 sm:flex-row sm:gap-2 sm:px-3 sm:text-sm',
                on ? 'bg-brand-700 text-white' : 'text-slate-700 hover:bg-slate-100',
              )}
            >
              <span className="max-w-full break-words">{t.label}</span>
              {t.count && <span className={cx('mt-0.5 rounded-full px-1.5 text-xs leading-4 tabular-nums sm:mt-0', on ? 'bg-white/20' : 'bg-slate-100 text-slate-700')}>{t.count}</span>}
            </button>
          );
        })}
      </div>
      {help && <p className="px-2 pb-1 pt-2 text-sm text-slate-600">{help}</p>}
    </div>
  );
}

export function Facts({ of, className }: { of: readonly ReactNode[]; className?: string }) {
  return (
    <div className={cx('flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-slate-600', className)}>
      {of.map((fact, i) => !!fact && <span key={i} className="min-w-0 max-w-full break-words">{fact}</span>)}
    </div>
  );
}

/** Nothing to turn and nothing to choose (one short page): no bar. */
export function PageBar(props: PaginationProps) {
  const smallest = Math.min(...(props.pageSizeOptions ?? [10]), props.pageSize);
  if (props.page <= 1 && !props.more && props.total <= smallest) return null;
  return <Pagination {...props} />;
}

interface WorkPaneProps {
  /** The form; null for someone who may only look: the list then has the whole width. */
  form: ReactNode | null;
  list: ReactNode;
  /** On a phone the form waits behind this button. Left out, it is always shown, above the list. */
  collapsed?: { open: boolean; onToggle: () => void; label: string };
}

export function WorkPane({ form, list, collapsed }: WorkPaneProps) {
  if (!form) return <>{list}</>;
  const Icon = collapsed?.open ? X : Plus;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[minmax(0,1fr)_25rem] lg:items-start">
      <div className="lg:col-start-2 lg:row-start-1">
        {collapsed && (
          <Button size="lg" variant="secondary" className="w-full shadow-card lg:hidden" aria-expanded={collapsed.open} onClick={collapsed.onToggle}>
            <Icon className="h-5 w-5" aria-hidden /> {collapsed.open ? 'Close' : collapsed.label}
          </Button>
        )}
        {/* Hidden, not taken away: what was typed is still there when it opens again */}
        <div className={cx(collapsed && !collapsed.open && 'hidden lg:block', collapsed && 'max-lg:mt-3')}>{form}</div>
      </div>
      <div className="min-w-0 lg:col-start-1 lg:row-start-1">{list}</div>
    </div>
  );
}
