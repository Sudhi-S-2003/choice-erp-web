// Typing settles before it is sent (the guides' search, contract section 11 B: 300 ms after the last key). `createSettle` is the
// timer on its own (tested: a burst of keys gives one value); `useSettledText` is the hook the search box uses. The request
// for an older value is cancelled by React Query when its key goes (the read passes the query's signal to fetch).
import { useEffect, useMemo, useState } from 'react';

export interface Settle<T> {
  /** A new value: the one before is dropped if it has not settled yet. */
  push: (value: T) => void;
  cancel: () => void;
}

/** Calls `onSettle` with the last value pushed once `ms` pass with no new one. */
export function createSettle<T>(ms: number, onSettle: (value: T) => void): Settle<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return {
    push(value) {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = undefined;
        onSettle(value);
      }, ms);
    },
    cancel() {
      if (timer) clearTimeout(timer);
      timer = undefined;
    },
  };
}

/** `value` once typing has paused for `ms` (the first value at once). */
export function useSettledText(value: string, ms = 300): string {
  const [settled, setSettled] = useState(value);
  const settle = useMemo(() => createSettle<string>(ms, setSettled), [ms]);
  useEffect(() => {
    settle.push(value);
  }, [value, settle]);
  useEffect(() => () => settle.cancel(), [settle]);
  return settled;
}
