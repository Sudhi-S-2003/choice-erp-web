// A list to pick from, typed into: Go To (Ctrl+K, or Alt+G), Switch To (Ctrl+G), and the book choice (F3). As in Tally: type to
// narrow it, Up and Down to move, Enter to open, Esc to close. The field keeps focus and the list follows it
// (a combobox), so a screen reader reads the item that would open.
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Dialog } from '../components/Dialog';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

export interface PickItem {
  key: string;
  label: string;
  hint?: string;
  group?: string;
  /** Other words that find it. */
  keywords?: string;
  /** The one in use now (the current book). */
  current?: boolean;
  /** For a part of a page (the screen search, ./screenSearch.ts): its page's label, shown before it ("Tally sync › Night check"). */
  parent?: string;
  onSelect: () => void;
}

interface Props {
  open: boolean;
  title: string;
  placeholder?: string;
  items: readonly PickItem[];
  onClose: () => void;
  /** Words under the list, such as what Enter does. */
  footnote?: string;
  /** How a search narrows the list (Go To: the screen search, which keeps pages' parts out until something is typed). */
  search?: (items: readonly PickItem[], query: string) => readonly PickItem[];
}

const byMatch = (items: readonly PickItem[], query: string) => items.filter((i) => matches(i, query));

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * Every word typed must start a word of the label, the hint, the keywords or the group: "ro pe" finds "Roles and
 * permissions", and a book's code (its hint) finds the book, so "ctl" finds Choice Trade Links.
 */
export function matches(item: Pick<PickItem, 'label' | 'hint' | 'keywords' | 'group'>, query: string): boolean {
  const words = norm(query).split(' ').filter(Boolean);
  if (!words.length) return true;
  const hay = norm(`${item.label} ${item.hint ?? ''} ${item.keywords ?? ''} ${item.group ?? ''}`).split(/[\s/,()-]+/);
  return words.every((w) => hay.some((h) => h.startsWith(w)));
}

export function PickerDialog({ open, ...props }: Props) {
  if (!open) return null;
  return <OpenPicker {...props} />;
}

function OpenPicker({ title, placeholder = 'Type to find', items, onClose, footnote, search = byMatch }: Omit<Props, 'open'>) {
  const id = useId();
  const [query, setQuery] = useState('');
  const shown = useMemo(() => search(items, query), [items, query, search]);
  // The first row that is not the current one is highlighted (for the book list, the other book, so F3 then Enter switches);
  // a new search starts at the top again
  const [active, setActive] = useState(() => Math.max(0, shown.findIndex((i) => !i.current)));
  const list = useRef<HTMLUListElement>(null);
  const onQuery = (value: string) => {
    setQuery(value);
    setActive(0);
  };
  useEffect(() => {
    list.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const choose = (i: number) => {
    const item = shown[i];
    if (!item) return;
    onClose();
    item.onSelect();
  };

  return (
    <Dialog open title={title} size="sm" onClose={onClose}>
      <input
        data-autofocus
        role="combobox"
        aria-expanded="true"
        aria-controls={`${id}-list`}
        aria-activedescendant={shown[active] ? `${id}-${active}` : undefined}
        aria-label={title}
        className="input-lg"
        placeholder={placeholder}
        value={query}
        spellCheck={false}
        autoComplete="off"
        onChange={(e) => onQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') setActive((a) => Math.min(a + 1, shown.length - 1));
          else if (e.key === 'ArrowUp') setActive((a) => Math.max(a - 1, 0));
          else if (e.key === 'Home' && !query) setActive(0);
          else if (e.key === 'End' && !query) setActive(shown.length - 1);
          else if (e.key === 'Enter') choose(active);
          else if (e.key === 'Escape' && query) {
            e.stopPropagation(); // the first Esc clears the search, the next closes
            onQuery('');
          } else return;
          e.preventDefault();
        }}
      />
      <ul ref={list} id={`${id}-list`} role="listbox" aria-label={title} className="mt-3 max-h-[50vh] supports-[height:100dvh]:max-h-[50dvh] overflow-y-auto">
        {shown.length === 0 && <li className="px-3 py-6 text-center text-sm text-slate-500">Nothing matches "{query}". Try another word.</li>}
        {shown.map((item, i) => (
          <li
            key={item.key}
            id={`${id}-${i}`}
            data-index={i}
            role="option"
            aria-selected={i === active}
            onMouseEnter={() => setActive(i)}
            onMouseDown={(e) => e.preventDefault()} // keep focus in the field
            onClick={() => choose(i)}
            className={cx('flex cursor-default items-center justify-between gap-3 rounded-lg px-3 py-2 text-sm', i === active ? 'bg-brand-50 text-brand-900' : 'text-slate-700')}
          >
            <span className="min-w-0">
              <span className="block truncate font-medium">
                {item.parent && <span className="font-normal text-slate-500">{item.parent} › </span>}
                {item.label}
              </span>
              {item.hint && <span className="block truncate text-xs text-slate-500">{item.hint}</span>}
            </span>
            <span className="shrink-0 text-xs text-slate-400">{item.current ? 'In use' : item.group}</span>
          </li>
        ))}
      </ul>
      {footnote && <p className="mt-3 text-xs text-slate-500">{footnote}</p>}
    </Dialog>
  );
}
