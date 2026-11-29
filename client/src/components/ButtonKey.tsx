// The key that does a filled button's job, shown inside it: `<Button>Save <ButtonKey>{keyHint('save')}</ButtonKey></Button>`.
// White on the button's colour (primary, success, danger, dark), so only for a filled button. 27 Nov 2026: the same <kbd>
// was written out in 32 files. A child, not a Button prop: a busy button with a `busyLabel` replaces its children, key and
// all, as it did before, and a ghost or secondary button never gets a white key by mistake.
import type { ReactNode } from 'react';

export function ButtonKey({ children }: { children: ReactNode }) {
  return <kbd className="kbd ml-1 bg-white/15 text-white ring-white/30">{children}</kbd>;
}
