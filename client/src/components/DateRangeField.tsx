// The one date range field: a list's "Bill date", "Due date" or "Valid until" filter, and any form that asks for a from
// and a to day. It reads `1 Nov – 26 Nov 2026` (or its placeholder, "Any bill date") and holds the range as two business
// days, `YYYY-MM-DD` or '' each (an open end), the form the API takes as from/to.
//
//   const [range, setRange] = useState<DateRange>(EMPTY_RANGE);
//   <DateRangeField label="Bill date" value={range} onChange={setRange} max={businessToday()} />
//
// Built on DateField's parts (lib/time.ts days, monthGrid, the calendar's keys, popoverPlace.ts and the top layer), so it
// looks and behaves like the date field beside it.
//
// With a mouse (a fine pointer): the field is a button; a click, Enter, Space, Down or Alt+Down opens a panel in the top
// layer (a dialog or a card never clips it) with
// - the quick ranges on the side (Today, Yesterday, This week, Last 7 days, This month, Last month, This financial year
//   from 1 April, Custom; `presets` changes them, `lookAhead` gives the forward ones for due dates and deliveries): one
//   click sets the range and closes;
// - From and To typing boxes that read what DateField reads (22 Nov 2026, 22/11, t, +3, -1); Enter in From goes to To,
//   Enter in To closes; Esc in a box puts back what was there;
// - two months side by side from 1024 px, one below: the first click sets the first day, the second the last (either
//   order), the days between shaded and, while choosing, following the mouse or the focused day. The grid's keys are
//   DateField's: arrows a day or a week, PageUp and PageDown a month (Shift a year), Home and End the week's ends, Enter or
//   Space chooses. Esc closes and returns to the field; Tab moves through the panel and on out of it, which closes it.
//   A half-chosen range (one click) is dropped when the panel closes.
// Delete or Backspace on the closed field clears it.
// With touch (a coarse pointer): a tap opens the app's bottom sheet (Dialog) with the quick ranges as large buttons and two
// date fields, each the phone's own picker (as DateField is there); Apply sets the range, a quick range sets it at once.
// Days outside `min` and `max` are off everywhere; a quick range is cut to them, and off when nothing of it is left.
// "Today" is the business day (lib/time.ts businessToday), never the PC's own.
import { CalendarDays, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, X } from 'lucide-react';
import { memo, useCallback, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type FocusEvent, type KeyboardEvent, type ReactNode, type Ref } from 'react';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { countOf } from '../lib/format';
import {
  addDays,
  addMonths,
  addYears,
  businessToday,
  clampDay,
  daysBetween,
  financialYearOf,
  formatDay,
  formatDayLong,
  fromIso,
  inRange,
  isRealDate,
  monthGrid,
  monthHasRoom,
  monthLabel,
  monthStart,
  MONTHS,
  parseDateInput,
  rangeProblem,
  weekStart,
  WEEKDAY_NAMES,
  WEEKDAY_SHORT,
} from '../lib/time';
import { calendarKey, DateField, unreadable } from './DateField';
import { Dialog } from './Dialog';
import { placePopover, supportsPopover } from './popoverPlace';
import { Button } from './ui';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

const COARSE_POINTER = '(pointer: coarse)';
/**
 * The compact panel's sizes in CSS px, as its classes draw them (p-2.5 panel, w-36 preset column with pr-3 and gap-3, w-60
 * months 4 apart; a 36 px typing row, a 28 px month header, the weekday row, six 32 px weeks, a 41 px footer). The layout is
 * chosen from these before the panel is drawn; popoverPlace then measures the real panel and places it.
 */
export const RANGE_SIZES = {
  /** Presets beside two months. */
  twoMonthsWidth: 690,
  /** Presets beside one month. */
  oneMonthBesideWidth: 436,
  /** Presets beside the calendar: the typing row, a month, the footer, the padding. */
  height: 352,
  /** Presets above as a wrapping row of chips: the extra height. */
  chipsHeight: 116,
  /** popoverPlace's margin to the screen's edge and gap to the field. */
  margin: 8,
  gap: 6,
} as const;

export interface RangeLayout {
  months: 1 | 2;
  /** The quick ranges beside the calendar (else above it, as chips). */
  presetsBeside: boolean;
  /** Where it opens: the side with room for it, else the side with more room. */
  side: 'below' | 'above';
}

/** The layout for the room there is now: two months only when they fit across and the larger room above or below holds
 *  the compact height; presets beside the calendar when that fits across, else above it. */
export function rangeLayout(view: { width: number; height: number }, field: { top: number; bottom: number }, s: typeof RANGE_SIZES = RANGE_SIZES): RangeLayout {
  const across = view.width - s.margin * 2;
  const below = view.height - field.bottom - s.gap - s.margin;
  const above = field.top - s.gap - s.margin;
  const room = Math.max(below, above);
  const months: 1 | 2 = across >= s.twoMonthsWidth && room >= s.height ? 2 : 1;
  const presetsBeside = months === 2 || across >= s.oneMonthBesideWidth;
  const height = s.height + (presetsBeside ? 0 : s.chipsHeight);
  const side = below >= height || below >= above ? 'below' : 'above';
  return { months, presetsBeside, side };
}

const sameLayout = (a: RangeLayout, b: RangeLayout) => a.months === b.months && a.presetsBeside === b.presetsBeside && a.side === b.side;
const WIDE_LAYOUT: RangeLayout = { months: 2, presetsBeside: true, side: 'below' };
/** React 18's types do not know the `popover` attribute yet; React passes it to the element as it is. */
const POPOVER_AUTO = { popover: 'auto' } as Record<string, string>;

// ---------------------------------------------------------------- the range and its words

/** A range of business days, each `YYYY-MM-DD` or '' (no bound on that side). */
export interface DateRange {
  from: string;
  to: string;
}

export const EMPTY_RANGE: DateRange = { from: '', to: '' };

/** Only real days kept: anything else on a side is no bound. */
export const cleanRange = (r: DateRange | null | undefined): DateRange => ({ from: isRealDate(r?.from) ? r!.from : '', to: isRealDate(r?.to) ? r!.to : '' });

/** Either side is set. */
export const isRangeSet = (r: DateRange | null | undefined) => {
  const c = cleanRange(r);
  return !!(c.from || c.to);
};

