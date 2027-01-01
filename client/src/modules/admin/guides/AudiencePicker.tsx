// "Chosen readers" (contract section 9): who reads a guide made for some people only, as chips. Staff groups (auth-staff-service,
// 0.2.0: managed in Staff groups) are searched on auth (GET /staff/groups?status=ACTIVE&search=), people on auth's staff list
// (GET /staff/users?search=, active people), each one page of matches per term typed (SearchSelect waits for typing to pause). "Reaches about N people" adds the groups'
// member counts and the people named (someone in two groups counts twice, hence "about"). At most 50 groups and 500 people.
// Also the people picker the Staff groups page uses to add many members at once.
// Renders: typing in a picker's search re-renders that picker only (its text is its own state); a chip is memoized on its
// id and name, so adding one redraws the new chip, not the others.
import { UsersRound, X } from 'lucide-react';
import { memo, useCallback, useId, useMemo, useState, type Dispatch, type ReactNode } from 'react';
import { AUDIENCE_MAX } from '../../../api/blogs';
import { moreMatches, SearchSelect, type SelectOption } from '../../../components/SearchSelect';
import { ACCESS } from '../../../auth/access';
import { useAllows } from '../../../auth/useAccess';
import { useStaffSearch } from '../../../hooks/useGuides';
import { useStaffGroupList } from '../../../hooks/useStaffGroups';
import { countOf, countText } from '../../../lib/format';
import { reachOf, type AudienceGroup, type AudiencePerson, type AudienceState, type EditorAction } from './editorModel';

/** What keeps a "Chosen readers" guide from saving, in words; null when its audience is fine. */
export function audienceProblem(a: AudienceState): string | null {
  if (a.groups.length === 0 && a.people.length === 0) return 'Choose at least one staff group or person, or pick another visibility.';
  if (a.groups.length > AUDIENCE_MAX.groups) return `A post names at most ${AUDIENCE_MAX.groups} staff groups; this one names ${a.groups.length}.`;
  if (a.people.length > AUDIENCE_MAX.people) return `A post names at most ${AUDIENCE_MAX.people} people; make a staff group for more.`;
  return null;
}

/** "Reaches about 42 people" (or "about 1,000+ people" when a group's count is capped). */
export function reachWords(a: AudienceState): string {
  const { count, capped } = reachOf(a);
  return `Reaches about ${countText(count, capped)} ${count === 1 && !capped ? 'person' : 'people'}`;
}

