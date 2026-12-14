// Make a custom role, or change which permissions a role holds (POST /admin/roles, PUT /admin/roles/:id); its name and
// whether it is in use change here too, each with a reason (0.1.0 M5). The list comes from GET /admin/permissions, the live
// catalogue, with what the supervisor may grant; a permission they may not grant shows, ticked or not, but cannot change.
// Saving replaces the role's whole list.
//
// 13 Dec 2026, redesigned at the owner's request (the old screen put every filter, a chip per area and 129 rows with badges
// and codes in one column): the role's details apart from its permissions; the permissions in RolePermissionPicker (areas
// in a rail with tri-state ticks, each area's permissions under their kind, one find row); a bar pinned to the bottom with
// the count and what is not saved yet; and every save read first in RoleReviewDialog (what is added and removed, area by
// area, the sensitive ones called out, the people affected). A new role may start from an existing one's permissions.
// Ctrl+A opens the review (and saves from it); leaving with changes asks.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, MoreHorizontal, Undo2 } from 'lucide-react';
import { useId, useMemo, useRef, useState, type FormEvent, type RefObject } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { isApiError, type ApiError } from '../../api/errors';
import { rolesApi } from '../../api/staff';
import { ACCESS } from '../../auth/access';
import { useSession } from '../../auth/session';
import { useAllows } from '../../auth/useAccess';
import { Menu, MENU_BUTTON, type MenuItem } from '../../components/Menu';
import { SearchSelect, type SelectOption } from '../../components/SearchSelect';
import { TextArea } from '../../components/TextArea';
import { Badge, Button, ButtonKey, Field, ErrorBox, Notice, PageHeader, SkeletonRows } from '../../components/ui';
import { useUnsavedGuard } from '../../hooks/useUnsavedGuard';
import { keyHint } from '../../keyboard/keys';
import { useKeys } from '../../keyboard/useKeys';
import { countOf } from '../../lib/format';
import { formatInstant } from '../../lib/time';
import { confirm } from '../../store/confirm';
import { askReason } from '../../store/noteDialog';
import { toast } from '../../store/toast';
import { RoleNameDialog } from './RoleNameDialog';
import { RolePermissionPicker } from './RolePermissionPicker';
import { canGive } from './RolePicker';
import { RoleReviewDialog } from './RoleReviewDialog';
import { copyFrom } from './rolePermissions';
import { withStaffWords } from './words';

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
  const [nameProblem, setNameProblem] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [apiError, setApiError] = useState<ApiError | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);

  // The starting selection: what the role holds now (the catalogue's own answer). Until the first tick, the screen shows
  // that; `selected` holds the person's edits only.
  const start = useMemo(() => new Set(catalogue.data?.selectedCodes ?? []), [catalogue.data]);
  const current = selected ?? start;
  const items = useMemo(() => catalogue.data?.items ?? [], [catalogue.data]);
  const added = useMemo(() => [...current].filter((c) => !start.has(c)).length, [current, start]);
  const removed = useMemo(() => [...start].filter((c) => !current.has(c)).length, [current, start]);
  const changed = added + removed > 0;
  const dirty = isNew ? !!(name.trim() || description.trim() || current.size) : changed;
  const allowLeave = useUnsavedGuard(dirty, isNew ? 'this new role' : 'the changes to this role');

  const info = catalogue.data?.role;
  // Saving is the backend's PUT /admin/roles/:id (or POST for a new role): its rule, and the API's own "editable" for this role
  const may = useAllows();
  const held = useSession((s) => s.permissions);
  const mayEdit = may(isNew ? ACCESS.roleCreate : ACCESS.roleEdit);
  const editable = mayEdit && (isNew || (info?.editable ?? false));
  const unknown = catalogue.data?.unknownCodes ?? [];

  const createRole = useMutation({ mutationFn: () => rolesApi.create({ name: name.trim().replace(/\s+/g, ' '), description: description.trim() || undefined, permissionCodes: [...current] }) });
  const saveRole = useMutation({ mutationFn: () => rolesApi.setPermissions(id!, [...current]) });
  const retire = useMutation({ mutationFn: (v: { on: boolean; reason: string }) => (v.on ? rolesApi.reactivate(id!, v.reason) : rolesApi.deactivate(id!, v.reason)) });

  const failed = (e: unknown) => {
    if (isApiError(e)) setApiError(withStaffWords(e));
    else toast.error(e);
  };

  /** The form's own checks, then the review. */
  const review = () => {
    setProblem(null);
    setApiError(null);
    if (isNew) {
      const missingName = !name.trim();
      setNameProblem(missingName ? 'Give the role a name.' : null);
      if (missingName) {
        nameRef.current?.focus();
        return;
      }
      if (!current.size) return setProblem('Grant at least one permission: tick it in the list below.');
    } else if (!changed) return;
    setReviewing(true);
  };

  const commit = async () => {
    setApiError(null);
    try {
      if (isNew) {
        const created = await createRole.mutateAsync();
        void queryClient.invalidateQueries({ queryKey: ['roles'] });
        setReviewing(false);
        toast.success(`Role "${created.name}" made. Give it to people from their page.`);
        allowLeave(); // saved: moving to the new role's page is not "leaving without saving"
        navigate(`/admin/roles/${encodeURIComponent(created.id)}`, { replace: true });
        return;
      }
      await saveRole.mutateAsync();
      await queryClient.invalidateQueries({ queryKey: ['permissions', id] });
      void queryClient.invalidateQueries({ queryKey: ['roles'] });
      setSelected(null);
      setReviewing(false);
      toast.success('Role saved.', { key: 'role-saved' });
    } catch (e) {
      failed(e);
    }
  };
  const saving = createRole.isPending || saveRole.isPending;
  // A change to the ticks answers "Grant at least one permission": the message goes as soon as there is one
  const pick = (next: Set<string>) => {
    setSelected(next);
    if (next.size > 0) setProblem(null);
  };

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

  useKeys('Role', [{ id: 'save', run: () => review() }], editable && !reviewing);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    review();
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
      <form noValidate onSubmit={submit} className="pb-2">
        <Link to="/admin/roles" className="mb-3 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800 [@media(pointer:coarse)]:min-h-[44px]">
          <ArrowLeft className="h-4 w-4" /> Roles
        </Link>
        <PageHeader
          eyebrow={isNew ? 'Roles' : r?.isCustom ? 'Custom role' : 'Standard role'}
          title={title}
          subtitle={
            isNew ? (
              'Name the role, then choose what people holding it may do.'
            ) : (
              <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
                {r && !r.active && <Badge tone="slate">Deactivated</Badge>}
                <span>
                  {people === 0 ? 'Nobody holds it' : `${countOf(people, 'person holds', 'people hold')} it`}
                  {copies > 0 && ` · copied as ${countOf(copies, 'role', 'roles')}`}
                </span>
                <span className="font-mono text-xs text-slate-400">{r?.code}</span>
              </span>
            )
          }
          actions={
            actions.length > 0 ? (
              <Menu
                label={
                  <span className="inline-flex items-center gap-1.5">
                    <MoreHorizontal className="h-4 w-4" /> Actions
                  </span>
                }
                buttonClassName={MENU_BUTTON}
                items={actions}
              />
            ) : undefined
          }
        />

        <div className="space-y-6">
          {(r && !r.active) || (!editable && info) || (unknown.length > 0 && editable) ? (
            <div className="space-y-3">
              {r && !r.active && (
                <Notice>
                  Deactivated{r.deactivatedAt ? ` ${formatInstant(r.deactivatedAt)}` : ''}
                  {r.deactivatedBy?.name ? ` by ${r.deactivatedBy.name}` : ''}
                  {r.deactivateReason ? `: ${r.deactivateReason}` : ''}. Nobody can be given this role until it is brought back.
                </Notice>
              )}
              {!editable && info && <Notice>{info.hasWildcard ? "This is the supervisor's role: it holds every permission and can't be changed." : 'This role holds access you do not have, so you can see it but not change it.'}</Notice>}
              {unknown.length > 0 && editable && (
                <Notice>
                  This role still lists {countOf(unknown.length, 'permission', 'permissions')} that no longer exist ({unknown.join(', ')}). Saving drops them.
                </Notice>
              )}
            </div>
          ) : null}

          {isNew ? (
            <RoleDetails
              name={name}
              description={description}
              nameProblem={nameProblem}
              nameRef={nameRef}
              onName={(v) => {
                setName(v);
                if (nameProblem && v.trim()) setNameProblem(null);
              }}
              onDescription={setDescription}
              items={items}
              current={current}
              held={held}
              onStartFrom={pick}
            />
          ) : (
            r?.description && <p className="max-w-3xl text-sm text-slate-600">{r.description}</p>
          )}

          {problem && <ErrorBox>{problem}</ErrorBox>}
          {apiError && !reviewing && <ErrorBox error={apiError} />}

          <RolePermissionPicker items={items} start={start} current={current} onChange={pick} editable={editable} isNew={isNew} />
        </div>

        {/* The count and what is not saved yet, pinned to the bottom of the window */}
        {editable && (
          <div className="sticky bottom-0 z-20 -mx-1 mt-6 no-print sm:mx-0">
            {/* One row on every width: the count on the left, the buttons on the right. An edit with nothing changed shows
                only the count (no grey "save" to read past); on a phone "Undo" is an icon and the key hint goes. */}
            <div className={`flex items-center justify-between gap-3 rounded-2xl px-4 py-2.5 shadow-lift ring-1 backdrop-blur sm:py-3 ${changed && !isNew ? 'bg-amber-50/95 ring-amber-200' : 'bg-white/95 ring-slate-200'}`}>
              <p className="min-w-0 text-sm text-slate-700" aria-live="polite">
                <b className="tabular-nums text-slate-900">{current.size}</b> of {items.length}
                <span className="hidden sm:inline"> permissions</span> granted
                {!isNew && changed && (
                  <span className="block text-amber-900 sm:inline">
                    <span className="hidden sm:inline"> · </span>
                    <b className="text-emerald-700">+{added}</b> <b className="text-rose-700">−{removed}</b> not saved yet
                  </span>
                )}
              </p>
              {(isNew || changed) && (
                <span className="flex shrink-0 gap-2">
                  {!isNew && (
                    <Button variant="secondary" onClick={() => setSelected(null)} disabled={saving} aria-label="Undo changes">
                      <Undo2 className="h-4 w-4" /> <span className="hidden sm:inline">Undo changes</span>
                    </Button>
                  )}
                  <Button type="submit">
                    {isNew ? (
                      <>
                        <span>
                          Review<span className="hidden sm:inline"> and make role</span>
                        </span>
                      </>
                    ) : (
                      <>
                        <span>
                          Review<span className="hidden sm:inline"> and save</span>
                        </span>
                      </>
                    )}
                    <span className="hidden sm:inline">
                      <ButtonKey>{keyHint('save')}</ButtonKey>
                    </span>
                  </Button>
                </span>
              )}
            </div>
          </div>
        )}
      </form>
      {reviewing && (
        <RoleReviewDialog
          isNew={isNew}
          roleName={isNew ? name.trim() : (r?.name ?? '')}
          items={items}
          start={start}
          current={current}
          people={people}
          busy={saving}
          error={apiError}
          onClose={() => setReviewing(false)}
          onConfirm={() => void commit()}
        />
      )}
      {renaming && r && <RoleNameDialog role={r} onClose={() => setRenaming(false)} onSaved={() => void refreshRole()} />}
    </>
  );
}

