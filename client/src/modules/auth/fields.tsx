// The pieces every sign-in screen uses, in the app's own classes (.label, .input-lg) so they look like the rest of the app.
// Keyboard: Enter moves to the next field and, on the last, submits; Esc clears a field that has text in it.
import { Eye, EyeOff } from 'lucide-react';
import { useId, useState, type KeyboardEvent, type ReactNode } from 'react';
import { cx } from '../../components/ui';

/**
 * Enter in a field moves to the next text field; on the last one it submits the form, as a Tally operator expects.
 * Checkboxes are stepped over (Tab reaches them; Space ticks them).
 */
export function onFormEnter(e: KeyboardEvent<HTMLFormElement>) {
  if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
  const target = e.target as HTMLElement;
  if (!(target instanceof HTMLInputElement) || target.type === 'checkbox' || target.type === 'radio') return;
  const fields = Array.from(
    e.currentTarget.querySelectorAll<HTMLElement>('input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([disabled]), button[type=submit]'),
  );
  const next = fields[fields.indexOf(target) + 1];
  if (next && next instanceof HTMLInputElement) {
    e.preventDefault();
    next.focus();
  }
  // The last field, or the next is the submit button: the browser submits the form
}

interface FieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete?: string;
  autoFocus?: boolean;
  inputMode?: 'text' | 'numeric' | 'email';
  maxLength?: number;
  hint?: ReactNode;
  invalid?: boolean;
  disabled?: boolean;
}

export function TextField({ label, value, onChange, hint, invalid, ...rest }: FieldProps) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="label">
        {label}
      </label>
      <input
        id={id}
        className={cx('input-lg', invalid && 'border-rose-400 focus:border-rose-500 focus:ring-rose-500/20')}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && value) {
            e.stopPropagation();
            onChange('');
          }
        }}
        spellCheck={false}
        autoCapitalize="off"
        aria-invalid={invalid || undefined}
        aria-describedby={hint ? `${id}-hint` : undefined}
        {...rest}
      />
      {hint && (
        <p id={`${id}-hint`} className="mt-1.5 text-xs text-slate-500">
          {hint}
        </p>
      )}
    </div>
  );
}

export function PasswordField({ label, value, onChange, hint, invalid, autoComplete = 'current-password', autoFocus, disabled }: FieldProps) {
  const id = useId();
  const [shown, setShown] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const readCaps = (e: KeyboardEvent<HTMLInputElement>) => setCapsLock(e.getModifierState('CapsLock'));
  return (
    <div>
      <label htmlFor={id} className="label">
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          type={shown ? 'text' : 'password'}
          className={cx('input-lg pr-12', invalid && 'border-rose-400 focus:border-rose-500 focus:ring-rose-500/20')}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            readCaps(e);
            if (e.key === 'Escape' && value) {
              e.stopPropagation();
              onChange('');
            }
          }}
          onKeyUp={readCaps}
          onBlur={() => setCapsLock(false)}
          autoComplete={autoComplete}
          autoFocus={autoFocus}
          // A dialog places the first focus itself (components/Dialog.tsx)
          data-autofocus={autoFocus ? '' : undefined}
          disabled={disabled}
          spellCheck={false}
          aria-invalid={invalid || undefined}
          aria-describedby={`${id}-hint`}
        />
        <button
          type="button"
          onClick={() => setShown((s) => !s)}
          className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-xl text-slate-400 hover:text-slate-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
          aria-label={shown ? 'Hide password' : 'Show password'}
          aria-pressed={shown}
        >
          {shown ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </div>
      <p id={`${id}-hint`} className="mt-1.5 text-xs text-slate-500" aria-live="polite">
        {capsLock ? <span className="font-medium text-amber-700">Caps Lock is on.</span> : hint}
      </p>
    </div>
  );
}

export function Checkbox({ label, checked, onChange, hint }: { label: string; checked: boolean; onChange: (v: boolean) => void; hint?: string }) {
  const id = useId();
  return (
    <div className="flex items-start gap-2.5">
      <input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500" />
      <label htmlFor={id} className="text-sm text-slate-700">
        {label}
        {hint && <span className="block text-xs text-slate-500">{hint}</span>}
      </label>
    </div>
  );
}

/** Shared by every form now (components/messages.tsx); re-exported so the sign-in screens' imports stay as they were. */
export { ErrorBox, Notice } from '../../components/messages';

/** At least 10 characters and at most 72 bytes, as auth's rule says. The server also refuses common words and the person's
 *  own name: its message says so, and is shown as it comes. */
export function passwordProblem(password: string, confirm: string): string | null {
  if (password.length < 10) return 'Use at least 10 characters.';
  if (new TextEncoder().encode(password).length > 72) return 'That is too long: keep it to 72 letters or digits.';
  if (confirm && password !== confirm) return "The two passwords don't match.";
  return null;
}

export const PASSWORD_HINT = 'At least 10 characters. Not a common password, and not your name or username.';

/** "4 minutes", "40 seconds": for "try again in …". */
export function waitWords(seconds: number | null): string {
  if (!seconds || seconds <= 0) return 'a little while';
  if (seconds < 60) return `${Math.ceil(seconds)} seconds`;
  const minutes = Math.ceil(seconds / 60);
  return minutes === 1 ? 'a minute' : `${minutes} minutes`;
}
