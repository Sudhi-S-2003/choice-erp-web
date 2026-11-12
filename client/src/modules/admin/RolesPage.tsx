// The roles (GET /admin/roles): each a named group of permissions. People see these names; no code tests them (rule.md,
// section 1). The supervisor makes custom roles here. The API has no route to rename, deactivate or delete a role.
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Plus, ShieldCheck } from 'lucide-react';
import { useCallback, useDeferredValue, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { rolesApi, type Role } from '../../api/staff';
import { ACCESS } from '../../auth/access';
import { useAllows } from '../../auth/useAccess';
import { KeyTable, type Column } from '../../components/KeyTable';
import { Badge, Button, EmptyState, ErrorBox, PageHeader } from '../../components/ui';
import { keyHint } from '../../keyboard/keys';
import { useKeys } from '../../keyboard/useKeys';
import { withStaffWords } from './words';

const rowKey = (r: Role) => r.id;

export function RolesPage() {
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState<'all' | 'custom' | 'system'>('all');
  const searchRef = useRef<HTMLInputElement>(null);
  const tableWrap = useRef<HTMLDivElement>(null);
  const query = useDeferredValue(search.trim());
  const params = useMemo(() => ({ search: query || undefined, isCustom: kind === 'all' ? undefined : kind === 'custom', limit: 100 }), [query, kind]);
  const list = useQuery({ queryKey: ['roles', 'list', params], queryFn: ({ signal }) => rolesApi.list(params, signal), placeholderData: keepPreviousData });

  const canCreate = useAllows()(ACCESS.roleCreate);
  useKeys('Roles', [
    { id: 'filter', run: () => searchRef.current?.focus() },
    ...(canCreate ? [{ id: 'create' as const, run: () => navigate('/admin/roles/new') }] : []),
  ]);

  const open = useCallback((r: Role) => navigate(`/admin/roles/${encodeURIComponent(r.id)}`), [navigate]);
  const columns = useMemo<Column<Role>[]>(
    () => [
      {
        key: 'name',
        header: 'Role',
        cell: (r) => (
          <span>
            <span className="font-medium text-slate-900">{r.name}</span>
            <span className="ml-2 font-mono text-xs text-slate-500">{r.code}</span>
          </span>
        ),
      },
      { key: 'kind', header: 'Kind', cell: (r) => (r.isCustom ? <Badge tone="violet">Custom</Badge> : <Badge>Standard</Badge>) },
      {
        key: 'perms',
        header: 'Permissions',
        numeric: true,
        cell: (r) => (r.permissions.includes('*') ? 'All' : r.permissions.length),
      },
      { key: 'people', header: 'People', numeric: true, cell: (r) => r.userCount ?? '—' },
      { key: 'about', header: 'About', cell: (r) => <span className="line-clamp-1 text-slate-600">{r.description ?? ''}</span>, className: 'hidden lg:table-cell' },
    ],
    [],
  );

  return (
    <>
      <PageHeader
        title="Roles and permissions"
        subtitle="A role is a named group of permissions. People hold roles; what they can do comes from the permissions."
        actions={
          canCreate && (
            <Button onClick={() => navigate('/admin/roles/new')} offline="ok">
              <Plus className="h-4 w-4" /> New role <kbd className="kbd ml-1 bg-white/15 text-white ring-white/30">{keyHint('create')}</kbd>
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
            placeholder="Role name or code"
            value={search}
            maxLength={100}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                tableWrap.current?.querySelector<HTMLElement>('table')?.focus();
              }
            }}
          />
        </label>
        <label className="w-44">
          <span className="label">Kind</span>
          <select className="input" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
            <option value="all">All roles</option>
            <option value="custom">Custom</option>
            <option value="system">Standard</option>
          </select>
        </label>
      </div>
      {list.error && <ErrorBox error={withStaffWords(list.error)} />}
      <div ref={tableWrap}>
        <KeyTable
          label="Roles"
          rows={list.data?.items}
          columns={columns}
          rowKey={rowKey}
          onOpen={open}
          loading={list.isFetching}
          empty={!list.isLoading && <EmptyState icon={<ShieldCheck className="h-6 w-6" />} title="No roles match." />}
        />
      </div>
    </>
  );
}
