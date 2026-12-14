// Choosing a role's permissions (13 Dec 2026 redesign, owner's request: "make complex permission management feel simple").
// The catalogue is 129 permissions in 12 areas of 1 to 25 each, in five kinds that no two areas share in the same way, so
// a resource-by-action matrix would be mostly empty cells. Instead, two panes from 1024 px:
// - on the left, the areas as a table of contents that stays in view: each with a tri-state tick (every permission of the
//   area, a dash when only some), its count, and the area in view highlighted; a click scrolls to the area;
// - on the right, each area's permissions under its kinds (View, Create, Change, Do, Override), one plain row each: a large
//   tick, the name, what it allows in two lines at most (the rest on "More"). Override is "sensitive": its heading says so.
// Above them, one row finds a permission: words (name, what it allows, code, area), kind chips, and All / Granted /
// Not granted / Changed. Below 1024 px the areas stack and a picker jumps to one. A permission the person cannot grant
// shows, ticked or not, but its tick is disabled with the reason. The codes stay out of sight: the words are searched.
import { ChevronDown, Search, SearchX, ShieldAlert } from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { CatalogueItem } from '../../api/staff';
import { EmptyState, Segmented, cx } from '../../components/ui';
import { SearchSelect, type SelectOption } from '../../components/SearchSelect';
import { ToggleChip } from '../../components/ToggleChip';
import { keyHint } from '../../keyboard/keys';
import { useKeys } from '../../keyboard/useKeys';
import { scrollIntoViewSmart } from '../../lib/scroll';
import { confirm } from '../../store/confirm';
import { KIND_HINT, KIND_WORD, groupAreas, isSensitive, kindsIn, toggleMany, triState, type Area, type Show, type TriState } from './rolePermissions';

const areaId = (module: string) => `perm-area-${module.replace(/[^A-Za-z0-9]+/g, '-')}`;
/** Descriptions longer than this fold to two lines with "More". */
const LONG_TEXT = 150;

export interface PermissionPickerProps {
  items: readonly CatalogueItem[];
  /** What the role holds now (or nothing, for a new role). */
  start: ReadonlySet<string>;
  current: ReadonlySet<string>;
  onChange: (next: Set<string>) => void;
  editable: boolean;
  isNew: boolean;
}

