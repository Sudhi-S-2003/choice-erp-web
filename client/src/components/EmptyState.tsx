// What a list says when it has nothing to show (Stage 8): why it is empty and what to do next, in a person's words.
// `icon` takes a lucide icon (`icon={ClipboardList}`) or an element; `description` (older screens pass `hint`) explains;
// `actionLabel` + `onAction` adds the one next step (older screens pass their own `action` node).
// components/ui.tsx re-exports this, so every screen's EmptyState is this one.
import { isValidElement, type ReactElement, type ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';

export interface EmptyStateProps {
  icon?: LucideIcon | ReactElement;
  title: string;
  description?: ReactNode;
  actionLabel?: string;
  onAction?: () => void;
  /** Older screens: the same as `description`. */
  hint?: ReactNode;
  /** Older screens: their own button or link in place of `actionLabel`. */
  action?: ReactNode;
  /** Inside a card or a table: less padding, no border of its own. */
  compact?: boolean;
  className?: string;
}

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

export function EmptyState({ icon, title, description, actionLabel, onAction, hint, action, compact = false, className }: EmptyStateProps) {
  const Icon = icon && !isValidElement(icon) ? (icon as LucideIcon) : null;
  const text = description ?? hint;
  return (
    <div
      role="status"
      className={cx(
        'flex flex-col items-center justify-center text-center',
        compact ? 'px-4 py-10' : 'rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-14',
        className,
      )}
    >
      {icon && (
        <div aria-hidden className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-50 text-brand-400">
          {Icon ? <Icon className="h-7 w-7" /> : (icon as ReactElement)}
        </div>
      )}
      <p className="font-display text-title-md font-semibold text-slate-800">{title}</p>
      {text && <p className="mt-1 max-w-sm text-sm text-slate-500">{text}</p>}
      {action ? (
        <div className="mt-4">{action}</div>
      ) : (
        actionLabel &&
        onAction && (
          <button
            type="button"
            onClick={onAction}
            className="mt-4 inline-flex h-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-brand-600 px-3.5 text-sm font-semibold text-white shadow-sm shadow-brand-600/20 transition-all hover:bg-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 active:scale-[0.98] [@media(pointer:coarse)]:min-h-[48px]"
          >
            {actionLabel}
          </button>
        )
      )}
    </div>
  );
}