const dayMonth = (iso: string) => {
  const d = fromIso(iso)!;
  return `${d.day} ${MONTHS[d.month - 1]}`;
};
const dayMonthYear = (iso: string) => `${dayMonth(iso)} ${fromIso(iso)!.year}`;

/**
 * The range in words. `field` (the field's own text): `1 Nov – 26 Nov 2026`, `15 Dec 2025 – 10 Jan 2026`, `26 Nov 2026`
 * for one day, `From 1 Nov 2026`, `Up to 26 Nov 2026`. `text` (a pill, a sentence, a screen reader): `1 Nov to 26 Nov
 * 2026`, `from 1 Nov 2026`, `up to 26 Nov 2026`. '' when neither side is set.
 */
export function formatRange(range: DateRange | null | undefined, style: 'field' | 'text' = 'field'): string {
  const { from, to } = cleanRange(range);
  const field = style === 'field';
  if (from && to) {
    if (from === to) return dayMonthYear(from);
    const join = field ? ' – ' : ' to ';
    return from.slice(0, 4) === to.slice(0, 4) ? `${dayMonth(from)}${join}${dayMonthYear(to)}` : `${dayMonthYear(from)}${join}${dayMonthYear(to)}`;
  }
  if (from) return `${field ? 'From' : 'from'} ${dayMonthYear(from)}`;
  if (to) return `${field ? 'Up to' : 'up to'} ${dayMonthYear(to)}`;
  return '';
}

// ---------------------------------------------------------------- quick ranges

/** A quick range: its label and the range it means on a given business day. */
export interface DatePreset {
  id: string;
  label: string;
  range: (today: string) => DateRange;
}

/** The last day of the day's month. */
const monthEnd = (iso: string) => addDays(addMonths(monthStart(iso), 1), -1);

/** Every quick range the app offers; a screen picks its list from DATE_PRESETS or builds one of these. */
export const DATE_PRESET = {
  today: { id: 'today', label: 'Today', range: (t) => ({ from: t, to: t }) },
  yesterday: { id: 'yesterday', label: 'Yesterday', range: (t) => ({ from: addDays(t, -1), to: addDays(t, -1) }) },
  thisWeek: { id: 'thisWeek', label: 'This week', range: (t) => ({ from: weekStart(t), to: t }) },
  last7: { id: 'last7', label: 'Last 7 days', range: (t) => ({ from: addDays(t, -6), to: t }) },
  last30: { id: 'last30', label: 'Last 30 days', range: (t) => ({ from: addDays(t, -29), to: t }) },
  thisMonth: { id: 'thisMonth', label: 'This month', range: (t) => ({ from: monthStart(t), to: t }) },
  lastMonth: { id: 'lastMonth', label: 'Last month', range: (t) => ({ from: addMonths(monthStart(t), -1), to: addDays(monthStart(t), -1) }) },
  thisFinancialYear: { id: 'thisFinancialYear', label: 'This financial year', range: (t) => ({ from: financialYearOf(t).start, to: t }) },
  lastFinancialYear: {
    id: 'lastFinancialYear',
    label: 'Last financial year',
    range: (t) => {
      const fy = financialYearOf(addYears(financialYearOf(t).start, -1));
      return { from: fy.start, to: fy.end };
    },
  },
  tomorrow: { id: 'tomorrow', label: 'Tomorrow', range: (t) => ({ from: addDays(t, 1), to: addDays(t, 1) }) },
  next7: { id: 'next7', label: 'Next 7 days', range: (t) => ({ from: t, to: addDays(t, 6) }) },
  next30: { id: 'next30', label: 'Next 30 days', range: (t) => ({ from: t, to: addDays(t, 29) }) },
  wholeMonth: { id: 'wholeMonth', label: 'All of this month', range: (t) => ({ from: monthStart(t), to: monthEnd(t) }) },
  nextMonth: { id: 'nextMonth', label: 'Next month', range: (t) => ({ from: addMonths(monthStart(t), 1), to: monthEnd(addMonths(monthStart(t), 1)) }) },
  beforeToday: { id: 'beforeToday', label: 'Before today', range: (t) => ({ from: '', to: addDays(t, -1) }) },
} satisfies Record<string, DatePreset>;

const P = DATE_PRESET;

/** The lists of quick ranges: `default` looks back (bills, receipts, logs), `ahead` looks forward (due dates, deliveries,
 *  validity), `none` shows the calendar alone. "Custom" is always added at the end. */
export const DATE_PRESETS = {
  default: [P.today, P.yesterday, P.thisWeek, P.last7, P.thisMonth, P.lastMonth, P.thisFinancialYear] as readonly DatePreset[],
  ahead: [P.beforeToday, P.today, P.tomorrow, P.next7, P.next30, P.wholeMonth, P.nextMonth] as readonly DatePreset[],
  none: [] as readonly DatePreset[],
};

/** A quick range on `today`, cut to `min` and `max`; null when nothing of it is left inside them. */
export function presetRange(preset: DatePreset, today: string, min?: string, max?: string): DateRange | null {
  const r = cleanRange(preset.range(today));
  if ((r.from && max && isRealDate(max) && r.from > max) || (r.to && min && isRealDate(min) && r.to < min)) return null;
  const from = r.from ? clampDay(r.from, min, max) : '';
  const to = r.to ? clampDay(r.to, min, max) : '';
  return { from, to };
}

/** The quick range the value is (to mark it), or null (Custom). */
export function matchingPreset(presets: readonly DatePreset[], value: DateRange, today: string, min?: string, max?: string): string | null {
  const v = cleanRange(value);
  if (!v.from && !v.to) return null;
  for (const p of presets) {
    const r = presetRange(p, today, min, max);
    if (r && r.from === v.from && r.to === v.to) return p.id;
  }
  return null;
}

// ---------------------------------------------------------------- choosing in the calendar

/** A click (or Enter) on a day: the first sets the first day; the second completes the range, in either order. */
export function pickDay(anchor: string | null, day: string): { anchor: string } | { range: DateRange } {
  if (!anchor) return { anchor: day };
  return { range: day < anchor ? { from: day, to: anchor } : { from: anchor, to: day } };
}

