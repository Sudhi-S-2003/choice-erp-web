// Messages after an action: `toast.success('Role saved.')`. Beyond the plain calls:
// - `toast.error(err)` takes an ApiError and shows its sentence with the Ref, for support;
// - `key` replaces an earlier message instead of stacking ("Saved" twice shows once, its time restarted);
// - `action` adds one button, never the only way to do the thing;
// - at most 3 are shown; timers pause while pointed at, focused, or the tab is hidden; one with an action stays until closed.
// Design: api-integration-doc/frontend-lead-integration-doc/reusable-notifications-and-confirm-dialogs.md
import { create } from 'zustand';
import { isApiError } from '../api/errors';

export type ToastTone = 'success' | 'error' | 'warning' | 'info';

export interface ToastAction {
  label: string;
  onSelect: () => void;
}

export interface ToastOptions {
  key?: string;
  action?: ToastAction;
}

export interface ErrorToastOptions extends ToastOptions {
  /** What did not happen, before the server's sentence: "Receipt not saved: Choose the bank it goes to." */
  prefix?: string;
}

export interface Toast {
  id: number;
  tone: ToastTone;
  message: string;
  /** The API's request id, shown small, for support. */
  ref?: string;
  key?: string;
  action?: ToastAction;
}

export const TOAST_LIMIT = 3;
export const TOAST_MS: Record<ToastTone, number> = { success: 5000, info: 5000, warning: 7000, error: 10000 };

interface Timer {
  remaining: number;
  startedAt: number;
  handle: ReturnType<typeof setTimeout> | null;
}

interface ToastState {
  toasts: Toast[];
  paused: boolean;
  push: (tone: ToastTone, message: string, options?: ToastOptions & { ref?: string }) => number;
  dismiss: (id: number) => void;
  setPaused: (paused: boolean) => void;
}

let next = 1;
const timers = new Map<number, Timer>();

function stopTimer(id: number) {
  const t = timers.get(id);
  if (t?.handle) clearTimeout(t.handle);
  timers.delete(id);
}

function runTimer(id: number, t: Timer) {
  if (t.handle) clearTimeout(t.handle);
  t.startedAt = Date.now();
  t.handle = setTimeout(() => useToasts.getState().dismiss(id), t.remaining);
}

export const useToasts = create<ToastState>((set, get) => ({
  toasts: [],
  paused: false,

  push: (tone, message, options = {}) => {
    const { key, action, ref } = options;
    const same = key ? get().toasts.find((t) => t.key === key) : undefined;
    const id = same?.id ?? next++;
    const toast: Toast = { id, tone, message, ref, key, action };
    let toasts = same ? get().toasts.map((t) => (t.id === id ? toast : t)) : [...get().toasts, toast];
    while (toasts.length > TOAST_LIMIT) {
      stopTimer(toasts[0].id);
      toasts = toasts.slice(1);
    }
    set({ toasts });
    stopTimer(id);
    if (!action) {
      const timer: Timer = { remaining: TOAST_MS[tone], startedAt: Date.now(), handle: null };
      timers.set(id, timer);
      if (!get().paused) runTimer(id, timer);
    }
    return id;
  },

  dismiss: (id) => {
    stopTimer(id);
    set({ toasts: get().toasts.filter((t) => t.id !== id) });
  },

  setPaused: (paused) => {
    if (paused === get().paused) return;
    set({ paused });
    timers.forEach((t, id) => {
      if (paused) {
        if (t.handle) clearTimeout(t.handle);
        t.handle = null;
        t.remaining = Math.max(t.remaining - (Date.now() - t.startedAt), 1000);
      } else runTimer(id, t);
    });
  },
}));

/** A sentence for whatever went wrong: an ApiError's own message (auth's are sentences), an Error's, or the text given. */
function describe(err: unknown): { message: string; ref?: string } {
  if (isApiError(err)) return { message: err.message, ref: err.requestId ?? undefined };
  if (err instanceof Error) return { message: err.message };
  return { message: String(err) };
}

export const toast = {
  success: (message: string, options?: ToastOptions) => useToasts.getState().push('success', message, options),
  info: (message: string, options?: ToastOptions) => useToasts.getState().push('info', message, options),
  warning: (message: string, options?: ToastOptions) => useToasts.getState().push('warning', message, options),
  error: (err: unknown, options?: ErrorToastOptions) => {
    const { message, ref } = describe(err);
    const { prefix, ...rest } = options ?? {};
    return useToasts.getState().push('error', prefix ? `${prefix}: ${message}` : message, { ...rest, ref });
  },
  dismiss: (id: number) => useToasts.getState().dismiss(id),
};
