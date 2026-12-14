// A person chosen from the staff, searched on the server as you type (0.2.0 step 2a-2, B3): GET /staff/users?search=&inBook=true,
// one page of 50 by name, optionally only those whose roles grant a permission by name (`holds`: the inspector, the stock counter).
// Replaces the pickers that loaded every person of the book (useStaffDirectory, useUsers, useStaffHolding). The chosen person's
// name is read by id (hooks/useNames.ts), whatever the last search found.
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import type { StaffRow } from '../api/staff';
import { allows } from '../auth/can';
import type { Permission } from '../auth/permissions.generated';
import { ROUTES } from '../auth/routes.generated';
import { useSession } from '../auth/session';
import type { SelectOption } from '../components/SearchSelect';
import type { User, UserRole } from '../types';
import { LIVE } from './useApi';

export const staffAsUser = (r: StaffRow): User => ({ id: r.id, username: r.username, fullName: r.fullName, roles: r.roles as UserRole[], phone: r.phone ?? '' });

export interface StaffSearch {
  /** Only people whose roles grant this permission by name. */
  holds?: Permission;
  /** Those no longer active too (a filter over old records: who checked, who delivered). */
  includeInactive?: boolean;
}

/** One page of the people matching `text` (staff:crew_view, which every role holds). */
export function useStaffSearch(text: string, opts: StaffSearch = {}, enabled = true) {
  const book = useSession((s) => s.activeCompany);
  const held = useSession((s) => s.permissions);
  const q = useQuery({
    queryKey: [LIVE, book, 'staff-picker', text.trim(), opts.holds ?? '', !!opts.includeInactive],
    queryFn: async ({ signal }) => {
      const r = await (await import('../api/staff')).searchStaff({ search: text, holds: opts.holds, includeInactive: opts.includeInactive }, signal);
      return { rows: r.rows.map(staffAsUser), total: r.total, capped: r.capped };
    },
    enabled: enabled && !!book && allows(held, ROUTES['GET /staff/users'].anyOf),
    placeholderData: keepPreviousData,
    staleTime: 60_000,
    retry: false,
    networkMode: 'online',
  });
  return q;
}

/** The same as SearchedSelect options: "Full name", the sign-in code beside it. */
export function useStaffOptions(text: string, opts: StaffSearch = {}, enabled = true) {
  const q = useStaffSearch(text, opts, enabled);
  const options = useMemo<SelectOption[]>(() => (q.data?.rows ?? []).map((u) => ({ value: u.id, label: u.fullName, hint: u.username })), [q.data]);
  return { options, rows: q.data?.rows ?? [], total: q.data?.total, capped: q.data?.capped, loading: q.isFetching, error: q.error };
}
