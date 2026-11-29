// The figure in a phone desk's coloured header (`MobileHeader right`): white on the banner, the value over its label, to the
// right ("3 / to pick", "4/9 / checked"). 27 Nov 2026: the same tile was written out in ten desk screens.
// `code` shows the value as a small code (the driver's vehicle number over the trip number) instead of a big figure;
// `tabular` keeps the digits of a count that changes as you work from shifting.
import type { ReactNode } from 'react';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

export function HeroStat({ label, value, code, tabular }: { label: ReactNode; value: ReactNode; code?: boolean; tabular?: boolean }) {
  return (
    <div className="rounded-2xl bg-white/15 px-3 py-2 text-right backdrop-blur">
      <div className={cx(code ? 'font-mono text-sm font-semibold leading-tight' : 'font-display text-2xl font-semibold leading-none', tabular && 'tabular-nums')}>{value}</div>
      <div className="text-[11px] uppercase tracking-wider text-white/70">{label}</div>
    </div>
  );
}
