// A value that follows another after it has stopped changing for `ms`: for typing that asks the server (one request when
// the person pauses, not one per key). Filtering a list already in memory needs no delay; use React's useDeferredValue
// there so typing stays smooth while a long list redraws.
import { useEffect, useState } from 'react';

export const SEARCH_DEBOUNCE_MS = 250;

export function useDebouncedValue<T>(value: T, ms = SEARCH_DEBOUNCE_MS): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return settled;
}