/**
 * A new role's name and what it is for, and the role it may start from: that role's permissions are copied (only those
 * this person may grant), to be changed below.
 */
function RoleDetails({
  name,
  description,
  nameProblem,
  nameRef,
  onName,
  onDescription,
  items,
  current,
  held,
  onStartFrom,
}: {
  name: string;
  description: string;
  nameProblem: string | null;
  nameRef: RefObject<HTMLInputElement>;
  onName: (v: string) => void;
  onDescription: (v: string) => void;
  items: Parameters<typeof copyFrom>[1];
  current: ReadonlySet<string>;
  held: ReadonlySet<string>;
  onStartFrom: (codes: Set<string>) => void;
}) {
  const fromId = useId();
  const [from, setFrom] = useState('');
  const roles = useQuery({ queryKey: ['roles', 'start-from'], queryFn: ({ signal }) => rolesApi.list({ page: 1, limit: 100 }, signal) });
  const options = useMemo<SelectOption[]>(
    () =>
      (roles.data?.items ?? [])
        .filter((r) => r.active && r.permissions.length > 0 && !r.permissions.includes('*'))
        .map((r) => ({ value: r.id, label: r.name, hint: `${countOf(r.permissions.length, 'permission', 'permissions')}${canGive(r, held) ? '' : ' · some you cannot grant'}` })),
    [roles.data, held],
  );
  const choose = async (roleId: string) => {
    const it = roles.data?.items.find((r) => r.id === roleId);
    if (!it) return;
    if (current.size > 0) {
      const ok = await confirm({ title: `Start from ${it.name}?`, message: `The ${countOf(current.size, 'permission', 'permissions')} ticked now are replaced by ${it.name}'s.`, confirmLabel: 'Replace them' });
      if (!ok) return;
    }
    const { codes, skipped } = copyFrom(it.permissions, items);
    setFrom(roleId);
    onStartFrom(codes);
    toast.success(`${countOf(codes.size, 'permission', 'permissions')} copied from ${it.name}.${skipped ? ` ${skipped} left out: you cannot grant them.` : ''}`, { key: 'role-start-from' });
  };
  return (
    <section aria-labelledby={`${fromId}-title`} className="card p-5 sm:p-6">
      <h2 id={`${fromId}-title`} className="text-title-md font-semibold text-slate-900">
        Details
      </h2>
      <p className="mb-4 text-sm text-slate-600">People see the name wherever roles are chosen.</p>
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="space-y-4">
          <Field label="Name" hint="A code is made from it." problem={nameProblem ?? undefined}>
            <input ref={nameRef} className="input" value={name} maxLength={100} onChange={(e) => onName(e.target.value)} placeholder="e.g. Night counter cashier" autoComplete="off" data-autofocus />
          </Field>
          <Field label="What it is for (optional)">
            <TextArea value={description} maxLength={500} minRows={2} maxRows={6} onChange={(e) => onDescription(e.target.value)} placeholder="Who should hold it and why" />
          </Field>
        </div>
        <div className="rounded-xl bg-slate-50 p-4 ring-1 ring-inset ring-slate-100">
          <label htmlFor={fromId} className="label">
            Start from a role (optional)
          </label>
          <SearchSelect id={fromId} value={from} placeholder={roles.isLoading ? 'Loading the roles…' : 'Choose a role to copy…'} options={options} onChange={(v) => v && void choose(v)} />
          <p className="mt-2 text-xs text-slate-500">Copies that role's permissions as a starting point; change them below. The role you copy from does not change.</p>
        </div>
      </div>
    </section>
  );
}
