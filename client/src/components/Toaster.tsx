// Where messages show: bottom right, above the phone navigation on small screens (the demo's place and look). Screen readers
// hear each one through two live regions that exist from the start (a region added together with its text is often not
// announced). Alt+T moves focus to the newest message; Esc there closes it and returns focus to where it was.
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useKeys } from '../keyboard/useKeys';
import { useToasts, type Toast } from '../store/toast';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

const STYLE = {
  success: { cls: 'text-emerald-600', Icon: CheckCircle2 },
  error: { cls: 'text-rose-600', Icon: XCircle },
  warning: { cls: 'text-amber-500', Icon: AlertTriangle },
  info: { cls: 'text-brand-600', Icon: Info },
};

/** What the live regions read out: the newest message of each kind. Cleared first so the same words are read again. */
function useAnnouncement(toasts: Toast[], assertive: boolean) {
  const [text, setText] = useState('');
  // The id and the words: a message replaced through its `key` keeps its id, and must still be read out
  const last = useRef('');
  useEffect(() => {
    const newest = [...toasts].reverse().find((t) => (t.tone === 'error') === assertive);
    const stamp = newest ? `${newest.id}:${newest.message}` : '';
    if (!newest || stamp === last.current) return;
    last.current = stamp;
    setText('');
    const t = setTimeout(() => setText(newest.message), 100);
    return () => clearTimeout(t);
  }, [toasts, assertive]);
  return text;
}

export function Toaster() {
  const toasts = useToasts((s) => s.toasts);
  const dismiss = useToasts((s) => s.dismiss);
  const setPaused = useToasts((s) => s.setPaused);
  const region = useRef<HTMLDivElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  const hovered = useRef(false);
  const polite = useAnnouncement(toasts, false);
  const assertive = useAnnouncement(toasts, true);

  // Reads only refs and the store's stable setter, so one function serves every render and the listener is added once
  const syncPause = useCallback(() => {
    const focused = !!region.current?.contains(document.activeElement);
    setPaused(hovered.current || focused || document.visibilityState === 'hidden');
  }, [setPaused]);

  useEffect(() => {
    document.addEventListener('visibilitychange', syncPause);
    return () => document.removeEventListener('visibilitychange', syncPause);
  }, [syncPause]);

  useKeys('Messages', [
    {
      id: 'messages',
      run: () => {
        const newest = region.current?.querySelector<HTMLElement>('[data-toast]:last-of-type');
        if (!newest) return false;
        returnTo.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        newest.focus();
      },
    },
  ]);

  const close = (id: number, fromKeyboard: boolean) => {
    dismiss(id);
    if (fromKeyboard) {
      const back = returnTo.current;
      returnTo.current = null;
      setTimeout(() => (back?.isConnected ? back : document.querySelector<HTMLElement>('main'))?.focus(), 0);
    }
  };

  return (
    <>
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {polite}
      </div>
      <div className="sr-only" aria-live="assertive" aria-atomic="true">
        {assertive}
      </div>
      <section
        ref={region}
        aria-label="Messages"
        className="pointer-events-none fixed bottom-20 right-4 z-[80] flex w-[min(92vw,400px)] flex-col gap-2 sm:bottom-4 no-print"
        onPointerEnter={() => {
          hovered.current = true;
          syncPause();
        }}
        onPointerLeave={() => {
          hovered.current = false;
          syncPause();
        }}
        onFocus={syncPause}
        onBlur={() => setTimeout(syncPause, 0)}
      >
        {toasts.map((t) => {
          const { cls, Icon } = STYLE[t.tone];
          return (
            <div
              key={t.id}
              data-toast
              tabIndex={-1}
              onKeyDown={(e) => {
                if (e.key !== 'Escape') return;
                e.preventDefault();
                e.stopPropagation();
                close(t.id, true);
              }}
              className="pointer-events-auto flex items-start gap-2.5 rounded-xl bg-white px-3.5 py-3 text-sm text-slate-700 shadow-lift ring-1 ring-slate-900/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
            >
              <Icon className={cx('mt-0.5 h-4 w-4 shrink-0', cls)} aria-hidden />
              <div className="min-w-0 flex-1">
                <span className="whitespace-pre-line">{t.message}</span>
                {t.ref && <span className="mt-0.5 block font-mono text-[11px] text-slate-400">Ref {t.ref}</span>}
                {t.action && (
                  <button
                    type="button"
                    onClick={() => {
                      t.action?.onSelect();
                      close(t.id, false);
                    }}
                    className="mt-1.5 block rounded font-semibold text-brand-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                  >
                    {t.action.label}
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={(e) => close(t.id, e.detail === 0)}
                className="rounded text-slate-400 hover:text-slate-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                aria-label="Dismiss notification"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          );
        })}
      </section>
    </>
  );
}
