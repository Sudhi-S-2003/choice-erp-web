import type { ReactNode } from 'react';
import { create } from 'zustand';
import { useConfirm, type FinalReview } from './confirm';
import { toast } from './toast';

/**
 * One in-app note dialog for every approve / reject / cancel / recheck reason, replacing window.prompt. It shares the one
 * confirmation host (components/DialogHost.tsx) with `confirm`, `confirmDelete` and `confirmFinal`: one box open at a time.
 */
export interface NoteRequest {
  title: string;
  /** What happens next, shown under the title (inline content only: it sits in the dialog's paragraph; 0.2.0 part 5-20b widened it for a list of links). */
  message?: ReactNode;
  label?: string;
  placeholder?: string;
  /** D: text the field starts with (renaming a yard). */
  initial?: string;
  /** A required note can't be confirmed blank (default). An optional one resolves to '' when left empty. */
  required?: boolean;
  confirmLabel?: string;
  tone?: 'primary' | 'success' | 'danger' | 'warning';
  /**
   * D2-50: the reason is the last step of a final or Tally-bound post. The same review as `confirmFinal` shows above the
   * field, the tone is warning, Enter in the field moves to Cancel (it never confirms), and F confirms once out of the field.
   */
  review?: FinalReview;
}

interface NoteDialogState {
  request: (NoteRequest & { resolve: (note: string | null) => void }) | null;
  close: (note: string | null) => void;
}

export const useNoteDialog = create<NoteDialogState>((set, get) => ({
  request: null,
  close: (note) => {
    get().request?.resolve(note);
    set({ request: null });
  },
}));

/** Opens the dialog; resolves to the trimmed note, or null when cancelled. */
export function askNote(request: NoteRequest): Promise<string | null> {
  if (useConfirm.getState().sending) return Promise.resolve(null);
  useConfirm.getState().settle(false);
  useNoteDialog.getState().close(null);
  return new Promise((resolve) => useNoteDialog.setState({ request: { required: true, ...request, resolve } }));
}

/** A reason the service takes (3 letters at least, `max` at most): asked again, with what was typed, until it fits; null when cancelled. */
export async function askReason(request: NoteRequest, max = 500): Promise<string | null> {
  let initial = request.initial;
  for (;;) {
    const why = await askNote({ label: 'Reason', ...request, initial });
    if (why === null) return null;
    if (why.length >= 3 && why.length <= max) return why;
    toast.warning(`Give a reason of 3 to ${max} letters.`);
    initial = why;
  }
}

/** What Enter in the note's field does: confirm a required reason, else move to Cancel (an optional note, a final step). */
export const noteEnter = (request: Pick<NoteRequest, 'required' | 'review'>): 'confirm' | 'cancel-focus' =>
  request.required !== false && !request.review ? 'confirm' : 'cancel-focus';
