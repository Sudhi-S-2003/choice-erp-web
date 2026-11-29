// A month (a return period, a statement month), in place of <input type="month">: Chrome and Edge draw a month picker for
// it, but Firefox and Safari on a computer show a plain text box, so the same screen behaved differently by browser
// (19 Nov 2026). Two of the app's own Selects, month and year: the same on every browser, keyboard and touch included
// (each Select is the phone's own picker on a touch screen).
import { useId } from 'react';
import { businessToday, MONTHS } from '../lib/time';
import { Select } from './Select';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

export interface MonthFieldProps {
  /** `YYYY-MM`. */
  value: string;
  onChange: (value: string) => void;
  /** The earliest and latest months that may be chosen, `YYYY-MM`. Without `min`, five years before `max` (or this year). */
  min?: string;
  max?: string;
  /** The group's name for screen readers ("Month"); each part is then "Month, month" and "Month, year". */
  ariaLabel?: string;
  disabled?: boolean;
  className?: string;
}

const parse = (ym: string | undefined) => {
  const m = /^(\d{4})-(\d{2})$/.exec(ym ?? '');
  return m ? { year: Number(m[1]), month: Number(m[2]) } : null;
};
const ym = (year: number, month: number) => `${year}-${String(month).padStart(2, '0')}`;

/** The month a year change lands on: the same month, pulled inside the range when that year cuts it off. */
export function clampMonth(year: number, month: number, min: { year: number; month: number }, max: { year: number; month: number }) {
  if (year === max.year && month > max.month) return ym(year, max.month);
  if (year === min.year && month < min.month) return ym(year, min.month);
  return ym(year, month);
}

export function MonthField({ value, onChange, min, max, ariaLabel = 'Month', disabled, className }: MonthFieldProps) {
  const id = useId();
  // This year in the business zone (never the PC's clock): the latest year offered when no max is given
  const thisYear = Number(businessToday().slice(0, 4));
  const hi = parse(max) ?? { year: thisYear + 1, month: 12 };
  const lo = parse(min) ?? { year: hi.year - 5, month: 1 };
  const cur = parse(value) ?? hi;
  const years = Array.from({ length: hi.year - lo.year + 1 }, (_, i) => hi.year - i);
  const monthOptions = MONTHS.map((name, i) => {
    const month = i + 1;
    const out = (cur.year === hi.year && month > hi.month) || (cur.year === lo.year && month < lo.month);
    return { value: String(month), label: name, disabled: out };
  });
  return (
    <span role="group" aria-label={ariaLabel} className={cx('inline-flex items-center gap-1.5', className)}>
      <Select
        id={`${id}-m`}
        ariaLabel={`${ariaLabel}, month`}
        value={String(cur.month)}
        options={monthOptions}
        disabled={disabled}
        onChange={(m) => onChange(ym(cur.year, Number(m)))}
        className="w-[6rem]"
      />
      <Select
        id={`${id}-y`}
        ariaLabel={`${ariaLabel}, year`}
        value={String(cur.year)}
        options={years.map((y) => ({ value: String(y), label: String(y) }))}
        disabled={disabled}
        onChange={(y) => onChange(clampMonth(Number(y), cur.month, lo, hi))}
        className="w-[6.5rem]"
      />
    </span>
  );
}
