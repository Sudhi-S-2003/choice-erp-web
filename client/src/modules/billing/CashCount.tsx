// Counting notes and coins at the counter (Module H): one compact row for each note and coin, in its own colour so a pile
// on the desk is matched to its row at a glance. Used for the opening float, the float set aside and the collected cash.
//
// Enter goes to the next count (on through a second CashCount in the same `data-cash-counts` area), and from the last one
// to the element marked `data-cash-next`: the note, or the button.
import type { KeyboardEvent } from 'react';
import { NumberInput, cx } from '../../components/ui';
import { round2 } from '../../lib/calc';
import { DENOMINATIONS, countCash } from '../../lib/denominations';
import { formatINR } from '../../lib/format';

/** What was typed, by face value: '' or a missing one is not counted yet. */
export type Counts = Record<number, string>;
export const toCounts = (c: Counts) => Object.fromEntries(DENOMINATIONS.map((d) => [String(d), Number(c[d]) || 0]));
export const fromRecord = (r: Record<string, number>): Counts => Object.fromEntries(Object.entries(r).map(([k, n]) => [Number(k), String(n)]));

/** The colours of the notes in use (₹500 stone grey … ₹10 brown); ₹5, ₹2 and ₹1 are coins. */
const FACE: Record<(typeof DENOMINATIONS)[number], string> = {
  500: 'bg-[#dcdad3]',
  200: 'bg-[#ffd694]',
  100: 'bg-[#ddd3f2]',
  50: 'bg-[#bfe6f0]',
  20: 'bg-[#e2e8a8]',
  10: 'bg-[#e6cbb3]',
  5: 'bg-[#eadba6]',
  2: 'bg-[#e3e6e8]',
  1: 'bg-[#e3e6e8]',
};

/** The count against the amount it must come to: nothing is wrong before the first figure is typed. */
export function countState(total: number, target: number): { text: string; className: string } {
  const left = round2(target - total);
  if (total === 0) return { text: `${formatINR(target)} to count`, className: 'text-slate-500' };
  if (left > 0) return { text: `${formatINR(left)} left`, className: 'text-amber-800' };
  if (left < 0) return { text: `${formatINR(-left)} too much`, className: 'text-rose-700' };
  return { text: 'Exact', className: 'text-emerald-700' };
}

function nextOnEnter(e: KeyboardEvent<HTMLInputElement>) {
  if (e.key !== 'Enter') return;
  e.preventDefault();
  const area = e.currentTarget.closest('[data-cash-counts]');
  if (!area) return;
  const boxes = [...area.querySelectorAll<HTMLInputElement>('input[data-face]')];
  (boxes[boxes.indexOf(e.currentTarget) + 1] ?? area.querySelector<HTMLElement>('[data-cash-next]'))?.focus();
}

export function CashCount({ label, counts, setCounts, target }: { label: string; counts: Counts; setCounts: (f: (c: Counts) => Counts) => void; target?: number }) {
  const total = countCash(toCounts(counts));
  const state = target == null ? null : countState(total, target);
  return (
    <div role="group" aria-label={label}>
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3 border-b border-slate-200 pb-2">
        <h3 className="text-sm font-semibold text-slate-900">{label}</h3>
        <span className="flex items-baseline gap-2 tabular-nums">
          {state && <span className={cx('text-xs font-medium', state.className)}>{state.text}</span>}
          <b className="text-base font-semibold text-slate-900">{formatINR(total)}</b>
        </span>
      </div>
      {/* Two columns read downwards: the notes from ₹500, then the small notes and coins */}
      <div className="grid gap-x-10 gap-y-1.5 sm:grid-flow-col sm:grid-cols-[repeat(2,minmax(0,18rem))] sm:grid-rows-5">
        {DENOMINATIONS.map((d) => {
          const n = Number(counts[d]) || 0;
          return (
            <label key={d} className="grid grid-cols-[3.5rem_auto_5rem_minmax(0,1fr)] items-center gap-2 text-sm">
              <span className={cx('flex h-7 items-center justify-center justify-self-start font-semibold tabular-nums text-slate-900 ring-1 ring-inset ring-black/10', d > 5 ? 'w-14 rounded' : 'w-7 rounded-full text-xs', FACE[d])}>
                {d > 5 ? `₹${d}` : d}
              </span>
              <span aria-hidden className="text-slate-400">×</span>
              <NumberInput
                min={0}
                step={1}
                selectOnFocus
                data-face={d}
                aria-label={`${label}: count of ₹${d}`}
                className="text-right tabular-nums"
                placeholder="0"
                value={counts[d] ?? ''}
                onKeyDown={nextOnEnter}
                onChange={(e) => {
                  const v = e.target.value;
                  setCounts((c) => ({ ...c, [d]: v }));
                }}
              />
              <span className={cx('truncate text-right tabular-nums', n ? 'font-medium text-slate-900' : 'text-slate-400')}>{formatINR(d * n)}</span>
            </label>
          );
        })}
      </div>
    </div>
  );
}
