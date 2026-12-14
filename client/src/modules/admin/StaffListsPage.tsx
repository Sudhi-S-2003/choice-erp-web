// Designations and Leaving reasons (0.2.0 part 8; "every piece of data has a home"): the two small managed lists of the staff
// records, one screen each beside Staff and Roles, behind admin:users:manage (auth/access.ts). Each is searched and filtered by
// status on the server and paged there by name (pages of 25; search and status in the address). Add, rename (from the version
// shown), deactivate or bring back, and delete one nothing uses: a designation someone holds, or a reason a recorded leaving
// names, is refused (IN_USE) and offered for deactivation instead. A name already taken by a deactivated entry is offered back.
// A designation is a job title and never grants anything. Keys: Alt+C adds one, PgDn and PgUp turn pages.
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, BadgeCheck, LogOut, Pencil, Plus, Power, RotateCcw, Trash2 } from 'lucide-react';
import { useCallback, useState } from 'react';
import { Link } from 'react-router-dom';
import { isApiError } from '../../api/errors';
import { staffListApi, type StaffListEntry, type StaffListKind } from '../../api/staff';
import { ACCESS } from '../../auth/access';
import { useAllows } from '../../auth/useAccess';
import { SearchFilterBar } from '../../components/SearchFilterBar';
import { Badge, Button, ButtonKey, EmptyState, ErrorBox, PageHeader, ResultsRegion, SkeletonTable, Table, TableScroll, TBody, TD, TH, THead, TR } from '../../components/ui';
import { useDebouncedValue } from '../../hooks/useDebounce';
import { oneOf, text, useListFilters } from '../../hooks/useListFilters';
import { keyHint } from '../../keyboard/keys';
import { useKeys } from '../../keyboard/useKeys';
import { formatInstant } from '../../lib/time';
import { confirm, confirmDelete } from '../../store/confirm';
import { askNote } from '../../store/noteDialog';
import { toast } from '../../store/toast';
import { withStaffWords } from './words';

const PAGE_SIZE = 25;
const NAME_MAX = 100;
/** Trimmed, single spaces: as the service keeps a name. */
export const cleanEntryName = (v: string) => v.trim().replace(/\s+/g, ' ');

interface ListWords {
  title: string;
  one: string;
  many: string;
  subtitle: string;
  placeholder: string;
  inUse: string;
}

export const LIST_WORDS: Record<StaffListKind, ListWords> = {
  designations: {
    title: 'Designations',
    one: 'designation',
    many: 'designations',
    subtitle: 'Job titles for the staff records. A designation never changes what a person may do: their roles decide that.',
    placeholder: 'Helper (Driver)',
    inUse: 'Someone holds it',
  },
  leavingReasons: {
    title: 'Leaving reasons',
    one: 'leaving reason',
    many: 'leaving reasons',
    subtitle: 'The reasons offered when a leaving is recorded. One a recorded leaving names stays, deactivated, never deleted.',
    placeholder: 'Contract ended',
    inUse: 'A recorded leaving names it',
  },
};

/** The details of a TAKEN refusal: the entry that holds the name, and whether it is in use. */
export function takenEntry(err: unknown): { id: string; active: boolean } | null {
  if (!isApiError(err) || !err.code.endsWith('_TAKEN') || typeof err.details !== 'object' || err.details === null) return null;
  const d = err.details as { id?: unknown; active?: unknown };
  return typeof d.id === 'string' && typeof d.active === 'boolean' ? { id: d.id, active: d.active } : null;
}

const rowKey = (e: StaffListEntry) => e.id;

export function DesignationsPage() {
  return <StaffListScreen kind="designations" />;
}

export function LeavingReasonsPage() {
  return <StaffListScreen kind="leavingReasons" />;
}

