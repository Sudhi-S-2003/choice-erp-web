// Roles chosen from GET /admin/roles searched on the server as you type (one page of matches per pause), never the whole list
// (29 Nov 2026: the staff screens read every role, page after page, before). Over the same search:
// - RolesField: several roles, for adding a person and for a person's roles. The chosen ones are chips with a remove button
//   (24 px with a mouse, 48 px under a finger), and keep their names whatever the last search found. A role holding access the
//   signed-in person lacks is listed but cannot be chosen, with the reason (canGive), unless the person already holds it.
// - useRoleSearch and useRoleName: the staff list's role filter, one of its filter bar's filters (by id); a role restored from
//   the address is named by GET /admin/roles/:id.
// Keys are the shared dropdown's (components/SearchSelect.tsx): Enter, Space or Down opens it, typing searches, Enter adds.
// Asked only by someone who may read the role list (ACCESS.rolesScreen); for anyone else the field is disabled.
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';
import { rolesApi, type Role } from '../../api/staff';
import { ACCESS } from '../../auth/access';
import { allows } from '../../auth/can';
import { useSession } from '../../auth/session';
import { moreMatches, SearchSelect, type SelectOption } from '../../components/SearchSelect';

/** How many matches the field lists for a term. */
export const ROLE_PICKER_PAGE = 50;
const termOf = (text: string) => text.trim().slice(0, 100);

/** One page of the roles in use whose name or code holds `text` (the first page for ''), and how many match in all. */
export function useRoleSearch(text: string, enabled = true) {
  const term = termOf(text);
  const held = useSession((s) => s.permissions);
  const q = useQuery({
    queryKey: ['roles', 'search', term],
    queryFn: ({ signal }) => rolesApi.list({ search: term || undefined, page: 1, limit: ROLE_PICKER_PAGE }, signal),
    enabled: enabled && allows(held, ACCESS.rolesScreen),
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  });
  const p = q.data?.pagination;
  return { roles: q.data?.items, total: p?.totalItems, loading: q.isFetching };
}

const NO_ROLES: readonly Role[] = [];

/** Whether the signed-in person may give this role: they hold everything it holds (or hold `*`). */
export function canGive(role: Pick<Role, 'permissions'>, held: ReadonlySet<string>): boolean {
  if (held.has('*') || held.has('*.*')) return true;
  return role.permissions.every((p) => held.has(p));
}

/**
 * The roles a search found as the multi-role field offers them: the chosen ones left out (they are chips), and one the
 * signed-in person may not give disabled with the reason, unless the person keeps it (`keep`: the roles they hold now).
 */
export function roleChoices(found: readonly Role[], chosen: readonly string[], held: ReadonlySet<string>, keep: ReadonlySet<string> = new Set()): SelectOption[] {
  const out: SelectOption[] = [];
  for (const r of found) {
    if (chosen.includes(r.code)) continue;
    const ok = keep.has(r.code) || canGive(r, held);
    out.push({ value: r.code, label: r.name, hint: ok ? r.code : "Holds access you don't have", disabled: !ok });
  }
  return out;
}

/**
 * The chosen roles by code, the first being the start, with each one's name kept from wherever it was chosen, and the
 * permissions of those chosen from a search (`holds`: whether a chosen role grants a permission by name, the wildcard not
 * counting; 0.2.0 part 8: the licence fields show for a role holding trip:drive).
 */
