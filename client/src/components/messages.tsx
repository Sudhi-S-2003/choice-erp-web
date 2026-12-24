// How every form shows a refusal and a notice: the server's sentence (auth's are sentences since 0.0.2-fix.3), then the Ref
// small, for support. A refusal about a form shows in that form, never as a toast.
import { CheckCircle2, Info } from 'lucide-react';
import type { ReactNode } from 'react';
import { isApiError } from '../api/errors';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

/** The Ref of an error: the request id in the services' logs, small, for support. Nothing for an error that never reached one. */
export function ErrorRef({ error }: { error: unknown }) {
  const ref = isApiError(error) ? error.requestId : null;
  return ref ? <span className="mt-1 block break-all font-mono text-[11px] opacity-70">Ref {ref}</span> : null;
}

/** Any error: an ApiError also shows its Ref. A screen that writes the error's words itself adds `<ErrorRef error={error} />`. */
export function ErrorBox({ error, children }: { error?: Error | null; children?: ReactNode }) {
  // `{!error && 'Not found.'}` as children is `false` when there is an error: that is no words, so the error's own sentence
  // shows (13 Dec 2026: the staff and vehicle pages showed only "Ref …" in an empty box)
  const own = children === false || children === null || children === undefined || children === '' ? null : children;
  if (!error && !own) return null;
  return (
    <div role="alert" className="rounded-xl bg-rose-50 px-3.5 py-3 text-sm text-rose-800 ring-1 ring-inset ring-rose-200">
      {own ?? error?.message}
      <ErrorRef error={error} />
    </div>
  );
}

/**
 * A read that failed, in place of what it would have shown: never an empty list or a blank form that looks like real data.
 * `what` names it ("the rules", "the waiting notes"); `onRetry` asks again (a query's refetch); `words` say the refusal in the
 * screen's own words, in place of the server's sentence.
 */
export function LoadFailed({ error, onRetry, what, words = error?.message }: { error?: Error | null; onRetry: () => unknown; what: string; words?: string }) {
  return (
    <ErrorBox error={error}>
      <span className="block">
        Could not load {what}.{words ? ` ${words}` : ''}
      </span>
      <button type="button" onClick={() => void onRetry()} className="mt-1.5 font-semibold text-rose-900 underline underline-offset-2 hover:text-rose-700 [@media(pointer:coarse)]:inline-flex [@media(pointer:coarse)]:min-h-[48px] [@media(pointer:coarse)]:items-center">
        Try again
      </button>
    </ErrorBox>
  );
}

/**
 * A note in the flow of the page. `info` and `success` say something that just happened or changed (role="status", with an
 * icon). `neutral` is a plain grey box that explains, as a paragraph: why a screen is closed to this role, why a body is
 * gone. No icon and no role, since nothing changed: a screen reader reads it as the page's text (27 Nov 2026, in place of
 * the same box written out on six screens).
 */
export function Notice({ tone = 'info', children }: { tone?: 'info' | 'success' | 'neutral'; children: ReactNode }) {
  if (tone === 'neutral') return <p className="rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-700 ring-1 ring-inset ring-slate-200">{children}</p>;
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
