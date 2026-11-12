// Permission checks, pure functions with no React and no session, so the demo can reuse them without pulling real mode's
// session into its bundle (the hooks are in ./useAccess.ts). Never a role name: roles are labels (a custom role holds
// whatever permissions it was given). The supervisor's role holds the wildcard `*`, which the backend's guards treat as
// every permission (some services also accept `*.*`), so this does too.
import type { Permission } from './permissions.generated';

export function can(held: ReadonlySet<string>, code: Permission): boolean {
  return held.has('*') || held.has('*.*') || held.has(code);
}

export function canAny(held: ReadonlySet<string>, codes: readonly Permission[]): boolean {
  return codes.some((c) => can(held, c));
}

/**
 * Separation of duties: the permission held by name, where the wildcard does NOT count, as the backend checks it for the
 * duty-bound actions (customer-receivables counter.service.ts and credit-notes.service.ts, inventory picking and
 * stocktake, logistics security.service.ts, the staff pickers' `eligibleFor`).
 */
export function heldByName(held: ReadonlySet<string>, code: Permission): boolean {
  return held.has(code);
}

/** Whether a rule from the access map (auth/access.ts) lets this person through. An empty rule: anyone signed in. */
export function allows(held: ReadonlySet<string>, rule: readonly Permission[]): boolean {
  return rule.length === 0 || canAny(held, rule);
}
