// After a write to a staff account: the Staff screen's lists (['staff', ...]), the roles list when who holds a role changed
// (its people counts), and the desks' live staff lists and names (hooks/liveCache.ts, scope 'staff').
import type { QueryClient } from '@tanstack/react-query';
import { invalidateLive } from '../../hooks/liveCache';

export function refreshStaff(qc: QueryClient, opts: { roles?: boolean; except?: string } = {}) {
  // The account the write answered with is already in the cache (setQueryData): it is not asked for again
  void qc.invalidateQueries({ queryKey: ['staff'], predicate: (q) => !(opts.except && q.queryKey[1] === 'one' && q.queryKey[2] === opts.except) });
  if (opts.roles) void qc.invalidateQueries({ queryKey: ['roles'] });
  void invalidateLive(qc, 'staff');
}
