import { create } from 'zustand';
import { toast } from './toast';

/** One in-app note dialog for every approve / reject / cancel / recheck reason, replacing window.prompt. */
export interface NoteRequest {
  title: string;
  /** What happens next, shown under the title. */
  message?: string;
  label?: string;
  placeholder?: string;
  /** D: text the field starts with (renaming a yard). */
  initial?: string;
  /** A required note can't be confirmed blank (default). An optional one resolves to '' when left empty. */
  required?: boolean;
  confirmLabel?: string;
  tone?: 'primary' | 'success' | 'danger' | 'warning';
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
