// The one dialog every screen uses (the demo's `Modal` is this, with the same props), on the browser's own <dialog>:
// showModal() puts it in the top layer and makes the page behind inert, so focus and clicks cannot escape and no z-index is
// needed. What the browser leaves to us is here: the first focus, focus back to the opener, Esc closing only this dialog
// (and asking first when a form in it has changes), the page not scrolling behind it, and when a click outside closes it.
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
}

const WIDTH = { sm: 'sm:max-w-md', md: 'sm:max-w-lg', lg: 'sm:max-w-3xl', xl: 'sm:max-w-5xl' } as const;
const FIELDS = 'input:not([type=hidden]):not([disabled]), textarea:not([disabled]), select:not([disabled])';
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

/** The first focus: what asks for it (`data-autofocus`), else the first field, else the main button, else the first control. */
function firstFocus(dialog: HTMLDialogElement): HTMLElement | null {
  return (
    dialog.querySelector<HTMLElement>('[data-autofocus]') ??
    dialog.querySelector<HTMLElement>(`[data-dialog-body] :is(${FIELDS})`) ??
    dialog.querySelector<HTMLElement>('[data-primary]:not([disabled])') ??
    dialog.querySelector<HTMLElement>(`[data-dialog-body] :is(${FOCUSABLE})`) ??
    dialog.querySelector<HTMLElement>(FOCUSABLE)
  );
}

export function Dialog({ open, ...props }: DialogProps) {
  if (!open) return null;
  return <OpenDialog {...props} />;
}

function OpenDialog({ onClose, title, subtitle, children, footer, size = 'md', dirty = false, dismissible = true, role = 'dialog', onKeyDown }: Omit<DialogProps, 'open'>) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const subtitleId = useId();
  const pressedOutside = useRef(false);
  // Read through refs, so the open/close effect runs once and a new onClose each render does not reopen the dialog
  const latest = useRef({ onClose, dirty, dismissible });
  latest.current = { onClose, dirty, dismissible };

  useLayoutEffect(() => {
    const dialog = ref.current!;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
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
      // The opener may be gone (the row this dialog deleted): then the screen's heading, so focus is never lost on <body>
      queueMicrotask(() => {
        if (document.activeElement && document.activeElement !== document.body) return;
        if (opener?.isConnected) opener.focus();
        else document.querySelector<HTMLElement>('main h1, main [tabindex="-1"]')?.focus();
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
      role={role === 'alertdialog' ? 'alertdialog' : undefined}
      aria-labelledby={titleId}
      aria-describedby={subtitle ? subtitleId : undefined}
      className={cx(
        'm-0 mt-auto max-h-[92vh] w-full max-w-full overflow-hidden rounded-t-3xl border-0 bg-white p-0 text-slate-700 shadow-2xl ring-1 ring-slate-900/5 open:flex open:flex-col',
        'sm:m-auto sm:w-[calc(100%-2rem)] sm:rounded-2xl',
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
      <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4 no-print">
        <div className="min-w-0">
          <h2 id={titleId} className="text-title-md font-semibold text-slate-900">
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
          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:opacity-40"
          aria-label="Close"
        >
          <X className="h-5 w-5" />
        </button>
      </div>
      {children !== undefined && children !== null && (
        <div data-dialog-body className="overflow-y-auto px-5 py-4">
          {children}
        </div>
      )}
      {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 bg-slate-50/70 px-5 py-3 no-print">{footer}</div>}
    </dialog>
  );
}

/** Keeps the old name working: the demo's 31 dialogs use `Modal`. */
export const Modal = Dialog;

/** Whether any dialog is open now (the toasts stay out of reach behind one). */
export const anyDialogOpen = () => openCount > 0;