export function RolePermissionPicker({ items, start, current, onChange, editable, isNew }: PermissionPickerProps) {
  const [words, setWords] = useState('');
  const [kinds, setKinds] = useState<ReadonlySet<string>>(new Set());
  const [show, setShow] = useState<Show>('ALL');
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  const [inView, setInView] = useState<string | null>(null);
  const searchId = useId();
  const jumpId = useId();

  const areas = useMemo(() => groupAreas(items, { words, kinds, show }, current, start), [items, words, kinds, show, current, start]);
  const shownAreas = areas.filter((a) => a.shown > 0);
  const allKinds = useMemo(() => kindsIn(items), [items]);
  const shown = shownAreas.reduce((s, a) => s + a.shown, 0);
  const changedCount = useMemo(() => items.filter((i) => current.has(i.code) !== start.has(i.code)).length, [items, current, start]);
  const filtering = !!words.trim() || kinds.size > 0 || show !== 'ALL';
  const clear = () => {
    setWords('');
    setKinds(new Set());
    setShow('ALL');
  };
  // "Changed" goes away when nothing is changed any more (after a save or an undo): back to everything
  useEffect(() => {
    if (show === 'CHANGED' && changedCount === 0) setShow('ALL');
  }, [show, changedCount]);

  const toggleOne = (code: string, on: boolean) => {
    const next = new Set(current);
    if (on) next.add(code);
    else next.delete(code);
    onChange(next);
  };
  const toggleKind = (k: string) =>
    setKinds((s) => {
      const next = new Set(s);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });
  const jumpTo = (module: string) => {
    setFolded((s) => {
      if (!s.has(module)) return s;
      const next = new Set(s);
      next.delete(module);
      return next;
    });
    requestAnimationFrame(() => scrollIntoViewSmart(document.getElementById(areaId(module)), { block: 'start' }));
  };

  // The area in view: the one whose section crosses the upper third of the window (the rail highlights it)
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = body.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (entries) => {
        const hit = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (hit) setInView(hit.target.getAttribute('data-area'));
      },
      { rootMargin: '-25% 0px -65% 0px' },
    );
    el.querySelectorAll('[data-area]').forEach((s) => io.observe(s));
    return () => io.disconnect();
  }, [shownAreas.length, words, show, kinds]);

  useKeys('Role permissions', [{ id: 'filter', run: () => document.getElementById(searchId)?.focus() }]);

  const jumpOptions = useMemo<SelectOption[]>(
    () => shownAreas.map((a) => ({ value: a.module, label: a.module, hint: `${countOn(a.all, current)} of ${a.all.length} granted` })),
    [shownAreas, current],
  );
  const showOptions = [
    { value: 'ALL' as const, label: `All · ${items.length}` },
    { value: 'ON' as const, label: `Granted · ${current.size}` },
    { value: 'OFF' as const, label: `Not granted · ${Math.max(0, items.length - current.size)}` },
    ...(!isNew && changedCount > 0 ? [{ value: 'CHANGED' as const, label: `Changed · ${changedCount}` }] : []),
  ];

  return (
    <section aria-labelledby={`${searchId}-title`} className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id={`${searchId}-title`} className="text-title-md font-semibold text-slate-900">
            Permissions
          </h2>
          <p className="text-sm text-slate-600">{editable ? 'Tick what people holding this role may do. A tick on an area gives everything in it.' : 'What people holding this role may do.'}</p>
        </div>
        {editable && <BulkActions items={items} current={current} onChange={onChange} />}
      </div>

      {/* Find: one row, the words first */}
      <div className="card space-y-3 p-3 sm:p-4">
        <div className="flex flex-wrap items-center gap-3">
          <label htmlFor={searchId} className="relative min-w-[14rem] flex-1">
            <span className="sr-only">Find a permission</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
            <input id={searchId} type="search" className="input pl-9 pr-16" value={words} onChange={(e) => setWords(e.target.value)} placeholder="Find a permission: what it lets someone do" autoComplete="off" />
            <kbd className="kbd pointer-events-none absolute right-2.5 top-1/2 hidden -translate-y-1/2 sm:inline">{keyHint('filter')}</kbd>
          </label>
          <Segmented<Show> value={show} onChange={setShow} ariaLabel="Show" options={showOptions} />
        </div>
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Kind of action">
          <span className="mr-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Kind</span>
          {allKinds.map((k) => (
            <ToggleChip key={k} on={kinds.has(k)} onClick={() => toggleKind(k)} title={KIND_HINT[k]}>
              {KIND_WORD[k] ?? k}
            </ToggleChip>
          ))}
          <span className="ml-auto text-sm text-slate-600" aria-live="polite">
            {filtering ? (
              <>
                <b className="text-slate-900">{shown}</b> of {items.length} shown ·{' '}
                <button type="button" className="font-semibold text-brand-700 hover:underline" onClick={clear}>
                  Clear
                </button>
              </>
            ) : (
              `${items.length} permissions in ${areas.length} areas`
            )}
          </span>
        </div>
      </div>

      {shownAreas.length > 1 && (
        <div className="lg:hidden">
          <label htmlFor={jumpId} className="label">
            Jump to an area
          </label>
          <SearchSelect id={jumpId} value="" placeholder="Choose an area…" options={jumpOptions} onChange={(v) => v && jumpTo(v)} className="[@media(pointer:coarse)]:min-h-[48px]" />
        </div>
      )}

      <div className="grid items-start gap-6 lg:grid-cols-[15.5rem_minmax(0,1fr)]">
        {/* The areas: always in view on a wide screen */}
        <nav aria-label="Areas" className="sticky top-[calc(var(--app-top,0px)+1rem)] hidden max-h-[calc(100vh-var(--app-top,0px)-2rem)] overflow-y-auto overscroll-contain pr-1 lg:block">
          <ul className="space-y-0.5">
            {areas.map((a) => (
              <AreaRailRow
                key={a.module}
                area={a}
                current={current}
                editable={editable}
                active={inView === a.module}
                dim={a.shown === 0}
                onJump={() => jumpTo(a.module)}
                onToggle={() => onChange(toggleMany(a.all, current, editable))}
              />
            ))}
          </ul>
        </nav>

        <div ref={body} className="min-w-0 space-y-4">
          {shownAreas.map((a) => (
            <AreaSection
              key={a.module}
              area={a}
              start={start}
              current={current}
              editable={editable}
              isNew={isNew}
              open={!folded.has(a.module) || filtering}
              onFold={(open) =>
                setFolded((s) => {
                  const next = new Set(s);
                  if (open) next.add(a.module);
                  else next.delete(a.module);
                  return next;
                })
              }
              onToggleArea={() => onChange(toggleMany(a.all, current, editable))}
              onToggleKind={(list) => onChange(toggleMany(list, current, editable))}
              onToggle={toggleOne}
            />
          ))}
          {shownAreas.length === 0 && (
            <EmptyState
              compact
              className="card"
              icon={SearchX}
              title="No permission matches"
              description={words.trim() ? `Nothing is named or described like "${words.trim()}" with these filters.` : 'No permission fits these filters.'}
              actionLabel="Clear the filters"
              onAction={clear}
            />
          )}
        </div>
      </div>
    </section>
  );
}

