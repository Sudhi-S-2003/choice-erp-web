// How every form shows a refusal and a notice: the server's sentence (auth's are sentences since 0.0.2-fix.3), then the Ref
// small, for support. A refusal about a form shows in that form, never as a toast.
import { CheckCircle2, Info } from 'lucide-react';
import type { ReactNode } from 'react';
import { isApiError } from '../api/errors';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

/** Any error: an ApiError also shows its Ref (the request id in the services' logs). */
export function ErrorBox({ error, children }: { error?: Error | null; children?: ReactNode }) {
  if (!error && !children) return null;
  const ref = isApiError(error) ? error.requestId : null;
  return (
    <div role="alert" className="rounded-xl bg-rose-50 px-3.5 py-3 text-sm text-rose-800 ring-1 ring-inset ring-rose-200">
      {children ?? error?.message}
      {ref && <span className="mt-1 block font-mono text-[11px] text-rose-700/70">Ref {ref}</span>}
    </div>
  );
}

/**
 * A read that failed, in place of what it would have shown: never an empty list or a blank form that looks like real data.
 * `what` names it ("the rules", "the waiting notes"); `onRetry` asks again (a query's refetch).
 */
export function LoadFailed({ error, onRetry, what }: { error?: Error | null; onRetry: () => unknown; what: string }) {
  return (
    <ErrorBox error={error}>
      <span className="block">
        Could not load {what}.{error?.message ? ` ${error.message}` : ''}
      </span>
      <button type="button" onClick={() => void onRetry()} className="mt-1.5 font-semibold text-rose-900 underline underline-offset-2 hover:text-rose-700 [@media(pointer:coarse)]:inline-flex [@media(pointer:coarse)]:min-h-[48px] [@media(pointer:coarse)]:items-center">
        Try again
      </button>
    </ErrorBox>
  );
}

export function Notice({ tone = 'info', children }: { tone?: 'info' | 'success'; children: ReactNode }) {
  const Icon = tone === 'success' ? CheckCircle2 : Info;
  return (
    <div role="status" className={cx('flex items-start gap-2 rounded-xl px-3.5 py-3 text-sm ring-1 ring-inset', tone === 'success' ? 'bg-emerald-50 text-emerald-800 ring-emerald-200' : 'bg-brand-50 text-brand-900 ring-brand-100')}>
      <Icon className="mt-0.5 h-4 w-4 shrink-0" />
      <span>{children}</span>
    </div>
  );
}

/** The shape of a table while it loads, in place of the rows: no spinner in the middle of an empty page. */
export function SkeletonRows({ rows = 8, columns = 4 }: { rows?: number; columns?: number }) {
  return (
    <div aria-hidden className="divide-y divide-slate-100">
      {Array.from({ length: rows }, (_, r) => (
        <div key={r} className="flex h-10 items-center gap-4 px-4">
          {Array.from({ length: columns }, (_, c) => (
            <span key={c} className="h-3 animate-pulse rounded bg-slate-200/70" style={{ width: `${c === 0 ? 28 : 100 / (columns + 2)}%` }} />
          ))}
        </div>
      ))}
    </div>
  );
}
