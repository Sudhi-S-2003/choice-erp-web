import { holds } from '../services/roles';
import { useSession } from '../store/session';
import { useUsers } from './useApi';

/** The person signed in and the role they act as (C2) — the person is stamped on every write for traceability. */
export function useActor() {
  const { role, userId } = useSession();
  const { data: users = [] } = useUsers();
  const user = users.find((u) => u.id === userId);
  return { role, user, id: user?.id ?? '', holds: (r: Parameters<typeof holds>[1]) => holds(user, r) };
}
