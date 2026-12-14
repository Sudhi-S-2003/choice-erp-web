// The one dialog every screen uses (`Modal` is this, with the same props), on the browser's own <dialog>:
// showModal() puts it in the top layer and makes the page behind inert, so focus and clicks cannot escape and no z-index is
// needed. What the browser leaves to us is here: the first focus, focus back to the opener, Esc closing only this dialog
// (and asking first when a form in it has changes), the page not scrolling behind it, and when a click outside closes it.
// Motion (index.css `.dialog-motion`): it rises a little as a sheet on a phone and settles from 97 % on a wide screen while
// the backdrop fades, all in CSS (@starting-style; a browser without it shows the dialog at once). The sheet never fades: it
// is opaque from its first frame, so the page cannot show through its text (14 Dec 2026). It closes at once: no
// exit animation, so the unsaved-changes check, the focus return and a dialog opened straight after never wait on one.
// Only its body scrolls, and that scroll stays inside it (overscroll-contain).
// Design: api-integration-doc/frontend-lead-integration-doc/reusable-notifications-and-confirm-dialogs.md
import { X } from 'lucide-react';
import { useId, useLayoutEffect, useRef, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { blockKeysBelow } from '../keyboard/engine';
import { confirm } from '../store/confirm';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

export interface DialogProps {
  open: boolean;
  /** Asked to close: by Esc, the close button, or a click outside a dialog that has no form. */
  onClose: () => void;
  title: ReactNode;
  subtitle?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  /** A form in it has changes: Esc, the close button and a click outside ask before closing. */
  dirty?: boolean;
  /** False while it saves: Esc and the close button do nothing. */
  dismissible?: boolean;
  /** `alertdialog` for a confirmation that destroys something. */
  role?: 'dialog' | 'alertdialog';
  /** Extra keys while it is open (the confirm's Y and N). Called before the dialog's own Esc handling. */
  onKeyDown?: (e: ReactKeyboardEvent<HTMLDialogElement>) => void;
  /**
   * Where focus goes on close when the opener is gone (the button whose action opened it, then left the screen): the
   * control that took its place, so the next key acts there rather than at the top of the screen.
   */
  returnFocus?: () => HTMLElement | null | undefined;
}

const WIDTH = { sm: 'sm:max-w-md', md: 'sm:max-w-lg', lg: 'sm:max-w-3xl', xl: 'sm:max-w-5xl' } as const;
// A searchable dropdown (components/SearchSelect.tsx) is a field too: its button opens a listbox
const FIELDS = 'input:not([type=hidden]):not([disabled]), textarea:not([disabled]), select:not([disabled]), button[aria-haspopup="listbox"]:not([disabled])';
const FOCUSABLE = `${FIELDS}, button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])`;

/** Open dialogs, counted, so the page stays unscrollable until the last one closes. */
let openCount = 0;
function lockScroll() {
  if (openCount++ === 0) document.documentElement.style.overflow = 'hidden';
}
function unlockScroll() {
  if (--openCount <= 0) {
    openCount = 0;
    document.documentElement.style.overflow = '';
  }
}

/**
 * The first focus: what asks for it (`data-autofocus`), else the first field, else the main button (`data-primary`, or the
 * footer's primary or success `Button`; never a danger one, so Enter cannot delete by accident), else the first control.
 */
function firstFocus(dialog: HTMLDialogElement): HTMLElement | null {
  return (
    dialog.querySelector<HTMLElement>('[data-autofocus]') ??
    dialog.querySelector<HTMLElement>(`[data-dialog-body] :is(${FIELDS})`) ??
    dialog.querySelector<HTMLElement>('[data-primary]:not([disabled])') ??
    dialog.querySelector<HTMLElement>('[data-dialog-footer] :is([data-variant="primary"], [data-variant="success"]):not([disabled])') ??
    dialog.querySelector<HTMLElement>(`[data-dialog-body] :is(${FOCUSABLE})`) ??
    dialog.querySelector<HTMLElement>(FOCUSABLE)
  );
}

export function Dialog({ open, ...props }: DialogProps) {
  if (!open) return null;
  return <OpenDialog {...props} />;
}

function OpenDialog({ onClose, title, subtitle, children, footer, size = 'md', dirty = false, dismissible = true, role: ariaRole = 'dialog', onKeyDown, returnFocus }: Omit<DialogProps, 'open'>) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const subtitleId = useId();
  const pressedOutside = useRef(false);
  // Read through refs, so the open/close effect runs once and a new onClose each render does not reopen the dialog
  const latest = useRef({ onClose, dirty, dismissible, returnFocus });
  latest.current = { onClose, dirty, dismissible, returnFocus };

  useLayoutEffect(() => {
    const dialog = ref.current!;
    // Focus on <body> when it opened (its opener had already left the screen) is no opener at all
    const opener = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
    try {
      dialog.showModal();
    } catch {
      dialog.setAttribute('open', ''); // a test DOM without showModal(): shown, not modal
    }
    lockScroll();
    const unblock = blockKeysBelow();
    firstFocus(dialog)?.focus();
    return () => {
      unblock();
      unlockScroll();
      if (dialog.open) dialog.close(); // the browser returns focus to the opener here
      // The opener may be gone (the row this dialog deleted, the button a payment replaced): then what the screen names in
      // its place (returnFocus), else the screen's content (`<main id="main" tabIndex={-1}>`, so the next Tab goes on from
      // the screen's start), so focus is never lost on <body>
      queueMicrotask(() => {
        if (document.activeElement && document.activeElement !== document.body) return;
        const instead = opener?.isConnected ? null : latest.current.returnFocus?.();
        if (opener?.isConnected) opener.focus();
        else if (instead?.isConnected) instead.focus();
        else document.querySelector<HTMLElement>('main[tabindex="-1"]')?.focus({ preventScroll: true });
      });
    };
  }, []);

  const requestClose = async () => {
    const { onClose: close, dirty: hasChanges, dismissible: canClose } = latest.current;
    if (!canClose) return;
    if (hasChanges) {
      const discard = await confirm({
        title: 'Discard your changes?',
        message: 'What you typed in this dialog is not saved.',
        confirmLabel: 'Discard changes',
        cancelLabel: 'Keep editing',
        tone: 'danger',
      });
      if (!discard) return;
    }
    close();
  };

  // A click outside: the browser gives it to the <dialog> itself, outside its box. Pressed and released outside, so a text
  // selection dragged out of a field does not close it. Never for a dialog with a form: a stray click must not lose typing.
  const isOutside = (e: MouseEvent<HTMLDialogElement>) => {
    if (e.target !== ref.current) return false;
    const r = ref.current.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };

  return (
    <dialog
      ref={ref}
      role={ariaRole === 'alertdialog' ? 'alertdialog' : undefined}
      aria-labelledby={titleId}
      aria-describedby={subtitle ? subtitleId : undefined}
      className={cx(
        // A bottom sheet on phones, a centred card from 640 px. Heights follow the dynamic viewport (dvh), which shrinks
        // when a phone's keyboard opens, so the buttons stay on screen; vh where a browser has no dvh.
        'dialog-motion m-0 mt-auto max-h-[92vh] w-full max-w-full overflow-hidden rounded-t-3xl border-0 bg-white p-0 text-slate-700 shadow-2xl ring-1 ring-slate-900/5 open:flex open:flex-col',
        'supports-[height:100dvh]:max-h-[92dvh]',
        'sm:m-auto sm:max-h-[88vh] sm:w-[calc(100%-2rem)] sm:rounded-2xl sm:supports-[height:100dvh]:max-h-[88dvh]',
        'backdrop:bg-slate-950/50 backdrop:backdrop-blur-[2px]',
        WIDTH[size],
      )}
      onKeyDown={(e) => {
        onKeyDown?.(e);
        if (e.defaultPrevented || e.key !== 'Escape') return;
        // Esc closes this dialog only. Stopping it here also stops the browser's own close, which would skip the checks
        e.preventDefault();
        e.stopPropagation();
        void requestClose();
      }}
      onCancel={(e) => {
        e.preventDefault(); // any other close request from the browser goes through the same checks
        void requestClose();
      }}
      onMouseDown={(e) => {
        pressedOutside.current = isOutside(e);
      }}
      onClick={(e) => {
        const outside = pressedOutside.current && isOutside(e);
        pressedOutside.current = false;
        if (!outside || ref.current?.querySelector(FIELDS)) return;
        void requestClose();
      }}
    >
      <div className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-100 px-4 py-3 sm:px-5 sm:py-4 no-print">
        <div className="min-w-0">
          <h2 id={titleId} className="break-words text-title-md font-semibold text-slate-900">
            {title}
          </h2>
          {subtitle && (
            <p id={subtitleId} className="mt-0.5 text-sm text-slate-500">
              {subtitle}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={() => void requestClose()}
          disabled={!dismissible}
          className="-mr-1 shrink-0 rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:opacity-40 [@media(pointer:coarse)]:p-3"
          aria-label="Close"
        >
          <X className="h-5 w-5" />
        </button>
      </div>
      {children !== undefined && children !== null && (
        // The only part that scrolls (min-h-0 lets it shrink inside the sheet); a wide table in it scrolls sideways here,
        // never the dialog or the page
        <div data-dialog-body className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-5">
          {children}
        </div>
      )}
      {/* Stays at the bottom while the body scrolls, clear of a phone's home bar */}
      {footer && (
        <div data-dialog-footer className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-slate-100 bg-slate-50/95 px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] sm:px-5 sm:pb-3 no-print">
          {footer}
        </div>
      )}
    </dialog>
  );
}

/** The older name, which many screens' dialogs still use. */
export const Modal = Dialog;