export function useRoleChoice(start: readonly { code: string; name: string }[] = []) {
  const [chosen, setChosen] = useState<string[]>(() => start.map((r) => r.code));
  const [names, setNames] = useState<ReadonlyMap<string, string>>(() => new Map(start.map((r) => [r.code, r.name])));
  const [grants, setGrants] = useState<ReadonlyMap<string, readonly string[]>>(() => new Map());
  const add = useCallback((r: { code: string; name: string; permissions?: readonly string[] }) => {
    setNames((m) => (m.get(r.code) === r.name ? m : new Map(m).set(r.code, r.name)));
    if (r.permissions) setGrants((m) => new Map(m).set(r.code, r.permissions!));
    setChosen((list) => (list.includes(r.code) ? list : [...list, r.code]));
  }, []);
  const remove = useCallback((code: string) => setChosen((list) => list.filter((c) => c !== code)), []);
  const holds = useCallback((permissions: readonly string[]) => chosen.some((c) => (grants.get(c) ?? []).some((p) => permissions.includes(p))), [chosen, grants]);
  return { chosen, names, add, remove, holds };
}

interface RolesFieldProps {
  /** For a <label htmlFor>: the dropdown's id. */
  id?: string;
  chosen: readonly string[];
  names: ReadonlyMap<string, string>;
  onAdd: (role: Role) => void;
  onRemove: (code: string) => void;
  /** Roles that may be chosen again though the signed-in person could not give them (the person holds them now). */
  keep?: ReadonlySet<string>;
  autoFocus?: boolean;
  invalid?: boolean;
  describedBy?: string;
}

/** Several roles: the chosen ones as removable chips, then a searched dropdown that adds one. */
export function RolesField({ id, chosen, names, onAdd, onRemove, keep, autoFocus, invalid, describedBy }: RolesFieldProps) {
  const held = useSession((s) => s.permissions);
  const allowed = allows(held, ACCESS.rolesScreen);
  // null until the dropdown first opens: nothing is asked before someone looks
  const [text, setText] = useState<string | null>(null);
  const found = useRoleSearch(text ?? '', text !== null);
  const roles = found.roles ?? NO_ROLES;
  const options = useMemo(() => roleChoices(roles, chosen, held, keep), [roles, chosen, held, keep]);
  const byCode = useMemo(() => new Map(roles.map((r) => [r.code, r])), [roles]);

  return (
    <div className="space-y-2">
      {chosen.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label="Chosen roles">
          {chosen.map((code) => {
            const name = names.get(code) ?? code;
            return (
              <li key={code} className="inline-flex max-w-full items-center gap-0.5 rounded-full bg-brand-50 py-0.5 pl-3 pr-0.5 text-sm font-medium text-brand-800 ring-1 ring-inset ring-brand-200">
                <span className="truncate">{name}</span>
                <button
                  type="button"
                  onClick={() => onRemove(code)}
                  aria-label={`Remove ${name}`}
                  className="-my-1 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full hover:bg-brand-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 [@media(pointer:coarse)]:-my-3 [@media(pointer:coarse)]:h-12 [@media(pointer:coarse)]:w-12"
                >
                  <X className="h-3.5 w-3.5" aria-hidden />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <SearchSelect
        id={id}
        value=""
        onChange={(code) => {
          const role = byCode.get(code);
          if (role) onAdd(role);
        }}
        options={options}
        search
        onSearch={setText}
        loading={found.loading}
        more={moreMatches(roles.length, found.total)}
        placeholder={allowed ? (chosen.length ? 'Add another role…' : 'Add a role…') : 'Only someone who manages roles can see them'}
        searchPlaceholder="Role name or code"
        disabled={!allowed}
        autoFocus={autoFocus}
        invalid={invalid}
        describedBy={describedBy}
        className="w-full [@media(pointer:coarse)]:min-h-[48px]"
      />
    </div>
  );
}

/** A role's name by id (one read, cached), for a role filter's choice and pill; null while unknown or for '' (not asked). */
export function useRoleName(id: string): string | null {
  const held = useSession((s) => s.permissions);
  const one = useQuery({
    queryKey: ['roles', 'one', id],
    queryFn: ({ signal }) => rolesApi.get(id, signal),
    enabled: allows(held, ACCESS.rolesScreen) && !!id,
    staleTime: 5 * 60_000,
  });
  return one.data?.name ?? null;
}
