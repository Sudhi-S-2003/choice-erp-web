// The staff directory (GET /staff/users): search, role and status filters, pages of 25, and "Add a person". Keys: Ctrl+F
// to the search, Down from the search into the list, Enter opens a person, Alt+C adds one, PgDn and PgUp turn pages.
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { UserPlus, Users } from 'lucide-react';
import { useCallback, useDeferredValue, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { rolesApi, staffApi, type Role, type StaffRow } from '../../api/staff';
import { ACCESS } from '../../auth/access';
import { useAllows } from '../../auth/useAccess';
import { KeyTable, type Column } from '../../components/KeyTable';
import { Badge, Button, EmptyState, ErrorBox, PageHeader } from '../../components/ui';
import { keyHint } from '../../keyboard/keys';
import { useKeys } from '../../keyboard/useKeys';
import { CreateStaffDialog } from './CreateStaffDialog';
import { withStaffWords } from './words';

const PAGE_SIZE = 25;
// Defined once, outside the component, so the memoised table does not redraw for a new function each render
const rowKey = (r: StaffRow) => r.id;
const isMuted = (r: StaffRow) => !r.isActive;
const NO_ROLES: readonly Role[] = [];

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

  // Typing stays quick: the list follows the search a moment later, and the old page shows meanwhile
  const query = useDeferredValue(search.trim());
  const params = useMemo(() => ({ search: query || undefined, roleId: roleId || undefined, isActive: status === 'active', page, limit: PAGE_SIZE }), [query, roleId, status, page]);
  const list = useQuery({ queryKey: ['staff', params], queryFn: ({ signal }) => staffApi.list(params, signal), placeholderData: keepPreviousData });
  const roles = useQuery({ queryKey: ['roles', 'all'], queryFn: ({ signal }) => rolesApi.all(signal), enabled: canListRoles, staleTime: 5 * 60_000 });

  const pagination = list.data?.pagination;
  const resetPage = () => setPage(1);

  useKeys('Staff', [
    { id: 'filter', run: () => searchRef.current?.focus() },
    ...(canCreate ? [{ id: 'create' as const, run: () => setCreating(true) }] : []),
    {
      id: 'pageMove',
      run: (e) => {
        if (e.key === 'PageDown' && pagination?.hasNextPage) setPage((p) => p + 1);
        else if (e.key === 'PageUp' && pagination?.hasPrevPage) setPage((p) => p - 1);
        else return false;
      },
    },
  ]);

  const open = useCallback((row: StaffRow) => canManage && navigate(`/admin/staff/${encodeURIComponent(row.id)}`), [canManage, navigate]);

  const columns = useMemo<Column<StaffRow>[]>(
    () => [
      {
        key: 'name',
        header: 'Name',
        cell: (r) => (
          <span>
            <span className="font-medium text-slate-900">{r.fullName}</span>
            <span className="ml-2 font-mono text-xs text-slate-500">{r.username}</span>
          </span>
        ),
      },
      {
        key: 'role',
        header: 'Main role',
        cell: (r) => (
          <span className="inline-flex items-center gap-1.5">
            {r.role.name}
            {r.role.isCustom && <Badge tone="violet">Custom</Badge>}
            {r.roles.length > 1 && <span className="text-xs text-slate-500">+{r.roles.length - 1} more</span>}
          </span>
        ),
      },
      { key: 'books', header: 'Books', cell: (r) => <span className="font-mono text-xs">{r.companies.join(', ')}</span>, className: 'hidden md:table-cell' },
      { key: 'phone', header: 'Phone', cell: (r) => r.phone ?? '—', className: 'hidden lg:table-cell' },
      { key: 'status', header: 'Status', cell: (r) => (r.isActive ? <Badge tone="emerald" dot>Active</Badge> : <Badge tone="slate">Disabled</Badge>) },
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
          <label className="w-56">
            <span className="label">Role</span>
            <select
              className="input"
              value={roleId}
              onChange={(e) => {
                setRoleId(e.target.value);
                resetPage();
              }}
            >
              <option value="">Any role</option>
              {roles.data.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="w-40">
          <span className="label">Status</span>
          <select
            className="input"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value as 'active' | 'disabled');
              resetPage();
            }}
          >
            <option value="active">Active</option>
            <option value="disabled">Disabled</option>
          </select>
        </label>
      </div>

      {list.error && <ErrorBox error={withStaffWords(list.error)} />}

      <div ref={tableWrap}>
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

      {canCreate && !canListRoles && (
        <p className="mt-3 text-xs text-slate-500">Adding a person needs the role list, which only someone who manages roles can see. Ask them to add the person, or for that access.</p>
      )}

      <CreateStaffDialog open={creating} onClose={() => setCreating(false)} roles={roles.data ?? NO_ROLES} onCreated={(id) => navigate(`/admin/staff/${encodeURIComponent(id)}`)} />
    </>
  );
}
