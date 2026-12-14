// The one confirmation host's store (D2-50). Three ways in, one box open at a time, focus and keys in one place
// (components/ConfirmDialog.tsx, mounted once by components/DialogHost.tsx):
// - `confirmFinal({ document, party, figures, lines, confirmLabel, send })`: posts something final or Tally-bound. A short
//   review and the fixed line "This goes to Tally and can't be undone in the ERP"; warning tone, Cancel focused, its own
//   key (F). Opened only after the form validates. With `send`, the box stays open while it sends (the button busy, the box
//   not dismissible) and closes on success; a failure keeps it open, so a retry sends the same request key.
// - `confirmDelete({ what, name, referenced })`: removes or deactivates a master or record. Danger tone, Cancel focused,
//   "Deactivate" when documents point at it and "Delete" otherwise, its effect in one line, its own key (D).
// - `confirm({ ... })`: everything else (discard changes, disable an account). Y or Ctrl+A say yes.
// Each settles true or false and never throws. A new request settles the open one as false (and closes an open note
// dialog), so no caller is left waiting. Enter only presses the focused button, which for the two helpers is Cancel.
import type { ReactNode } from 'react';
import { create } from 'zustand';
import { useNoteDialog } from './noteDialog';

/** One figure in a review: "Total" and "₹1,24,500.00", "Cash" and "₹2,000.00". */
export interface FinalFigure {
  label: string;
  value: ReactNode;
}

/** One line in a review: a bill settled and its balance after, an item and its godown, a stop. */
export interface FinalLine {
  label: ReactNode;
  value?: ReactNode;
  /** A second, smaller line under the label: the godown, the balance after. */
  detail?: ReactNode;
}

/** What a final post shows before it goes: the document, the party and the figures that matter. */
export interface FinalReview {
  /** The document by kind, with its number when it has one: "Trip TRP-00012", "Customer receipt". */
  document: string;
  /** Who it is for or from: the customer, the supplier, the godown. */
  party?: string;
  figures?: readonly FinalFigure[];
  lines?: readonly FinalLine[];
  /**
   * False for a final step that does not go to Tally (opening a counter, submitting an order to the godown): the fixed line
   * then says only that it can't be undone from this screen. Default true.
   */
  tally?: boolean;
}

/** The fixed line of every Tally-bound review (D2-50). */
export const FINAL_TALLY_LINE = "This goes to Tally and can't be undone in the ERP.";
/** The line for a final step that is not sent to Tally. */
export const FINAL_LOCAL_LINE = "This can't be undone from this screen.";
/** How many review lines show before "and N more". */
export const FINAL_LINES_SHOWN = 8;

export interface FinalRequest extends FinalReview {
  /** The question; by default "Post <document>?". */
  title?: string;
  /** The action, never "Yes" or "OK": "Release trip", "Record receipt". */
  confirmLabel: string;
  /**
   * The write itself, run when Confirm is pressed (a mutation's `mutateAsync`, with the form's kept request key). While it
   * runs the button is busy and the box cannot be closed; on success the box closes and the promise settles true; on a
   * failure the box stays open with a line saying so, for Confirm again (the same key) or Cancel.
   */
  send?: () => Promise<unknown>;
}

export interface DeleteRequest {
  /** What kind of thing, in lower case: "godown", "bank", "e-mail template". */
  what: string;
  /** Its name or number: "Kannur Main". */
  name: string;
  /** Documents or other records point at it: it is deactivated, not deleted. */
  referenced: boolean;
  /** The effect in one line, when the default for `referenced` does not fit (inline content only; 0.2.0 part 5-20b: a list of links may follow). */
  effect?: ReactNode;
  /**
   * Only for taking something off a list it belongs to (a member from a group): "Remove". Never in place of Deactivate.
   */
  verb?: 'Remove';
}

export type ConfirmKind = 'plain' | 'delete' | 'final';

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

export interface OpenRequest extends ConfirmRequest {
  id: number;
  kind: ConfirmKind;
  review?: FinalReview;
  send?: () => Promise<unknown>;
  resolve: (ok: boolean) => void;
}

interface ConfirmState {
  request: OpenRequest | null;
  /** The final post is being sent: the button is busy and the box cannot be closed. */
  sending: boolean;
  /** The last send failed: said under the review, the box still open for a retry. */
  failed: boolean;
  settle: (ok: boolean) => void;
}

let next = 1;

export const DELETE_EFFECT = {
  referenced: 'It leaves the lists and pickers. Its history and the documents that name it stay, and it can be brought back.',
  unreferenced: 'Nothing points at it, so it is removed for good.',
} as const;

export const useConfirm = create<ConfirmState>((set, get) => ({
  request: null,
  sending: false,
  failed: false,
  settle: (ok) => {
    const open = get().request;
    if (!open || get().sending) return;
    if (ok && open.send) {
      set({ sending: true, failed: false });
      open.send().then(
        () => {
          if (get().request?.id !== open.id) return;
          set({ request: null, sending: false, failed: false });
          open.resolve(true);
        },
        () => {
          if (get().request?.id !== open.id) return;
          set({ sending: false, failed: true });
        },
      );
      return;
    }
    set({ request: null, sending: false, failed: false });
    open.resolve(ok);
  },
}));

function open(request: Omit<OpenRequest, 'id' | 'resolve'>): Promise<boolean> {
  const state = useConfirm.getState();
  // A box still sending keeps its place: the new one waits for nothing and answers no
  if (state.sending) return Promise.resolve(false);
  state.settle(false);
  useNoteDialog.getState().close(null);
  return new Promise<boolean>((resolve) => {
    useConfirm.setState({ request: { ...request, id: next++, resolve }, sending: false, failed: false });
  });
}

/** A plain question: discard changes, disable an account, sign out with changes not synced. */
export function confirm(request: ConfirmRequest): Promise<boolean> {
  return open({ tone: 'primary', ...request, kind: 'plain' });
}

/** The words of a delete question, also read by the tests. */
export function deleteWords({ what, name, referenced, effect, verb }: DeleteRequest) {
  const action = verb ?? (referenced ? 'Deactivate' : 'Delete');
  return {
    title: `${action} ${what} ${name}?`,
    message: effect ?? (referenced ? DELETE_EFFECT.referenced : DELETE_EFFECT.unreferenced),
    confirmLabel: action,
  };
}

/** Removes or deactivates a master or record: danger tone, Cancel focused, D to confirm. */
export function confirmDelete(request: DeleteRequest): Promise<boolean> {
  return open({ ...deleteWords(request), tone: 'danger', kind: 'delete' });
}

/** Posts something final or Tally-bound: the review, warning tone, Cancel focused, F to confirm. Open it after validating. */
export function confirmFinal({ title, confirmLabel, send, ...review }: FinalRequest): Promise<boolean> {
  return open({ title: title ?? `Post ${review.document}?`, confirmLabel, tone: 'warning', kind: 'final', review, send });
}
