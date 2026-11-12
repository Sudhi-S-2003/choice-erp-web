// Make a custom role, or change which permissions a role holds (POST /admin/roles, PUT /admin/roles/:id). The list comes
// from GET /admin/permissions, the live catalogue, with what the supervisor may grant; a permission they may not grant
// shows, ticked or not, but cannot change. Saving replaces the role's whole list. Ctrl+A saves; leaving with changes asks.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { isApiError, type ApiError } from '../../api/errors';
import { rolesApi, type CatalogueItem } from '../../api/staff';
import { ACCESS } from '../../auth/access';
import { useAllows } from '../../auth/useAccess';
import { Badge, Button, ErrorBox, Notice, PageHeader, SkeletonRows } from '../../components/ui';
import { useAction } from '../../hooks/useAction';
import { useUnsavedGuard } from '../../hooks/useUnsavedGuard';
import { keyHint } from '../../keyboard/keys';
import { useKeys } from '../../keyboard/useKeys';
import { confirm } from '../../store/confirm';
import { toast } from '../../store/toast';
import { Field } from './CreateStaffDialog';
import { withStaffWords } from './words';

const ACTION_WORD: Record<string, string> = { CREATE: 'Create', READ: 'View', UPDATE: 'Change', EXECUTE: 'Do', OVERRIDE: 'Override' };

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
  const mayEdit = useAllows()(isNew ? ACCESS.roleCreate : ACCESS.roleEdit);
  const editable = mayEdit && (isNew || (info?.editable ?? false));
  const unknown = catalogue.data?.unknownCodes ?? [];

  const modules = useMemo(() => {
    const words = filter.trim().toLowerCase();
    const groups = new Map<string, CatalogueItem[]>();
    for (const item of catalogue.data?.items ?? []) {
      if (words && !`${item.name} ${item.code} ${item.description} ${item.module}`.toLowerCase().includes(words)) continue;
      const list = groups.get(item.module) ?? [];
      list.push(item);
      groups.set(item.module, list);
    }
    return [...groups.entries()];
  }, [catalogue.data, filter]);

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

  return (
    <form onSubmit={submit}>
      <Link to="/admin/roles" className="mb-3 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800">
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
              <span>
                {current.size} of {catalogue.data?.items.length ?? 0} permissions · {role.data?.userCount ?? 0} {role.data?.userCount === 1 ? 'person' : 'people'}
              </span>
            </span>
          )
        }
        actions={
          editable && (
            <Button type="submit" busy={busy} busyLabel="Saving…" disabled={!isNew && !changed}>
              {isNew ? 'Make role' : 'Save'} <kbd className="kbd ml-1 bg-white/15 text-white ring-white/30">{keyHint('save')}</kbd>
            </Button>
          )
        }
      />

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

      <div className="mb-3 flex flex-wrap items-end gap-3">
        <label className="min-w-[14rem] flex-1">
          <span className="label">
            Find a permission <kbd className="kbd ml-1">{keyHint('filter')}</kbd>
          </span>
          <input type="search" className="input" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Stock, invoice, approve…" data-filter />
        </label>
      </div>
      <FilterKey />

      <div className="space-y-4">
        {modules.map(([module, items]) => {
          const grantable = items.filter((i) => i.canGrant && editable);
          const allOn = grantable.length > 0 && grantable.every((i) => current.has(i.code));
          return (
            <fieldset key={module} className="card overflow-hidden">
              <legend className="sr-only">{module}</legend>
              <div className="flex items-center justify-between gap-3 border-b border-slate-100 bg-slate-50/70 px-4 py-2.5">
                <h2 className="text-title-sm font-semibold text-slate-900">{module}</h2>
                {grantable.length > 0 && (
                  <button
                    type="button"
                    className="rounded text-xs font-semibold text-brand-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                    onClick={() => grantable.forEach((i) => toggle(i.code, !allOn))}
                  >
                    {allOn ? 'Untick all here' : 'Tick all here'}
                  </button>
                )}
              </div>
              <div className="divide-y divide-slate-100">
                {items.map((item) => {
                  const can = editable && item.canGrant;
                  return (
                    <label key={item.code} className={`flex items-start gap-3 px-4 py-2.5 ${can ? 'hover:bg-slate-50' : ''}`}>
                      <input type="checkbox" className="mt-0.5 h-4 w-4 rounded border-slate-300 text-brand-600" checked={current.has(item.code)} disabled={!can} onChange={(e) => toggle(item.code, e.target.checked)} />
                      <span className="min-w-0 flex-1">
                        <span className={`block text-sm ${can ? 'text-slate-900' : 'text-slate-500'}`}>
                          {item.name} <span className="text-xs text-slate-400">· {ACTION_WORD[item.action] ?? item.action}</span>
                        </span>
                        <span className="block text-xs text-slate-500">{item.description}</span>
                        {!item.canGrant && editable && <span className="block text-xs text-slate-400">You can't grant this: you don't hold it, or no role may hold it.</span>}
                      </span>
                      <span className="hidden shrink-0 font-mono text-[11px] text-slate-400 md:block">{item.code}</span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
          );
        })}
        {modules.length === 0 && <p className="text-sm text-slate-500">No permission matches "{filter}".</p>}
      </div>
    </form>
  );
}

/** Ctrl+F jumps to "Find a permission". */
function FilterKey() {
  useKeys('Role permissions', [{ id: 'filter', run: () => document.querySelector<HTMLInputElement>('input[data-filter]')?.focus() }]);
  return null;
}
