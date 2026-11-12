// `const ok = await confirm({ ... })`: the one confirmation for anything that cannot be undone. It settles true or false and
// never throws. One is open at a time: a new request settles the open one as false, so no caller is left waiting.
import type { ReactNode } from 'react';
import { create } from 'zustand';

export interface ConfirmRequest {
  /** The question, naming the thing: "Disable Anjali Nair's account?" */
  title: string;
  /** The consequence, in a sentence or two. */
  message?: ReactNode;
  /** The action, never "Yes" or "OK": "Disable account". */
  confirmLabel: string;
  cancelLabel?: string;
  /** `danger` starts with Cancel focused, so a stray Enter harms nothing. */
  tone?: 'primary' | 'danger' | 'warning';
}

interface ConfirmState {
  request: (ConfirmRequest & { id: number; resolve: (ok: boolean) => void }) | null;
  settle: (ok: boolean) => void;
}

let next = 1;

export const useConfirm = create<ConfirmState>((set, get) => ({
  request: null,
  settle: (ok) => {
    const open = get().request;
    if (!open) return;
    set({ request: null });
    open.resolve(ok);
  },
}));

export function confirm(request: ConfirmRequest): Promise<boolean> {
  useConfirm.getState().settle(false);
  return new Promise<boolean>((resolve) => {
    useConfirm.setState({ request: { tone: 'primary', ...request, id: next++, resolve } });
  });
}
