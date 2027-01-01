// The staff directory (GET /staff/users): search, working / left / all (0.2.0 part 8, sent as `employment`), role and account
// filters, pages of 25, and "Add a person". Each row shows the staff number, the designation, the joining date (always on
// screen), the service badge, a "Left" marker, and the phone, or "via <colleague>" for someone with none. Keys: Ctrl+F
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
import { Pagination } from '../../components/Pagination';
import { id, oneOf, text } from '../../hooks/useListFilters';
import { cursorPageOf, useServerList } from '../../hooks/useServerList';
import { Badge, Button, ButtonKey, EmptyState, ErrorBox, PageHeader, ResultsRegion } from '../../components/ui';
import { licenceChip } from '../../domain/licence';
import { listPhoneText } from '../../domain/staffRecord';
import { formatDay } from '../../lib/time';
import { ServiceBadge } from './ServiceBadge';
import { keyHint } from '../../keyboard/keys';
import { useKeys } from '../../keyboard/useKeys';
import { CreateStaffDialog } from './CreateStaffDialog';
import { useRoleName, useRoleSearch } from './RolePicker';
import { withStaffWords } from './words';

const BY_NAME = { by: 'name', order: 'asc' } as const;
// Defined once, outside the component, so the memoised table does not redraw for a new function each render
const rowKey = (r: StaffRow) => r.id;
const isMuted = (r: StaffRow) => !r.isActive;
/** The table's least width (KeyTable's `minWidth`): the fixed columns plus room for the name. */
const STAFF_TABLE_MIN = '69rem';
/** Working (the default, no key), left or everyone: `employment` in the address. */
const EMPLOYMENT_FILTER = ['left', 'all'] as const;
const EMPLOYMENT_SENT = { '': 'WORKING', left: 'LEFT', all: 'ALL' } as const;
const ACCOUNT_OPTIONS = [
  { value: 'active', label: 'Active' },
  { value: 'disabled', label: 'Disabled' },
];

