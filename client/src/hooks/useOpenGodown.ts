// The godown open now and the ones the person may open instead (0.5.0): one source for the desk's switch, its key (Ctrl+F3), Go To
// and the pages. Always one godown, never several together: a person stands in one, and a mixed list sends them to the wrong shelf.
import { useCallback, useEffect, useMemo } from 'react';
import { mayOpenGodown, type HeldGodowns } from '../auth/godown';
import { useSession } from '../auth/session';
import { shortGodown, usableGodowns } from '../lib/godown';
import { toast } from '../store/toast';
import type { Godown } from '../types';
import { useGodowns } from './useApi';
import { okToDiscardChanges } from './useUnsavedGuard';

export interface OpenGodown {
  /** Its id; null when none is chosen yet, or they hold none in this book. */
  open: string | null;
  /** The open one, once the godowns are read. */
  godown: Godown | undefined;
  /** What the switch offers. One entry: nothing to switch to. */
  choices: { id: string; label: string }[];
  /** Asks first when something typed is not saved. */
  change: (id: string) => Promise<void>;
}

const NONE: HeldGodowns = [];

/** `enabled` false: the top bar on a page where the godown does not count asks nothing. */
export function useOpenGodown(enabled = true): OpenGodown {
  const held = useSession((s) => (s.activeCompany && s.me?.godowns[s.activeCompany]) || NONE);
  const open = useSession((s) => s.activeGodown);
  const setGodown = useSession((s) => s.setGodown);
  const { data } = useGodowns(enabled && held.length > 0);
  const theirs = useMemo(() => (enabled ? usableGodowns(data ?? []).filter((g) => mayOpenGodown(held, g.id)) : []), [enabled, data, held]);
  const godown = theirs.find((g) => g.id === open);
  const choices = useMemo(() => theirs.map((g) => ({ id: g.id, label: shortGodown(g.name) })), [theirs]);
  // Only one to work in: open it. The one last used has since closed: they choose again
  const only = theirs.length === 1 ? theirs[0].id : null;
  const settled = theirs.length === 0 || !!godown || (open === null && !only);
  useEffect(() => {
    if (!settled) setGodown(only);
  }, [settled, only, setGodown]);

  const change = useCallback(
    async (id: string) => {
      const label = choices.find((c) => c.id === id)?.label;
      if (!label || id === open || !(await okToDiscardChanges())) return;
      setGodown(id);
      toast.info(`Now working in ${label}.`, { key: 'godown' });
    },
    [choices, open, setGodown],
  );
  return useMemo(() => ({ open, godown, choices, change }), [open, godown, choices, change]);
}
