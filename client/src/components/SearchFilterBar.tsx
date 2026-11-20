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
import { Search, SlidersHorizontal, X } from 'lucide-react';
import { useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { useKeys } from '../keyboard/useKeys';
import { Dialog } from './Dialog';
import { SEARCH_FROM, SearchSelect } from './SearchSelect';
import { Select } from './Select';
import { Button, cx } from './ui';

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
}

export interface SearchFilterBarProps {
  search: {
    value: string;
    onChange: (value: string) => void;
    placeholder?: string;
    /** For screen readers when the placeholder is not enough. Default: the placeholder, else "Search". */
    label?: string;
  };
  filters?: readonly FilterFacet[];
  /** The screen's buttons, on the right (they wrap under the search on a phone). */
  actions?: ReactNode;
  /** The name the Ctrl+F key is listed under in the help overlay. Default: "List". */
  keysName?: string;
  className?: string;
}

const allOf = (f: FilterFacet) => f.allValue ?? '';

export function SearchFilterBar({ search, filters = [], actions, keysName = 'List', className }: SearchFilterBarProps) {
  const searchRef = useRef<HTMLInputElement>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const id = useId();
  const active = filters.filter((f) => f.value !== allOf(f));
  const label = search.label ?? search.placeholder ?? 'Search';

  useKeys(keysName, [{ id: 'filter', run: () => searchRef.current?.focus() }]);

  const clearAll = () => {
    for (const f of active) f.onChange(allOf(f));
  };

  return (
    <div className={cx('min-w-0 space-y-2', className)}>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 basis-56">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
          <input
            ref={searchRef}
            type="search"
            value={search.value}
            onChange={(e) => search.onChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && search.value) {
                e.preventDefault();
                e.stopPropagation();
                search.onChange('');
              }
            }}
            placeholder={search.placeholder}
            aria-label={label}
            className="input w-full pl-9 pr-9 [@media(pointer:coarse)]:min-h-[48px]"
          />
          {search.value && (
            <button
              type="button"
              onClick={() => {
                search.onChange('');
                searchRef.current?.focus();
              }}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-slate-400 hover:text-slate-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
              aria-label="Clear the search"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* From 640 px: the filters in the strip */}
        {filters.map((f) => (
          <FacetSelect key={f.id} facet={f} id={`${id}-${f.id}`} stripOnly />
        ))}

        {/* On a phone: one button, the filters in a sheet */}
        {filters.length > 0 && (
          <button
            type="button"
            onClick={() => setSheetOpen(true)}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 sm:hidden"
            aria-haspopup="dialog"
          >
            <SlidersHorizontal className="h-4 w-4" aria-hidden />
            Filters
            {active.length > 0 && <span className="rounded-full bg-brand-600 px-1.5 text-[11px] font-bold leading-5 text-white">{active.length}</span>}
          </button>
        )}

        {actions && <div className="flex flex-wrap items-center gap-2 sm:ml-auto">{actions}</div>}
      </div>

      {active.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5" aria-label="Filters in use">
          {active.map((f) => (
            <span key={f.id} className="inline-flex max-w-full items-center gap-1 rounded-full bg-brand-50 py-0.5 pl-2.5 pr-1 text-xs font-medium text-brand-800 ring-1 ring-inset ring-brand-200">
              <span className="truncate">
                {f.label}: {f.options.find((o) => o.value === f.value)?.label ?? f.value}
              </span>
              <button
                type="button"
                onClick={() => f.onChange(allOf(f))}
                className="rounded-full p-0.5 hover:bg-brand-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 [@media(pointer:coarse)]:p-1.5"
                aria-label={`Remove the ${f.label} filter`}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </span>
          ))}
          {active.length > 1 && (
            <button type="button" onClick={clearAll} className="rounded px-1.5 text-xs font-semibold text-brand-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
              Clear filters
            </button>
          )}
        </div>
      )}

      <Dialog
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title="Filters"
        size="sm"
        footer={
          <>
            {active.length > 0 && (
              <Button variant="secondary" offline="ok" onClick={clearAll}>
                Clear filters
              </Button>
            )}
            <Button data-primary offline="ok" onClick={() => setSheetOpen(false)}>
              Show results
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {filters.map((f) => (
            <div key={f.id}>
              <label htmlFor={`${id}-sheet-${f.id}`} className="mb-1 block text-sm font-medium text-slate-700">
                {f.label}
              </label>
              <FacetSelect facet={f} id={`${id}-sheet-${f.id}`} className="w-full" labelled />
            </div>
          ))}
        </div>
      </Dialog>
    </div>
  );
}

/**
 * One filter as a dropdown. `labelled`: a visible label names it; else its own aria-label does. `stripOnly`: hidden on a
 * phone (the sheet has it there). A long or growing list (more than SEARCH_FROM choices) is a searchable dropdown; a
 * short fixed one is the shared Select (the app's own list with a mouse, the phone's picker under a finger).
 */
function FacetSelect({ facet: f, id, className, labelled, stripOnly }: { facet: FilterFacet; id: string; className?: string; labelled?: boolean; stripOnly?: boolean }) {
  const all = allOf(f);
  // "All (...)" first, then the facet's own choices
  const options = useMemo(() => [{ value: all, label: f.allLabel ?? `All (${f.label.toLowerCase()})` }, ...f.options.filter((o) => o.value !== all)], [all, f.allLabel, f.label, f.options]);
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