export function StaffListPage() {
  // Every rule comes from the access map: the permissions of the backend route each action calls
  const may = useAllows();
  const canManage = may(ACCESS.staffScreen);
  const canCreate = may(ACCESS.staffCreate);
  const canListRoles = may(ACCESS.rolesScreen);
  const navigate = useNavigate();
  // The search, employment, role and account status in the address (27 Nov 2026: lost on refresh and Back from a person before)
  const f = useServerList({
    filters: { q: text(undefined, 100), employment: oneOf(EMPLOYMENT_FILTER, 'employment'), role: id('role'), status: oneOf(['active', 'disabled'] as const, 'status') },
    sorts: ['name'],
    sort: BY_NAME,
  });
  const search = f.values.q;
  const roleId = f.values.role;
  const employment = EMPLOYMENT_SENT[f.values.employment];
  const status = f.values.status;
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
    () => [
      // Signed in or not: with employment and no isActive the service sends both (a person who left is always disabled)
      {
        id: 'status',
        label: 'Account',
        value: status,
        allLabel: 'Any account',
        options: ACCOUNT_OPTIONS,
        onChange: (v) => setRole('status', v as 'active' | 'disabled' | ''),
      },
      ...(canListRoles
        ? [
            {
              id: 'role',
              label: 'Role',
              value: roleId,
              allLabel: 'Any role',
              options: roleOptions,
              onChange: (v: string) => setRole('role', v),
              search: { placeholder: 'Role name or code', onSearch: setRoleText, loading: roleSearch.loading, total: roleSearch.total, selectedName: roleName },
            },
          ]
        : []),
    ],
    [canListRoles, roleId, roleOptions, roleSearch.loading, roleSearch.total, roleName, setRole, status],
  );
  const [creating, setCreating] = useState(false);
  const tableWrap = useRef<HTMLDivElement>(null);

  const query = search.trim();
  const params = useMemo(
    () => ({ search: query || undefined, roleId: roleId || undefined, employment, isActive: status === 'active' ? true : status === 'disabled' ? false : undefined, cursor: f.cursor, limit: f.pageSize }),
    [query, roleId, employment, status, f.cursor, f.pageSize],
  );
  const list = useQuery({ queryKey: ['staff', params], queryFn: async ({ signal }) => cursorPageOf(await staffApi.list(params, signal), (r) => r), placeholderData: keepPreviousData });

  // Ctrl+F to the search is the filter bar's own
  useKeys('Staff', [
    ...(canCreate ? [{ id: 'create' as const, run: () => setCreating(true) }] : []),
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
          <span className="block break-words">
            <span className="font-medium text-slate-900">{r.fullName}</span>
            <ServiceBadge joinedOn={r.joinedOn} employment={r.employment} className="ml-2" />
            <span className="block font-mono text-xs text-slate-500">{r.username}</span>
          </span>
        ),
      },
      { key: 'code', header: 'Staff no.', width: '5.5rem', cell: (r) => (r.employeeCode ? <span className="font-mono text-xs [overflow-wrap:anywhere]">{r.employeeCode}</span> : '—') },
      { key: 'designation', header: 'Designation', width: '8.5rem', cell: (r) => <span className="block break-words">{r.designation ?? '—'}</span> },
      {
        key: 'role',
        header: 'Main role',
        width: '10rem',
        cell: (r) => (
          <span className="inline-flex flex-wrap items-center gap-1.5 break-words">
            {r.role.name}
            {r.role.isCustom && <Badge tone="violet">Custom</Badge>}
            {r.roles.length > 1 && <span className="whitespace-nowrap text-xs text-slate-500">+{r.roles.length - 1} more</span>}
          </span>
        ),
      },
      { key: 'books', header: 'Books', width: '5rem', cell: (r) => <span className="block break-words font-mono text-xs">{r.companies.join(', ')}</span> },
      {
        key: 'phone',
        header: 'Phone',
        width: '8rem',
        // Someone with no phone of their own: "via <colleague>" and the colleague's, never read as the person's own
        cell: (r) => <span className={r.phone ? 'whitespace-nowrap' : 'block break-words text-slate-600'}>{listPhoneText(r)}</span>,
      },
      { key: 'joined', header: 'Joined', width: '6.5rem', className: 'whitespace-nowrap', cell: (r) => (r.joinedOn ? formatDay(r.joinedOn) : '—') },
      {
        key: 'status',
        header: 'Status',
        width: '13.5rem',
        className: 'whitespace-nowrap',
        cell: (r) => {
          const licence = licenceChip(r.licenceExpiry);
          return (
            <span className="inline-flex flex-col items-start gap-1">
              {r.employment === 'LEFT' ? (
                <Badge tone="rose">Left{r.leftOn ? ` ${formatDay(r.leftOn)}` : ''}</Badge>
              ) : r.isActive ? (
                <Badge tone="emerald" dot>
                  Active
                </Badge>
              ) : (
                <Badge tone="slate">Disabled</Badge>
              )}
              {licence && <Badge tone={licence.tone}>{licence.text}</Badge>}
            </span>
          );
        },
      },
    ],
    [],
  );

  const filtersOn = !!(query || roleId || status);
  const { total, capped } = f.count(list.data);
  const who = employment === 'WORKING' ? 'working' : employment === 'LEFT' ? 'who left' : 'in all';
  const countText = `${total}${capped ? '+' : ''} ${total === 1 ? 'person' : 'people'} ${who}${filtersOn ? ' match' : ''}`;

  return (
    <>
      <PageHeader
        title="Staff"
        subtitle={total === null ? undefined : countText}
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
            onChange: (v) => f.set('q', v.slice(0, 100)),
            placeholder: 'Name, username, phone or staff no.',
            label: 'Search staff',
          }}
          // The role, searched on the server, is one of the bar's filters (29 Nov 2026: a picker in the actions slot with a pill
          // of its own before): it shows as a pill and clears with the rest; the account status beside it
          filters={roleFacets}
          // Working (the default), left or everyone (0.2.0 part 8; the active / disabled chips before, now the Account filter)
          chips={{
            id: 'employment',
            label: 'Employment',
            value: f.values.employment,
            allLabel: 'Working',
            options: [
              { value: 'left', label: 'Left' },
              { value: 'all', label: 'All' },
            ],
            onChange: (v) => f.set('employment', v as 'left' | 'all' | ''),
          }}
          // Someone who may not read the roles has no role filter: a role from a link still shows as a pill they can take off
          pills={roleId && !canListRoles ? [{ id: 'role', text: 'Role: one role', onRemove: () => f.set('role', '') }] : undefined}
          onClear={f.clear}
          keysName="Staff"
        />
      </div>

      {/* Everything the list shows takes this place, so a shorter answer never pulls the search up while someone types */}
      <ResultsRegion aria-busy={list.isFetching || undefined}>
        {list.error && <ErrorBox error={withStaffWords(list.error)} />}

        <div ref={tableWrap}>
          <KeyTable
            label="Staff"
            minWidth={STAFF_TABLE_MIN}
            rows={list.data?.rows}
            columns={columns}
            rowKey={rowKey}
            onOpen={canManage ? open : undefined}
            loading={list.isFetching}
            muted={isMuted}
            empty={
              !list.isLoading && (
                <EmptyState
                  icon={<Users className="h-6 w-6" />}
                  title={filtersOn ? 'No staff match these filters.' : employment === 'LEFT' ? 'Nobody has left.' : employment === 'WORKING' ? 'No working staff yet.' : 'No staff yet.'}
                  action={
                    filtersOn ? (
                      <Button
                        variant="secondary"
                        offline="ok"
                        onClick={f.clear}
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

        {list.data && (list.data.rows.length > 0 || !!f.cursor) && <Pagination {...f.bar(list.data, list.isFetching)} noun="people" />}
      </ResultsRegion>

      {canCreate && !canListRoles && (
        <p className="mt-3 text-xs text-slate-500">Adding a person needs the role list, which only someone who manages roles can see. Ask them to add the person, or for that access.</p>
      )}

      <CreateStaffDialog open={creating} onClose={() => setCreating(false)} onCreated={(id) => navigate(`/admin/staff/${encodeURIComponent(id)}`)} />
    </>
  );
}