function StaffListScreen({ kind }: { kind: StaffListKind }) {
  const words = LIST_WORDS[kind];
  const api = staffListApi(kind);
  const may = useAllows();
  const canManage = may(kind === 'designations' ? ACCESS.designationsManage : ACCESS.leavingReasonsManage);
  const qc = useQueryClient();
  const f = useListFilters({ q: text(undefined, 100), status: oneOf(['inactive', 'all'] as const, 'status') });
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState<string | null>(null);
  const query = useDebouncedValue(f.values.q.trim());
  const status = f.values.status === 'inactive' ? 'INACTIVE' : f.values.status === 'all' ? 'ALL' : 'ACTIVE';
  const params = { search: query || undefined, status, page, limit: PAGE_SIZE } as const;
  const list = useQuery({ queryKey: ['staff', 'lists', kind, 'page', params], queryFn: ({ signal }) => api.list(params, signal), placeholderData: keepPreviousData });
  const pagination = list.data?.pagination;
  // Every list of this kind (this screen's pages and the pickers) is asked again after a change
  const refresh = useCallback(() => void qc.invalidateQueries({ queryKey: ['staff', 'lists', kind] }), [qc, kind]);

  /** A refusal in words; a version conflict reads the list again. */
  const refused = useCallback(
    (e: unknown, prefix: string) => {
      if (isApiError(e) && e.code === 'VERSION_CONFLICT') refresh();
      toast.error(withStaffWords(e), { prefix });
    },
    [refresh],
  );

  const askName = async (title: string, initial = ''): Promise<string | null> => {
    for (;;) {
      const typed = await askNote({ title, label: 'Name', initial, placeholder: words.placeholder, confirmLabel: 'Save' });
      if (typed === null) return null;
      const name = cleanEntryName(typed);
      if (!/[\p{L}\p{N}]/u.test(name)) toast.warning('Give it a name with at least one letter or digit.');
      else if (name.length > NAME_MAX) toast.warning(`At most ${NAME_MAX} characters.`);
      else return name;
      initial = typed;
    }
  };

  /** A name a deactivated entry holds: offered back instead of a second one. */
  const offerBack = async (e: unknown): Promise<boolean> => {
    const taken = takenEntry(e);
    if (!taken || taken.active) return false;
    const entry = await api.get(taken.id);
    const ok = await confirm({ title: `Bring ${entry.name} back?`, message: `A deactivated ${words.one} already has that name. Bring it back into use instead of adding another.`, confirmLabel: 'Bring back' });
    if (!ok) return true;
    await api.reactivate(entry.id, entry.version);
    toast.success(`${entry.name} is in use again.`);
    refresh();
    return true;
  };

  const create = async () => {
    const name = await askName(`Add a ${words.one}`);
    if (!name) return;
    try {
      const made = await api.create(name);
      toast.success(`${made.name} added.`);
      refresh();
    } catch (e) {
      try {
        if (await offerBack(e)) return;
      } catch (again) {
        return refused(again, 'Not brought back');
      }
      refused(e, 'Not added');
    }
  };

  const rename = async (entry: StaffListEntry) => {
    const name = await askName(`Rename ${entry.name}`, entry.name);
    if (!name || name === entry.name) return;
    setBusy(entry.id);
    try {
      const saved = await api.rename(entry.id, name, entry.version);
      toast.success(`Renamed to ${saved.name}.`);
      refresh();
    } catch (e) {
      refused(e, 'Not renamed');
    } finally {
      setBusy(null);
    }
  };

  const toggle = async (entry: StaffListEntry) => {
    const ok = await confirm(
      entry.active
        ? { title: `Deactivate ${entry.name}?`, message: `It is no longer offered. Records that name it keep it, and it can be brought back.`, confirmLabel: 'Deactivate', tone: 'danger' }
        : { title: `Bring ${entry.name} back?`, message: 'It is offered again.', confirmLabel: 'Bring back' },
    );
    if (!ok) return;
    setBusy(entry.id);
    try {
      await (entry.active ? api.deactivate(entry.id, entry.version) : api.reactivate(entry.id, entry.version));
      toast.success(entry.active ? `${entry.name} deactivated.` : `${entry.name} is in use again.`);
      refresh();
    } catch (e) {
      refused(e, entry.active ? 'Not deactivated' : 'Not brought back');
    } finally {
      setBusy(null);
    }
  };

  const remove = async (entry: StaffListEntry) => {
    if (!(await confirmDelete({ what: words.one, name: entry.name, referenced: false }))) return;
    setBusy(entry.id);
    try {
      await api.remove(entry.id);
      toast.success(`${entry.name} deleted.`);
      refresh();
    } catch (e) {
      // In use: deactivate instead, offered at once
      if (isApiError(e) && e.code.endsWith('_IN_USE') && entry.active) {
        setBusy(null);
        const ok = await confirm({ title: `${entry.name} is in use`, message: `${words.inUse}, so it can't be deleted. Deactivate it instead? It is then no longer offered.`, confirmLabel: 'Deactivate', tone: 'danger' });
        if (!ok) return;
        setBusy(entry.id);
        try {
          await api.deactivate(entry.id, entry.version);
          toast.success(`${entry.name} deactivated.`);
          refresh();
        } catch (again) {
          refused(again, 'Not deactivated');
        }
      } else refused(e, 'Not deleted');
    } finally {
      setBusy(null);
    }
  };

  useKeys(words.title, [
    ...(canManage ? [{ id: 'create' as const, run: () => void create() }] : []),
    {
      id: 'pageMove',
      run: (e) => {
        if ((e.key === 'PageDown' || e.key === ']') && pagination?.hasNextPage) setPage((p) => p + 1);
        else if ((e.key === 'PageUp' || e.key === '[') && pagination?.hasPrevPage) setPage((p) => p - 1);
        else return false;
      },
    },
  ]);

  const rows = list.data?.items;
  const filtered = !!(query || f.values.status);
  const Icon = kind === 'designations' ? BadgeCheck : LogOut;

  return (
    <>
      <Link to="/admin/staff" className="mb-3 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800 [@media(pointer:coarse)]:min-h-[44px]">
        <ArrowLeft className="h-4 w-4" /> Staff
      </Link>
      <PageHeader
        title={words.title}
        subtitle={words.subtitle}
        actions={
          canManage && (
            <Button onClick={() => void create()} offline="pause">
              <Plus className="h-4 w-4" /> Add a {words.one} <ButtonKey>{keyHint('create')}</ButtonKey>
            </Button>
          )
        }
      />
      <SearchFilterBar
        className="mb-3"
        search={{
          value: f.values.q,
          onChange: (v) => {
            f.set('q', v.slice(0, 100));
            setPage(1);
          },
          placeholder: 'Name',
          label: `Search the ${words.many}`,
        }}
        chips={{
          id: 'status',
          label: 'Status',
          value: f.values.status,
          allLabel: 'In use',
          options: [
            { value: 'inactive', label: 'Deactivated' },
            { value: 'all', label: 'All' },
          ],
          onChange: (v) => {
            f.set('status', v as 'inactive' | 'all' | '');
            setPage(1);
          },
        }}
        count={{ total: pagination ? pagination.totalItems : null, capped: pagination?.totalCapped, noun: [words.one, words.many] }}
        onClear={() => {
          f.clear();
          setPage(1);
        }}
        keysName={words.title}
      />
      <ResultsRegion aria-busy={list.isFetching || undefined}>
        {list.error && <ErrorBox error={list.error} />}
        {!rows && list.isLoading ? (
          <SkeletonTable columns={4} rows={5} tableOnly label={`Loading the ${words.many}…`} />
        ) : rows && rows.length === 0 ? (
          <EmptyState icon={Icon} title={filtered ? `No ${words.one} matches.` : `No ${words.many} yet.`} />
        ) : rows ? (
          <TableScroll label={words.title} className="card">
            <Table className="min-w-[40rem]">
              <THead>
                <TH>Name</TH>
                <TH width="8rem">Status</TH>
                <TH width="12rem">Changed</TH>
                {canManage && (
                  <TH width="20rem">
                    <span className="sr-only">Actions</span>
                  </TH>
                )}
              </THead>
              <TBody>
                {rows.map((e) => (
                  <TR key={rowKey(e)} muted={!e.active} hover={false}>
                    <TD>
                      <span className="break-words font-medium text-slate-900">{e.name}</span>
                    </TD>
                    <TD>{e.active ? <Badge tone="emerald" dot>In use</Badge> : <Badge>Deactivated</Badge>}</TD>
                    <TD className="text-xs text-slate-600">{e.updatedAt ? formatInstant(e.updatedAt) : '—'}</TD>
                    {canManage && (
                      <TD align="right">
                        <span className="inline-flex flex-wrap justify-end gap-1">
                          <Button size="sm" variant="ghost" offline="pause" disabled={busy === e.id} onClick={() => void rename(e)}>
                            <Pencil className="h-3.5 w-3.5" aria-hidden /> Rename<span className="sr-only"> {e.name}</span>
                          </Button>
                          <Button size="sm" variant="ghost" offline="pause" disabled={busy === e.id} className={e.active ? 'text-rose-700' : undefined} onClick={() => void toggle(e)}>
                            {e.active ? <Power className="h-3.5 w-3.5" aria-hidden /> : <RotateCcw className="h-3.5 w-3.5" aria-hidden />} {e.active ? 'Deactivate' : 'Bring back'}
                            <span className="sr-only"> {e.name}</span>
                          </Button>
                          <Button size="sm" variant="ghost" offline="pause" disabled={busy === e.id} className="text-rose-700" onClick={() => void remove(e)}>
                            <Trash2 className="h-3.5 w-3.5" aria-hidden /> Delete<span className="sr-only"> {e.name}</span>
                          </Button>
                        </span>
                      </TD>
                    )}
                  </TR>
                ))}
              </TBody>
            </Table>
          </TableScroll>
        ) : null}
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
