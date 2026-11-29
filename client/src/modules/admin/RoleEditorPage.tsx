// Make a custom role, or change which permissions a role holds (POST /admin/roles, PUT /admin/roles/:id); its name and
// whether it is in use change here too, each with a reason (0.1.0 M5). The list comes
// from GET /admin/permissions, the live catalogue, with what the supervisor may grant; a permission they may not grant
// shows, ticked or not, but cannot change. Saving replaces the role's whole list. Ctrl+A saves; leaving with changes asks.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ChevronDown, MoreHorizontal, SearchX } from 'lucide-react';
import { useId, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { isApiError, type ApiError } from '../../api/errors';
import { rolesApi, type CatalogueItem } from '../../api/staff';
import { ACCESS } from '../../auth/access';
import { useSession } from '../../auth/session';
import { useAllows } from '../../auth/useAccess';
import { Menu, MENU_BUTTON, type MenuItem } from '../../components/Menu';
import { SearchSelect, type SelectOption } from '../../components/SearchSelect';
import { Badge, Button, ButtonKey, Field, EmptyState, ErrorBox, Notice, PageHeader, ResultsRegion, Segmented, Select, SkeletonRows, cx, type Tone } from '../../components/ui';
import { useAction } from '../../hooks/useAction';
import { countOf } from '../../lib/format';
import { scrollIntoViewSmart } from '../../lib/scroll';
import { formatInstant } from '../../lib/time';
import { useUnsavedGuard } from '../../hooks/useUnsavedGuard';
import { keyHint } from '../../keyboard/keys';
import { useKeys } from '../../keyboard/useKeys';
import { confirm } from '../../store/confirm';
import { askReason } from '../../store/noteDialog';
import { toast } from '../../store/toast';
import { canGive } from './RolePicker';
import { RoleNameDialog } from './RoleNameDialog';
import { withStaffWords } from './words';

const ACTION_WORD: Record<string, string> = { CREATE: 'Create', READ: 'View', UPDATE: 'Change', EXECUTE: 'Do', OVERRIDE: 'Override' };
const ACTION_TONE: Record<string, Tone> = { CREATE: 'emerald', READ: 'slate', UPDATE: 'amber', EXECUTE: 'indigo', OVERRIDE: 'rose' };
const KIND_ORDER = ['READ', 'CREATE', 'UPDATE', 'EXECUTE', 'OVERRIDE'];
type Show = 'ALL' | 'ON' | 'OFF';
const areaId = (module: string) => `perm-area-${module.replace(/[^A-Za-z0-9]+/g, '-')}`;

export function RoleEditorPage() {
  const { id } = useParams();
  const isNew = !id;
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const role = useQuery({ queryKey: ['roles', 'one', id], queryFn: ({ signal }) => rolesApi.get(id!, signal), enabled: !isNew });
  const catalogue = useQuery({ queryKey: ['permissions', id ?? 'new'], queryFn: ({ signal }) => rolesApi.catalogue(id, signal) });

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [selected, setSelected] = useState<ReadonlySet<string> | null>(null);
  const [filter, setFilter] = useState('');
  const [kind, setKind] = useState('');
  const [show, setShow] = useState<Show>('ALL');
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  const [problem, setProblem] = useState<string | null>(null);
  const [apiError, setApiError] = useState<ApiError | null>(null);

  // The starting selection: what the role holds now (the catalogue's own answer, whatever page it showed). Until the first
  // tick, the screen shows that; `selected` holds the person's edits only.
  const start = useMemo(() => new Set(catalogue.data?.selectedCodes ?? []), [catalogue.data]);
  const current = selected ?? start;
  const changed = useMemo(() => current.size !== start.size || [...current].some((c) => !start.has(c)), [current, start]);
  const dirty = isNew ? !!(name.trim() || description.trim() || current.size) : changed;
  const allowLeave = useUnsavedGuard(dirty, isNew ? 'this new role' : 'the changes to this role');

  const info = catalogue.data?.role;
  // Saving is the backend's PUT /admin/roles/:id (or POST for a new role): its rule, and the API's own "editable" for this role
  const may = useAllows();
  const held = useSession((s) => s.permissions);
  const mayEdit = may(isNew ? ACCESS.roleCreate : ACCESS.roleEdit);
  const editable = mayEdit && (isNew || (info?.editable ?? false));
  const unknown = catalogue.data?.unknownCodes ?? [];

  // The areas and their permissions under the filters: words (name, code, what it allows, area), kind, ticked or not
  const modules = useMemo(() => {
    const words = filter.trim().toLowerCase();
    const groups = new Map<string, CatalogueItem[]>();
    for (const item of catalogue.data?.items ?? []) {
      if (words && !`${item.name} ${item.code} ${item.description} ${item.module}`.toLowerCase().includes(words)) continue;
      if (kind && item.action !== kind) continue;
      if (show !== 'ALL' && current.has(item.code) !== (show === 'ON')) continue;
      const list = groups.get(item.module) ?? [];
      list.push(item);
      groups.set(item.module, list);
    }
    return [...groups.entries()];
  }, [catalogue.data, filter, kind, show, current]);
  const total = catalogue.data?.items.length ?? 0;
  // Each area's whole count (ticked of all), whatever the filters show
  const areaTotals = useMemo(() => {
    const m = new Map<string, { on: number; all: number }>();
    for (const item of catalogue.data?.items ?? []) {
      const t = m.get(item.module) ?? { on: 0, all: 0 };
      t.all += 1;
      if (current.has(item.code)) t.on += 1;
      m.set(item.module, t);
    }
    return m;
  }, [catalogue.data, current]);
  const kinds = useMemo(() => [...new Set((catalogue.data?.items ?? []).map((i) => i.action))].sort((a, b) => KIND_ORDER.indexOf(a) - KIND_ORDER.indexOf(b)), [catalogue.data]);
  const kindId = useId();
  const kindOptions = useMemo(() => [{ value: '', label: 'Every kind' }, ...kinds.map((k) => ({ value: k, label: ACTION_WORD[k] ?? k }))], [kinds]);
  // The phone's area picker: each area shown under the filters, with its whole ticked count under the name
  const areaPickerId = useId();
  const areaOptions = useMemo<SelectOption[]>(
    () =>
      modules.map(([module]) => {
        const { on, all } = areaTotals.get(module) ?? { on: 0, all: 0 };
        return { value: module, label: module, hint: `${on} of ${all} ticked` };
      }),
    [modules, areaTotals],
  );
  const shownCount = modules.reduce((s, [, items]) => s + items.length, 0);
  const filtering = !!filter.trim() || !!kind || show !== 'ALL';
  const clearFilters = () => {
    setFilter('');
    setKind('');
    setShow('ALL');
  };
  const allFolded = modules.length > 0 && modules.every(([m]) => folded.has(m));
  const toggleFold = (module: string, open: boolean) =>
    setFolded((s) => {
      const next = new Set(s);
      if (open) next.add(module);
      else next.delete(module);
      return next;
    });
  // An area chip opens its group and brings it into view
  const jumpTo = (module: string) => {
    setFolded((s) => {
      const next = new Set(s);
      next.delete(module);
      return next;
    });
    requestAnimationFrame(() => scrollIntoViewSmart(document.getElementById(`${areaId(module)}-group`), { block: 'start' }));
  };
  const added = [...current].filter((c) => !start.has(c)).length;
  const removed = [...start].filter((c) => !current.has(c)).length;

  const toggle = (code: string, on: boolean) => {
    setSelected((prev) => {
      const next = new Set(prev ?? start);
      if (on) next.add(code);
      else next.delete(code);
      return next;
    });
  };

  const createRole = useMutation({ mutationFn: () => rolesApi.create({ name: name.trim(), description: description.trim() || undefined, permissionCodes: [...current] }) });
  const saveRole = useMutation({ mutationFn: () => rolesApi.setPermissions(id!, [...current]) });
  const retire = useMutation({ mutationFn: (v: { on: boolean; reason: string }) => (v.on ? rolesApi.reactivate(id!, v.reason) : rolesApi.deactivate(id!, v.reason)) });
  const [renaming, setRenaming] = useState(false);

  const failed = (e: unknown) => {
    if (isApiError(e)) setApiError(withStaffWords(e));
    else toast.error(e);
  };

  const { run: save, busy } = useAction(async () => {
    setProblem(null);
    setApiError(null);
    if (isNew) {
      if (!name.trim()) return setProblem('Give the role a name.');
      if (!current.size) return setProblem('Tick at least one permission.');
      try {
        const created = await createRole.mutateAsync();
        void queryClient.invalidateQueries({ queryKey: ['roles'] });
        toast.success(`Role "${created.name}" made. Give it to people from their page.`);
        allowLeave(); // saved: moving to the new role's page is not "leaving without saving"
        navigate(`/admin/roles/${encodeURIComponent(created.id)}`, { replace: true });
      } catch (e) {
        failed(e);
      }
      return;
    }
    if (!changed) return;
    const people = role.data?.userCount ?? role.data?.assignedUsers?.length ?? 0;
    if (people > 0) {
      const ok = await confirm({
        title: `Change what ${role.data?.name ?? 'this role'} can do?`,
        message: `${people} ${people === 1 ? 'person holds' : 'people hold'} this role. Their access changes at their next renewal, within a few minutes, without signing in again.`,
        confirmLabel: 'Save the role',
      });
      if (!ok) return;
    }
    try {
      await saveRole.mutateAsync();
      await queryClient.invalidateQueries({ queryKey: ['permissions', id] });
      void queryClient.invalidateQueries({ queryKey: ['roles'] });
      setSelected(null);
      toast.success('Role saved.', { key: 'role-saved' });
    } catch (e) {
      failed(e);
    }
  });

  // 0.1.0 (M5): the name, and whether it is in use
  const refreshRole = () => {
    void queryClient.invalidateQueries({ queryKey: ['permissions', id] });
    return queryClient.invalidateQueries({ queryKey: ['roles'] });
  };
  const setInUse = async (on: boolean) => {
    const it = role.data;
    if (!it) return;
    const reason = await askReason({
      title: on ? `Bring ${it.name} back?` : `Deactivate ${it.name}?`,
      message: on ? 'It can be given to people again, with the permissions it has.' : 'It leaves the role lists and cannot be given to anyone. You can bring it back later.',
      label: 'Reason, for the record',
      confirmLabel: on ? 'Bring back' : 'Deactivate role',
      tone: on ? 'primary' : 'danger',
    });
    if (!reason) return;
    setApiError(null);
    try {
      await retire.mutateAsync({ on, reason });
      await refreshRole();
      toast.success(on ? `${it.name} is in use again.` : `${it.name} is deactivated.`, { key: 'role-saved' });
    } catch (e) {
      failed(e);
    }
  };

  useKeys('Role', [{ id: 'save', run: () => void save() }], editable);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void save();
  };

  if ((role.isLoading && !isNew) || catalogue.isLoading)
    return (
      <div className="card">
        <SkeletonRows rows={10} columns={3} />
      </div>
    );
  if (role.error || catalogue.error) return <ErrorBox error={withStaffWords(role.error ?? catalogue.error)} />;

  const title = isNew ? 'New role' : (role.data?.name ?? 'Role');
  const r = role.data;
  const people = r?.userCount ?? 0;
  const copies = r?.cloneCount ?? 0;
  // A role above this person's own access is not theirs to rename or retire; a standard role is never deactivated
  const actions: MenuItem[] =
    !r || !canGive(r, held)
      ? []
      : [
          ...(may(ACCESS.roleRename) ? [{ key: 'rename', label: 'Rename', text: 'Rename', onSelect: () => setRenaming(true) }] : []),
          ...(may(ACCESS.roleRetire) && r.active && !r.isSystemRole
            ? [
                {
                  key: 'deactivate',
                  label: 'Deactivate role',
                  text: 'Deactivate role',
                  tone: 'danger' as const,
                  disabled: people > 0 || copies > 0 || retire.isPending,
                  reason: people > 0 ? 'Give the people who hold it another role first' : copies > 0 ? 'Deactivate the roles copied from it first' : 'Saving',
                  onSelect: () => void setInUse(false),
                },
              ]
            : []),
          ...(may(ACCESS.roleRetire) && !r.active
            ? [{ key: 'reactivate', label: 'Bring back into use', text: 'Bring back into use', disabled: retire.isPending, reason: 'Saving', onSelect: () => void setInUse(true) }]
            : []),
        ];

  return (
    <>
    {/* The app's own checks say what is missing ("Give the role a name."), never the browser's bubble */}
    <form noValidate onSubmit={submit}>
      <Link to="/admin/roles" className="mb-3 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800 [@media(pointer:coarse)]:min-h-[44px]">
        <ArrowLeft className="h-4 w-4" /> Roles
      </Link>
      <PageHeader
        title={title}
        subtitle={
          isNew ? (
            'A custom role: tick what people holding it may do.'
          ) : (
            <span className="inline-flex flex-wrap items-center gap-2">
              <span className="font-mono">{role.data?.code}</span>
              {role.data?.isCustom ? <Badge tone="violet">Custom</Badge> : <Badge>Standard</Badge>}
              {r && !r.active && <Badge tone="slate">Deactivated</Badge>}
              <span>
                {current.size} of {catalogue.data?.items.length ?? 0} permissions · {role.data?.userCount ?? 0} {role.data?.userCount === 1 ? 'person' : 'people'}
                {copies > 0 && ` · copied as ${countOf(copies, 'role', 'roles')}`}
              </span>
            </span>
          )
        }
        actions={
          <>
            {editable && (
              <Button type="submit" busy={busy} busyLabel="Saving…" disabled={!isNew && !changed}>
                {isNew ? 'Make role' : 'Save'} <ButtonKey>{keyHint('save')}</ButtonKey>
              </Button>
            )}
            {actions.length > 0 && (
              <Menu
                label={
                  <span className="inline-flex items-center gap-1.5">
                    <MoreHorizontal className="h-4 w-4" /> Actions
                  </span>
                }
                buttonClassName={MENU_BUTTON}
                items={actions}
              />
            )}
          </>
        }
      />

      {r && !r.active && (
        <div className="mb-4">
          <Notice>
            Deactivated{r.deactivatedAt ? ` ${formatInstant(r.deactivatedAt)}` : ''}
            {r.deactivatedBy?.name ? ` by ${r.deactivatedBy.name}` : ''}
            {r.deactivateReason ? `: ${r.deactivateReason}` : ''}. Nobody can be given this role until it is brought back.
          </Notice>
        </div>
      )}
      {!editable && info && (
        <div className="mb-4">
          <Notice>{info.hasWildcard ? "This is the supervisor's role: it holds every permission and can't be changed." : 'This role holds access you do not have, so you can see it but not change it.'}</Notice>
        </div>
      )}
      {unknown.length > 0 && editable && (
        <div className="mb-4">
          <Notice>This role still lists {unknown.length} permission{unknown.length === 1 ? '' : 's'} that no longer exist ({unknown.join(', ')}). Saving drops them.</Notice>
        </div>
      )}

      {isNew && (
        <div className="card mb-4 grid gap-4 p-5 sm:grid-cols-2">
          <Field label="Name" hint="People see this name. A code is made from it.">
            <input className="input" value={name} maxLength={100} onChange={(e) => setName(e.target.value)} autoFocus />
          </Field>
          <Field label="About (optional)">
            <input className="input" value={description} maxLength={500} onChange={(e) => setDescription(e.target.value)} />
          </Field>
        </div>
      )}

      {(problem || apiError) && (
        <div className="mb-4">
          <ErrorBox error={apiError}>{problem ?? undefined}</ErrorBox>
        </div>
      )}

      {/* Find: words, what is ticked, and the kind of action; the areas below jump to their group */}
      <section className="card mb-4 space-y-3 p-4" aria-label="Find a permission">
        <div className="flex flex-wrap items-end gap-3">
          <label className="min-w-[14rem] flex-1">
            <span className="label">
              Find a permission <kbd className="kbd ml-1">{keyHint('filter')}</kbd>
            </span>
            <input type="search" className="input" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Name, code or what it allows" data-filter />
          </label>
          {/* The label sits beside the field, not around it: a click in the open list must not reach the field again */}
          <div className="w-full sm:w-auto">
            <label htmlFor={kindId} className="label">
              Kind
            </label>
            <Select id={kindId} className="sm:w-44" value={kind} onChange={setKind} options={kindOptions} />
          </div>
          <div>
            <span className="label">Show</span>
            <Segmented<Show>
              value={show}
              onChange={setShow}
              ariaLabel="Show"
              options={[
                { value: 'ALL', label: `All · ${total}` },
                { value: 'ON', label: `Ticked · ${current.size}` },
                { value: 'OFF', label: `Not ticked · ${Math.max(0, total - current.size)}` },
              ]}
            />
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-slate-600">
          <span aria-live="polite">
            Showing <b className="text-slate-900">{shownCount}</b> of {total} permission{total === 1 ? '' : 's'} in {modules.length} area{modules.length === 1 ? '' : 's'}
          </span>
          <span className="flex items-center gap-3">
            {filtering && (
              <button type="button" className="font-semibold text-brand-700 hover:underline" onClick={clearFilters}>
                Clear filters
              </button>
            )}
            {modules.length > 1 && (
              <button type="button" className="inline-flex min-h-[32px] items-center rounded px-1 font-semibold text-brand-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 [@media(pointer:coarse)]:min-h-[44px]" onClick={() => setFolded(allFolded ? new Set() : new Set(modules.map(([m]) => m)))}>
                {allFolded ? 'Open every area' : 'Fold every area'}
              </button>
            )}
          </span>
        </div>
        {modules.length > 1 && (
          // Phones: one searchable picker (it never holds a value: choosing jumps); from 640 px every area as a chip
          <div className="sm:hidden">
            <label htmlFor={areaPickerId} className="label">
              Jump to an area
            </label>
            <SearchSelect id={areaPickerId} value="" placeholder="Choose an area…" options={areaOptions} onChange={(v) => v && jumpTo(v)} className="[@media(pointer:coarse)]:min-h-[48px]" />
          </div>
        )}
        {modules.length > 1 && (
          <nav aria-label="Areas" className="hidden flex-wrap gap-1.5 sm:flex">
            {modules.map(([module]) => {
              const { on, all } = areaTotals.get(module) ?? { on: 0, all: 0 };
              return (
                <button
                  key={module}
                  type="button"
                  onClick={() => jumpTo(module)}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-white px-3 text-xs font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 [@media(pointer:coarse)]:min-h-[44px]"
                >
                  {module}
                  <span className={cx('rounded-full px-1.5 tabular-nums', on ? 'bg-brand-100 text-brand-800' : 'bg-slate-100 text-slate-500')}>
                    {on}/{all}
                  </span>
                </button>
              );
            })}
          </nav>
        )}
      </section>
      <FilterKey />

      {/* The areas the filters leave keep their place: fewer of them never pull the filters up while someone types */}
      <ResultsRegion className="space-y-4">
        {modules.map(([module, items]) => {
          const grantable = items.filter((i) => i.canGrant && editable);
          const allOn = grantable.length > 0 && grantable.every((i) => current.has(i.code));
          const { on, all } = areaTotals.get(module) ?? { on: 0, all: items.length };
          const open = !folded.has(module);
          const panel = areaId(module);
          return (
            <fieldset key={module} id={`${panel}-group`} className="card scroll-mt-24 overflow-hidden">
              <legend className="sr-only">{module}</legend>
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-slate-100 bg-slate-50/70 px-4 py-2.5">
                <button
                  type="button"
                  aria-expanded={open}
                  aria-controls={panel}
                  onClick={() => toggleFold(module, open)}
                  className="flex min-h-[40px] min-w-0 flex-1 items-center gap-2 rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 [@media(pointer:coarse)]:min-h-[48px]"
                >
                  <ChevronDown className={cx('h-4 w-4 shrink-0 text-slate-400 transition-transform', !open && '-rotate-90')} aria-hidden />
                  <h2 className="text-title-sm font-semibold text-slate-900">{module}</h2>
                  <span className="text-xs tabular-nums text-slate-600">
                    {on} of {all} ticked
                  </span>
                  <span className="ml-1 hidden h-1.5 w-20 overflow-hidden rounded-full bg-slate-200 sm:block" aria-hidden>
                    <span className="block h-full rounded-full bg-brand-500" style={{ width: `${all ? (on / all) * 100 : 0}%` }} />
                  </span>
                </button>
                {grantable.length > 0 && (
                  <button
                    type="button"
                    className="min-h-[36px] rounded-lg px-2 text-xs font-semibold text-brand-700 hover:bg-brand-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 [@media(pointer:coarse)]:min-h-[44px]"
                    onClick={() => grantable.forEach((i) => toggle(i.code, !allOn))}
                  >
                    {allOn ? 'Untick all here' : 'Tick all here'}
                  </button>
                )}
              </div>
              {open && (
                <div id={panel} className="divide-y divide-slate-100">
                  {items.map((item) => {
                    const can = editable && item.canGrant;
                    const ticked = current.has(item.code);
                    const was = start.has(item.code);
                    return (
                      <label key={item.code} className={cx('flex items-start gap-3 px-4 py-3', can ? 'cursor-pointer hover:bg-slate-50' : 'cursor-default', ticked !== was && 'bg-amber-50/60')}>
                        <input
                          type="checkbox"
                          className="mt-0.5 h-5 w-5 shrink-0 rounded border-slate-300 text-brand-600"
                          checked={ticked}
                          disabled={!can}
                          onChange={(e) => toggle(item.code, e.target.checked)}
                        />
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <span className={cx('text-sm font-medium', can ? 'text-slate-900' : 'text-slate-500')}>{item.name}</span>
                            <Badge tone={ACTION_TONE[item.action] ?? 'slate'}>{ACTION_WORD[item.action] ?? item.action}</Badge>
                            {ticked !== was && <Badge tone={ticked ? 'emerald' : 'rose'}>{ticked ? 'Added' : 'Removed'}</Badge>}
                          </span>
                          <span className="mt-0.5 block break-words text-sm text-slate-600">{item.description}</span>
                          <span className="mt-0.5 block font-mono text-[11px] text-slate-500 [overflow-wrap:anywhere]">{item.code}</span>
                          {!item.canGrant && editable && <span className="mt-0.5 block text-xs text-slate-500">You cannot grant this: you do not hold it, or no role may hold it.</span>}
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}
            </fieldset>
          );
        })}
        {modules.length === 0 && (
          <EmptyState
            compact
            className="card"
            icon={SearchX}
            title="No permission matches"
            description={filter.trim() ? `Nothing is named or described like "${filter.trim()}" with these filters.` : 'No permission fits these filters.'}
            actionLabel="Clear filters"
            onAction={clearFilters}
          />
        )}
      </ResultsRegion>

      {/* What this save changes, pinned to the bottom while there is something to save */}
      {editable && !isNew && changed && (
        <div className="sticky bottom-0 z-20 mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50/95 px-4 py-3 shadow-lift backdrop-blur no-print">
          <span className="text-sm text-amber-900">
            <b>{added}</b> added · <b>{removed}</b> removed. Not saved yet.
          </span>
          <span className="flex gap-2">
            <Button variant="secondary" onClick={() => setSelected(null)} disabled={busy}>
              Undo the changes
            </Button>
            <Button type="submit" busy={busy} busyLabel="Saving…">
              Save the role
            </Button>
          </span>
        </div>
      )}
    </form>
    {renaming && r && <RoleNameDialog role={r} onClose={() => setRenaming(false)} onSaved={() => void refreshRole()} />}
    </>
  );
}

/** Ctrl+F jumps to "Find a permission". */
function FilterKey() {
  useKeys('Role permissions', [{ id: 'filter', run: () => document.querySelector<HTMLInputElement>('input[data-filter]')?.focus() }]);
  return null;
}
