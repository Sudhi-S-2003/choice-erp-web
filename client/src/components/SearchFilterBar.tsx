// The strip over a list: a search box, the list's filters, the filters in force as pills, and the screen's own buttons
// (Export, New voucher). One component for the order, purchase, bill, ledger, stock and receipt lists, replacing each
// screen's own strip as it moves onto the API.
//
// Layout: from 640 px the filters sit in the strip as dropdowns (the shared Select; a long one, more than SEARCH_FROM
// choices, as a searchable SearchSelect); on a phone they fold into one "Filters" button that opens them in a bottom sheet,
// so the strip never scrolls sideways. A short filter in the strip is as wide as its longest choice, as the native select
// was, so choosing another never moves the search box or wraps the strip. Keys: Ctrl+F goes to the search box (the
// catalogue's `filter` key), Esc in it clears what was typed; the dropdowns keep a select's keys (Select.tsx). Every
// control is a real input, dropdown or button: mouse, touch and keyboard alike.
// Date ranges (`dates`): each a DateRangeField in the strip ("Any bill date" until one is chosen), a pill once set ("Bill
// date: 1 Nov to 26 Nov 2026", with its remove button). A date range counts as one filter in the button's badge and goes with "Clear filters".
// The Filters and More filters windows: one line per filter, its name and one field (26 Dec 2026, the owner's screenshot: two date
// ranges filled the window with 14 buttons and four boxes). A date range there is the strip's own field, opening the same panel.
import { ChevronDown, Search, SlidersHorizontal, X } from 'lucide-react';
import { memo, useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { useKeys } from '../keyboard/useKeys';
import { DateRangeField, EMPTY_RANGE, formatRange, isRangeSet, type DatePreset, type DateRange } from './DateRangeField';
import { Dialog } from './Dialog';
import { Menu } from './Menu';
import { moreMatches, SEARCH_FROM, SearchSelect } from './SearchSelect';
import { Select } from './Select';
import { ToggleChip } from './ToggleChip';
import { Button, cx } from './ui';
import { SEARCH_DEBOUNCE_MS } from '../hooks/useDebounce';
import { countText, LIST_COUNT_CAP } from '../lib/format';

export interface FilterOption {
  value: string;
  label: string;
}

export interface FilterFacet {
  id: string;
  label: string;
  value: string;
  options: readonly FilterOption[];
  onChange: (value: string) => void;
  /** The option that means "no filter" (shown first, never as a pill). Default: ''. */
  allValue?: string;
  /** Its label. Default: "All (<label>)". */
  allLabel?: string;
  /** Kept in the strip on desktop even when the bar folds the rest under "More filters" (the list's main dimension). */
  inline?: boolean;
  /**
   * The choices come from a server search (a customer, an item, a supplier, a role): `options` is the last answer, `onSearch`
   * gets what is typed, `selectedName` names the chosen one when the last answer does not hold it (from the address). The
   * filter then folds, sits in the phone's sheet and shows as a pill like any other (29 Nov 2026: such pickers sat outside the
   * bar, never folding or clearing with it).
   */
  search?: { onSearch: (text: string) => void; loading?: boolean; total?: number | null; capped?: boolean; selectedName?: string | null; /** The search box's hint ("Name, code, phone or GSTIN"). */ placeholder?: string };
}

/** A date range filter: "Bill date", "Due date". */
export interface DateFacet {
  /** Unique in the bar; default the label. */
  id?: string;
  label: string;
  value: DateRange;
  onChange: (value: DateRange) => void;
  min?: string;
  max?: string;
  /** The quick ranges; default DATE_PRESETS.default (or `ahead` with `lookAhead`). */
  presets?: readonly DatePreset[];
  /** Future days are the usual choice (due dates, deliveries, validity). */
  lookAhead?: boolean;
  /** The empty field's words when "Any <label>" does not read well (a verb label such as "Received"). */
  placeholder?: string;
  /** Kept in the strip on desktop even when the rest fold under "More filters". */
  inline?: boolean;
}

/**
 * A single choice shown as chips in the bar (an order's status): "All" first, then each choice with its count. Choices with a
 * count of 0 fold under "More" (Orders had 17 chips over two lines, most at 0; 27 Nov 2026), unless one of them is chosen.
 */
export interface ChipFacet {
  id: string;
  label: string;
  value: string;
  options: readonly { value: string; label: string; count?: number | null }[];
  onChange: (value: string) => void;
  /** The choice that means "no filter" (shown first). Default: ''. */
  allValue?: string;
  /** Its label. Default: "All". */
  allLabel?: string;
  /** The total for "All". */
  allCount?: number | null;
  /** The choice the list opens on when it is not "All" (purchase orders open on Open, bills on To pay): being on it is not a
   *  filter, and "Clear filters" comes back to it. Default: `allValue`. */
  defaultValue?: string;
}

/** An on/off switch that widens or narrows the list ("Show deactivated"): a checkbox, not a dropdown of two. */
export interface ToggleFacet {
  id: string;
  label: string;
  value: boolean;
  onChange: (value: boolean) => void;
  /** Kept in the strip on desktop even when the rest fold under "More filters". */
  inline?: boolean;
}

/**
 * How many filters (dropdowns, date ranges and switches together) the desktop strip shows before folding: up to this many
 * stay in the row; from one more, the first INLINE_WHEN_FOLDED stay and the rest go under "More filters (n)". 29 Nov 2026
 * (owner's review: pages showing every filter at once): three fit one line beside the search at 1264 px; a fourth wrapped
 * the strip onto a second line of dropdowns.
 */
export const INLINE_MAX = 3;
export const INLINE_WHEN_FOLDED = 2;

/**
 * Which filters the desktop strip shows, by key (`f:<id>`, `d:<id>`, `t:<id>`), in the bar's order: dropdowns, then dates,
 * then switches. Those marked `inline` always stay; the rest fill the row in order. Everything shows when it fits.
 */
export function stripKeys(items: readonly { key: string; inline?: boolean }[], max = INLINE_MAX, folded = INLINE_WHEN_FOLDED): Set<string> {
  if (items.length <= max) return new Set(items.map((i) => i.key));
  const keep = new Set(items.filter((i) => i.inline).map((i) => i.key));
  for (const i of items) if (keep.size < folded && !keep.has(i.key)) keep.add(i.key);
  return keep;
}

/** The list's size, said beside the filters: "86 orders", "1,000+ orders". */
export interface ResultCount {
  total: number | null | undefined;
  capped?: boolean;
  /** Singular and plural: ['order', 'orders']. */
  noun: readonly [string, string];
  loading?: boolean;
}

export interface SearchBoxOptions {
  value: string;
  /** Called once typing pauses (or on Enter, on leaving the box, on clearing it), not on every key: ask the server with it as it is. */
  onChange: (value: string) => void;
  placeholder?: string;
  /** For screen readers when the placeholder is not enough. Default: the placeholder, else "Search". */
  label?: string;
}

export interface SearchFilterBarProps {
  /** The search box; left out on a list whose API takes no search (the notification inbox). */
  search?: SearchBoxOptions;
  /** A control before the search (the inbox's All / Unread / Read), on every width. */
  lead?: ReactNode;
  filters?: readonly FilterFacet[];
  /** Date range filters, after the dropdowns. */
  dates?: readonly DateFacet[];
  /** A status as chips, on their own row under the strip (on every width: they are the main way in). */
  chips?: ChipFacet;
  /** On/off switches, after the dates (in the sheet on a phone). */
  toggles?: readonly ToggleFacet[];
  /** The list's size, on the line under the strip with "Clear filters"; the phone sheet's button says it too. */
  count?: ResultCount;
  /**
   * Clears every filter in one go (useListFilters' `clear`, or the screen's own single write). Give it whenever the filters live
   * in the address: calling each control's change in turn writes the address several times in one click, and a screen that
   * writes with its own setSearchParams keeps only the last of them (27 Nov 2026).
   */
  onClear?: () => void;
  /** The screen's buttons, on the right (they wrap under the search on a phone). */
  actions?: ReactNode;
  /**
   * Filters in force that have no control in the bar (a dashboard drill-down's "Billed by Anu", several stages from a link):
   * shown with the other pills, each with its remove button, and cleared by "Clear filters" (give `onClear` then).
   */
  pills?: readonly { id: string; text: string; onRemove: () => void }[];
  /** The name the Ctrl+F key is listed under in the help overlay. Default: "List". */
  keysName?: string;
  className?: string;
}

const allOf = (f: FilterFacet) => f.allValue ?? '';
/** The search box: grows to fill its row; from 640 px never laid out under 22rem beside the filters (they wrap first); on a phone 14rem beside the Filters button, as before. */
export const SEARCH_BOX = 'relative min-w-0 flex-1 basis-56 sm:basis-[22rem]';
/** A date facet's key, also used in element ids (so no spaces). */
const dateKey = (d: DateFacet) => (d.id ?? d.label).replace(/[^A-Za-z0-9_-]/g, '-');

/**
 * The search box. It keeps what is being typed to itself and passes it on once typing pauses: every key went into the address, so
 * each one drew the whole page again, every row and menu item included (24 Dec 2026: up to 760 components for one letter). The
 * screens wait for nothing of their own.
 */
export function SearchBox({ search, label, inputRef: given, className = SEARCH_BOX, large }: { search: SearchBoxOptions; label: string; inputRef?: RefObject<HTMLInputElement>; className?: string; /** The godown's 48 px field, at every width. */ large?: boolean }) {
  const own = useRef<HTMLInputElement>(null);
  const inputRef = given ?? own;
  const [typed, setTyped] = useState(search.value);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  // What this box passed on last: that value coming back is an echo, and must not undo what was typed since
  const sent = useRef(search.value);
  const latest = useRef(search);
  useEffect(() => {
    latest.current = search;
  });
  useEffect(() => {
    if (search.value === sent.current) return;
    // Changed from outside (Clear filters, Back, a link): that is the search now
    sent.current = search.value;
    clearTimeout(timer.current);
    setTyped(search.value);
  }, [search.value]);
  // Left the page: nothing may write the next page's address
  useEffect(() => () => clearTimeout(timer.current), []);

  const pass = (value: string) => {
    clearTimeout(timer.current);
    if (value === sent.current) return;
    sent.current = value;
    latest.current.onChange(value);
  };
  const type = (value: string) => {
    setTyped(value);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => pass(value), SEARCH_DEBOUNCE_MS);
  };
  const empty = () => {
    setTyped('');
    pass('');
  };

  return (
    <div className={className}>
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
      <input
        ref={inputRef}
        type="search"
        value={typed}
        onChange={(e) => type(e.target.value)}
        // A row opened right after typing keeps the search for Back
        onBlur={() => pass(typed)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') pass(typed);
          if (e.key === 'Escape' && typed) {
            e.preventDefault();
            e.stopPropagation();
            empty();
          }
        }}
        placeholder={search.placeholder}
        aria-label={label}
        className={cx('input w-full pl-9 pr-9', large ? 'min-h-[48px]' : '[@media(pointer:coarse)]:min-h-[48px]')}
      />
      {typed && (
        <button
          type="button"
          onClick={() => {
            empty();
            inputRef.current?.focus();
          }}
          className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-slate-400 hover:text-slate-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
          aria-label="Clear the search"
        >
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}

export function SearchFilterBar({ search, lead, filters = [], dates = [], chips, toggles = [], count, onClear, actions, pills = [], keysName = 'List', className }: SearchFilterBarProps) {
  const searchRef = useRef<HTMLInputElement>(null);
  // The chips row is memoised by its content; its choice goes through this one stable callback to the latest onChange
  const chipsNow = useRef(chips);
  chipsNow.current = chips;
  const pickChip = useCallback((value: string) => chipsNow.current?.onChange(value), []);
  // 'all': the phone's Filters sheet (every filter); 'more': the desktop's More filters (those the strip folds away)
  const [sheet, setSheet] = useState<'all' | 'more' | null>(null);
  const sheetOpen = sheet !== null;
  const setSheetOpen = (open: boolean) => setSheet(open ? 'all' : null);
  const id = useId();
  const inStrip = useMemo(
    () =>
      stripKeys([
        ...filters.map((f) => ({ key: `f:${f.id}`, inline: f.inline })),
        ...dates.map((d) => ({ key: `d:${dateKey(d)}`, inline: d.inline })),
        ...toggles.map((t) => ({ key: `t:${t.id}`, inline: t.inline })),
      ]),
    [filters, dates, toggles],
  );
  const folded = {
    filters: filters.filter((f) => !inStrip.has(`f:${f.id}`)),
    dates: dates.filter((d) => !inStrip.has(`d:${dateKey(d)}`)),
    toggles: toggles.filter((t) => !inStrip.has(`t:${t.id}`)),
  };
  const foldedCount = folded.filters.length + folded.dates.length + folded.toggles.length;
  const foldedActive =
    folded.filters.filter((f) => f.value !== allOf(f)).length + folded.dates.filter((d) => isRangeSet(d.value)).length + folded.toggles.filter((t) => t.value).length;
  // What the sheet lists: every filter on a phone, the folded ones from the desktop's More filters
  const shown = sheet === 'more' ? folded : { filters, dates, toggles };
  const active = filters.filter((f) => f.value !== allOf(f));
  const activeDates = dates.filter((d) => isRangeSet(d.value));
  const activeToggles = toggles.filter((t) => t.value);
  const chipRest = chips ? (chips.defaultValue ?? chips.allValue ?? '') : '';
  const chipOn = !!chips && chips.value !== chipRest;
  // In the phone's Filters button: what the sheet holds (the chips and the search stay in view, so they are not counted there)
  const inSheet = active.length + activeDates.length + activeToggles.length;
  // Everything that narrows the list, the search and the chips included: "Clear filters" shows from the first one
  const narrowing = inSheet + (chipOn ? 1 : 0) + (search?.value.trim() ? 1 : 0) + pills.length;
  const label = search?.label ?? search?.placeholder ?? 'Search';

  // Without a search box the key is not this list's: false lets it go on to whatever else has it
  useKeys(keysName, [{ id: 'filter', run: () => (searchRef.current ? searchRef.current.focus() : false) }]);

  // Every narrowing at once: the search, the chips, the dropdowns, the dates and the switches (27 Nov 2026: it cleared only the
  // dropdowns and dates, and showed only from two of them)
  const clearAll = () => {
    if (onClear) {
      onClear();
      return;
    }
    if (search?.value) search.onChange('');
    if (chips && chipOn) chips.onChange(chipRest);
    for (const f of active) f.onChange(allOf(f));
    for (const d of activeDates) d.onChange(EMPTY_RANGE);
    for (const t of activeToggles) t.onChange(false);
    for (const p of pills) p.onRemove();
  };
  const countText = count ? resultCountText(count) : null;

  return (
    <div data-filters="" className={cx('min-w-0 space-y-2', className)}>
      <div className="flex flex-wrap items-center gap-2">
        {lead}
        {/* The search box keeps room for a long placeholder ("e-Way Bill no, invoice, buyer or vehicle", 22rem): a line wraps
            by each item's basis, so the filters after it move to the next row before it gets narrower, on every screen. On a
            phone it keeps 14rem beside the Filters button (the filters are in the sheet there); the strip never scrolls sideways. */}
        {search && <SearchBox search={search} label={label} inputRef={searchRef} />}

        {/* From 640 px: the filters in the strip (up to INLINE_MAX; past it the first two, the rest under More filters) */}
        {filters.filter((f) => inStrip.has(`f:${f.id}`)).map((f) => (
          <FacetSelect key={f.id} facet={f} id={`${id}-${f.id}`} stripOnly />
        ))}

        {/* From 640 px: the date ranges in the strip, wide enough for "15 Dec 2025 – 10 Jan 2026" so a choice never moves it */}
        {dates.filter((d) => inStrip.has(`d:${dateKey(d)}`)).map((d) => (
          <div key={dateKey(d)} className="hidden sm:block">
            <FacetDates facet={d} id={`${id}-date-${dateKey(d)}`} className="w-[15.5rem]" />
          </div>
        ))}

        {/* From 640 px: the switches, after the dates */}
        {toggles.filter((t) => inStrip.has(`t:${t.id}`)).map((t) => (
          <label key={t.id} className="hidden min-h-[36px] cursor-pointer items-center gap-2 rounded-lg px-1 text-sm text-slate-700 sm:inline-flex [@media(pointer:coarse)]:min-h-[48px]">
            <input type="checkbox" className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500" checked={t.value} onChange={(e) => t.onChange(e.target.checked)} />
            {t.label}
          </label>
        ))}

        {/* On a phone: one button, the filters in a sheet */}
        {(filters.length > 0 || dates.length > 0 || toggles.length > 0) && (
          <button
            type="button"
            onClick={() => setSheetOpen(true)}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 sm:hidden"
            aria-haspopup="dialog"
          >
            <SlidersHorizontal className="h-4 w-4" aria-hidden />
            Filters
            {inSheet > 0 && <span className="rounded-full bg-brand-600 px-1.5 text-[11px] font-bold leading-5 text-white">{inSheet}</span>}
          </button>
        )}

        {/* From 640 px: the filters the strip folds away, in the same sheet; the badge counts those of them in force */}
        {foldedCount > 0 && (
          <button
            type="button"
            onClick={() => setSheet('more')}
            className="hidden min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 sm:inline-flex [@media(pointer:coarse)]:min-h-[48px]"
            aria-haspopup="dialog"
          >
            <SlidersHorizontal className="h-4 w-4" aria-hidden />
            More filters
            {foldedActive > 0 && <span className="rounded-full bg-brand-600 px-1.5 text-[11px] font-bold leading-5 text-white">{foldedActive}</span>}
          </button>
        )}

        {actions && <div className="flex flex-wrap items-center gap-2 sm:ml-auto">{actions}</div>}
      </div>

      {chips && <StatusChips facet={chips} onPick={pickChip} />}

      {/* One line under the strip: the list's size, the filters in force as pills, and "Clear filters" from the first one */}
      {(countText || narrowing > 0) && (
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filters in use">
          {countText && (
            <span className="mr-1 text-sm font-medium tabular-nums text-slate-700" aria-live="polite">
              {countText}
            </span>
          )}
          {active.map((f) => {
            const text = `${f.label}: ${f.options.find((o) => o.value === f.value)?.label ?? f.search?.selectedName ?? '…'}`;
            return <FilterPill key={f.id} text={text} onRemove={() => f.onChange(allOf(f))} />;
          })}
          {activeDates.map((d) => {
            const text = `${d.label}: ${formatRange(d.value, 'text')}`;
            return <FilterPill key={`date-${dateKey(d)}`} text={text} onRemove={() => d.onChange(EMPTY_RANGE)} />;
          })}
          {activeToggles.map((t) => (
            <FilterPill key={`toggle-${t.id}`} text={t.label} onRemove={() => t.onChange(false)} />
          ))}
          {pills.map((p) => (
            <FilterPill key={`pill-${p.id}`} text={p.text} onRemove={p.onRemove} />
          ))}
          {narrowing > 0 && (
            <button
              type="button"
              onClick={clearAll}
              className="inline-flex min-h-[32px] items-center rounded-lg px-2 text-sm font-semibold text-brand-700 hover:bg-brand-50 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 [@media(pointer:coarse)]:min-h-[44px]"
            >
              Clear filters
            </button>
          )}
        </div>
      )}

      <Dialog
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title={sheet === 'more' ? 'More filters' : 'Filters'}
        size="sm"
        footer={
          <>
            {narrowing > 0 && (
              <Button variant="secondary" offline="ok" onClick={clearAll}>
                Clear filters
              </Button>
            )}
            {/* Filters apply as they are chosen; the button says what the list now holds */}
            <Button data-primary offline="ok" onClick={() => setSheetOpen(false)}>
              {count && !count.loading && count.total != null ? `Show ${resultCountText(count)}` : 'Show results'}
            </Button>
          </>
        }
      >
        <FilterRows id={`${id}-sheet`} {...shown} />
      </Dialog>
    </div>
  );
}

/** One filter in the Filters window: its name beside its field, above it on a phone. */
function SheetRow({ label, htmlFor, children }: { label: string; htmlFor: string; children: ReactNode }) {
  return (
    <div className="grid gap-1 sm:grid-cols-[8.5rem_minmax(0,1fr)] sm:items-center sm:gap-3">
      <label htmlFor={htmlFor} className="text-sm font-medium text-slate-700">
        {label}
      </label>
      {children}
    </div>
  );
}

/** The Filters window's body: one line per filter, applied as it is chosen. */
export function FilterRows({ id, filters, dates, toggles }: { id: string; filters: readonly FilterFacet[]; dates: readonly DateFacet[]; toggles: readonly ToggleFacet[] }) {
  return (
    <div className="space-y-4">
      {filters.map((f) => (
        <SheetRow key={f.id} label={f.label} htmlFor={`${id}-${f.id}`}>
          <FacetSelect facet={f} id={`${id}-${f.id}`} className="w-full" labelled />
        </SheetRow>
      ))}
      {dates.map((d) => (
        <SheetRow key={dateKey(d)} label={d.label} htmlFor={`${id}-date-${dateKey(d)}`}>
          {/* Its name is beside it: "Any day", not "Invoiced any day" */}
          <FacetDates facet={{ ...d, placeholder: 'Any day' }} id={`${id}-date-${dateKey(d)}`} className="w-full" />
        </SheetRow>
      ))}
      {toggles.map((t) => (
        <label key={t.id} className="flex min-h-[48px] cursor-pointer items-center gap-3 text-sm font-medium text-slate-700">
          <input type="checkbox" className="h-5 w-5 rounded border-slate-300 text-brand-600 focus:ring-brand-500" checked={t.value} onChange={(e) => t.onChange(e.target.checked)} />
          {t.label}
        </label>
      ))}
    </div>
  );
}

/** One date range as its field, in the strip and in the Filters window alike. */
const FacetDates = ({ facet, id, className }: { facet: DateFacet; id: string; className: string }) => (
  <DateRangeField {...facet} id={id} className={cx('[@media(pointer:coarse)]:min-h-[48px]', className)} />
);

/**
 * One filter as a dropdown. `labelled`: a visible label names it; else its own aria-label does. `stripOnly`: hidden on a
 * phone (the sheet has it there). A long or growing list (more than SEARCH_FROM choices) is a searchable dropdown; a
 * short fixed one is the shared Select (the app's own list with a mouse, the phone's picker under a finger).
 */
function FacetSelect({ facet: f, id, className, labelled, stripOnly }: { facet: FilterFacet; id: string; className?: string; labelled?: boolean; stripOnly?: boolean }) {
  const all = allOf(f);
  // "All (...)" first, then the facet's own choices
  const options = useMemo(() => [{ value: all, label: f.allLabel ?? `All (${f.label.toLowerCase()})` }, ...f.options.filter((o) => o.value !== all)], [all, f.allLabel, f.label, f.options]);
  if (f.search)
    return (
      <SearchSelect
        id={id}
        value={f.value}
        onChange={f.onChange}
        options={options}
        search
        onSearch={f.search.onSearch}
        loading={f.search.loading}
        selectedLabel={f.search.selectedName ?? undefined}
        searchPlaceholder={f.search.placeholder}
        more={moreMatches(f.options.length, f.search.total, f.search.capped)}
        ariaLabel={labelled ? undefined : f.label}
        className={cx('min-w-[12rem] [@media(pointer:coarse)]:min-h-[48px]', stripOnly ? 'hidden w-auto max-w-[18rem] sm:flex' : 'w-full', className)}
      />
    );
  if (options.length > SEARCH_FROM)
    return (
      <SearchSelect
        id={id}
        value={f.value}
        onChange={f.onChange}
        options={options}
        ariaLabel={labelled ? undefined : f.label}
        className={cx('min-w-[10rem] [@media(pointer:coarse)]:min-h-[48px]', stripOnly ? 'hidden w-auto max-w-[16rem] sm:flex' : 'w-full', className)}
      />
    );
  const select = (
    <Select
      id={id}
      value={f.value}
      onChange={f.onChange}
      options={options}
      ariaLabel={labelled ? undefined : f.label}
      className={cx('[@media(pointer:coarse)]:min-h-[48px]', stripOnly ? 'col-start-1 row-start-1 w-full min-w-0' : 'w-full', className)}
    />
  );
  if (!stripOnly) return select;
  return (
    // In the strip (from 640 px): as wide as the longest choice, held by an invisible copy of every label in the same grid
    // cell with the field's own padding, chevron and border, so choosing another never moves the strip
    <div className="hidden sm:inline-grid">
      {options.map((o) => (
        <span key={o.value} aria-hidden="true" className={FACET_SIZER}>
          {o.label}
        </span>
      ))}
      {select}
    </div>
  );
}

/** A label's width as the field shows it: the text (16 px under a finger, as `.input` there), 10 px padding on the left,
 *  and 36 px for the chevron, its gap, the right padding and the border on the right. No height: it only sets the width. */
const FACET_SIZER = 'invisible col-start-1 row-start-1 h-0 overflow-hidden whitespace-nowrap pl-2.5 pr-9 text-sm [@media(pointer:coarse)]:text-base';

/** "86 orders", "1 order", "1,000+ orders"; null while there is no total to say. */
export function resultCountText(c: ResultCount): string | null {
  if (c.total == null) return null;
  const n = c.total.toLocaleString('en-IN');
  return c.capped ? `${n}+ ${c.noun[1]}` : `${n} ${c.total === 1 ? c.noun[0] : c.noun[1]}`;
}

/**
 * A filter in force: its name and value, and a remove button that is 24 px with a mouse and 44 px under a finger (WCAG 2.2
 * target size; it was 18 px), named with the value so a screen reader says what goes ("Remove Status: Credit hold").
 */
function FilterPill({ text, onRemove }: { text: string; onRemove: () => void }) {
  return (
    <span className="inline-flex max-w-full items-center gap-0.5 rounded-full bg-brand-50 py-0.5 pl-2.5 pr-0.5 text-xs font-medium text-brand-800 ring-1 ring-inset ring-brand-200">
      <span className="truncate">{text}</span>
      <button
        type="button"
        onClick={onRemove}
        className="-my-1 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full hover:bg-brand-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 [@media(pointer:coarse)]:-my-3 [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-11"
        aria-label={`Remove ${text}`}
      >
        <X className="h-3.5 w-3.5" aria-hidden />
      </button>
    </span>
  );
}

/** The choices a chip row shows: every one with a count, the chosen one, and those whose count is unknown. */
/**
 * How many choices a status row shows besides "All": 6 from 640 px, 3 on a phone. 29 Nov 2026 (owner's review): the activity
 * log drew 25 area chips over four rows, because only the empty ones folded; and "More" opened them all in the row again.
 */
export const CHIP_MAX = 6;
export const CHIP_MAX_PHONE = 3;

/**
 * The choices shown as chips: those with rows (or an unknown count), and when there are more than `max`, the busiest `max` in the
 * screen's own order. The chosen one always shows. The rest go under "More (n)".
 */
export function visibleChips(facet: ChipFacet, max = CHIP_MAX) {
  const all = facet.allValue ?? '';
  const live = facet.options.filter((o) => o.value !== all && (o.value === facet.value || o.count == null || o.count > 0));
  if (live.length <= max) return live;
  // An unknown count ranks first: it may be the busiest; the sort is stable, so equal counts keep the screen's order
  const ranked = [...live].sort((a, b) => (b.count ?? Number.POSITIVE_INFINITY) - (a.count ?? Number.POSITIVE_INFINITY));
  const keep = new Set(ranked.slice(0, max).map((o) => o.value));
  keep.add(facet.value);
  return live.filter((o) => keep.has(o.value));
}

/** A chip's figure: the services stop counting at LIST_COUNT_CAP, so exactly that many reads "1,000+"; past it the count is exact. */
const chipCount = (n: number) => countText(n, n === LIST_COUNT_CAP);

const MORE_CHIPS =
  'inline-flex min-h-[36px] items-center gap-1 rounded-full px-2.5 text-xs font-semibold text-brand-700 hover:bg-brand-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 [@media(pointer:coarse)]:min-h-[44px]';

/**
 * The status chips: All first, then the busiest choices (CHIP_MAX, CHIP_MAX_PHONE on a phone), the rest in a "More (n)" menu
 * with their counts; choosing one there puts it in the row. One row on every width. Memoised: typing in the search beside it
 * does not draw it again.
 */
const StatusChips = memo(function StatusChips({ facet, onPick }: { facet: ChipFacet; onPick: (value: string) => void }) {
  const all = facet.allValue ?? '';
  const { desk, phone } = useMemo(() => ({ desk: visibleChips(facet, CHIP_MAX), phone: new Set(visibleChips(facet, CHIP_MAX_PHONE).map((o) => o.value)) }), [facet]);
  const others = (shown: (o: ChipFacet['options'][number]) => boolean) => facet.options.filter((o) => o.value !== all && !shown(o));
  const deskShown = new Set(desk.map((o) => o.value));
  const deskMore = others((o) => deskShown.has(o.value));
  const phoneMore = others((o) => phone.has(o.value));
  const chip = (value: string, text: string, n: number | null | undefined) => (
    <ToggleChip key={value || 'all'} on={facet.value === value} onClick={() => onPick(value)}>
      {text}
      {n != null && <span className="ml-1.5 tabular-nums opacity-75">{chipCount(n)}</span>}
    </ToggleChip>
  );
  const more = (list: typeof facet.options, className: string) =>
    list.length > 0 && (
      <span className={className}>
        <Menu
          label={
            <span className="inline-flex items-center gap-1">
              More ({list.length}) <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
          }
          ariaLabel={`More ${facet.label.toLowerCase()} choices`}
          align="start"
          buttonClassName={MORE_CHIPS}
          items={list.map((o) => ({ key: o.value, label: o.label, text: o.label, hint: o.count != null ? chipCount(o.count) : undefined, onSelect: () => onPick(o.value) }))}
        />
      </span>
    );
  return (
    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={facet.label}>
      {chip(all, facet.allLabel ?? 'All', facet.allCount)}
      {desk.map((o) => (
        // Past the phone's three: from 640 px only (they are in the phone's More menu)
        <span key={o.value} className={phone.has(o.value) ? 'contents' : 'contents max-sm:hidden'}>
          {chip(o.value, o.label, o.count)}
        </span>
      ))}
      {more(deskMore, 'max-sm:hidden')}
      {more(phoneMore, 'sm:hidden')}
    </div>
  );
}, sameChips);

/** Two chip rows draw the same: the same choices, counts, labels and chosen value (the callbacks go through `onPick`). */
export function sameChips(a: { facet: ChipFacet; onPick: unknown }, b: { facet: ChipFacet; onPick: unknown }): boolean {
  const x = a.facet;
  const y = b.facet;
  if (a.onPick !== b.onPick || x.value !== y.value || x.label !== y.label || x.allValue !== y.allValue || x.allLabel !== y.allLabel || x.allCount !== y.allCount) return false;
  if (x.options.length !== y.options.length) return false;
  return x.options.every((o, n) => o.value === y.options[n].value && o.label === y.options[n].label && o.count === y.options[n].count);
}