export const Chip = memo(function Chip({ id, label, hint, onRemove, disabled }: { id: string; label: string; hint?: string; onRemove: (id: string) => void; disabled?: boolean }) {
  return (
    <li className="inline-flex max-w-full items-center gap-1 rounded-full bg-slate-100 py-1 pl-3 pr-1 text-sm text-slate-800 ring-1 ring-inset ring-slate-200">
      <span className="min-w-0 break-words">
        {label}
        {hint && <span className="ml-1 text-xs text-slate-500">{hint}</span>}
      </span>
      {!disabled && (
        <button
          type="button"
          onClick={() => onRemove(id)}
          aria-label={`Remove ${label}`}
          className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-slate-500 hover:bg-slate-200 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 [@media(pointer:coarse)]:h-9 [@media(pointer:coarse)]:w-9"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      )}
    </li>
  );
});

/** Chips shown at most 8 at first (section 13), then "n more" opens the rest in place (a capped list: at most 500). */
export const CHIPS_SHOWN = 8;
export const chipsShown = <T,>(items: readonly T[], open: boolean, first = CHIPS_SHOWN): { shown: readonly T[]; hidden: number } =>
  open || items.length <= first ? { shown: items, hidden: 0 } : { shown: items.slice(0, first), hidden: items.length - first };

export function ChipList<T>({ label, items, render }: { label: string; items: readonly T[]; render: (item: T) => ReactNode }) {
  const [open, setOpen] = useState(false);
  const { shown, hidden } = chipsShown(items, open);
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <ul className="flex flex-wrap gap-1.5" aria-label={label}>
        {shown.map(render)}
      </ul>
      {(hidden > 0 || (open && items.length > CHIPS_SHOWN)) && (
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="inline-flex min-h-[28px] items-center rounded-full px-2 text-xs font-semibold text-brand-700 hover:bg-brand-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 [@media(pointer:coarse)]:min-h-[40px]">
          {open ? 'Show fewer' : `${hidden.toLocaleString('en-IN')} more`}
        </button>
      )}
    </div>
  );
}

/** Staff searched on the server; choosing one adds a chip (the picker clears for the next). People already chosen are left out. */
export function PeoplePicker({ id, chosen, onAdd, disabled, label = 'Add a person' }: { id: string; chosen: ReadonlySet<string>; onAdd: (p: AudiencePerson) => void; disabled?: boolean; label?: string }) {
  const [text, setText] = useState('');
  const search = useStaffSearch(text, !disabled);
  const rows = search.data?.items;
  const options = useMemo<SelectOption[]>(() => (rows ?? []).filter((r) => !chosen.has(r.id)).map((r) => ({ value: r.id, label: r.fullName, hint: r.username })), [rows, chosen]);
  const byId = useMemo(() => new Map((rows ?? []).map((r) => [r.id, r.fullName])), [rows]);
  const pick = (v: string) => {
    if (v) onAdd({ id: v, name: byId.get(v) ?? v });
  };
  return (
    <SearchSelect
      id={id}
      value=""
      onChange={pick}
      options={options}
      onSearch={setText}
      loading={search.isFetching}
      search
      placeholder={label}
      searchPlaceholder="Name or user name"
      more={moreMatches(rows?.length ?? 0, search.data?.pagination.totalItems)}
      disabled={disabled}
    />
  );
}

/** Active staff groups searched on auth (one page of 50 matches); choosing one adds a chip. */
function GroupPicker({ id, chosen, onAdd, disabled }: { id: string; chosen: ReadonlySet<string>; onAdd: (g: AudienceGroup) => void; disabled?: boolean }) {
  const [text, setText] = useState('');
  const page = useStaffGroupList({ q: text, status: 'ACTIVE' }, { limit: 50 }, !disabled);
  const items = page.data?.rows;
  const options = useMemo<SelectOption[]>(() => (items ?? []).filter((g) => !chosen.has(g.id)).map((g) => ({ value: g.id, label: g.name, hint: countOf(g.memberCount, 'member', 'members') })), [items, chosen]);
  const pick = (v: string) => {
    const g = items?.find((x) => x.id === v);
    if (g) onAdd({ id: g.id, name: g.name, memberCount: g.memberCount, capped: false, active: g.active });
  };
  return (
    <SearchSelect
      id={id}
      value=""
      onChange={pick}
      options={options}
      onSearch={setText}
      loading={page.isFetching}
      search
      placeholder="Add a staff group"
      searchPlaceholder="Group name"
      more={page.data?.nextCursor ? 'More groups match: type to narrow' : undefined}
      disabled={disabled}
    />
  );
}

/** The audience of a guide for chosen readers, in the editor. */
/** `morePeople`: a saved guide's chosen people beyond the first 100, read a part at a time (section 13). */
export function AudiencePicker({ audience, dispatch, readOnly, morePeople, stacked }: { audience: AudienceState; dispatch: Dispatch<EditorAction>; readOnly?: boolean; morePeople?: { has: boolean; loading: boolean; load: () => void }; /** One column (the editor's side panel, 20rem wide). */ stacked?: boolean }) {
  const ids = useId();
  const groupIds = useMemo(() => new Set(audience.groups.map((g) => g.id)), [audience.groups]);
  const personIds = useMemo(() => new Set(audience.people.map((p) => p.id)), [audience.people]);
  const addGroup = useCallback((g: AudienceGroup) => dispatch({ type: 'addGroups', groups: [g] }), [dispatch]);
  const addPerson = useCallback((p: AudiencePerson) => dispatch({ type: 'addPeople', people: [p] }), [dispatch]);
  const removeGroup = useCallback((id: string) => dispatch({ type: 'removeGroup', id }), [dispatch]);
  const removePerson = useCallback((id: string) => dispatch({ type: 'removePerson', id }), [dispatch]);
  const canPickGroups = useAllows()(ACCESS.staffGroupPicker);
  const problem = audienceProblem(audience);
  return (
    <div className="space-y-4 rounded-2xl bg-amber-50/60 p-4 ring-1 ring-inset ring-amber-200" role="group" aria-labelledby={`${ids}-title`}>
      <div className="flex flex-wrap items-center gap-2">
        <UsersRound className="h-4 w-4 text-amber-700" aria-hidden="true" />
        <h3 id={`${ids}-title`} className="text-title-sm font-semibold text-slate-900">
          Chosen readers
        </h3>
        <span className="text-sm text-slate-700" aria-live="polite">
          {reachWords(audience)}
        </span>
      </div>
      <p className="text-xs text-slate-600">Only these people, the members of these staff groups (active groups only) and whoever manages posts can read it. Everyone else is told there is no such post.</p>
      <div className={stacked ? 'grid gap-4' : 'grid gap-4 lg:grid-cols-2'}>
        <div className="min-w-0 space-y-2">
          <label htmlFor={`${ids}-groups`} className="label">
            Staff groups ({audience.groups.length} of {AUDIENCE_MAX.groups})
          </label>
          {!readOnly && !canPickGroups && <p className="text-xs text-slate-600">Picking a staff group needs the right to see staff groups (crew view or group management). People can still be named.</p>}
          {!readOnly && canPickGroups && <GroupPicker id={`${ids}-groups`} chosen={groupIds} onAdd={addGroup} disabled={audience.groups.length >= AUDIENCE_MAX.groups} />}
          {audience.groups.length > 0 ? (
            <ChipList label="Staff groups chosen" items={audience.groups} render={(g) => <Chip key={g.id} id={g.id} label={g.name} hint={g.active ? (g.memberCount != null ? countOf(g.memberCount, 'member', 'members', g.capped) : undefined) : 'inactive: reaches no one'} onRemove={removeGroup} disabled={readOnly} />} />
          ) : (
            <p className="text-xs text-slate-500">No group chosen.</p>
          )}
        </div>
        <div className="min-w-0 space-y-2">
          <label htmlFor={`${ids}-people`} className="label">
            People ({audience.people.length} of {AUDIENCE_MAX.people})
          </label>
          {!readOnly && <PeoplePicker id={`${ids}-people`} chosen={personIds} onAdd={addPerson} disabled={audience.people.length >= AUDIENCE_MAX.people} />}
          {audience.people.length > 0 ? (
            <ChipList label="People chosen" items={audience.people} render={(p) => <Chip key={p.id} id={p.id} label={p.name} onRemove={removePerson} disabled={readOnly} />} />
          ) : null}
          {morePeople?.has && (
            <button type="button" onClick={morePeople.load} disabled={morePeople.loading} className="text-xs font-semibold text-brand-700 hover:underline disabled:opacity-60">
              {morePeople.loading ? 'Loading…' : 'Load more people'}
            </button>
          )}
          {audience.people.length === 0 && !morePeople?.has && <p className="text-xs text-slate-500">No one named.</p>}
        </div>
      </div>
      {problem && <p className="text-xs font-medium text-amber-800">{problem}</p>}
    </div>
  );
}
