import { LIVE } from '../services/live/config';
import { holds } from '../services/roles';
import { authUserAsUser, useAuth } from '../store/auth';
import { useSession } from '../store/session';
import { useUsers } from './useApi';

/** The person signed in and the role they act as (C2) — the person is stamped on every write for traceability. */
export function useActor() {
  const { role, userId } = useSession();
  const { data: users = [] } = useUsers();
  const authUser = useAuth((s) => s.user);
  // Live mode: the signed-in account is the person, with the roles the server gives it (it may be missing from
  // the demo staff list, or hold other roles there).
  const user = LIVE && authUser ? authUserAsUser(authUser) : users.find((u) => u.id === userId);
  return { role, user, id: user?.id ?? '', holds: (r: Parameters<typeof holds>[1]) => holds(user, r) };
}
