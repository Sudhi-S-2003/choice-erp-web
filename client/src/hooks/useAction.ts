// Every save goes through this: while the first call runs, a second click or key press does nothing, so a double click
// never sends a form twice. `busy` drives the button's "Saving…".
import { useCallback, useRef, useState } from 'react';

/** The guard itself, without React: a second call while one runs gets undefined back and does not run. */
export function singleFlight<A extends unknown[], R>(fn: (...args: A) => Promise<R>, onBusy?: (busy: boolean) => void) {
  let running = false;
  return async (...args: A): Promise<R | undefined> => {
    if (running) return undefined;
    running = true;
    onBusy?.(true);
    try {
      return await fn(...args);
    } finally {
      running = false;
      onBusy?.(false);
    }
  };
}

export function useAction<A extends unknown[], R>(fn: (...args: A) => Promise<R>) {
  const [busy, setBusy] = useState(false);
  const latest = useRef(fn);
  latest.current = fn;
  const guarded = useRef<((...args: A) => Promise<R | undefined>) | null>(null);
  if (!guarded.current) guarded.current = singleFlight((...args: A) => latest.current(...args), setBusy);
  const run = useCallback((...args: A) => guarded.current!(...args), []);
  return { run, busy };
}
