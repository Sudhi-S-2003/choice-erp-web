// The permission checks as hooks, for real-mode screens. Each re-renders only when the person's permissions change.
import type { Permission } from './permissions.generated';
import { allows, can } from './can';
import { useSession } from './session';

/** `const allowed = useCan(); allowed('order:create')`. Prefer useAllows with a rule from the access map. */
export function useCan() {
  const held = useSession((s) => s.permissions);
  return (code: Permission) => can(held, code);
}

/** `const may = useAllows(); may(ACCESS.staffCreate)`: the rule of the backend route the action calls. */
export function useAllows() {
  const held = useSession((s) => s.permissions);
  return (rule: readonly Permission[]) => allows(held, rule);
}
