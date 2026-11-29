// The one date field, in place of <input type="date">, whose text follows the PC's locale (22-11-2026 on one PC,
// 11/22/2026 on the next) and whose picker differs in every browser. It always reads `22 Nov 2026` and holds the day as
// `YYYY-MM-DD` (lib/time.ts), the form the API takes.
//
//   <label htmlFor="po-date" className="label">Bill date</label>
//   <DateField id="po-date" value={head.date} max={businessToday()} onChange={(date) => setHead({ ...head, date })} required />
//
// With a mouse (a fine pointer):
// - Type the date and press Enter or move on: 22 Nov 2026, 22 nov, 22/11/2026, 22-11-26, 22.11.2026, 2026-11-22,
//   22112026, t or today, +3 (three days from today), -1. Something that is not a date, or a day outside min and max,
//   keeps the date there was and says why under the field. Esc puts back what was there before typing.
// - Up and Down move the date a day. Alt+Down, or the calendar button, opens the calendar. (F4 is taken: Contra
//   everywhere, submit on order entry and scan review, keyboard/keys.ts.)
// - The calendar (a grid in the top layer, so a dialog or a card never clips it): arrows move a day or a week, PageUp and
//   PageDown a month, with Shift a year; Home and End the week's Monday and Sunday; Enter or Space chooses; Esc closes and
//   returns to the field. Month and year buttons, Today, days outside min and max off, today and the chosen day marked,
//   weeks from Monday. Tab moves through its buttons, and on out of it, which closes it.
// With touch (a coarse pointer): the phone's own date picker, which is the better control there. A real
// <input type="date"> lies invisibly over the field, so a tap opens it, and the field still reads 22 Nov 2026.
// "Today" (t, +3, Up on an empty field, the calendar's Today and its mark) is today in the company's business zone
// (lib/time.ts businessToday), never the PC's own day; pass limits as business dates too (`max={businessToday()}`).
//
// Like a native field it takes `required`, `min` and `max` into the form's own check (the browser's message on submit;
// aria-invalid once it fails) and sends `name` with the form as YYYY-MM-DD. Fully controlled: `onChange` gets the new
// day, or '' when cleared. Name it with <label htmlFor={id}> or `ariaLabel`.
import { CalendarDays, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, X } from 'lucide-react';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type FocusEvent, type KeyboardEvent, type ReactNode } from 'react';
import { useMediaQuery } from '../hooks/useMediaQuery';
import {
  addDays,
  addMonths,
  addYears,
  clampDay,
  endOfWeek,
  formatDay,
  formatDayLong,
  fromIso,
  inRange,
  isRealDate,
  monthGrid,
  monthHasRoom,
  monthLabel,
  parseDateInput,
  rangeProblem,
  weekStart,
  businessToday,
  WEEKDAY_NAMES,
  WEEKDAY_SHORT,
} from '../lib/time';
import { placePopover, supportsPopover } from './popoverPlace';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

const COARSE_POINTER = '(pointer: coarse)';
/** React 18's types do not know the `popover` attribute yet; React passes it to the element as it is. */
const POPOVER_AUTO = { popover: 'auto' } as Record<string, string>;

export interface DateFieldProps {
  /** The day as `YYYY-MM-DD`, or '' for none. */
  value: string;
  /** The new day as `YYYY-MM-DD`, or '' when the field is cleared. */
  onChange: (value: string) => void;
  /** The first day that may be chosen (`YYYY-MM-DD`). */
  min?: string;
  /** The last day that may be chosen (`YYYY-MM-DD`). */
  max?: string;
  /** For a <label htmlFor>: the field's id. */
  id?: string;
  /** Sent with a <form> as YYYY-MM-DD. */
  name?: string;
  /** The field's name for screen readers when no <label> names it. */
  ariaLabel?: string;
  /** Shown while empty. */
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
  /** The phone desks' 48 px field (`.input-lg`). */
  large?: boolean;
  /** Classes for the field's box, as on the input it replaces (`h-10 w-[9.5rem] text-sm`); `.input` is already there. */
  className?: string;
  /** Take the first focus (also in a dialog: Dialog.tsx looks for data-autofocus). */
  autoFocus?: boolean;
  /** Focus has left the field and its calendar. */
  onBlur?: () => void;
  /** A button that empties the field (and Clear in the calendar). */
  clearable?: boolean;
}

