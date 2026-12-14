// Mounted once at the root (real/RealApp.tsx): the one confirmation host (D2-50). `confirm()`, `confirmDelete()`,
// `confirmFinal()` (store/confirm.ts) and `askNote()` / `askReason()` (store/noteDialog.ts) open their box here, one at a time.
import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { useConfirm } from '../store/confirm';
import { useNoteDialog } from '../store/noteDialog';
import { ConfirmDialog } from './ConfirmDialog';
import { NoteDialog } from './NoteDialog';

/**
 * The page each open box was opened on, and the decision when the page changes under it: a box opened on another page is
 * cancelled (its answer would act from a page that no longer shows what it is about). 14 Dec 2026 (web walk): "Rename
 * Accountant" asked on Designations stayed open over Vehicles after the browser's Back, and Save would still rename it.
 * A box first seen on this page (the new page opened it) stays. Exported for the tests.
 */
export function staleBoxes<T extends object>(open: readonly (T | null)[], openedOn: WeakMap<T, string>, pathname: string): T[] {
  const stale: T[] = [];
  for (const box of open) {
    if (!box) continue;
    const where = openedOn.get(box);
    if (where === undefined) openedOn.set(box, pathname);
    else if (where !== pathname) stale.push(box);
  }
  return stale;
}

export function DialogHost() {
  const { pathname } = useLocation();
  const note = useNoteDialog((s) => s.request);
  const asked = useConfirm((s) => s.request);
  const openedOn = useRef(new WeakMap<object, string>());
  useEffect(() => {
    for (const box of staleBoxes<object>([note, asked], openedOn.current, pathname)) {
      // Each settles as cancelled; a final post still sending keeps its box (settle refuses while it sends)
      if (box === note && useNoteDialog.getState().request === note) useNoteDialog.getState().close(null);
      if (box === asked && useConfirm.getState().request === asked) useConfirm.getState().settle(false);
    }
  }, [note, asked, pathname]);
  return (
    <>
      <NoteDialog />
      <ConfirmDialog />
    </>
  );
}