const countOn = (items: readonly CatalogueItem[], current: ReadonlySet<string>) => items.reduce((n, i) => n + (current.has(i.code) ? 1 : 0), 0);

/** Grant everything this person may grant, or clear every permission (asking first when that takes many away). */
function BulkActions({ items, current, onChange }: { items: readonly CatalogueItem[]; current: ReadonlySet<string>; onChange: (next: Set<string>) => void }) {
  const grantable = items.filter((i) => i.canGrant);
  const allOn = grantable.length > 0 && grantable.every((i) => current.has(i.code));
  // Clearing keeps what this person cannot grant: they could not give it back
  const clearable = items.filter((i) => i.canGrant && current.has(i.code)).length;
  const clearAll = async () => {
    if (clearable > 5) {
      const ok = await confirm({ title: `Take away ${clearable} permissions?`, message: 'Every permission you can grant is unticked. Nothing is saved until you save the role.', confirmLabel: 'Clear all', tone: 'danger' });
      if (!ok) return;
    }
    onChange(new Set([...current].filter((c) => !items.some((i) => i.code === c && i.canGrant))));
  };
  return (
    <div className="flex items-center gap-1">
      <button type="button" className={TEXT_BUTTON} disabled={allOn} onClick={() => onChange(new Set([...current, ...grantable.map((i) => i.code)]))}>
        Grant all
      </button>
      <span className="text-slate-300" aria-hidden>
        ·
      </span>
      <button type="button" className={TEXT_BUTTON} disabled={clearable === 0} onClick={() => void clearAll()}>
        Clear all
      </button>
    </div>
  );
}

const TEXT_BUTTON =
  'min-h-[36px] rounded-lg px-2 text-sm font-semibold text-brand-700 hover:bg-brand-50 disabled:cursor-default disabled:text-slate-400 disabled:hover:bg-transparent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 [@media(pointer:coarse)]:min-h-[44px]';

