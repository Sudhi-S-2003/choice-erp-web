// The template editor's value picker (choice-doc plans/EMAIL-TEMPLATE-ENGINE.md section 12): it puts a {{...}} where the
// person was typing, chosen from two groups, "Filled in by the system" (GET /email/variables, the roots this template's
// audience may use) and "Sent by the caller (data)" (the template's own variables), each with its type. A value with display
// formats (a date, an amount) can go in with one ("16 October 2026"). Opened by the "Insert value" button beside a field or
// by Ctrl+Space while typing in it; Up and Down move through the values, Enter puts the one you are on, Esc closes.
import { Braces, Search } from 'lucide-react';
import { createContext, useCallback, useContext, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { ApiVariables, TemplateAudience, TemplateIssue } from '../../api/email';
import { Button, Dialog, TextArea, cx } from '../../components/ui';
import { FORMAT_LABEL, TYPE_FORMATS, VARIABLE_TYPE_LABEL, type VariableType } from '../../domain/email';
import { useKeys } from '../../keyboard/useKeys';
import { insertAt, pickerGroups, placeholder, type DataVariable, type PickerItem } from './templateModel';

/** A text field a value can go into: its element and how its text changes. */
export interface InsertTarget {
  label: string;
  el: () => HTMLInputElement | HTMLTextAreaElement | null;
  set: (text: string) => void;
}

interface InsertApi {
  /** The field the person is in (its focus says so). */
  focus: (target: InsertTarget) => void;
  /** Opens the picker for this field, or the last one focused. */
  open: (target?: InsertTarget) => void;
}

const InsertContext = createContext<InsertApi | null>(null);

const typeWords = (t: string) => VARIABLE_TYPE_LABEL[t as VariableType] ?? t;

/** The type of a placeholder path, for its formats: a data value's declared type, a system field's own. */
function typeOfPath(path: string, catalog: ApiVariables | undefined, data: readonly DataVariable[]): string | null {
  if (path.startsWith('data.')) return data.find((d) => `data.${d.name}` === path)?.type ?? null;
  for (const p of catalog?.providers ?? []) for (const f of p.fields) if (f.path === path) return f.type;
  return null;
}

/**
 * The picker around the editor's fields: every InsertableField inside reports its focus here, and the picker writes into
 * the one last focused. Ctrl+Space opens it from a field (insertValue in keyboard/keys.ts).
 */
export function ValuePickerProvider({
  catalog,
  audience,
  data,
  disabled,
  children,
}: {
  catalog: ApiVariables | undefined;
  audience: TemplateAudience;
  data: readonly DataVariable[];
  disabled?: boolean;
  children: ReactNode;
}) {
  const last = useRef<InsertTarget | null>(null);
  const [openFor, setOpenFor] = useState<InsertTarget | null>(null);
  const api = useMemo<InsertApi>(
    () => ({
      focus: (t) => {
        last.current = t;
      },
      open: (t) => {
        const target = t ?? last.current;
        if (!target) return;
        last.current = target;
        setOpenFor(target);
      },
    }),
    [],
  );
  useKeys(
    'Template editor',
    [
      {
        id: 'insertValue',
        run: () => {
          const t = last.current;
          // Only from the field itself: elsewhere the key is left alone
          if (!t || t.el() !== document.activeElement) return false;
          setOpenFor(t);
        },
      },
    ],
    !disabled,
  );
  const insert = useCallback(
    (token: string) => {
      const t = openFor;
      setOpenFor(null);
      if (!t) return;
      const el = t.el();
      const { text, caret } = insertAt(el?.value ?? '', el?.selectionStart, el?.selectionEnd, token);
      t.set(text);
      // After the dialog has closed and given focus back: the caret just after the value
      setTimeout(() => {
        const field = t.el();
        if (!field) return;
        field.focus();
        field.setSelectionRange(caret, caret);
      }, 0);
    },
    [openFor],
  );
  return (
    <InsertContext.Provider value={api}>
      {children}
      {openFor && <PickerDialog target={openFor} catalog={catalog} audience={audience} data={data} onPick={insert} onClose={() => setOpenFor(null)} />}
    </InsertContext.Provider>
  );
}

/** The picker itself; exported for its tests. */
export function PickerDialog({
  target,
  catalog,
  audience,
  data,
  onPick,
  onClose,
}: {
  target: InsertTarget;
  catalog: ApiVariables | undefined;
  audience: TemplateAudience;
  data: readonly DataVariable[];
  onPick: (token: string) => void;
  onClose: () => void;
}) {
  const [typed, setTyped] = useState('');
  const groups = pickerGroups(catalog, audience, data, typed, typeWords);
  const list = useRef<HTMLDivElement>(null);
  // Up and Down move between the values' buttons; from the search box Down goes to the first
  const move = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const buttons = Array.from(list.current?.querySelectorAll<HTMLButtonElement>('[data-pick]') ?? []);
    if (!buttons.length) return;
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next = e.key === 'ArrowDown' ? (at < 0 ? 0 : Math.min(at + 1, buttons.length - 1)) : at <= 0 ? -1 : at - 1;
    e.preventDefault();
    if (next < 0) (e.currentTarget.ownerDocument.getElementById('value-picker-search') as HTMLInputElement | null)?.focus();
    else buttons[next].focus();
  };
  const formatsOf = (item: PickerItem) => TYPE_FORMATS[typeOfPath(item.path, catalog, data) ?? ''] ?? [];
  return (
    <Dialog
      open
      size="lg"
      title="Insert a value"
      subtitle={`Into ${target.label}. The value is filled in for each e-mail when it is made.`}
      onClose={onClose}
      returnFocus={() => target.el()}
      footer={
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      }
    >
      <div className="space-y-4" onKeyDown={move}>
        <label className="block">
          <span className="sr-only">Find a value</span>
          <span className="relative block">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" aria-hidden="true" />
            <input id="value-picker-search" className="input pl-9" type="search" value={typed} data-autofocus onChange={(e) => setTyped(e.target.value)} placeholder="Find: name, invoice, date…" />
          </span>
        </label>
        <div ref={list} className="space-y-5">
          {groups.map((g) => (
            <section key={g.key} aria-label={g.title}>
              <h3 className="mb-1.5 text-sm font-semibold text-slate-900">{g.title}</h3>
              {g.items.length === 0 ? (
                <p className="text-sm text-slate-600">{typed ? 'Nothing matches.' : g.key === 'data' ? 'This template declares no values of its own yet.' : 'None for this template.'}</p>
              ) : (
                <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                  {g.items.map((item) => (
                    <li key={item.path} className="flex flex-wrap items-center gap-2 px-3 py-2">
                      <button
                        type="button"
                        data-pick
                        onClick={() => onPick(placeholder(item.path))}
                        className="flex min-h-[40px] min-w-0 flex-1 cursor-pointer flex-col items-start rounded-lg px-2 py-1 text-left hover:bg-brand-50 focus-visible:bg-brand-50 [@media(pointer:coarse)]:min-h-[48px]"
                      >
                        <span className="font-mono text-sm font-semibold text-slate-900 [overflow-wrap:anywhere]">{placeholder(item.path)}</span>
                        <span className="text-xs text-slate-600">
                          {item.label} · {item.type}
                          {item.example ? ` · e.g. ${item.example}` : ''}
                        </span>
                      </button>
                      {formatsOf(item).length > 0 && (
                        <span className="flex flex-wrap items-center gap-1" role="group" aria-label={`Insert ${item.path} shown as`}>
                          {formatsOf(item).map((f) => (
                            <button
                              key={f}
                              type="button"
                              data-pick
                              onClick={() => onPick(placeholder(item.path, f))}
                              className="min-h-[32px] cursor-pointer rounded-lg bg-slate-100 px-2 py-1 text-[11px] font-semibold text-slate-700 ring-1 ring-inset ring-slate-200 hover:bg-brand-50 hover:text-brand-700 [@media(pointer:coarse)]:min-h-[44px]"
                            >
                              {FORMAT_LABEL[f] ?? f}
                              <span className="sr-only"> ({f})</span>
                            </button>
                          ))}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>
      </div>
    </Dialog>
  );
}

/**
 * A text field a value can be put into: its label, the "Insert value" button, and the issues the service lists for it
 * (errors in red, warnings in amber, described to screen readers).
 */
export function InsertableField({
  id,
  label,
  value,
  onChange,
  multiline,
  rows = 4,
  maxLength,
  placeholder: hint,
  help,
  errors = [],
  warnings = [],
  readOnly,
  mono,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (text: string) => void;
  multiline?: boolean;
  rows?: number;
  maxLength?: number;
  placeholder?: string;
  help?: ReactNode;
  errors?: readonly TemplateIssue[];
  warnings?: readonly TemplateIssue[];
  readOnly?: boolean;
  mono?: boolean;
}) {
  const api = useContext(InsertContext);
  const input = useRef<HTMLInputElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const latest = useRef(onChange);
  latest.current = onChange;
  const target = useMemo<InsertTarget>(() => ({ label: label.toLowerCase(), el: () => input.current ?? area.current, set: (t) => latest.current(t) }), [label]);
  const describedBy = [help ? `${id}-help` : null, errors.length ? `${id}-errors` : null, warnings.length ? `${id}-warnings` : null].filter(Boolean).join(' ') || undefined;
  const common = {
    id,
    value,
    maxLength,
    placeholder: hint,
    readOnly,
    'aria-invalid': errors.length ? true : undefined,
    'aria-describedby': describedBy,
    onFocus: () => api?.focus(target),
    className: cx('input', mono && 'font-mono text-[13px]', errors.length > 0 && 'ring-2 ring-rose-300'),
  };
  return (
    <div className="min-w-0">
      <div className="flex items-end justify-between gap-2">
        <label htmlFor={id} className="label">
          {label}
        </label>
        {api && !readOnly && (
          <button
            type="button"
            onClick={() => api.open(target)}
            className="mb-1 inline-flex min-h-[28px] cursor-pointer items-center gap-1 rounded-md px-1.5 text-xs font-semibold text-brand-700 hover:bg-brand-50 [@media(pointer:coarse)]:min-h-[44px]"
          >
            <Braces className="h-3.5 w-3.5" aria-hidden="true" /> Insert value<span className="sr-only"> into {label.toLowerCase()}</span>
          </button>
        )}
      </div>
      {multiline ? <TextArea ref={area} minRows={rows} onChange={(e) => onChange(e.target.value)} {...common} mono={mono} className={cx(errors.length > 0 && 'ring-2 ring-rose-300')} /> : <input ref={input} onChange={(e) => onChange(e.target.value)} {...common} />}
      {help && (
        <span id={`${id}-help`} className="mt-1 block text-xs text-slate-500">
          {help}
        </span>
      )}
      {errors.length > 0 && (
        <ul id={`${id}-errors`} className="mt-1 space-y-0.5 text-xs text-rose-700">
          {errors.map((i, n) => (
            <li key={`e-${n}`}>{i.message}</li>
          ))}
        </ul>
      )}
      {warnings.length > 0 && (
        <ul id={`${id}-warnings`} className="mt-1 space-y-0.5 text-xs text-amber-800">
          {warnings.map((i, n) => (
            <li key={`w-${n}`}>{i.message}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
