// A list people work through by keyboard or mouse, the same way (rule.md, section 2): Tab to the table, Up and Down move
// the highlighted row, Home and End jump, Enter opens it, Alt+Enter opens its actions; a click or tap opens it too. The
// row keys are handled here, not by the global engine, so Enter on a focused button elsewhere still presses that button.
import { memo, useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useKeys } from '../keyboard/useKeys';
import { SkeletonRows } from './messages';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

export interface Column<T> {
  key: string;
  header: ReactNode;
  cell: (row: T) => ReactNode;
  className?: string;
  /** Amounts and counts: right-aligned, tabular figures. */
  numeric?: boolean;
}

interface Props<T> {
  label: string;
  rows: readonly T[] | undefined;
  columns: readonly Column<T>[];
  rowKey: (row: T) => string;
  onOpen?: (row: T) => void;
  onActions?: (row: T) => void;
  loading?: boolean;
  empty?: ReactNode;
  /** A muted row (a disabled account). */
  muted?: (row: T) => boolean;
}

function KeyTableInner<T>({ label, rows, columns, rowKey, onOpen, onActions, loading, empty, muted }: Props<T>) {
  const id = useId();
  const [active, setActive] = useState(0);
  const body = useRef<HTMLTableSectionElement>(null);
  const count = rows?.length ?? 0;

  // A new page or filter: back to the first row, and never past the end
  useEffect(() => setActive((a) => (a >= count ? Math.max(count - 1, 0) : a)), [count]);
  useEffect(() => {
    body.current?.querySelector<HTMLElement>(`[data-row="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  // Listed in the help overlay (F1); the keys themselves are handled below, while the table has focus
  useKeys('List', [
    { id: 'rowMove', run: () => false },
    { id: 'rowOpen', run: () => false },
    ...(onActions ? [{ id: 'rowActions' as const, run: () => false }] : []),
  ]);

  const onKeyDown = (e: KeyboardEvent<HTMLTableElement>) => {
    if (!count) return;
    const row = rows![active];
    if (e.key === 'ArrowDown') setActive((a) => Math.min(a + 1, count - 1));
    else if (e.key === 'ArrowUp') setActive((a) => Math.max(a - 1, 0));
    else if (e.key === 'Home') setActive(0);
    else if (e.key === 'End') setActive(count - 1);
    else if (e.key === 'Enter' && e.altKey && onActions) onActions(row);
    else if (e.key === 'Enter' && !e.altKey && onOpen) onOpen(row);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  if (loading && !rows) {
    return (
      <div className="card overflow-hidden" aria-busy="true" aria-label={label}>
        <SkeletonRows rows={8} columns={columns.length} />
      </div>
    );
  }
  if (!count) return <>{empty}</>;

  return (
    <div className="card overflow-x-auto">
      <table
        tabIndex={0}
        aria-label={label}
        aria-activedescendant={`${id}-${active}`}
        aria-busy={loading || undefined}
        onKeyDown={onKeyDown}
        className="w-full text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500"
      >
        <thead>
          <tr className="table-head">
            {columns.map((c) => (
              <th key={c.key} scope="col" className={cx('px-4 py-2.5 text-left', c.numeric && 'text-right', c.className)}>
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody ref={body} className="divide-y divide-slate-100">
          {rows!.map((row, i) => (
            <tr
              key={rowKey(row)}
              id={`${id}-${i}`}
              data-row={i}
              aria-selected={i === active}
              onClick={() => {
                setActive(i);
                onOpen?.(row);
              }}
              className={cx('h-10', onOpen && 'cursor-pointer', i === active ? 'bg-brand-50/70' : 'hover:bg-slate-50', muted?.(row) && 'text-slate-400')}
            >
              {columns.map((c) => (
                <td key={c.key} className={cx('px-4 py-2', c.numeric && 'text-right tabular-nums', c.className)}>
                  {c.cell(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Memoised: a parent re-render with the same rows and columns does not redraw every row. */
export const KeyTable = memo(KeyTableInner) as typeof KeyTableInner;