/** What a key does in the calendar's grid: move to a day, choose it, or nothing (the key is not the grid's). */
export type CalendarStep = { focus: string } | { pick: string } | null;

/**
 * The calendar grid's keys from the day that has focus: arrows a day or a week, PageUp and PageDown a month (with Shift a
 * year), Home and End the week's Monday and Sunday, Enter or Space choose. A move stops at `min` and `max`, so focus
 * never rests on a day that cannot be chosen.
 */
export function calendarKey(focused: string, key: string, shiftKey: boolean, min?: string, max?: string): CalendarStep {
  let next: string;
  switch (key) {
    case 'ArrowLeft':
      next = addDays(focused, -1);
      break;
    case 'ArrowRight':
      next = addDays(focused, 1);
      break;
    case 'ArrowUp':
      next = addDays(focused, -7);
      break;
    case 'ArrowDown':
      next = addDays(focused, 7);
      break;
    case 'PageUp':
      next = shiftKey ? addYears(focused, -1) : addMonths(focused, -1);
      break;
    case 'PageDown':
      next = shiftKey ? addYears(focused, 1) : addMonths(focused, 1);
      break;
    case 'Home':
      next = weekStart(focused);
      break;
    case 'End':
      next = endOfWeek(focused);
      break;
    case 'Enter':
    case ' ':
      // A day out of range is never chosen; the key is still the grid's (it must not submit a form behind)
      return inRange(focused, min, max) ? { pick: focused } : { focus: focused };
    default:
      return null;
  }
  return { focus: clampDay(next, min, max) };
}

/** What a key does in the typing box: open the calendar, accept the text, put back the old date, or move a day. */
export type FieldStep = 'open' | 'commit' | 'revert' | 'nextDay' | 'previousDay' | null;

export function fieldKey(e: Pick<KeyboardEvent, 'key' | 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey'>): FieldStep {
  if (e.key === 'ArrowDown' && e.altKey) return 'open';
  if (e.altKey || e.metaKey) return null;
  if (e.key === 'Enter') return 'commit';
  if (e.key === 'Escape') return 'revert';
  if (e.ctrlKey || e.shiftKey) return null;
  if (e.key === 'ArrowUp') return 'nextDay';
  if (e.key === 'ArrowDown') return 'previousDay';
  return null;
}

/** The message under the field for text that is not a date. */
export const unreadable = (text: string) => `Could not read “${text}”. Type a date like 22 Nov 2026.`;

/** Mouse and keyboard get the typing box and calendar; touch gets the phone's own picker. */
export function DateField(props: DateFieldProps) {
  const touch = useMediaQuery(COARSE_POINTER, false);
  return touch ? <TouchDateField {...props} /> : <DeskDateField {...props} />;
}

/** The box both layouts draw: the `.input` look, with the focus ring of whatever inside has focus. */
const boxClass = (large: boolean | undefined, invalid: boolean, disabled: boolean | undefined, className: string | undefined) =>
  cx(
    // `border`: the forms plugin gives a border width to real inputs only, and this is a div
    large ? 'input-lg' : 'input',
    'relative flex items-center gap-1.5 border focus-within:border-brand-500 focus-within:ring-2 focus-within:ring-brand-500/20',
    invalid && 'border-rose-400 focus-within:border-rose-500 focus-within:ring-rose-500/20',
    disabled && 'cursor-not-allowed bg-slate-50 text-slate-400',
    className,
  );

