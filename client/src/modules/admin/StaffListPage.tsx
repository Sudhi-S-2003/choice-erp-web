// The staff directory (GET /staff/users): search, role and status filters, pages of 25, and "Add a person". Keys: Ctrl+F
// to the search, Down from the search into the list, Enter opens a person, Alt+C adds one, PgDn and PgUp turn pages.
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { UserPlus, Users } from 'lucide-react';
import { useCallback, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { staffApi, type StaffRow } from '../../api/staff';
import { ACCESS } from '../../auth/access';
import { useAllows } from '../../auth/useAccess';
import { KeyTable, type Column } from '../../components/KeyTable';
import { SearchFilterBar, type FilterFacet } from '../../components/SearchFilterBar';
import { id, oneOf, text, useListFilters } from '../../hooks/useListFilters';
import { Badge, Button, ButtonKey, EmptyState, ErrorBox, PageHeader, ResultsRegion } from '../../components/ui';
import { licenceChip } from '../../domain/licence';
import { useDebouncedValue } from '../../hooks/useDebounce';
import { keyHint } from '../../keyboard/keys';
import { useKeys } from '../../keyboard/useKeys';
import { CreateStaffDialog } from './CreateStaffDialog';
import { useRoleName, useRoleSearch } from './RolePicker';
import { withStaffWords } from './words';

const PAGE_SIZE = 25;
// Defined once, outside the component, so the memoised table does not redraw for a new function each render
const rowKey = (r: StaffRow) => r.id;
const isMuted = (r: StaffRow) => !r.isActive;
/** The table's least width (KeyTable takes no class for its table): the fixed columns plus room for the name. */
const STAFF_TABLE_MIN = '[&_table]:min-w-[58rem]';

export function StaffListPage() {
  // Every rule comes from the access map: the permissions of the backend route each action calls
  const may = useAllows();
  const canManage = may(ACCESS.staffScreen);
  const canCreate = may(ACCESS.staffCreate);
  const canListRoles = may(ACCESS.rolesScreen);
  const navigate = useNavigate();
  // The search, role and status in the address (27 Nov 2026: lost on refresh and Back from a person before)
  const f = useListFilters({ q: text(undefined, 100), role: id('role'), status: oneOf(['disabled'] as const, 'status') });
  const search = f.values.q;
  const roleId = f.values.role;
  const status: 'active' | 'disabled' = f.values.status || 'active';
  const [page, setPage] = useState(1);
  const setRole = f.set;

  // The role filter: GET /admin/roles?search= once it opens (one page of matches per pause), the chosen one named by any answer
  // seen, else read by id (a role restored from the address)
  const [roleText, setRoleText] = useState<string | null>(null);
  const roleSearch = useRoleSearch(roleText ?? '', canListRoles && roleText !== null);
  const roleOptions = useMemo(() => (roleSearch.roles ?? []).map((r) => ({ value: r.id, label: r.name, hint: r.code })), [roleSearch.roles]);
  const knownRole = roleOptions.find((o) => o.value === roleId)?.label;
  const readRole = useRoleName(knownRole || !canListRoles ? '' : roleId);
  const roleName = knownRole ?? readRole;
  const roleFacets = useMemo<FilterFacet[]>(
    () =>
      canListRoles
        ? [
            {
              id: 'role',
              label: 'Role',
              value: roleId,
              allLabel: 'Any role',
              options: roleOptions,
              onChange: (v) => {
                setRole('role', v);
                setPage(1);
              },
              search: { placeholder: 'Role name or code', onSearch: setRoleText, loading: roleSearch.loading, total: roleSearch.total, selectedName: roleName },
            },
          ]
        : [],
    [canListRoles, roleId, roleOptions, roleSearch.loading, roleSearch.total, roleName, setRole],
  );
  const [creating, setCreating] = useState(false);
  const tableWrap = useRef<HTMLDivElement>(null);

  // The server is asked once typing pauses (not on every key), and the old page shows meanwhile
  const query = useDebouncedValue(search.trim());
  const params = useMemo(() => ({ search: query || undefined, roleId: roleId || undefined, isActive: status === 'active', page, limit: PAGE_SIZE }), [query, roleId, status, page]);
  const list = useQuery({ queryKey: ['staff', params], queryFn: ({ signal }) => staffApi.list(params, signal), placeholderData: keepPreviousData });

  const pagination = list.data?.pagination;
  const resetPage = () => setPage(1);

  // Ctrl+F to the search is the filter bar's own
  useKeys('Staff', [
    ...(canCreate ? [{ id: 'create' as const, run: () => setCreating(true) }] : []),
    {
      id: 'pageMove',
      run: (e) => {
        // PgDn and ], PgUp and [: as every page bar (components/Pagination.tsx)
        if ((e.key === 'PageDown' || e.key === ']') && pagination?.hasNextPage) setPage((p) => p + 1);
        else if ((e.key === 'PageUp' || e.key === '[') && pagination?.hasPrevPage) setPage((p) => p - 1);
        else return false;
      },
    },
  ]);

  const open = useCallback((row: StaffRow) => canManage && navigate(`/admin/staff/${encodeURIComponent(row.id)}`), [canManage, navigate]);

  // Every column but the name keeps a fixed width, so a search or a filter never moves the columns; the name takes what is
  // left (the table is never narrower than STAFF_TABLE_MIN, and scrolls sideways below that)
  const columns = useMemo<Column<StaffRow>[]>(
    () => [
      {
        key: 'name',
        header: 'Name',
        cell: (r) => (
          <span className="block break-words md:min-w-[12rem]">
            <span className="font-medium text-slate-900">{r.fullName}</span>
            <span className="ml-2 font-mono text-xs text-slate-500 [overflow-wrap:anywhere]">{r.username}</span>
          </span>
        ),
      },
      {
        key: 'role',
        header: 'Main role',
        width: '13rem',
        cell: (r) => (
          <span className="inline-flex flex-wrap items-center gap-1.5 break-words md:min-w-[10rem]">
            {r.role.name}
            {r.role.isCustom && <Badge tone="violet">Custom</Badge>}
            {r.roles.length > 1 && <span className="whitespace-nowrap text-xs text-slate-500">+{r.roles.length - 1} more</span>}
          </span>
        ),
      },
      { key: 'books', header: 'Books', width: '8rem', cell: (r) => <span className="block break-words font-mono text-xs md:min-w-[6rem]">{r.companies.join(', ')}</span> },
      { key: 'phone', header: 'Phone', width: '9.5rem', className: 'whitespace-nowrap', cell: (r) => r.phone ?? '—' },
      {
        key: 'status',
        header: 'Status',
        width: '13.5rem',
        className: 'whitespace-nowrap',
        cell: (r) => {
          const licence = licenceChip(r.licenceExpiry);
          return (
            <span className="inline-flex flex-col items-start gap-1">
              {r.isActive ? <Badge tone="emerald" dot>Active</Badge> : <Badge tone="slate">Disabled</Badge>}
              {licence && <Badge tone={licence.tone}>{licence.text}</Badge>}
            </span>
          );
        },
      },
    ],
    [],
  );

  const filtersOn = !!(query || roleId);
  const total = pagination?.totalItems ?? 0;

  return (
    <>
      <PageHeader
        title="Staff"
        subtitle={pagination ? `${total} ${status === 'active' ? 'active' : 'disabled'} ${total === 1 ? 'person' : 'people'}${filtersOn ? ' match' : ''}` : undefined}
        actions={
          canCreate && (
            <Button onClick={() => setCreating(true)} offline="ok">
              <UserPlus className="h-4 w-4" /> Add a person <ButtonKey>{keyHint('create')}</ButtonKey>
            </Button>
          )
        }
      />

      {/* The shared filter bar (27 Nov 2026; labelled fields of its own before). Down from the search still goes into the list */}
      <div
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' && (e.target as HTMLElement).matches('input[type="search"]')) {
            e.preventDefault();
            tableWrap.current?.querySelector<HTMLElement>('table')?.focus();
          }
        }}
      >
        <SearchFilterBar
          className="mb-3"
          search={{
            value: search,
            onChange: (v) => {
              f.set('q', v.slice(0, 100));
              resetPage();
            },
            placeholder: 'Name, username or phone',
            label: 'Search staff',
          }}
          // The role, searched on the server, is one of the bar's filters (29 Nov 2026: a picker in the actions slot with a pill
          // of its own before): it shows as a pill and clears with the rest
          filters={roleFacets}
          chips={{
            id: 'status',
            label: 'Status',
            value: f.values.status,
            allLabel: 'Active',
            options: [{ value: 'disabled', label: 'Disabled' }],
            onChange: (v) => {
              f.set('status', v as 'disabled' | '');
              resetPage();
            },
          }}
          // Someone who may not read the roles has no role filter: a role from a link still shows as a pill they can take off
          pills={roleId && !canListRoles ? [{ id: 'role', text: 'Role: one role', onRemove: () => { f.set('role', ''); resetPage(); } }] : undefined}
          onClear={() => { f.clear(); resetPage(); }}
          keysName="Staff"
        />
      </div>

      {/* Everything the list shows takes this place, so a shorter answer never pulls the search up while someone types */}
      <ResultsRegion aria-busy={list.isFetching || undefined}>
        {list.error && <ErrorBox error={withStaffWords(list.error)} />}

        <div ref={tableWrap} className={STAFF_TABLE_MIN}>
          <KeyTable
            label="Staff"
            rows={list.data?.items}
            columns={columns}
            rowKey={rowKey}
            onOpen={canManage ? open : undefined}
            loading={list.isFetching}
            muted={isMuted}
            empty={
              !list.isLoading && (
                <EmptyState
                  icon={<Users className="h-6 w-6" />}
                  title={filtersOn ? 'No staff match these filters.' : status === 'active' ? 'No active staff yet.' : 'No disabled accounts.'}
                  action={
                    filtersOn ? (
                      <Button
                        variant="secondary"
                        offline="ok"
                        onClick={() => {
                          // Every filter goes, as the bar's own "Clear filters" does
                          f.clear();
                          resetPage();
                        }}
                      >
                        Clear filters
                      </Button>
                    ) : undefined
                  }
                />
              )
            }
          />
        </div>

        {pagination && pagination.totalPages > 1 && (
          <div className="mt-3 flex items-center justify-between text-sm text-slate-600">
            <span>
              Page {pagination.page} of {pagination.totalPages}
            </span>
            <div className="flex gap-2">
              <Button variant="secondary" size="sm" offline="ok" disabled={!pagination.hasPrevPage} onClick={() => setPage((p) => p - 1)}>
                Previous <kbd className="kbd ml-1">PgUp</kbd>
              </Button>
              <Button variant="secondary" size="sm" offline="ok" disabled={!pagination.hasNextPage} onClick={() => setPage((p) => p + 1)}>
                Next <kbd className="kbd ml-1">PgDn</kbd>
              </Button>
            </div>
          </div>
        )}
      </ResultsRegion>

      {canCreate && !canListRoles && (
        <p className="mt-3 text-xs text-slate-500">Adding a person needs the role list, which only someone who manages roles can see. Ask them to add the person, or for that access.</p>
      )}

      <CreateStaffDialog open={creating} onClose={() => setCreating(false)} onCreated={(id) => navigate(`/admin/staff/${encodeURIComponent(id)}`)} />
    </>
  );
}