/** Where a day sits in a range: its only day, its first or last, between them, or outside (null). */
export function rangeAt(day: string, from: string, to: string): 'single' | 'start' | 'end' | 'inside' | null {
  if (!from || !to) return day === from || day === to ? 'single' : null;
  if (day === from && day === to) return 'single';
  if (day === from) return 'start';
  if (day === to) return 'end';
  return day > from && day < to ? 'inside' : null;
}

/** The first month shown (`YYYY-MM-01`) so the focused day is on screen: unchanged while it is, else the least move. */
export function viewFor(viewStart: string, focus: string, months: number): string {
  const fm = monthStart(focus);
  const last = addMonths(viewStart, months - 1);
  if (fm < viewStart) return fm;
  if (fm > last) return addMonths(fm, -(months - 1));
  return viewStart;
}

/** A typed From or To: the day (or '' when emptied), or what is wrong with it. */
export function checkTyped(text: string, side: 'from' | 'to', other: string, today: string, min?: string, max?: string): { day: string } | { message: string } {
  const t = text.trim();
  if (!t) return { day: '' };
  const iso = parseDateInput(t, today);
  if (!iso) return { message: unreadable(t) };
  const problem = rangeProblem(iso, min, max);
  if (problem) return { message: problem };
  if (other && side === 'from' && iso > other) return { message: `The first day must be on or before ${formatDay(other)}.` };
  if (other && side === 'to' && iso < other) return { message: `The last day must be on or after ${formatDay(other)}.` };
  return { day: iso };
}

/** How many days the range holds, both ends counted ("26 days"); '' for an open range. */
export function rangeLength(r: DateRange): string {
  const { from, to } = cleanRange(r);
  return from && to ? countOf(daysBetween(from, to) + 1, 'day') : '';
}

// ---------------------------------------------------------------- the field

export interface DateRangeFieldProps {
  value: DateRange;
  /** The new range; `EMPTY_RANGE` when cleared. */
  onChange: (range: DateRange) => void;
  /** What the dates are ("Bill date"): the field's name, the sheet's title, and the placeholder ("Any bill date"). */
  label?: string;
  /** The first day that may be chosen (`YYYY-MM-DD`). */
  min?: string;
  /** The last day that may be chosen (`YYYY-MM-DD`). */
  max?: string;
  /** The quick ranges (DATE_PRESETS.default, or `ahead` with `lookAhead`); Custom is added. */
  presets?: readonly DatePreset[];
  /** Future days are the usual choice (due dates, deliveries, validity): the forward quick ranges, and the calendar opens on
   *  this month and the next rather than the last and this. */
  lookAhead?: boolean;
  /** For a <label htmlFor>: the field's id. */
  id?: string;
  /** The field's name for screen readers; default `label`. */
  ariaLabel?: string;
  /** Shown while empty; default "Any <label>". */
  placeholder?: string;
  disabled?: boolean;
  /** A button that empties the field. Default true. */
  clearable?: boolean;
  /** The phone desks' 48 px field (`.input-lg`). */
  large?: boolean;
  /** Classes for the field's box (`w-[15rem]`); `.input` is already there. */
  className?: string;
}

/** Mouse and keyboard get the panel; touch gets the bottom sheet with the phone's own pickers. */
export function DateRangeField(props: DateRangeFieldProps) {
  const touch = useMediaQuery(COARSE_POINTER, false);
  return touch ? <TouchRangeField {...props} /> : <DeskRangeField {...props} />;
}

const boxClass = (large: boolean | undefined, disabled: boolean | undefined, className: string | undefined) =>
  cx(
    large ? 'input-lg' : 'input',
    'relative flex items-center gap-1.5 border focus-within:border-brand-500 focus-within:ring-2 focus-within:ring-brand-500/20',
    disabled && 'cursor-not-allowed bg-slate-50 text-slate-400',
    className,
  );

const placeholderOf = (label: string | undefined, placeholder: string | undefined) => placeholder ?? (label ? `Any ${label.toLowerCase()}` : 'Any date');

/** The field's name with what it holds, for screen readers: "Bill date, 1 Nov to 26 Nov 2026" or "Bill date, any date". */
const spokenName = (name: string, value: DateRange) => `${name}, ${formatRange(value, 'text') || 'any date'}`;