/** The mouse-and-keyboard layout: a typing box, a calendar button and the calendar in the top layer. */
export function DeskDateField({ value, onChange, min, max, id, name, ariaLabel, placeholder = 'dd mmm yyyy', disabled, required, large, className, autoFocus, onBlur, clearable }: DateFieldProps) {
  const ownId = useId();
  const fieldId = id ?? `${ownId}-field`;
  const panelId = `${ownId}-calendar`;
  const headingId = `${ownId}-month`;
  const messageId = `${ownId}-message`;
  const hintId = `${ownId}-hint`;
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  /** The calendar was open when the button was pressed: the press outside it closed it, so the click must not reopen it. */
  const openAtPress = useRef(false);
  /** Move focus to the focused day once it is drawn (on opening, after a key in the grid), not after a month button. */
  const focusGrid = useRef(false);
  const [draft, setDraft] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [focusDay, setFocusDay] = useState('');
  /** The form's check found the field empty: shown as invalid from then on while it stays empty. */
  const [checked, setChecked] = useState(false);
  const popover = supportsPopover();

  const lo = isRealDate(min) ? min : undefined;
  const hi = isRealDate(max) ? max : undefined;
  const day = isRealDate(value) ? value : '';
  const range = day ? rangeProblem(day, lo, hi) : null;
  const invalid = !!message || !!range || (checked && !!required && !day);
  const today = businessToday();

  // The range is the form's check too, in the field's words; `required` is the input's own (its text is empty without a day)
  useEffect(() => {
    input.current?.setCustomValidity(range ?? '');
  }, [range]);

  /** Accept typed text: the day it names (or '' for none), or null when it is not a day the field takes. */
  const commitText = (text: string): string | null => {
    const t = text.trim();
    if (!t) {
      setDraft(null);
      setMessage(null);
      if (value) onChange('');
      return '';
    }
    const iso = parseDateInput(t, today);
    const problem = iso ? rangeProblem(iso, lo, hi) : unreadable(t);
    if (!iso || problem) {
      setMessage(problem);
      return null;
    }
    setDraft(null);
    setMessage(null);
    if (iso !== value) onChange(iso);
    return iso;
  };

  const choose = (iso: string) => {
    if (!inRange(iso, lo, hi)) return;
    setDraft(null);
    setMessage(null);
    if (iso !== value) onChange(iso);
    setOpen(false);
    input.current?.focus();
  };

  const clear = () => {
    setDraft(null);
    setMessage(null);
    if (value) onChange('');
  };

  const openCalendar = () => {
    if (disabled || open) return;
    let start = day;
    if (draft !== null) {
      const typed = commitText(draft);
      if (typed === null) setDraft(null); // not a day: the old one stays, and the message says why
      else start = typed;
    }
    setFocusDay(clampDay(start || today, lo, hi));
    focusGrid.current = true;
    setOpen(true);
  };

  const closeCalendar = (returnFocus: boolean) => {
    setOpen(false);
    if (returnFocus) input.current?.focus();
  };

  const place = useCallback(() => {
    if (panel.current && box.current) placePopover(panel.current, box.current);
  }, []);

  // Show and place the calendar; keep it in place while the page scrolls or the screen turns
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

  // Focus follows the focused day: on opening and after a key in the grid (after the effect above has shown the calendar)
  useLayoutEffect(() => {
    if (!open || !focusGrid.current) return;
    focusGrid.current = false;
    panel.current?.querySelector<HTMLElement>(`[data-day="${focusDay}"]`)?.focus({ preventScroll: true });
  }, [open, focusDay]);

  // The browser closed it (a click outside): follow. Without the Popover API, a press outside closes it.
  useLayoutEffect(() => {
    const el = panel.current;
    if (!el) return;
    if (popover) {
      const onToggle = (e: Event) => {
        if ((e as Event & { newState?: string }).newState === 'closed') setOpen(false);
      };
      el.addEventListener('toggle', onToggle);
      return () => el.removeEventListener('toggle', onToggle);
    }
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!el.contains(t) && !box.current?.contains(t)) setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [popover, open]);

  const within = (n: EventTarget | null) => n instanceof Node && (!!box.current?.contains(n) || !!panel.current?.contains(n));

  const onInputKeys = (e: KeyboardEvent<HTMLInputElement>) => {
    const step = fieldKey(e);
    if (!step) return;
    if (step === 'open') {
      e.preventDefault();
      openCalendar();
    } else if (step === 'commit') {
      // A day it can read goes on as Enter always does (next field, or the form's submit); one it cannot stays to be fixed
      if (draft !== null && commitText(draft) === null) {
        e.preventDefault();
        e.stopPropagation();
      }
    } else if (step === 'revert') {
      if (draft === null && !message) return; // nothing typed: Esc is the dialog's or the screen's
      e.preventDefault();
      e.stopPropagation();
      setDraft(null);
      setMessage(null);
    } else {
      e.preventDefault();
      const typed = draft !== null ? parseDateInput(draft, today) : null;
      const from = typed || day;
      // The first press on an empty field gives today
      const next = from ? addDays(from, step === 'nextDay' ? 1 : -1) : today;
      const kept = clampDay(next, lo, hi);
      setDraft(null);
      setMessage(null);
      if (kept !== value) onChange(kept);
    }
  };

  const onInputBlur = (e: FocusEvent<HTMLInputElement>) => {
    if (draft !== null && commitText(draft) === null) setDraft(null); // not a day: the old one stays, the message says why
    if (!within(e.relatedTarget)) onBlur?.();
  };

  const onPanelBlur = (e: FocusEvent<HTMLDivElement>) => {
    if (within(e.relatedTarget)) return;
    setOpen(false);
    onBlur?.();
  };

  const onPanelKeys = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Escape') return;
    // The calendar only: not the dialog it sits in, nor the screen's Back
    e.preventDefault();
    e.stopPropagation();
    closeCalendar(true);
  };

  const onGridKeys = (e: KeyboardEvent<HTMLTableElement>) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const step = calendarKey(focusDay, e.key, e.shiftKey, lo, hi);
    if (!step) return;
    e.preventDefault();
    e.stopPropagation();
    if ('pick' in step) choose(step.pick);
    else {
      focusGrid.current = true;
      setFocusDay(step.focus);
    }
  };

  const describedBy = cx(message && messageId, hintId) || undefined;

  return (
    <>
      <div ref={box} className={boxClass(large, invalid, disabled, className)}>
        <input
          ref={input}
          id={fieldId}
          type="text"
          // The date-picker combobox (ARIA pattern): a text box that opens a dialog with the calendar
          role="combobox"
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-controls={panelId}
          aria-label={ariaLabel}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          value={draft ?? formatDay(day)}
          placeholder={placeholder}
          required={required}
          disabled={disabled}
          autoFocus={autoFocus}
          data-autofocus={autoFocus || undefined}
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => {
            setDraft(e.target.value);
            if (message) setMessage(null);
          }}
          onKeyDown={onInputKeys}
          onBlur={onInputBlur}
          onInvalid={() => setChecked(true)}
          // The box carries the border, ring and padding; the text box inside is bare and takes the box's type size
          className="min-w-0 flex-1 border-0 bg-transparent p-0 text-inherit [font-size:inherit] [line-height:inherit] placeholder:text-slate-500 focus:outline-none focus:ring-0 disabled:cursor-not-allowed"
        />
        <span id={hintId} className="sr-only">
          Type a date such as 22 Nov 2026, or press Alt+Down for a calendar.
        </span>
        {clearable && day && !disabled && (
          <IconButton label="Clear the date" onClick={clear}>
            <X className="h-4 w-4" aria-hidden />
          </IconButton>
        )}
        <IconButton
          label={open ? 'Close the calendar' : 'Choose a date from the calendar'}
          disabled={disabled}
          expanded={open}
          controls={panelId}
          onPointerDown={() => {
            openAtPress.current = open;
          }}
          onClick={() => {
            if (openAtPress.current || open) closeCalendar(true);
            else openCalendar();
            openAtPress.current = false;
          }}
        >
          <CalendarDays className="h-4 w-4" aria-hidden />
        </IconButton>
      </div>
      {name && <input type="hidden" name={name} value={day} />}
      {message && (
        <p id={messageId} role="alert" className="mt-1 text-xs text-rose-700">
          {message}
        </p>
      )}
      <div
        ref={panel}
        id={panelId}
        role="dialog"
        aria-label="Choose a date"
        // A click on the calendar's padding focuses the calendar itself, so focus never falls to the page and closes it
        tabIndex={-1}
        {...(popover ? POPOVER_AUTO : {})}
        onKeyDown={onPanelKeys}
        onBlur={onPanelBlur}
        // Inside a <label>, a click in the calendar must not reach the label (it would focus the field and leave the grid)
        onClick={(e) => e.preventDefault()}
        className={cx(
          'popover-motion fixed m-0 w-[19rem] overflow-y-auto overscroll-contain rounded-xl border-0 bg-white p-3 text-sm text-slate-700 shadow-lift ring-1 ring-slate-900/10 focus:outline-none',
          // No display class while open: it would beat the browser's own rule that hides a closed popover
          !open && 'hidden',
          !popover && 'z-[60]',
        )}
      >
        {open && focusDay && (
          <CalendarMonth
            focusDay={focusDay}
            chosen={day}
            today={today}
            min={lo}
            max={hi}
            headingId={headingId}
            onMove={setFocusDay}
            onGridKeys={onGridKeys}
            onPick={choose}
            onClear={clearable && day ? () => {
              clear();
              closeCalendar(true);
            } : undefined}
          />
        )}
      </div>
    </>
  );
}

