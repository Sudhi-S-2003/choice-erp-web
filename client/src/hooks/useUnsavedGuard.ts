// Typing that could be lost: moving to another screen asks through confirm(); closing or reloading the tab uses the
// browser's own prompt (the only one a page may show there). Real mode only: in-app blocking needs the data router
// (real/boot.tsx creates one); the demo's BrowserRouter has none.
import { useCallback, useEffect, useRef } from 'react';
import { useBlocker, type BlockerFunction } from 'react-router-dom';
import { confirm } from '../store/confirm';

let guards = 0;
/** Whether some screen has unsaved changes now (switching person or book asks first). */
export const hasUnsavedChanges = () => guards > 0;

/** Returns a function to call just before moving on after a save, so that move is not asked about. */
export function useUnsavedGuard(dirty: boolean, what = 'your changes'): () => void {
  const saved = useRef(false);
  // A stable test function, so the router does not re-register the blocker on every render
  const shouldBlock = useCallback<BlockerFunction>(
    ({ currentLocation, nextLocation }) => dirty && !saved.current && currentLocation.pathname !== nextLocation.pathname,
    [dirty],
  );
  const blocker = useBlocker(shouldBlock);
  const asking = useRef(false);

  useEffect(() => {
    // Asked once per blocked move: a re-render while the question is open must not ask again (that would cancel the first)
    if (blocker.state !== 'blocked' || asking.current) return;
    asking.current = true;
    void confirm({
      title: 'Leave without saving?',
      message: `${what[0].toUpperCase()}${what.slice(1)} will be lost.`,
      confirmLabel: 'Leave without saving',
      cancelLabel: 'Stay',
      tone: 'danger',
    }).then((leave) => {
      asking.current = false;
      if (leave) blocker.proceed?.();
      else blocker.reset?.();
    });
  }, [blocker, what]);

  useEffect(() => {
    if (!dirty) {
      saved.current = false;
      return;
    }
    guards++;
    const onUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onUnload);
    return () => {
      guards--;
      window.removeEventListener('beforeunload', onUnload);
    };
  }, [dirty]);

  return useCallback(() => {
    saved.current = true;
  }, []);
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
