// A component's keys: `useKeys('Staff', [{ id: 'filter', run: () => filterRef.current?.focus() }])`. The scope lives while
// the component is mounted (and `enabled`); the latest handlers are always called, so passing new functions each render is fine.
import { useEffect, useRef } from 'react';
import { pushScope, type Binding } from './engine';

/** A screen's keys while it is mounted; `base` for the shell's keys that work everywhere (always under the screens'). */
export function useKeys(name: string, bindings: readonly Binding[], enabled = true, base = false) {
  const latest = useRef(bindings);
  latest.current = bindings;
  const ids = bindings.map((b) => b.id).join(',');
  useEffect(() => {
    if (!enabled) return;
    const stable = latest.current.map((b, i) => ({ id: b.id, run: (e: KeyboardEvent) => latest.current[i]?.run(e) }));
    return pushScope(name, stable, false, base);
  }, [name, ids, enabled, base]);
}
