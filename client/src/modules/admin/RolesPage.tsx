// The roles (GET /admin/roles): each a named group of permissions. People see these names; no code tests them (rule.md,
// section 1). The supervisor makes custom roles here; a role is renamed, deactivated or brought back on its own page, never deleted.
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Plus, ShieldCheck } from 'lucide-react';
import { useCallback, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { rolesApi, type Role } from '../../api/staff';
import { ACCESS } from '../../auth/access';
import { useAllows } from '../../auth/useAccess';
import { KeyTable, type Column } from '../../components/KeyTable';
import { FilteredEmpty } from '../../components/FilteredEmpty';
import { SearchFilterBar } from '../../components/SearchFilterBar';
import { Badge, Button, ButtonKey, ErrorBox, PageHeader, ResultsRegion } from '../../components/ui';
import { useDebouncedValue } from '../../hooks/useDebounce';
import { flag, oneOf, text, useListFilters } from '../../hooks/useListFilters';
import { keyHint } from '../../keyboard/keys';
import { useKeys } from '../../keyboard/useKeys';
import { withStaffWords } from './words';

const rowKey = (r: Role) => r.id;
const isMuted = (r: Role) => !r.active;
const PAGE_SIZE = 50;
/** The table's least width (KeyTable takes no class for its table): the fixed columns plus room for the role's name. */
const ROLES_TABLE_MIN = '[&_table]:min-w-[63rem]';
const KINDS = ['custom', 'system'] as const;

export function RolesPage() {
  const navigate = useNavigate();
  // The search, the kind and "Show deactivated" in the address (27 Nov 2026: lost on refresh and Back from a role before)
  const f = useListFilters({ q: text(undefined, 100), kind: oneOf(KINDS, 'kind'), all: flag('all') });
  const search = f.values.q;
  const kind = f.values.kind || 'all';
  const status = f.values.all ? 'all' : 'active';
  const [page, setPage] = useState(1);
  const tableWrap = useRef<HTMLDivElement>(null);
  // The server is asked once typing pauses (not on every key), and the old page shows meanwhile
  const query = useDebouncedValue(search.trim());
  const params = useMemo(() => ({ search: query || undefined, isCustom: kind === 'all' ? undefined : kind === 'custom', includeInactive: status === 'all' || undefined, page, limit: PAGE_SIZE }), [query, kind, status, page]);
  const list = useQuery({ queryKey: ['roles', 'list', params], queryFn: ({ signal }) => rolesApi.list(params, signal), placeholderData: keepPreviousData });
  const pagination = list.data?.pagination;

  const canCreate = useAllows()(ACCESS.roleCreate);
  // Ctrl+F to the search is the filter bar's own
  useKeys('Roles', [
    ...(canCreate ? [{ id: 'create' as const, run: () => navigate('/admin/roles/new') }] : []),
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

  const open = useCallback((r: Role) => navigate(`/admin/roles/${encodeURIComponent(r.id)}`), [navigate]);
  // Every column but the role's name keeps a fixed width, so a search or the kind filter never moves the columns; the name
  // takes what is left (the table is never narrower than ROLES_TABLE_MIN, and scrolls sideways below that)
  const columns = useMemo<Column<Role>[]>(
    () => [
      {
        key: 'name',
        header: 'Role',
        cell: (r) => (
          <span className="block break-words md:min-w-[12rem]">
            <span className="font-medium text-slate-900">{r.name}</span>
            <span className="ml-2 font-mono text-xs text-slate-500 [overflow-wrap:anywhere]">{r.code}</span>
          </span>
        ),
      },
      { key: 'kind', header: 'Kind', width: '7.5rem', className: 'whitespace-nowrap', cell: (r) => (r.isCustom ? <Badge tone="violet">Custom</Badge> : <Badge>Standard</Badge>) },
      { key: 'status', header: 'Status', width: '8rem', className: 'whitespace-nowrap', cell: (r) => (r.active ? <Badge tone="emerald" dot>In use</Badge> : <Badge tone="slate">Deactivated</Badge>) },
      {
        key: 'perms',
        header: 'Permissions',
        numeric: true,
        width: '7.5rem',
        className: 'whitespace-nowrap',
        cell: (r) => (r.permissions.includes('*') ? 'All' : r.permissions.length),
      },
      { key: 'people', header: 'People', numeric: true, width: '6rem', className: 'whitespace-nowrap', cell: (r) => r.userCount ?? '—' },
      // The whole description, wrapped: the row grows taller rather than hiding words (no column is hidden; a narrow screen scrolls the table sideways)
      { key: 'about', header: 'About', width: '20rem', cell: (r) => <span className="block break-words text-slate-600 md:min-w-[14rem] md:max-w-[28rem]">{r.description ?? ''}</span> },
    ],
    [],
  );

  return (
    <>
      <PageHeader
        title="Roles and permissions"
        subtitle={`A role is a named group of permissions. People hold roles; what they can do comes from the permissions.${pagination ? ` ${pagination.totalItems} ${pagination.totalItems === 1 ? 'role' : 'roles'}${query || kind !== 'all' ? ' match' : ''}.` : ''}`}
        actions={
          canCreate && (
            <Button onClick={() => navigate('/admin/roles/new')} offline="ok">
              <Plus className="h-4 w-4" /> New role <ButtonKey>{keyHint('create')}</ButtonKey>
            </Button>
          )
        }
      />
      {/* The shared filter bar (27 Nov 2026; labelled fields of its own before): the kind as chips, "Show deactivated" as a
          switch. Down from the search still goes into the list */}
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
              setPage(1);
            },
            placeholder: 'Role name or code',
            label: 'Search roles',
          }}
          chips={{
            id: 'kind',
            label: 'Kind',
            value: f.values.kind,
            allLabel: 'All roles',
            options: [
              { value: 'custom', label: 'Custom' },
              { value: 'system', label: 'Standard' },
            ],
            onChange: (v) => {
              f.set('kind', v as (typeof KINDS)[number] | '');
              setPage(1);
            },
          }}
          toggles={[
            {
              id: 'all',
              label: 'Show deactivated',
              value: f.values.all,
              onChange: (v) => {
                f.set('all', v);
                setPage(1);
              },
            },
          ]}
          count={pagination ? { total: pagination.totalItems, noun: ['role', 'roles'] } : undefined}
          onClear={() => { f.clear(); setPage(1); }}
          keysName="Roles"
        />
      </div>
      {/* Everything the list shows takes this place, so a shorter answer never pulls the search up while someone types */}
      <ResultsRegion aria-busy={list.isFetching || undefined}>
        {list.error && <ErrorBox error={withStaffWords(list.error)} />}
        <div ref={tableWrap} className={ROLES_TABLE_MIN}>
          <KeyTable
            label="Roles"
            rows={list.data?.items}
            columns={columns}
            rowKey={rowKey}
            onOpen={open}
            muted={isMuted}
            loading={list.isFetching}
            empty={!list.isLoading && <FilteredEmpty filtered={!!query || kind !== 'all'} noun="roles" onClear={f.clear} empty={{ icon: <ShieldCheck className="h-6 w-6" />, title: 'No roles yet.' }} />}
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
    </>
  );
}
