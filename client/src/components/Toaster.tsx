// Where messages show: bottom right, above the phone navigation on small screens. Screen readers
// hear each one through two live regions that exist from the start (a region added together with its text is often not
// announced). Alt+T moves focus to the newest message; Esc there closes it and returns focus to where it was.
// A message comes in with a short fade and a few pixels of rise (`animate-toast-in`) and goes at once; the region's place
// (`--toast-bottom`, layouts/toastLift.ts) is untouched by it.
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
        // Phones: the full width less a 12 px gutter, 72 px up, clear of the home-bar inset. From 640 px: bottom right, at
        // most 400 px wide, never wider than the screen. On the phone desks (godown, security, driver) their layout sets
        // --toast-bottom at every width, measured to clear the bottom tabs and any action bar docked on them
        // (layouts/toastLift.ts); everywhere else the variable is unset and these places hold.
        className={cx(
          'pointer-events-none fixed inset-x-3 bottom-[var(--toast-bottom,calc(4.5rem+env(safe-area-inset-bottom,0px)))] z-[80] flex flex-col gap-2 no-print',
          'sm:inset-x-auto sm:bottom-[var(--toast-bottom,calc(1rem+env(safe-area-inset-bottom,0px)))] sm:right-4 sm:w-[min(400px,calc(100vw-2rem))]',
        )}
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
              className="pointer-events-auto flex animate-toast-in items-start gap-2.5 rounded-xl bg-white px-3.5 py-3 text-sm text-slate-700 shadow-lift ring-1 ring-slate-900/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
            >
              <Icon className={cx('mt-0.5 h-4 w-4 shrink-0', cls)} aria-hidden />
              <div className="min-w-0 flex-1">
                <span className="whitespace-pre-line break-words">{t.message}</span>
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
                className="-m-1 shrink-0 rounded p-1 text-slate-400 hover:text-slate-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 [@media(pointer:coarse)]:-m-2 [@media(pointer:coarse)]:p-2.5"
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
