// The staff directory (GET /staff/users): search, role and status filters, pages of 25, and "Add a person". Keys: Ctrl+F
// to the search, Down from the search into the list, Enter opens a person, Alt+C adds one, PgDn and PgUp turn pages.
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { UserPlus, Users } from 'lucide-react';
import { useCallback, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { rolesApi, staffApi, type Role, type StaffRow } from '../../api/staff';
import { ACCESS } from '../../auth/access';
import { useAllows } from '../../auth/useAccess';
import { KeyTable, type Column } from '../../components/KeyTable';
import { SearchSelect, type SelectOption } from '../../components/SearchSelect';
import { Badge, Button, EmptyState, ErrorBox, PageHeader, ResultsRegion, Select } from '../../components/ui';
import { useDebouncedValue } from '../../hooks/useDebounce';
import { keyHint } from '../../keyboard/keys';
import { useKeys } from '../../keyboard/useKeys';
import { CreateStaffDialog } from './CreateStaffDialog';
import { withStaffWords } from './words';

const PAGE_SIZE = 25;
// Defined once, outside the component, so the memoised table does not redraw for a new function each render
const rowKey = (r: StaffRow) => r.id;
const isMuted = (r: StaffRow) => !r.isActive;
const NO_ROLES: readonly Role[] = [];
const STATUS_OPTIONS = [
  { value: 'active', label: 'Active' },
  { value: 'disabled', label: 'Disabled' },
];
/** The table's least width (KeyTable takes no class for its table): the fixed columns plus room for the name. */
const STAFF_TABLE_MIN = '[&_table]:min-w-[52rem]';

export function StaffListPage() {
  // Every rule comes from the access map: the permissions of the backend route each action calls
  const may = useAllows();
  const canManage = may(ACCESS.staffScreen);
  const canCreate = may(ACCESS.staffCreate);
  const canListRoles = may(ACCESS.rolesScreen);
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [roleId, setRoleId] = useState('');
  const [status, setStatus] = useState<'active' | 'disabled'>('active');
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const tableWrap = useRef<HTMLDivElement>(null);

  // The server is asked once typing pauses (not on every key), and the old page shows meanwhile
  const query = useDebouncedValue(search.trim());
  const params = useMemo(() => ({ search: query || undefined, roleId: roleId || undefined, isActive: status === 'active', page, limit: PAGE_SIZE }), [query, roleId, status, page]);
  const list = useQuery({ queryKey: ['staff', params], queryFn: ({ signal }) => staffApi.list(params, signal), placeholderData: keepPreviousData });
  const roles = useQuery({ queryKey: ['roles', 'all'], queryFn: ({ signal }) => rolesApi.all(signal), enabled: canListRoles, staleTime: 5 * 60_000 });
  // "Any role" first, then every role (its code is searched too)
  const roleOptions = useMemo<SelectOption[]>(() => [{ value: '', label: 'Any role' }, ...(roles.data ?? NO_ROLES).map((r) => ({ value: r.id, label: r.name, hint: r.code }))], [roles.data]);

  const pagination = list.data?.pagination;
  const resetPage = () => setPage(1);

  useKeys('Staff', [
    { id: 'filter', run: () => searchRef.current?.focus() },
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
      { key: 'status', header: 'Status', width: '8rem', className: 'whitespace-nowrap', cell: (r) => (r.isActive ? <Badge tone="emerald" dot>Active</Badge> : <Badge tone="slate">Disabled</Badge>) },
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
              <UserPlus className="h-4 w-4" /> Add a person <kbd className="kbd ml-1 bg-white/15 text-white ring-white/30">{keyHint('create')}</kbd>
            </Button>
          )
        }
      />

      <div className="mb-3 flex flex-wrap items-end gap-3">
        <label className="min-w-[14rem] flex-1">
          <span className="label">
            Search <kbd className="kbd ml-1">{keyHint('filter')}</kbd>
          </span>
          <input
            ref={searchRef}
            type="search"
            className="input"
            placeholder="Name, username or phone"
            value={search}
            maxLength={100}
            onChange={(e) => {
              setSearch(e.target.value);
              resetPage();
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                tableWrap.current?.querySelector<HTMLElement>('table')?.focus();
              }
            }}
          />
        </label>
        {roles.data && (
          // The label sits beside the field, not around it: a click in the open list must not reach the field again
          <div className="w-56">
            <label htmlFor="staff-role-filter" className="label">
              Role
            </label>
            <SearchSelect
              id="staff-role-filter"
              value={roleId}
              options={roleOptions}
              onChange={(v) => {
                setRoleId(v);
                resetPage();
              }}
            />
          </div>
        )}
        {/* The label sits beside the field, not around it: a click in the open list must not reach the field again */}
        <div className="w-40">
          <label htmlFor="staff-status-filter" className="label">
            Status
          </label>
          <Select
            id="staff-status-filter"
            value={status}
            options={STATUS_OPTIONS}
            onChange={(v) => {
              setStatus(v as 'active' | 'disabled');
              resetPage();
            }}
          />
        </div>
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
                          setSearch('');
                          setRoleId('');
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

      <CreateStaffDialog open={creating} onClose={() => setCreating(false)} roles={roles.data ?? NO_ROLES} onCreated={(id) => navigate(`/admin/staff/${encodeURIComponent(id)}`)} />
    </>
  );
}
