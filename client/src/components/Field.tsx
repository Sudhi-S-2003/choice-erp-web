// A form field: its label, the control (the children), and the note under it. 27 Nov 2026: five screens each had their own
// copy (staff, vehicles, customers, items, e-mail values); this is the one.
//
// How the label names the control:
// - no `htmlFor`: a plain field (input, textarea, NumberInput) sits inside its <label>;
// - `htmlFor`: a list (Select, SearchSelect) or a date (DateField) is named by a <label for> beside it, never round it, so a
//   click in its open list or calendar never reaches the field again;
// - `ownLabel`: the control carries its own words (a checkbox in its own <label>): the field's label is a caption only.
//
// The note: the problem replaces the hint (`keepHint` shows both, the hint first); `problem` may be a list (each on its own
// line). A native input, textarea or select child gets `aria-describedby` for the note and `aria-invalid` with a problem. A
// component child (Select, DateField) says its own message: pass its `describedBy` the note's id, `${htmlFor}-problem`.
import { Children, cloneElement, isValidElement, useId, type ReactElement, type ReactNode } from 'react';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

const NATIVE = new Set(['input', 'textarea', 'select']);

export interface FieldProps {
  label: ReactNode;
  children: ReactNode;
  hint?: ReactNode;
  /** What is wrong with it, from the form's check; a list shows each on its own line. */
  problem?: string | readonly string[];
  /** The control's id: the label sits beside it (a list or a date). */
  htmlFor?: string;
  /** The control has its own label (a checkbox with its words): the field's label is a caption, not a <label>. */
  ownLabel?: boolean;
  /** Show the hint above the problem rather than in its place. */
  keepHint?: boolean;
  /** Two columns of a form grid from 640 px. */
  wide?: boolean;
  /** More classes for the field's box (a grid span other than `wide`'s, `min-w-0`). */
  className?: string;
}

export function Field({ label, children, hint, problem, htmlFor, ownLabel, keepHint, wide, className }: FieldProps) {
  const own = useId();
  const base = htmlFor ?? own;
  const problems = problem == null ? [] : typeof problem === 'string' ? (problem ? [problem] : []) : problem.filter(Boolean);
  const showHint = hint != null && hint !== false && hint !== '' && (keepHint || problems.length === 0);
  const ids = [...problems.map((_, n) => (n === 0 ? `${base}-problem` : `${base}-problem-${n}`)), ...(showHint ? [`${base}-hint`] : [])];
  const notes = (
    <>
      {showHint && (
        <span id={`${base}-hint`} className="mt-1 block text-xs text-slate-500">
          {hint}
        </span>
      )}
      {problems.map((p, n) => (
        <span key={n} id={n === 0 ? `${base}-problem` : `${base}-problem-${n}`} className="mt-1 block text-xs text-rose-700">
          {p}
        </span>
      ))}
    </>
  );
  const control = describe(children, ids, problems.length > 0);
  const box = cx('block', wide && 'sm:col-span-2', className);
  if (htmlFor || ownLabel)
    return (
      <div className={box}>
        {htmlFor ? (
          <label htmlFor={htmlFor} className="label">
            {label}
          </label>
        ) : (
          <span className="label">{label}</span>
        )}
        {control}
        {notes}
      </div>
    );
  return (
    <label className={box}>
      <span className="label">{label}</span>
      {control}
      {notes}
    </label>
  );
}

/** A single native control child points at the notes (its own aria-describedby kept first); anything else is left as it is. */
function describe(children: ReactNode, ids: string[], invalid: boolean): ReactNode {
  if (ids.length === 0 || Children.count(children) !== 1 || !isValidElement(children) || typeof children.type !== 'string' || !NATIVE.has(children.type)) return children;
  const el = children as ReactElement<{ 'aria-describedby'?: string; 'aria-invalid'?: boolean | 'true' | 'false' }>;
  const describedBy = cx(el.props['aria-describedby'], ...ids);
  return cloneElement(el, { 'aria-describedby': describedBy, 'aria-invalid': el.props['aria-invalid'] ?? (invalid || undefined) });
}
