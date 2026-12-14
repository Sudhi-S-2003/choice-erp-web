// A designation or a leaving reason chosen from its managed list (0.2.0 part 8): the active ones, searched on the server as you
// type (one page of 50 by name, the first page when it opens), never the whole list. The chosen one keeps its name whatever the
// last search found (`name`, from the record).
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { staffListApi, type StaffListKind } from '../../api/staff';
import { SearchedSelect, type MasterFieldProps } from '../../components/MasterPicker';
import type { SelectOption } from '../../components/SearchSelect';

export const STAFF_LIST_PICKER_PAGE = 50;

/** One page of the active entries matching `text`. */
export function useStaffListOptions(kind: StaffListKind, text: string, enabled: boolean) {
  const term = text.trim().slice(0, 100);
  const q = useQuery({
    queryKey: ['staff', 'lists', kind, 'picker', term],
    queryFn: ({ signal }) => staffListApi(kind).list({ search: term || undefined, status: 'ACTIVE', page: 1, limit: STAFF_LIST_PICKER_PAGE }, signal),
    enabled,
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  });
  const options = useMemo<SelectOption[]>(() => (q.data?.items ?? []).map((e) => ({ value: e.id, label: e.name })), [q.data]);
  return { options, total: q.data?.pagination.totalItems, capped: q.data?.pagination.totalCapped === true, loading: q.isFetching };
}

export function StaffListPicker({ kind, ...field }: MasterFieldProps & { kind: StaffListKind }) {
  // null until the field first opens: nothing is asked before someone looks
  const [text, setText] = useState<string | null>(null);
  const found = useStaffListOptions(kind, text ?? '', text !== null);
  return <SearchedSelect {...field} found={found} onSearch={setText} />;
}
