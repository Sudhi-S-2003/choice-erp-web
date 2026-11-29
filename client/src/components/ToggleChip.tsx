// One choice in a filter shown as a row of chips ("All", "Last day", "Near expiry"): a real button, pressed or not
// (`aria-pressed`), brand-filled when on. Put the row in `role="group"` with a label. 27 Nov 2026: the same chip was
// written out in five screens (rate changes, credit allowances, near expiry, the e-mail lists, the claims report).
import type { ReactNode } from 'react';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

export function ToggleChip({ on, onClick, title, children }: { on: boolean; onClick: () => void; title?: string; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      title={title}
      onClick={onClick}
      className={cx(
        'min-h-[36px] cursor-pointer rounded-full px-3 py-1 text-xs font-semibold ring-1 ring-inset [@media(pointer:coarse)]:min-h-[44px]',
        on ? 'bg-brand-600 text-white ring-brand-600' : 'bg-white text-slate-700 ring-slate-200 hover:ring-slate-300',
      )}
    >
      {children}
    </button>
  );
}