/** A real checkbox drawn with a dash when only some of its permissions are on (the browser says "mixed" to screen readers). */
function TriCheck({ state, disabled, label, onToggle, className }: { state: TriState; disabled: boolean; label: string; onToggle: () => void; className?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  // After every render, not only when the state changes: a click clears the dash in the browser, and a click on an area
  // where one permission cannot be granted leaves it "some" (8 of 9), so a [state] effect never put the dash back (13 Dec)
  useLayoutEffect(() => {
    if (ref.current) ref.current.indeterminate = state === 'some';
  });
  return (
    <input
      ref={ref}
      type="checkbox"
      aria-label={label}
      className={cx('h-5 w-5 shrink-0 cursor-pointer rounded border-slate-300 text-brand-600 disabled:cursor-default disabled:opacity-60', className)}
      checked={state === 'all'}
      disabled={disabled}
      onChange={onToggle}
    />
  );
}

function AreaRailRow({ area, current, editable, active, dim, onJump, onToggle }: { area: Area; current: ReadonlySet<string>; editable: boolean; active: boolean; dim: boolean; onJump: () => void; onToggle: () => void }) {
  const on = countOn(area.all, current);
  const state = triState(area.all, current);
  const canToggle = editable && area.all.some((i) => i.canGrant);
  return (
    <li className={cx('flex items-center gap-2.5 rounded-lg pl-2 pr-1', active ? 'bg-brand-50' : 'hover:bg-slate-100/70', dim && 'opacity-50')}>
      <TriCheck state={state} disabled={!canToggle} label={`Every permission in ${area.module}`} onToggle={onToggle} className="h-4 w-4" />
      <button type="button" onClick={onJump} aria-current={active ? 'location' : undefined} className="flex min-h-[36px] min-w-0 flex-1 items-center justify-between gap-2 text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
        <span className={cx('truncate', active ? 'font-semibold text-brand-800' : 'text-slate-700')}>{area.module}</span>
        <span className={cx('shrink-0 text-xs tabular-nums', on ? 'font-semibold text-brand-700' : 'text-slate-400')}>
          {on}/{area.all.length}
        </span>
      </button>
    </li>
  );
}

function AreaSection({
  area,
  start,
  current,
  editable,
  isNew,
  open,
  onFold,
  onToggleArea,
  onToggleKind,
  onToggle,
}: {
  area: Area;
  start: ReadonlySet<string>;
  current: ReadonlySet<string>;
  editable: boolean;
  isNew: boolean;
  open: boolean;
  onFold: (open: boolean) => void;
  onToggleArea: () => void;
  onToggleKind: (items: CatalogueItem[]) => void;
  onToggle: (code: string, on: boolean) => void;
}) {
  const id = areaId(area.module);
  const on = countOn(area.all, current);
  const canToggle = editable && area.all.some((i) => i.canGrant);
  return (
    <section id={id} data-area={area.module} aria-labelledby={`${id}-name`} className="card scroll-mt-[calc(var(--app-top,0px)+1rem)] overflow-hidden">
      <header className="flex items-center gap-3 px-4 py-3 sm:px-5">
        <TriCheck state={triState(area.all, current)} disabled={!canToggle} label={`Every permission in ${area.module}`} onToggle={onToggleArea} />
        <button type="button" aria-expanded={open} aria-controls={`${id}-body`} onClick={() => onFold(open)} className="flex min-h-[40px] min-w-0 flex-1 items-center gap-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 [@media(pointer:coarse)]:min-h-[48px]">
          <h3 id={`${id}-name`} className="text-title-sm font-semibold text-slate-900">
            {area.module}
          </h3>
          <span className="text-sm tabular-nums text-slate-500">
            {on} of {area.all.length}
          </span>
          <span className="hidden h-1 w-16 overflow-hidden rounded-full bg-slate-100 sm:block" aria-hidden>
            <span className="block h-full rounded-full bg-brand-500 transition-[width]" style={{ width: `${area.all.length ? (on / area.all.length) * 100 : 0}%` }} />
          </span>
          <ChevronDown className={cx('ml-auto h-4 w-4 shrink-0 text-slate-400 transition-transform', !open && '-rotate-90')} aria-hidden />
        </button>
      </header>
      {open && (
        <div id={`${id}-body`} className="space-y-1 border-t border-slate-100 px-2 pb-2 pt-1 sm:px-3">
          {area.kinds.map((k) => (
            <KindBlock key={k.action} group={k.items} action={k.action} start={start} current={current} editable={editable} isNew={isNew} onToggleKind={onToggleKind} onToggle={onToggle} />
          ))}
        </div>
      )}
    </section>
  );
}

function KindBlock({
  group,
  action,
  start,
  current,
  editable,
  isNew,
  onToggleKind,
  onToggle,
}: {
  group: CatalogueItem[];
  action: string;
  start: ReadonlySet<string>;
  current: ReadonlySet<string>;
  editable: boolean;
  isNew: boolean;
  onToggleKind: (items: CatalogueItem[]) => void;
  onToggle: (code: string, on: boolean) => void;
}) {
  const sensitive = isSensitive(action);
  const canToggle = editable && group.some((i) => i.canGrant) && group.length > 1;
  const state = triState(group, current);
  return (
    <div role="group" aria-label={KIND_WORD[action] ?? action} className="pt-2">
      <div className="flex items-center gap-2 px-2 pb-1">
        <span className={cx('text-[11px] font-semibold uppercase tracking-wider', sensitive ? 'text-rose-700' : 'text-slate-500')}>
          {sensitive && <ShieldAlert className="mr-1 inline h-3.5 w-3.5 -translate-y-px" aria-hidden />}
          {KIND_WORD[action] ?? action}
          {sensitive && ' · sensitive'}
        </span>
        <span className="hidden text-xs text-slate-400 sm:inline">{KIND_HINT[action]}</span>
        {canToggle && (
          <button type="button" className="ml-auto rounded px-1.5 text-xs font-semibold text-brand-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500" onClick={() => onToggleKind(group)}>
            {state === 'all' ? 'Untick these' : 'Tick these'}
          </button>
        )}
      </div>
      <ul>
        {group.map((item) => (
          <PermissionRow key={item.code} item={item} ticked={current.has(item.code)} was={start.has(item.code)} editable={editable} isNew={isNew} onToggle={onToggle} />
        ))}
      </ul>
    </div>
  );
}

function PermissionRow({ item, ticked, was, editable, isNew, onToggle }: { item: CatalogueItem; ticked: boolean; was: boolean; editable: boolean; isNew: boolean; onToggle: (code: string, on: boolean) => void }) {
  const [more, setMore] = useState(false);
  const can = editable && item.canGrant;
  const changed = !isNew && ticked !== was;
  const long = item.description.length > LONG_TEXT;
  const descId = useId();
  return (
    <li>
      <label
        className={cx(
          'group flex items-start gap-3 rounded-xl px-2 py-2.5 transition-colors',
          can ? 'cursor-pointer hover:bg-slate-50' : 'cursor-default',
          changed && (ticked ? 'bg-emerald-50/70 hover:bg-emerald-50' : 'bg-rose-50/60 hover:bg-rose-50'),
        )}
      >
        <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 cursor-pointer rounded border-slate-300 text-brand-600 disabled:cursor-default disabled:opacity-60" checked={ticked} disabled={!can} aria-describedby={descId} onChange={(e) => onToggle(item.code, e.target.checked)} />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-baseline gap-x-2">
            <span className={cx('text-sm font-medium', can || ticked ? 'text-slate-900' : 'text-slate-500')}>{item.name}</span>
            {changed && <ChangeTag on={ticked} />}
          </span>
          <span id={descId} className={cx('mt-0.5 block break-words text-sm leading-5 text-slate-600', long && !more && 'line-clamp-2')}>
            {item.description}
          </span>
          {long && (
            <button
              type="button"
              className="mt-0.5 text-xs font-semibold text-brand-700 hover:underline"
              onClick={(e) => {
                e.preventDefault();
                setMore((m) => !m);
              }}
            >
              {more ? 'Less' : 'More'}
            </button>
          )}
          {!item.canGrant && editable && <span className="mt-0.5 block text-xs text-slate-500">You can't grant this: you don't hold it yourself, or no role may hold it.</span>}
        </span>
      </label>
    </li>
  );
}

function ChangeTag({ on }: { on: boolean }): ReactNode {
  return <span className={cx('text-xs font-semibold', on ? 'text-emerald-700' : 'text-rose-700')}>{on ? 'Added' : 'Removed'}</span>;
}
