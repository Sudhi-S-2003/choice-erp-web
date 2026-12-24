// An on/off setting that takes effect at once (a checkbox is for a choice saved with a form). A native checkbox underneath, so Space
// turns it, a screen reader says "switch, on", and the whole row is its target.
import { useId, type ReactNode } from 'react';

interface Props {
  label: string;
  hint?: ReactNode;
  checked: boolean;
  onChange: (on: boolean) => void;
  disabled?: boolean;
}

export function SwitchRow({ label, hint, checked, onChange, disabled }: Props) {
  const id = useId();
  return (
    <label className="flex min-h-[48px] cursor-pointer items-start gap-4 px-5 py-3.5 has-[:disabled]:cursor-not-allowed">
      <span className="min-w-0 flex-1">
        <span id={`${id}-name`} className="block text-sm font-semibold text-slate-900">
          {label}
        </span>
        {hint && (
          <span id={`${id}-hint`} className="mt-0.5 block text-xs text-slate-600">
            {hint}
          </span>
        )}
      </span>
      <span className="relative mt-0.5 inline-flex shrink-0">
        <input
          type="checkbox"
          role="switch"
          className="peer sr-only"
          checked={checked}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked)}
          aria-labelledby={`${id}-name`}
          aria-describedby={hint ? `${id}-hint` : undefined}
        />
        <span
          aria-hidden="true"
          className="h-6 w-11 rounded-full bg-slate-300 transition-colors duration-fast after:absolute after:left-0.5 after:top-0.5 after:h-5 after:w-5 after:rounded-full after:bg-white after:shadow after:transition-transform after:duration-fast peer-checked:bg-brand-600 peer-checked:after:translate-x-5 peer-focus-visible:ring-2 peer-focus-visible:ring-brand-500 peer-focus-visible:ring-offset-2 peer-disabled:opacity-50"
        />
      </span>
    </label>
  );
}