/** A small square button inside the field: a mouse press keeps focus in the typing box, and Tab skips it (Alt+Down and
 * Esc do its work from the keyboard), so Tab still goes field to field. */
function IconButton({ label, onClick, onPointerDown, disabled, expanded, controls, children }: { label: string; onClick: () => void; onPointerDown?: () => void; disabled?: boolean; expanded?: boolean; controls?: string; children: ReactNode }) {
  return (
    <button
      type="button"
      tabIndex={-1}
      aria-label={label}
      aria-haspopup={controls ? 'dialog' : undefined}
      aria-expanded={controls ? expanded : undefined}
      aria-controls={controls}
      disabled={disabled}
      onPointerDown={onPointerDown}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      // Negative margins: the button never makes the field taller than the input it replaces
      className="-my-1 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-500 transition-colors duration-fast ease-standard hover:bg-slate-100 hover:text-slate-800 disabled:pointer-events-none disabled:text-slate-300 last:-mr-1"
    >
      {children}
    </button>
  );
}

interface CalendarMonthProps {
  focusDay: string;
  chosen: string;
  today: string;
  min?: string;
  max?: string;
  headingId: string;
  /** A month or year button moved the focused day (focus stays on the button). */
  onMove: (day: string) => void;
  onGridKeys: (e: KeyboardEvent<HTMLTableElement>) => void;
  onPick: (day: string) => void;
  onClear?: () => void;
}

