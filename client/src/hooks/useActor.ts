import { useSession } from '../store/session';
import { useUsers } from './useApi';

/** The seeded user the active persona acts as — stamped on every write for traceability. */
export function useActor() {
  const { role, driverId } = useSession();
  const { data: users = [] } = useUsers();
  const user = role === 'DRIVER' ? users.find((u) => u.id === driverId) : users.find((u) => u.role === role);
  return { role, user, id: user?.id ?? '' };
}
