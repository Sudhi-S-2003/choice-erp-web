// Typing that could be lost: moving to another screen asks through confirm(); closing or reloading the tab uses the
// browser's own prompt (the only one a page may show there). In-app blocking needs the data router (real/boot.tsx
// creates one).
//
// The app has ONE blocker, UnsavedGuardHost (drawn once in real/RealApp.tsx); each screen's guard only says whether it has
// unsaved typing. 14 Dec 2026 (web walk): every guard called useBlocker itself, and one screen may hold two (the blog
// editor: the post and the open section). The router keeps one blocker and asks only the last registered ("A router only
// supports one blocker at a time" in the console), so a change to the post could go unasked while the section's guard was
// the one asked.
import { useCallback, useEffect, useRef } from 'react';
import { useBlocker, type BlockerFunction } from 'react-router-dom';
import { confirm } from '../store/confirm';

/** The guards with unsaved typing now, each with what leaving would lose (in the order they became dirty). */
const dirtyGuards = new Map<symbol, { readonly current: string }>();

/** Whether some screen has unsaved changes now (switching person or book asks first). */
export const hasUnsavedChanges = () => dirtyGuards.size > 0;

/** A move to another screen is asked about when any guard has unsaved typing (a change of the query alone is not). */
export const blocksMove = (currentPath: string, nextPath: string) => dirtyGuards.size > 0 && currentPath !== nextPath;

/** What the question names: the first dirty guard's words, else these. */
export const lostWhat = (fallback = 'your changes') => dirtyGuards.values().next().value?.current ?? fallback;

/** For the guard's own effect and the tests: mark one guard dirty (with its words, read when asked) or clean. */
export function setGuardDirty(id: symbol, dirty: boolean, what: { readonly current: string }) {
  if (dirty) dirtyGuards.set(id, what);
  else dirtyGuards.delete(id);
}

/** Says while `dirty` that leaving loses `what`; returns a function to call just before moving on after a save, so that
 * move is not asked about. */
export function useUnsavedGuard(dirty: boolean, what = 'your changes'): () => void {
  const id = useRef(Symbol('unsaved-guard')).current;
  // Its words as they are now (they may change, a new role becoming saved), read when the question is asked
  const words = useRef(what);
  useEffect(() => {
    words.current = what;
  }, [what]);

  useEffect(() => {
    if (!dirty) return;
    setGuardDirty(id, true, words);
    const onUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onUnload);
    return () => {
      setGuardDirty(id, false, words);
      window.removeEventListener('beforeunload', onUnload);
    };
  }, [dirty, id]);

  // After a save, the move that follows is not asked about: this guard is clean until its typing changes again
  return useCallback(() => setGuardDirty(id, false, words), [id]);
}

/** The app's one blocker (real/RealApp.tsx): a move to another screen while any guard has unsaved typing asks first. */
export function UnsavedGuardHost(): null {
  // A stable test function, so the router does not re-register the blocker on every render; it reads every guard's state
  const shouldBlock = useCallback<BlockerFunction>(({ currentLocation, nextLocation }) => blocksMove(currentLocation.pathname, nextLocation.pathname), []);
  const blocker = useBlocker(shouldBlock);
  const asking = useRef(false);

  useEffect(() => {
    // Asked once per blocked move: a re-render while the question is open must not ask again (that would cancel the first)
    if (blocker.state !== 'blocked' || asking.current) return;
    asking.current = true;
    const lost = lostWhat();
    void confirm({
      title: 'Leave without saving?',
      message: `${lost[0].toUpperCase()}${lost.slice(1)} will be lost.`,
      confirmLabel: 'Leave without saving',
      cancelLabel: 'Stay',
      tone: 'danger',
    }).then((leave) => {
      asking.current = false;
      if (leave) blocker.proceed?.();
      else blocker.reset?.();
    });
  }, [blocker]);
  return null;
}

/** Before switching person or book: true when it is fine to go on. */
export async function okToDiscardChanges(): Promise<boolean> {
  if (!hasUnsavedChanges()) return true;
  return confirm({
    title: 'Leave without saving?',
    message: 'This screen has changes that are not saved.',
    confirmLabel: 'Leave without saving',
    cancelLabel: 'Stay',
    tone: 'danger',
  });
}