/** The field's face, shared by both layouts: the range (or the placeholder), a clear button and the calendar mark. */
function RangeFace({
  value,
  placeholder,
  name,
  id,
  large,
  disabled,
  clearable,
  className,
  expanded,
  controls,
  buttonRef,
  boxRef,
  onOpen,
  onClear,
  onPointerDown,
  onKeyDown,
}: {
  value: DateRange;
  placeholder: string;
  name: string;
  id: string;
  large?: boolean;
  disabled?: boolean;
  clearable: boolean;
  className?: string;
  expanded: boolean;
  controls?: string;
  buttonRef?: Ref<HTMLButtonElement>;
  boxRef?: Ref<HTMLDivElement>;
  onOpen: () => void;
  onClear: () => void;
  onPointerDown?: () => void;
  onKeyDown?: (e: KeyboardEvent<HTMLButtonElement>) => void;
}) {
  const text = formatRange(value);
  return (
    <div ref={boxRef} className={boxClass(large, disabled, className)}>
      <button
        ref={buttonRef}
        id={id}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={expanded}
        aria-controls={controls}
        aria-label={spokenName(name, value)}
        disabled={disabled}
        onPointerDown={onPointerDown}
        onClick={onOpen}
        onKeyDown={onKeyDown}
        // The whole face opens it; the box carries the border, ring and padding
        className={cx(
          'flex min-w-0 flex-1 items-center gap-1.5 self-stretch text-left focus:outline-none disabled:cursor-not-allowed',
          large ? '-ml-3.5 pl-3.5' : '-my-1.5 -ml-2.5 py-1.5 pl-2.5',
        )}
      >
        <CalendarDays className="h-4 w-4 shrink-0 text-slate-500" aria-hidden />
        <span className={cx('min-w-0 flex-1 truncate tabular-nums', !text && 'text-slate-500')}>{text || placeholder}</span>
      </button>
      {clearable && text && !disabled && (
        <button
          type="button"
          aria-label={`Clear ${name.toLowerCase()}`}
          onMouseDown={(e) => e.preventDefault()}
          onClick={onClear}
          className="relative -my-1 -mr-1 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-500 transition-colors duration-fast ease-standard hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 [@media(pointer:coarse)]:-my-2 [@media(pointer:coarse)]:-mr-2 [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-11"
        >
          <X className="h-4 w-4" aria-hidden />
        </button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- the calendar's shading

/** What the shading needs while the panel is open: the first day clicked, the day under the mouse, the focused day. */
export interface ShadeState {
  anchor: string | null;
  hover: string | null;
  focus: string;
}

/**
 * A tiny store outside React for the shading. Each day cell reads only its own look from it (useSyncExternalStore), so a
 * mouse moving over the calendar re-renders the cells whose look changes (the band's moving end), never the panel, the
 * months or the other cells.
 */
export interface ShadeStore {
  get: () => ShadeState;
  set: (patch: Partial<ShadeState>) => void;
  subscribe: (listener: () => void) => () => void;
}

export function createShadeStore(initial: Partial<ShadeState> = {}): ShadeStore {
  let state: ShadeState = { anchor: null, hover: null, focus: '', ...initial };
  const listeners = new Set<() => void>();
  return {
    get: () => state,
    set(patch) {
      const next = { ...state, ...patch };
      if (next.anchor === state.anchor && next.hover === state.hover && next.focus === state.focus) return;
      state = next;
      listeners.forEach((l) => l());
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/** One day's look: its place in the chosen range, or (`p-`) in the range being chosen, from the first day to the mouse
 *  (or the focused day). A string, so a cell re-renders only when its own look changes. */
export type DayLook = 'none' | 'start' | 'end' | 'single' | 'inside' | 'p-start' | 'p-end' | 'p-single' | 'p-inside';

export function dayLook(day: string, s: ShadeState, from: string, to: string): DayLook {
  if (s.anchor) {
    const end = s.hover || s.focus || s.anchor;
    const pos = end < s.anchor ? rangeAt(day, end, s.anchor) : rangeAt(day, s.anchor, end);
    return pos ? `p-${pos}` : 'none';
  }
  return rangeAt(day, from, to) ?? 'none';
}

/** The mouse-and-keyboard layout: the field, and the panel with quick ranges, typing boxes and the calendar. */
export function DeskRangeField({ value, onChange, label, min, max, presets, lookAhead, id, ariaLabel, placeholder, disabled, clearable = true, large, className }: DateRangeFieldProps) {
  const ownId = useId();
  const fieldId = id ?? `${ownId}-field`;
  const panelId = `${ownId}-panel`;
  const statusId = `${ownId}-status`;
  const name = ariaLabel ?? label ?? 'Dates';
  const list = presets ?? (lookAhead ? DATE_PRESETS.ahead : DATE_PRESETS.default);
  // One month or two, presets beside or above: decided by the room there is at opening and again on resize or scroll
  const [layout, setLayout] = useState<RangeLayout>(WIDE_LAYOUT);
  const months = layout.months;
  const box = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const fromBox = useRef<HTMLInputElement>(null);
  const toBox = useRef<HTMLInputElement>(null);
  const openAtPress = useRef(false);
  const focusGrid = useRef(false);
  const [store] = useState(createShadeStore);
  const [open, setOpen] = useState(false);
  // The first day clicked and the focused day live here (the boxes, the status line and the grid's one Tab stop show them)
  // and in the store (the cells' shading); the day under the mouse lives in the store only
  const [anchor, setAnchorState] = useState<string | null>(null);
  const [focusDay, setFocusState] = useState('');
  const [viewStart, setViewStart] = useState('');
  const [drafts, setDrafts] = useState<{ from: string | null; to: string | null }>({ from: null, to: null });
  const [messages, setMessages] = useState<{ from: string | null; to: string | null }>({ from: null, to: null });
  const popover = supportsPopover();

  const lo = isRealDate(min) ? min : undefined;
  const hi = isRealDate(max) ? max : undefined;
  const current = cleanRange(value);
  const today = businessToday();
  /** What the typing boxes show: the half-chosen range while one day is clicked. */
  const shown: DateRange = anchor ? { from: anchor, to: '' } : current;
  const preset = matchingPreset(list, current, today, lo, hi);

  // The latest props and view for the calendar's handlers, which stay the same function from render to render so the
  // memoized months and day cells never re-render for a new handler. Written after each render (the event-handler pattern).
  // The months shown: the first kept unless the focused day (or one month in place of two) needs another
  const view = viewStart ? viewFor(viewStart, focusDay || viewStart, months) : '';
  const latest = useRef({ current, onChange, lo, hi, months, viewStart: view });
  useLayoutEffect(() => {
    latest.current = { current, onChange, lo, hi, months, viewStart: view };
  });

  const setAnchor = useCallback(
    (a: string | null) => {
      setAnchorState(a);
      store.set({ anchor: a, hover: null });
    },
    [store],
  );
  const setFocus = useCallback(
    (day: string) => {
      setFocusState(day);
      store.set({ focus: day });
    },
    [store],
  );

  const resetPanel = useCallback(() => {
    setAnchor(null);
    setDrafts({ from: null, to: null });
    setMessages({ from: null, to: null });
  }, [setAnchor]);

  const moveFocus = useCallback(
    (day: string, grid = true) => {
      focusGrid.current = grid;
      setFocus(day);
      setViewStart((v) => viewFor(v || monthStart(day), day, latest.current.months));
    },
    [setFocus],
  );

  /** The layout for the room around the field now; null before it is drawn. */
  const measure = useCallback((): RangeLayout | null => {
    const b = box.current;
    if (!b) return null;
    const r = b.getBoundingClientRect();
    const width = document.documentElement.clientWidth || window.innerWidth;
    const height = window.visualViewport?.height ?? window.innerHeight;
    return rangeLayout({ width, height }, { top: r.top, bottom: r.bottom });
  }, []);

  const openPanel = () => {
    if (disabled || open) return;
    resetPanel();
    const fit = measure() ?? layout;
    setLayout(fit);
    const months = fit.months;
    const start = clampDay(current.to || current.from || today, lo, hi);
    setFocus(start);
    // The month of the range's end (or today) on the right when looking back, on the left when looking ahead
    const first =
      current.from && current.to && monthStart(current.from) === addMonths(monthStart(current.to), -1)
        ? monthStart(current.from)
        : months === 2 && !lookAhead
          ? addMonths(monthStart(start), -1)
          : monthStart(start);
    setViewStart(viewFor(first, start, months));
    focusGrid.current = true;
    setOpen(true);
  };

  const closePanel = useCallback(
    (returnFocus: boolean) => {
      setOpen(false);
      resetPanel();
      if (returnFocus) trigger.current?.focus();
    },
    [resetPanel],
  );

  const commit = useCallback(
    (next: DateRange, close: boolean) => {
      const c = cleanRange(next);
      const { current: now, onChange: change } = latest.current;
      if (c.from !== now.from || c.to !== now.to) change(c);
      if (close) closePanel(true);
    },
    [closePanel],
  );

  const clear = () => {
    resetPanel();
    if (isRangeSet(current)) onChange(EMPTY_RANGE);
  };

  /** A click or Enter on a day: the first day, or the range complete (which closes the panel). */
  const pick = useCallback(
    (day: string) => {
      const { lo: first, hi: last } = latest.current;
      if (!inRange(day, first, last)) return;
      const step = pickDay(store.get().anchor, day);
      if ('anchor' in step) {
        setAnchor(step.anchor);
        setDrafts({ from: null, to: null });
        setMessages({ from: null, to: null });
      } else commit(step.range, true);
    },
    [store, setAnchor, commit],
  );

  const onGridKeys = useCallback(
    (e: KeyboardEvent<HTMLTableElement>) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      const { lo: first, hi: last } = latest.current;
      const step = calendarKey(store.get().focus, e.key, e.shiftKey, first, last);
      if (!step) return;
      e.preventDefault();
      e.stopPropagation();
      if ('pick' in step) pick(step.pick);
      else moveFocus(step.focus);
    },
    [store, pick, moveFocus],
  );

  /** A month or year button: the months move, and the grid's Tab stop stays on a shown day. */
  const shiftView = useCallback(
    (n: number) => {
      const { viewStart: view, months: count, lo: first, hi: last } = latest.current;
      const next = addMonths(view, n);
      setViewStart(next);
      const f = clampDay(addMonths(store.get().focus, n), first, last);
      setFocus(viewFor(next, f, count) === next ? f : clampDay(next, first, last));
    },
    [store, setFocus],
  );

  const choosePreset = (p: DatePreset) => {
    const r = presetRange(p, today, lo, hi);
    if (r) commit(r, true);
  };

  /** Accept a typing box's text; true when it was taken. */
  const commitTyped = (side: 'from' | 'to'): boolean => {
    const text = drafts[side];
    if (text === null) return true;
    const other = side === 'from' ? shown.to : shown.from;
    const res = checkTyped(text, side, other, today, lo, hi);
    if ('message' in res) {
      setMessages((m) => ({ ...m, [side]: res.message }));
      return false;
    }
    setDrafts((d) => ({ ...d, [side]: null }));
    setMessages((m) => ({ ...m, [side]: null }));
    setAnchor(null);
    commit({ ...shown, [side]: res.day }, false);
    if (res.day) moveFocus(res.day, false);
    return true;
  };

  // Decide the layout again (a resize or a scroll changes the room), then place: above or below, wherever there is more room,
  // kept inside the screen; a new layout re-renders and the effect below places the new panel
  const place = useCallback(() => {
    const next = measure();
    if (next) setLayout((prev) => (sameLayout(prev, next) ? prev : next));
    if (panel.current && box.current) placePopover(panel.current, box.current);
  }, [measure]);

  // Show and place the panel; keep it in place while the page scrolls or the screen turns (as DateField's calendar)
  useLayoutEffect(() => {
    const el = panel.current;
    if (!el) return;
    if (!open) {
      if (popover && el.matches(':popover-open')) el.hidePopover();
      return;
    }
    if (popover && !el.matches(':popover-open')) el.showPopover();
    place();
    const vv = window.visualViewport;
    const onScroll = (e: Event) => {
      if (!(e.target instanceof Node && el.contains(e.target))) place();
    };
    window.addEventListener('resize', place);
    window.addEventListener('scroll', onScroll, true);
    vv?.addEventListener('resize', place);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', onScroll, true);
      vv?.removeEventListener('resize', place);
    };
  }, [open, place, popover]);

  // One month or two, presets beside or above, change the panel's size: place it again
  const beside = layout.presetsBeside;
  useLayoutEffect(() => {
    if (open && panel.current && box.current) placePopover(panel.current, box.current);
  }, [months, beside, open]);

  // Focus follows the focused day: on opening and after a key in the grid
  useLayoutEffect(() => {
    if (!open || !focusGrid.current) return;
    focusGrid.current = false;
    panel.current?.querySelector<HTMLElement>(`[data-day="${focusDay}"]`)?.focus({ preventScroll: true });
  }, [open, focusDay, view]);

  // The browser closed it (a click outside): follow. Without the Popover API, a press outside closes it.
  useLayoutEffect(() => {
    const el = panel.current;
    if (!el) return;
    if (popover) {
      const onToggle = (e: Event) => {
        if ((e as Event & { newState?: string }).newState === 'closed') closePanel(false);
      };
      el.addEventListener('toggle', onToggle);
      return () => el.removeEventListener('toggle', onToggle);
    }
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!el.contains(t) && !box.current?.contains(t)) closePanel(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [popover, open, closePanel]);

  const within = (n: EventTarget | null) => n instanceof Node && (!!box.current?.contains(n) || !!panel.current?.contains(n));

  const onTriggerKeys = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.ctrlKey || e.metaKey) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      openPanel();
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && clearable && isRangeSet(current) && !e.altKey) {
      e.preventDefault();
      clear();
    }
  };

  const onPanelBlur = (e: FocusEvent<HTMLDivElement>) => {
    if (within(e.relatedTarget)) return;
    closePanel(false);
  };

  const onPanelKeys = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Escape') return;
    // The panel only: not the dialog it sits in, nor the screen's Back
    e.preventDefault();
    e.stopPropagation();
    closePanel(true);
  };

  const onBoxKeys = (side: 'from' | 'to') => (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      if (!commitTyped(side)) return;
      if (side === 'from') toBox.current?.focus();
      else closePanel(true);
    } else if (e.key === 'Escape' && (drafts[side] !== null || messages[side])) {
      e.preventDefault();
      e.stopPropagation();
      setDrafts((d) => ({ ...d, [side]: null }));
      setMessages((m) => ({ ...m, [side]: null }));
    }
  };

  const roomIn = (n: number) => {
    const target = fromIso(n < 0 ? addMonths(view, n) : addMonths(view, months - 1 + n))!;
    return monthHasRoom(target.year, target.month, lo, hi);
  };

  const status = anchor ? `First day ${formatDay(anchor)}. Now choose the last day.` : isRangeSet(current) ? `${formatRange(current, 'text')}${rangeLength(current) ? ` (${rangeLength(current)})` : ''}` : 'Choose the first day, then the last.';

  return (
    <>
      <RangeFace
        value={current}
        placeholder={placeholderOf(label, placeholder)}
        name={name}
        id={fieldId}
        large={large}
        disabled={disabled}
        clearable={clearable}
        className={className}
        expanded={open}
        controls={panelId}
        buttonRef={trigger}
        boxRef={box}
        onPointerDown={() => {
          openAtPress.current = open;
        }}
        onOpen={() => {
          if (openAtPress.current || open) closePanel(true);
          else openPanel();
          openAtPress.current = false;
        }}
        onClear={clear}
        onKeyDown={onTriggerKeys}
      />
      <div
        ref={panel}
        id={panelId}
        role="dialog"
        aria-label={`${name}: choose a range`}
        aria-describedby={statusId}
        tabIndex={-1}
        {...(popover ? POPOVER_AUTO : {})}
        onKeyDown={onPanelKeys}
        onBlur={onPanelBlur}
        onClick={(e) => e.preventDefault()}
        className={cx(
          'popover-motion fixed m-0 w-max overflow-y-auto overscroll-contain rounded-xl border-0 bg-white p-2.5 text-sm text-slate-700 shadow-lift ring-1 ring-slate-900/10 focus:outline-none',
          !open && 'hidden',
          !popover && 'z-[60]',
        )}
      >
        {open && focusDay && view && (
          <div className={cx('flex gap-3', beside ? 'flex-row' : 'flex-col')}>
            {/* The quick ranges: a column beside the calendar when there is room across, else a row of chips above it */}
            <div role="group" aria-label="Quick ranges" className={beside ? 'flex w-36 shrink-0 flex-col gap-0.5 border-r border-slate-100 pr-3' : 'flex flex-wrap gap-1'}>
              {list.map((p) => {
                const r = presetRange(p, today, lo, hi);
                return (
                  <PresetButton key={p.id} chip={!beside} pressed={preset === p.id} disabled={!r} onClick={() => choosePreset(p)}>
                    {p.label}
                  </PresetButton>
                );
              })}
              <PresetButton
                chip={!beside}
                pressed={isRangeSet(current) && !preset}
                onClick={() => {
                  setAnchor(null);
                  fromBox.current?.focus();
                  fromBox.current?.select();
                }}
              >
                Custom
              </PresetButton>
            </div>

            <div className="min-w-0">
              <div className="mb-2 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-start gap-1.5">
                <TypedDay
                  inputRef={fromBox}
                  id={`${ownId}-from`}
                  label="From"
                  value={drafts.from ?? formatDay(shown.from)}
                  message={messages.from}
                  onText={(t) => {
                    setDrafts((d) => ({ ...d, from: t }));
                    setMessages((m) => ({ ...m, from: null }));
                  }}
                  onKeyDown={onBoxKeys('from')}
                  onBlur={() => commitTyped('from')}
                />
                <span aria-hidden className="pt-2 text-slate-400">–</span>
                <TypedDay
                  inputRef={toBox}
                  id={`${ownId}-to`}
                  label="To"
                  value={drafts.to ?? formatDay(shown.to)}
                  message={messages.to}
                  onText={(t) => {
                    setDrafts((d) => ({ ...d, to: t }));
                    setMessages((m) => ({ ...m, to: null }));
                  }}
                  onKeyDown={onBoxKeys('to')}
                  onBlur={() => commitTyped('to')}
                />
              </div>

              <div className="flex gap-4" onMouseLeave={() => store.set({ hover: null })}>
                {Array.from({ length: months }, (_, i) => {
                  const month = addMonths(view, i);
                  return (
                    <RangeMonth
                      key={month}
                      month={month}
                      headingId={`${ownId}-m${i}`}
                      focusDay={focusDay}
                      from={current.from}
                      to={current.to}
                      today={today}
                      min={lo}
                      max={hi}
                      store={store}
                      onGridKeys={onGridKeys}
                      onPick={pick}
                      onFocusDay={setFocus}
                      onShift={shiftView}
                      first={i === 0}
                      last={i === months - 1}
                      canPrevYear={i === 0 && roomIn(-12)}
                      canPrev={i === 0 && roomIn(-1)}
                      canNext={i === months - 1 && roomIn(1)}
                      canNextYear={i === months - 1 && roomIn(12)}
                    />
                  );
                })}
              </div>

              <div className="mt-1.5 flex min-h-[28px] items-center justify-between gap-3 border-t border-slate-100 pt-1.5">
                <p id={statusId} aria-live="polite" className="min-w-0 text-xs text-slate-500">
                  {status}
                </p>
                {clearable && isRangeSet(current) && (
                  <button
                    type="button"
                    onClick={() => {
                      clear();
                      closePanel(true);
                    }}
                    className="shrink-0 rounded-lg px-2.5 py-1 font-semibold text-slate-600 transition-colors duration-fast ease-standard hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </>
  );
}

/** A quick range: a 32 px row beside the calendar, a 32 px chip above it, or (`large`) the phone sheet's 44 px button. The
 *  one in force is marked (tinted, bold, aria-pressed). */
function PresetButton({ pressed, disabled, onClick, children, large, chip }: { pressed: boolean; disabled?: boolean; onClick: () => void; children: ReactNode; large?: boolean; chip?: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
      className={cx(
        'whitespace-nowrap text-sm transition-colors duration-fast ease-standard focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:cursor-not-allowed disabled:text-slate-300 motion-reduce:transition-none',
        large ? 'min-h-[44px] rounded-full px-4 ring-1 ring-inset' : chip ? 'h-8 rounded-full px-3 ring-1 ring-inset' : 'h-8 rounded-lg px-2 text-left',
        pressed ? 'bg-brand-50 font-semibold text-brand-800 ring-brand-300' : 'font-medium text-slate-700 ring-slate-200 hover:bg-slate-100 hover:text-slate-900 disabled:hover:bg-transparent',
      )}
    >
      {children}
    </button>
  );
}

/** A typing box, 36 px high (DateField's compact size), named by its label for screen readers and by its placeholder (From,
 *  To) on screen while empty: two fit across one month. */
function TypedDay({ inputRef, id, label, value, message, onText, onKeyDown, onBlur }: { inputRef: Ref<HTMLInputElement>; id: string; label: string; value: string; message: string | null; onText: (t: string) => void; onKeyDown: (e: KeyboardEvent<HTMLInputElement>) => void; onBlur: () => void }) {
  const messageId = `${id}-message`;
  return (
    <div className="min-w-0">
      <div className="flex items-center">
        <label htmlFor={id} className="sr-only">
          {label}
        </label>
        <input
          ref={inputRef}
          id={id}
          type="text"
          value={value}
          placeholder={label}
          autoComplete="off"
          spellCheck={false}
          aria-invalid={!!message || undefined}
          aria-describedby={message ? messageId : undefined}
          onChange={(e) => onText(e.target.value)}
          onKeyDown={onKeyDown}
          onBlur={onBlur}
          className={cx('input h-9 w-full min-w-0 py-1 text-sm tabular-nums', message && 'border-rose-400 focus:border-rose-500 focus:ring-rose-500/20')}
        />
      </div>
      {message && (
        <p id={messageId} role="alert" className="mt-1 max-w-[16rem] text-xs text-rose-700">
          {message}
        </p>
      )}
    </div>
  );
}

interface RangeMonthProps {
  /** The month's first day, `YYYY-MM-01`. */
  month: string;
  headingId: string;
  /** The grid's one Tab stop (a roving tabindex). */
  focusDay: string;
  /** The chosen range. */
  from: string;
  to: string;
  today: string;
  min?: string;
  max?: string;
  store: ShadeStore;
  onGridKeys: (e: KeyboardEvent<HTMLTableElement>) => void;
  onPick: (day: string) => void;
  onFocusDay: (day: string) => void;
  onShift: (months: number) => void;
  /** The first month shown (the previous buttons) and the last (the next buttons). */
  first: boolean;
  last: boolean;
  canPrevYear: boolean;
  canPrev: boolean;
  canNext: boolean;
  canNextYear: boolean;
}

/** One month of the calendar. Memoized with stable props: typing in the boxes or a mouse over the days never re-renders it. */
export const RangeMonth = memo(function RangeMonth({ month, headingId, focusDay, from, to, today, min, max, store, onGridKeys, onPick, onFocusDay, onShift, first, last, canPrevYear, canPrev, canNext, canNextYear }: RangeMonthProps) {
  const at = fromIso(month)!;
  // Six weeks of seven days, worked out once per month
  const weeks = useMemo(() => monthGrid(at.year, at.month), [at.year, at.month]);
  return (
    <div className="w-60 shrink-0">
      <div className="mb-1 flex h-7 items-center gap-0.5">
        {first && (
          <>
            <NavButton label="Previous year" disabled={!canPrevYear} onClick={() => onShift(-12)}>
              <ChevronsLeft className="h-4 w-4" aria-hidden />
            </NavButton>
            <NavButton label="Previous month" disabled={!canPrev} onClick={() => onShift(-1)}>
              <ChevronLeft className="h-4 w-4" aria-hidden />
            </NavButton>
          </>
        )}
        <p id={headingId} aria-live="polite" className="min-w-0 flex-1 text-center font-semibold text-slate-900">
          {monthLabel(at.year, at.month)}
        </p>
        {last && (
          <>
            <NavButton label="Next month" disabled={!canNext} onClick={() => onShift(1)}>
              <ChevronRight className="h-4 w-4" aria-hidden />
            </NavButton>
            <NavButton label="Next year" disabled={!canNextYear} onClick={() => onShift(12)}>
              <ChevronsRight className="h-4 w-4" aria-hidden />
            </NavButton>
          </>
        )}
      </div>
      <table role="grid" aria-labelledby={headingId} onKeyDown={onGridKeys} className="w-full table-fixed border-collapse">
        <thead>
          <tr>
            {WEEKDAY_SHORT.map((d, i) => (
              <th key={d} scope="col" abbr={WEEKDAY_NAMES[i]} className="pb-0.5 text-center text-label-sm font-semibold text-slate-500">
                {d}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeks.map((week, w) => (
            // The six rows are fixed in number and never reorder: the index is their identity
            <tr key={w}>
              {week.map((d, c) =>
                d ? (
                  <DayCell key={d} day={d} store={store} from={from} to={to} allowed={inRange(d, min, max)} isToday={d === today} tabbable={d === focusDay} onPick={onPick} onFocusDay={onFocusDay} />
                ) : (
                  <td key={`blank-${c}`} className="p-0" />
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
});

const POSITION_WORDS = { start: ', first day of the range', end: ', last day of the range', single: ', the range', inside: ', in the range' } as const;

interface DayCellProps {
  day: string;
  store: ShadeStore;
  from: string;
  to: string;
  allowed: boolean;
  isToday: boolean;
  tabbable: boolean;
  onPick: (day: string) => void;
  onFocusDay: (day: string) => void;
}

/**
 * One day. Memoized, and its shading read from the store as one string (dayLook): it re-renders only when its own look,
 * its Tab stop or the chosen range changes.
 */
export const DayCell = memo(function DayCell({ day, store, from, to, allowed, isToday, tabbable, onPick, onFocusDay }: DayCellProps) {
  const read = () => dayLook(day, store.get(), from, to);
  const look = useSyncExternalStore(store.subscribe, read, read);
  const choosing = look.startsWith('p-');
  const pos = (choosing ? look.slice(2) : look) as 'none' | 'start' | 'end' | 'single' | 'inside';
  const ends = pos === 'start' || pos === 'end' || pos === 'single';
  return (
    <td
      data-day={day}
      role="gridcell"
      tabIndex={tabbable ? 0 : -1}
      aria-selected={!choosing && pos !== 'none'}
      aria-disabled={!allowed || undefined}
      aria-current={isToday ? 'date' : undefined}
      aria-label={`${formatDayLong(day)}${isToday ? ', today' : ''}${pos !== 'none' && !choosing ? POSITION_WORDS[pos] : ''}`}
      onClick={() => onPick(day)}
      onMouseEnter={allowed ? () => store.set({ hover: day }) : undefined}
      onFocus={tabbable ? undefined : () => onFocusDay(day)}
      className={cx('group relative p-0 text-center focus:outline-none', allowed ? 'cursor-pointer' : 'cursor-not-allowed')}
    >
      {/* The band behind the range: from the middle of its first day to the middle of its last */}
      {(pos === 'start' || pos === 'end' || pos === 'inside') && (
        <span
          aria-hidden
          className={cx(
            'absolute inset-y-0 transition-colors duration-fast ease-standard motion-reduce:transition-none',
            choosing ? 'bg-brand-50/70' : 'bg-brand-50',
            pos === 'start' ? 'left-1/2 right-0' : pos === 'end' ? 'left-0 right-1/2' : 'inset-x-0',
          )}
        />
      )}
      <span
        className={cx(
          'relative mx-auto flex h-8 w-8 items-center justify-center rounded-lg text-sm tabular-nums transition-colors duration-fast ease-standard motion-reduce:transition-none',
          'group-focus-visible:ring-2 group-focus-visible:ring-brand-500',
          !allowed
            ? 'text-slate-300'
            : ends && !choosing
              ? 'bg-brand-600 font-semibold text-white'
              : ends && choosing
                ? 'bg-white font-semibold text-brand-800 ring-2 ring-inset ring-brand-500'
                : pos === 'inside'
                  ? 'text-brand-900 group-hover:bg-brand-100'
                  : 'text-slate-700 group-hover:bg-slate-100',
          isToday && !ends && 'font-semibold text-brand-700 ring-1 ring-inset ring-brand-200',
        )}
      >
        {Number(day.slice(8))}
      </span>
    </td>
  );
});

function NavButton({ label, disabled, onClick, children }: { label: string; disabled: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-500 transition-colors duration-fast ease-standard hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:text-slate-300 disabled:hover:bg-transparent"
    >
      {children}
    </button>
  );
}

// ---------------------------------------------------------------- touch

export interface RangeEditorProps {
  value: DateRange;
  /** A new range; `preset` when a quick range made it (the sheet then closes). */
  onChange: (range: DateRange, preset: boolean) => void;
  presets: readonly DatePreset[];
  min?: string;
  max?: string;
  /** Prefix for the two fields' ids. */
  idBase: string;
}

/**
 * The quick ranges as large buttons and two date fields, From and To, each limited by the other: the phone sheet's body,
 * and the dates section of SearchFilterBar's Filters sheet. The date fields are DateField, so the phone's own picker on
 * touch.
 */
export function RangeEditor({ value, onChange, presets, min, max, idBase }: RangeEditorProps) {
  const lo = isRealDate(min) ? min : undefined;
  const hi = isRealDate(max) ? max : undefined;
  const v = cleanRange(value);
  const today = businessToday();
  const preset = matchingPreset(presets, v, today, lo, hi);
  return (
    <div className="space-y-3">
      {presets.length > 0 && (
        <div role="group" aria-label="Quick ranges" className="flex flex-wrap gap-2">
          {presets.map((p) => {
            const r = presetRange(p, today, lo, hi);
            return (
              <PresetButton key={p.id} large pressed={preset === p.id} disabled={!r} onClick={() => r && onChange(r, true)}>
                {p.label}
              </PresetButton>
            );
          })}
        </div>
      )}
      <div className="grid grid-cols-1 gap-3 min-[360px]:grid-cols-2">
        <div className="min-w-0">
          <label htmlFor={`${idBase}-from`} className="mb-1 block text-sm font-medium text-slate-700">
            From
          </label>
          <DateField id={`${idBase}-from`} value={v.from} min={lo} max={v.to || hi} clearable large className="w-full" onChange={(from) => onChange({ ...v, from }, false)} />
        </div>
        <div className="min-w-0">
          <label htmlFor={`${idBase}-to`} className="mb-1 block text-sm font-medium text-slate-700">
            To
          </label>
          <DateField id={`${idBase}-to`} value={v.to} min={v.from || lo} max={hi} clearable large className="w-full" onChange={(to) => onChange({ ...v, to }, false)} />
        </div>
      </div>
    </div>
  );
}

/** The touch layout: the field opens a bottom sheet with the quick ranges and two of the phone's own date pickers. */
export function TouchRangeField({ value, onChange, label, min, max, presets, lookAhead, id, ariaLabel, placeholder, disabled, clearable = true, large, className }: DateRangeFieldProps) {
  const ownId = useId();
  const name = ariaLabel ?? label ?? 'Dates';
  const list = presets ?? (lookAhead ? DATE_PRESETS.ahead : DATE_PRESETS.default);
  const current = cleanRange(value);
  const [sheet, setSheet] = useState(false);
  const [draft, setDraft] = useState<DateRange>(current);

  const apply = (r: DateRange) => {
    const c = cleanRange(r);
    if (c.from !== current.from || c.to !== current.to) onChange(c);
    setSheet(false);
  };

  return (
    <>
      <RangeFace
        value={current}
        placeholder={placeholderOf(label, placeholder)}
        name={name}
        id={id ?? `${ownId}-field`}
        large={large}
        disabled={disabled}
        clearable={clearable}
        className={className}
        expanded={sheet}
        onOpen={() => {
          if (disabled) return;
          setDraft(current);
          setSheet(true);
        }}
        onClear={() => isRangeSet(current) && onChange(EMPTY_RANGE)}
      />
      <Dialog
        open={sheet}
        onClose={() => setSheet(false)}
        title={label ?? 'Dates'}
        subtitle={formatRange(draft, 'text') || 'Any date'}
        size="sm"
        footer={
          <>
            {clearable && isRangeSet(draft) && (
              <Button variant="secondary" offline="ok" onClick={() => apply(EMPTY_RANGE)}>
                Clear
              </Button>
            )}
            <Button data-primary offline="ok" onClick={() => apply(draft)}>
              Apply
            </Button>
          </>
        }
      >
        <RangeEditor value={draft} presets={list} min={min} max={max} idBase={`${ownId}-sheet`} onChange={(r, viaPreset) => (viaPreset ? apply(r) : setDraft(r))} />
      </Dialog>
    </>
  );
}
