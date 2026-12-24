// The two pieces every part of My account is built from: a card with a heading, and a row in it that says one thing and does it.
import type { LucideIcon } from 'lucide-react';
import { useId, type ReactNode } from 'react';

export function SettingsCard({ title, hint, action, children, id }: { title: string; hint?: ReactNode; action?: ReactNode; children: ReactNode; id?: string }) {
  const own = useId();
  const titleId = `${id ?? own}-title`;
  return (
    <section id={id} aria-labelledby={titleId} className="card scroll-mt-20">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 pb-3 pt-4">
        <div className="min-w-0">
          <h2 id={titleId} className="text-title-md font-semibold text-slate-900">
            {title}
          </h2>
          {hint && <p className="text-xs text-slate-600">{hint}</p>}
        </div>
        {action}
      </div>
      <div className="divide-y divide-slate-100 border-t border-slate-100">{children}</div>
    </section>
  );
}

/** What it is, what it means, and its button; on a phone the button goes under the words. */
export function SettingsRow({ icon: Icon, title, children, action }: { icon: LucideIcon; title: ReactNode; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex items-start gap-3.5 px-5 py-4">
      <span aria-hidden="true" className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600">
        <Icon className="h-[18px] w-[18px]" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col items-start gap-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-5">
        <div className="min-w-0">
          <div className="break-words text-sm font-semibold text-slate-900">{title}</div>
          {children && <div className="mt-0.5 text-xs leading-5 text-slate-600">{children}</div>}
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>
    </div>
  );
}
