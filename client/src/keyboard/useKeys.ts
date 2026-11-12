// A component's keys: `useKeys('Staff', [{ id: 'filter', run: () => filterRef.current?.focus() }])`. The scope lives while
// the component is mounted (and `enabled`); the latest handlers are always called, so passing new functions each render is fine.
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { activeKeysSnapshot, onKeysChange, pushScope, type Binding } from './engine';

export function useKeys(name: string, bindings: readonly Binding[], enabled = true) {
  const latest = useRef(bindings);
  latest.current = bindings;
  const ids = bindings.map((b) => b.id).join(',');
  useEffect(() => {
    if (!enabled) return;
    const stable = latest.current.map((b, i) => ({ id: b.id, run: (e: KeyboardEvent) => latest.current[i]?.run(e) }));
    return pushScope(name, stable);
  }, [name, ids, enabled]);
}

const subscribe = (fn: () => void) => onKeysChange(fn);

/** The keys that work right now (the help overlay). The same array until the stack changes, so no render loop. */
export function useActiveKeys() {
  return useSyncExternalStore(subscribe, activeKeysSnapshot, activeKeysSnapshot);
}
