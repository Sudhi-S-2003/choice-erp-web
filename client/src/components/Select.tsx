// The one control for a short, fixed list (a status, a GST rate, a price level, Yes/No), in place of a raw <select>.
//
//   <label htmlFor="gst-rate" className="label">GST rate</label>
//   <Select id="gst-rate" value={rate} onChange={setRate} options={GST_RATES.map((r) => ({ value: String(r), label: `${r}%` }))} />
//
// - With a mouse (a fine pointer): the app's own list, the same as SearchSelect's (it is SearchSelect, without a search
//   box), so a PC no longer shows the system's dated drop-down. Keys as a native select: Enter, Space, Down or Up open
//   it; in the list Up, Down, Home, End move, a letter jumps, Enter chooses, Esc closes. On the closed field a letter (or a
//   few typed quickly, "ka" for Kannur) chooses the next option starting with it, as a native select does.
// - With touch (a coarse pointer): a native <select> in the field's look, because the phone's own picker is the better
//   control there.
// The pointer is read once from matchMedia('(pointer: coarse)') and followed when it changes (hooks/useMediaQuery.ts).
// A value no option has shows `placeholder`. Long or data-driven lists use SearchSelect itself, with its search box.
import { useRef, type KeyboardEvent } from 'react';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { SearchSelect } from './SearchSelect';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

const COARSE_POINTER = '(pointer: coarse)';
/** Letters typed closer together than this make one word for the jump ("ka"); a longer pause starts again. */
export const TYPEAHEAD_MS = 700;

export interface SelectChoice {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectProps {
  value: string;
  onChange: (value: string) => void;
  options: readonly SelectChoice[];
  /** For a <label htmlFor>: the field's id. */
  id?: string;
  /** The field's name for screen readers when no <label> names it. */
  ariaLabel?: string;
  disabled?: boolean;
  /** The phone desks' 48 px field (`.input-lg`). */
  large?: boolean;
  /** Classes for the field, as on the <select> it replaces; `.input` is already there. */
  className?: string;
  /** Shown when the value matches no option. */
  placeholder?: string;
  /** Sent with a <form>. */
  name?: string;
  /** Take the first focus (also in a dialog: Dialog.tsx looks for data-autofocus). */
  autoFocus?: boolean;
  /** The field holds a refused value (aria-invalid), and the id of the message that says why (aria-describedby). */
  invalid?: boolean;
  describedBy?: string;
}

/**
 * The option a typed letter or word jumps to, as a native select does: the same letter typed again (or once) moves on to
 * the next option starting with it, wrapping; a longer word finds the first option from the current one that starts with
 * it. Disabled options are skipped. Null when nothing starts with it.
 */
export function typeaheadMatch(options: readonly SelectChoice[], current: string, typed: string): string | null {
  const q = typed.toLowerCase();
  const usable = options.filter((o) => !o.disabled);
  if (!q || !usable.length) return null;
  const repeated = [...q].every((ch) => ch === q[0]);
  const prefix = repeated ? q[0] : q;
  const at = usable.findIndex((o) => o.value === current);
  const from = at < 0 ? 0 : at + (repeated ? 1 : 0);
  for (let n = 0; n < usable.length; n++) {
    const o = usable[(from + n) % usable.length];
    if (o.label.toLowerCase().startsWith(prefix)) return o.value;
  }
  return null;
}

export function Select(props: SelectProps) {
  const touch = useMediaQuery(COARSE_POINTER, false);
  return touch ? <NativeSelect {...props} /> : <DeskSelect {...props} />;
}

/** The mouse-and-keyboard layout: SearchSelect without its search box, plus the native select's letter jump. */
export function DeskSelect({ value, onChange, options, id, ariaLabel, disabled, large, className, placeholder, name, autoFocus, invalid, describedBy }: SelectProps) {
  const typed = useRef({ text: '', at: 0 });

  // On the closed field (SearchSelect's button: role combobox, not expanded), a letter chooses as a native select does.
  // Open, the list does its own letter jump.
  const onKeyDownCapture = (e: KeyboardEvent<HTMLSpanElement>) => {
    const t = e.target as HTMLElement;
    if (t.getAttribute('role') !== 'combobox' || t.getAttribute('aria-expanded') === 'true') return;
    if (e.key.length !== 1 || !/\S/.test(e.key) || e.ctrlKey || e.altKey || e.metaKey) return;
    const now = Date.now();
    const text = now - typed.current.at > TYPEAHEAD_MS ? e.key : typed.current.text + e.key;
    typed.current = { text, at: now };
    const hit = typeaheadMatch(options, value, text);
    if (hit === null) return; // not an option's letter: the key goes on (a screen's own key, Help's ?)
    e.preventDefault();
    e.stopPropagation();
    if (hit !== value) onChange(hit);
  };

  return (
    // `contents`: the wrapper only listens; the field lays out as if it were not there
    <span className="contents" onKeyDownCapture={onKeyDownCapture}>
      <SearchSelect value={value} onChange={onChange} options={options} search={false} id={id} ariaLabel={ariaLabel} placeholder={placeholder} disabled={disabled} large={large} className={className} autoFocus={autoFocus} invalid={invalid} describedBy={describedBy} />
      {name && <input type="hidden" name={name} value={value} />}
    </span>
  );
}

/** The touch layout: a native <select> in the field's look, so the phone shows its own picker. */
export function NativeSelect({ value, onChange, options, id, ariaLabel, disabled, large, className, placeholder = 'Choose…', name, autoFocus, invalid, describedBy }: SelectProps) {
  const missing = !options.some((o) => o.value === value);
  return (
    <select
      id={id}
      name={name}
      value={value}
      disabled={disabled}
      aria-label={ariaLabel}
      aria-invalid={invalid || undefined}
      aria-describedby={describedBy}
      autoFocus={autoFocus}
      data-autofocus={autoFocus || undefined}
      onChange={(e) => onChange(e.target.value)}
      // pr-9: room for the forms plugin's chevron, which `.input`'s own padding would otherwise cover
      className={cx(large ? 'input-lg' : 'input', 'pr-9', missing && 'text-slate-400', className)}
    >
      {missing && (
        <option value={value} disabled>
          {placeholder}
        </option>
      )}
      {options.map((o) => (
        <option key={o.value} value={o.value} disabled={o.disabled} className="text-slate-900">
          {o.label}
        </option>
      ))}
    </select>
  );
}
