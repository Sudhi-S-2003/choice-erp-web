// The figure inside a metric card (KpiTile, Stat, StatMetric). Its size follows the card's width and the figure's own
// length (index.css .metric-value), so an amount like ₹1,07,644.00 fits a narrow tile instead of ending in "…"; if a
// figure is ever still too long, the tooltip shows the whole of it. The card around it must carry the `metric` class.
import type { CSSProperties, ReactNode } from 'react';
import { OverflowText } from './Tooltip';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

/** Written out in full: the CSS build keeps only the classes it finds in the code, so a name put together from pieces loses its rule. */
const SIZE = { lg: 'metric-value-lg', md: 'metric-value-md', sm: 'metric-value-sm' } as const;

/** How many characters the figure has, for its size (a figure drawn with its own markup counts as ten). */
const lengthOf = (value: ReactNode) => (typeof value === 'string' || typeof value === 'number' ? Math.max(String(value).length, 4) : 10);

export function MetricValue({ value, size, withIcon = false, className }: { value: ReactNode; size: keyof typeof SIZE; withIcon?: boolean; className?: string }) {
  const text = typeof value === 'string' || typeof value === 'number' ? String(value) : null;
  return (
    <OverflowText
      text={text}
      className={cx('metric-value tabular-nums', SIZE[size], withIcon && 'metric-has-icon', className)}
      style={{ '--chars': lengthOf(value) } as CSSProperties}
    >
      {value}
    </OverflowText>
  );
}