function CalendarMonth({ focusDay, chosen, today, min, max, headingId, onMove, onGridKeys, onPick, onClear }: CalendarMonthProps) {
  const at = fromIso(focusDay)!;
  const weeks = monthGrid(at.year, at.month);
  const shift = (target: string) => onMove(clampDay(target, min, max));
  const roomIn = (months: number) => {
    const t = fromIso(addMonths(focusDay, months))!;
    return monthHasRoom(t.year, t.month, min, max);
  };
  const todayAllowed = inRange(today, min, max);

  return (
    <>
      <div className="mb-2 flex items-center gap-0.5">
        <NavButton label="Previous year" disabled={!roomIn(-12)} onClick={() => shift(addYears(focusDay, -1))}>
          <ChevronsLeft className="h-4 w-4" aria-hidden />
        </NavButton>
        <NavButton label="Previous month" disabled={!roomIn(-1)} onClick={() => shift(addMonths(focusDay, -1))}>
          <ChevronLeft className="h-4 w-4" aria-hidden />
        </NavButton>
        <p id={headingId} aria-live="polite" className="min-w-0 flex-1 text-center font-semibold text-slate-900">
          {monthLabel(at.year, at.month)}
        </p>
        <NavButton label="Next month" disabled={!roomIn(1)} onClick={() => shift(addMonths(focusDay, 1))}>
          <ChevronRight className="h-4 w-4" aria-hidden />
        </NavButton>
        <NavButton label="Next year" disabled={!roomIn(12)} onClick={() => shift(addYears(focusDay, 1))}>
          <ChevronsRight className="h-4 w-4" aria-hidden />
        </NavButton>
      </div>
      <table role="grid" aria-labelledby={headingId} onKeyDown={onGridKeys} className="w-full table-fixed border-collapse">
        <thead>
          <tr>
            {WEEKDAY_SHORT.map((d, i) => (
              <th key={d} scope="col" abbr={WEEKDAY_NAMES[i]} className="pb-1 text-center text-label-sm font-semibold text-slate-500">
                {d}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeks.map((week, w) => (
            <tr key={w}>
              {week.map((d, c) => {
                if (!d) return <td key={`blank-${c}`} className="p-0.5" />;
                const allowed = inRange(d, min, max);
                const isChosen = d === chosen;
                const isToday = d === today;
                return (
                  <td
                    key={d}
                    data-day={d}
                    role="gridcell"
                    // One Tab stop in the grid: the focused day (a roving tabindex); arrows move it
                    tabIndex={d === focusDay ? 0 : -1}
                    aria-selected={isChosen}
                    aria-disabled={!allowed || undefined}
                    aria-current={isToday ? 'date' : undefined}
                    aria-label={`${formatDayLong(d)}${isToday ? ', today' : ''}`}
                    onClick={() => onPick(d)}
                    className={cx('group p-0.5 text-center focus:outline-none', allowed ? 'cursor-pointer' : 'cursor-not-allowed')}
                  >
                    <span
                      className={cx(
                        'mx-auto flex h-9 w-9 items-center justify-center rounded-lg tabular-nums transition-colors duration-fast ease-standard motion-reduce:transition-none',
                        'group-focus-visible:ring-2 group-focus-visible:ring-brand-500',
                        isChosen ? 'bg-brand-600 font-semibold text-white' : !allowed ? 'text-slate-300' : 'text-slate-700 group-hover:bg-slate-100',
                        isToday && !isChosen && 'font-semibold text-brand-700 ring-1 ring-inset ring-brand-200',
                      )}
                    >
                      {Number(d.slice(8))}
                    </span>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-2 flex items-center justify-between gap-2 border-t border-slate-100 pt-2">
        <button
          type="button"
          disabled={!todayAllowed}
          onClick={() => onPick(today)}
          className="rounded-lg px-2.5 py-1.5 font-semibold text-brand-700 transition-colors duration-fast ease-standard hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:text-slate-300 disabled:hover:bg-transparent"
        >
          Today
        </button>
        {onClear && (
          <button
            type="button"
            onClick={onClear}
            className="rounded-lg px-2.5 py-1.5 font-semibold text-slate-600 transition-colors duration-fast ease-standard hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
          >
            Clear
          </button>
        )}
      </div>
    </>
  );
}

function NavButton({ label, disabled, onClick, children }: { label: string; disabled: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 transition-colors duration-fast ease-standard hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:text-slate-300 disabled:hover:bg-transparent"
    >
      {children}
    </button>
  );
}

/** Opens the phone's picker on a tap anywhere on the field, where the browser would not on its own (a touch laptop). */
function showPicker(el: HTMLInputElement) {
  try {
    el.showPicker();
  } catch {
    // Not allowed here (no tap, or already open), or an older browser: the tap opens it as before
  }
}

/**
 * The touch layout: the phone's own date picker. A real <input type="date"> lies invisibly over the field (so a tap
 * opens the picker, and a screen reader meets a native date field), while the field still reads `22 Nov 2026`.
 */
export function TouchDateField({ value, onChange, min, max, id, name, ariaLabel, placeholder = 'dd mmm yyyy', disabled, required, large, className, autoFocus, onBlur, clearable }: DateFieldProps) {
  const native = useRef<HTMLInputElement>(null);
  const [checked, setChecked] = useState(false);
  const lo = isRealDate(min) ? min : undefined;
  const hi = isRealDate(max) ? max : undefined;
  const day = isRealDate(value) ? value : '';
  const range = day ? rangeProblem(day, lo, hi) : null;
  const invalid = !!range || (checked && !!required && !day);

  useEffect(() => {
    native.current?.setCustomValidity(range ?? '');
  }, [range]);

  return (
    <div className={boxClass(large, invalid, disabled, className)}>
      <input
        ref={native}
        type="date"
        id={id}
        name={name}
        value={day}
        min={lo}
        max={hi}
        required={required}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-invalid={invalid || undefined}
        autoFocus={autoFocus}
        data-autofocus={autoFocus || undefined}
        onChange={(e) => onChange(e.target.value)}
        onClick={(e) => showPicker(e.currentTarget)}
        onBlur={() => onBlur?.()}
        onInvalid={() => setChecked(true)}
        // 16 px text even unseen: a phone zooms in on a smaller field when it takes focus
        className="absolute inset-0 h-full w-full cursor-pointer appearance-none border-0 bg-transparent p-0 text-base opacity-0 disabled:cursor-not-allowed"
      />
      <span aria-hidden className={cx('pointer-events-none min-w-0 flex-1 truncate', !day && 'text-slate-400')}>
        {day ? formatDay(day) : placeholder}
      </span>
      {clearable && day && !disabled ? (
        <button
          type="button"
          aria-label="Clear the date"
          onClick={() => onChange('')}
          // Above the invisible date input, and finger-sized
          className="relative z-10 -my-2 -mr-2 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-slate-500 active:bg-slate-100"
        >
          <X className="h-4 w-4" aria-hidden />
        </button>
      ) : (
        <CalendarDays className="pointer-events-none h-4 w-4 shrink-0 text-slate-500" aria-hidden />
      )}
    </div>
  );
}
