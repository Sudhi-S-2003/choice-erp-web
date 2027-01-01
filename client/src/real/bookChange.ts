// What a change of company, godown, person or role means for what this tab holds: every cached answer belongs to one of each, so all
// of them go, every list starts at its first page, and the order being typed is the one begun in that company. The pages and the
// menu then start again (real/Workspace.tsx) and ask for their own rows and counts.
import { QueryClient } from '@tanstack/react-query';
import { hashFor } from '../auth/godown';
import { currentGodown, useSession, wireSession } from '../auth/session';
import { retryRead, retryReadDelay } from '../hooks/readPolicy';
import { forgetListCursors, freshSearch } from '../hooks/useServerList';
import { useDraftOrder } from '../store/draftOrder';

export const newQueryClient = () =>
  new QueryClient({
    defaultOptions: {
      queries: {
        // A failed read tried again, and when (hooks/readPolicy.ts)
        retry: retryRead,
        retryDelay: retryReadDelay,
        refetchOnWindowFocus: false,
        staleTime: 30_000,
        queryKeyHashFn: hashFor(currentGodown),
      },
      // A write tried without a connection fails at once with a clear message instead of waiting silently (the phone
      // desks queue theirs in the outbox before they get here)
      mutations: { retry: false, networkMode: 'always' },
    },
  });

/** Wires the session to the cache. `readdress` puts the page's address right (an old list's place, another company's filters). */
export function startAgainOnChange(queryClient: QueryClient, readdress: (search: string) => void) {
  wireSession((otherBook) => {
    queryClient.clear();
    forgetListCursors();
    const search = freshSearch(window.location.search, otherBook);
    if (search !== null) readdress(search);
  });
  useSession.subscribe(({ me, activeCompany }) => {
    if (me && activeCompany) useDraftOrder.getState().openFor(`${me.id}:${activeCompany}`);
  });
}
