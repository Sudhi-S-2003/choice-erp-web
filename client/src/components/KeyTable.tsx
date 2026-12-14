// A list people work through by keyboard or mouse, the same way (rule.md, section 2): Tab to the table, Up and Down move
// the highlighted row, Home and End jump, Enter or Space opens it (as on every other table's rows, components/rowAction.ts);
// a click or tap opens it too. The row keys are handled here, not by the global engine, so Enter on a focused button
// elsewhere still presses that button. (Alt+Enter for a row's actions was never given to any list and was taken out on
// 20 Nov 2026, so the key sheet lists only keys that work.)
//
// Below 768 px the same rows show as a stack of cards instead (no sideways scrolling on a phone): the title column on
// top, every other column as a label and its value. Each card is one Tab stop; Enter or Space opens it, a tap opens it. Columns' classNames are the table's alone (one-line cells, widths). No column is hidden at
// any width and no cell cuts its text: long text wraps (give it `md:min-w-[...]` inside the cell, so the phone card is
// not forced wider), and a table wider than the window scrolls sideways in its TableScroll box.
//
// The table is drawn with the shared table pieces (components/Table.tsx: THead, TH, TBody, TR, TD, TFoot), so it looks like
// every other table. `footer` adds a totals row, keyed by column: `footer={{ name: 'Total', amount: formatINR(sum) }}` gives
// the table a totals row (each value under its column, figures aligned as the column's) and the phone a totals card.
// `Column.width` keeps the columns where they are while the rows change; `region` gives a filtered list ResultsRegion; the
// header floats under the app's top bar on a long list (TableScroll), and a row brought into view by the keys stops below it.
import { memo, useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useKeys } from '../keyboard/useKeys';
import { SkeletonRows } from './messages';
import { ResultsRegion } from './ResultsRegion';
import { Table, TBody, TD, TFoot, TH, THead, TR } from './Table';
import { TableScroll } from './TableScroll';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

export interface Column<T> {
  key: string;
  header: ReactNode;
  cell: (row: T) => ReactNode;
  className?: string;
  /** Amounts and counts: right-aligned, tabular figures. */
  numeric?: boolean;
  /**
   * The column's width (any CSS length: '12rem', '18%'). With widths the table keeps every column where it is whatever
   * rows a search or a filter brings (a <colgroup>, fixed layout); columns without one share what is left.
   */
  width?: string;
  /** On the phone cards: `title` heads the card (else the first column does), `hide` leaves it off. */
  mobile?: 'title' | 'hide';
}

interface Props<T> {
  label: string;
  rows: readonly T[] | undefined;
  columns: readonly Column<T>[];
  rowKey: (row: T) => string;
  onOpen?: (row: T) => void;
  loading?: boolean;
  empty?: ReactNode;
  /** A muted row (a disabled account). */
  muted?: (row: T) => boolean;
  /** The phone card's content, when the default (title column, then label and value pairs) does not suit. */
  renderCard?: (row: T) => ReactNode;
  /** A totals row, by column key: each value shows under its column (a phone shows them on a totals card). */
  footer?: Readonly<Partial<Record<string, ReactNode>>>;
  /**
   * A list that filters or searches: its skeleton, its empty message and its rows all take the same place
   * (ResultsRegion), so a shorter result never pulls the page up under the filter bar.
   */
  region?: boolean;
  /**
   * The narrowest the table may get on a wide screen (a CSS length, e.g. '56rem'): with `Column.width`s, the column left
   * without one takes the rest, and below this the box scrolls sideways instead of squeezing that column to nothing.
   */
  minWidth?: string;
  /**
   * The first column (the registration, the document number) stays in view while the rest scrolls sideways (TableScroll's
   * `stickyFirst`). 13 Dec 2026, the owner's screenshot of Vehicles: scrolled to the papers, the registration was gone.
   */
  stickyFirst?: boolean;
}

function KeyTableInner<T>({ label, rows, columns, rowKey, onOpen, loading, empty, muted, renderCard, footer, region = false, minWidth, stickyFirst = false }: Props<T>) {
  const id = useId();
  const [active, setActive] = useState(0);
  const body = useRef<HTMLTableSectionElement>(null);
  const count = rows?.length ?? 0;

  // A new page or filter: back to the first row, and never past the end
  useEffect(() => setActive((a) => (a >= count ? Math.max(count - 1, 0) : a)), [count]);
  useEffect(() => {
    body.current?.querySelector<HTMLElement>(`[data-row="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  // Listed in the help overlay (F1); the keys themselves are handled below, while the table has focus. Opening is listed
  // only where rows open (a vehicle's workshop history does not)
  useKeys('List', [{ id: 'rowMove', run: () => false }, ...(onOpen ? [{ id: 'rowOpen' as const, run: () => false }] : [])]);

  const onKeyDown = (e: KeyboardEvent<HTMLTableElement>) => {
    if (!count) return;
    const row = rows![active];
    if (e.key === 'ArrowDown') setActive((a) => Math.min(a + 1, count - 1));
    else if (e.key === 'ArrowUp') setActive((a) => Math.max(a - 1, 0));
    else if (e.key === 'Home') setActive(0);
    else if (e.key === 'End') setActive(count - 1);
    else if ((e.key === 'Enter' || e.key === ' ') && !e.altKey && !e.ctrlKey && !e.metaKey && onOpen) onOpen(row);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  const place = (node: ReactNode) => (region ? <ResultsRegion>{node}</ResultsRegion> : node);
  if (loading && !rows) {
    return (
      <>
        {place(
          <div className="card overflow-hidden" aria-busy="true" aria-label={label}>
            <SkeletonRows rows={8} columns={columns.length} />
          </div>,
        )}
      </>
    );
  }
  if (!count) return <>{place(empty)}</>;

  const titleColumn = columns.find((c) => c.mobile === 'title') ?? columns[0];
  const detailColumns = columns.filter((c) => c !== titleColumn && c.mobile !== 'hide');
  const totals = footer && columns.some((c) => footer[c.key] !== undefined) ? footer : null;
  const onCardKey = (e: KeyboardEvent<HTMLDivElement>, row: T) => {
    if ((e.key === 'Enter' || e.key === ' ') && !e.altKey && onOpen) onOpen(row);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <>
      {place(
        <>
          <ul className="space-y-2 md:hidden" aria-label={label} aria-busy={loading || undefined}>
            {rows!.map((row) => (
              <li key={rowKey(row)}>
                <div
                  role={onOpen ? 'button' : undefined}
                  tabIndex={onOpen ? 0 : undefined}
                  onClick={onOpen ? () => onOpen(row) : undefined}
                  onKeyDown={onOpen ? (e) => onCardKey(e, row) : undefined}
                  className={cx(
                    'card block min-h-[48px] p-4 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500',
                    onOpen && 'cursor-pointer active:bg-slate-50',
                    muted?.(row) && 'text-slate-400',
                  )}
                >
                  {renderCard ? (
                    renderCard(row)
                  ) : (
                    <>
                      {titleColumn && <div className="min-w-0 break-words font-medium text-slate-900">{titleColumn.cell(row)}</div>}
                      {detailColumns.length > 0 && (
                        <dl className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5">
                          {detailColumns.map((c) => (
                            <div key={c.key} className="contents">
                              <dt className="text-xs text-slate-500">{c.header}</dt>
                              <dd className={cx('min-w-0 break-words text-right', c.numeric && 'tabular-nums')}>{c.cell(row)}</dd>
                            </div>
                          ))}
                        </dl>
                      )}
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
          {totals && (
            // The totals on a phone: the title column's words on top (usually "Total"), then each column's figure
            <div role="group" aria-label={`${label}: totals`} className="card mt-2 bg-slate-50 p-4 text-sm font-semibold text-slate-900 md:hidden">
              {titleColumn && totals[titleColumn.key] !== undefined && <div className="min-w-0 break-words">{totals[titleColumn.key]}</div>}
              <dl className="mt-1 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 empty:hidden">
                {columns
                  .filter((c) => c !== titleColumn && totals[c.key] !== undefined)
                  .map((c) => (
                    <div key={c.key} className="contents">
                      <dt className="text-xs font-normal text-slate-500">{c.header}</dt>
                      <dd className={cx('min-w-0 break-words text-right', c.numeric && 'tabular-nums')}>{totals[c.key]}</dd>
                    </div>
                  ))}
              </dl>
            </div>
          )}
          <TableScroll label={label} className="card hidden md:block" focusable={false} floatingHeader stickyFirst={stickyFirst}>
            <Table
              tabIndex={0}
              aria-label={label}
              aria-activedescendant={`${id}-${active}`}
              aria-busy={loading || undefined}
              onKeyDown={onKeyDown}
              style={minWidth ? { minWidth } : undefined}
              className="focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500"
            >
              <THead>
                {columns.map((c) => (
                  <TH key={c.key} numeric={c.numeric} width={c.width} className={c.className}>
                    {c.header}
                  </TH>
                ))}
              </THead>
              <TBody ref={body}>
                {rows!.map((row, i) => (
                  <TR
                    key={rowKey(row)}
                    id={`${id}-${i}`}
                    data-row={i}
                    aria-selected={i === active}
                    selected={i === active}
                    interactive={!!onOpen}
                    muted={muted?.(row)}
                    onClick={() => {
                      setActive(i);
                      onOpen?.(row);
                    }}
                  >
                    {columns.map((c) => (
                      <TD key={c.key} numeric={c.numeric} className={c.className}>
                        {c.cell(row)}
                      </TD>
                    ))}
                  </TR>
                ))}
              </TBody>
              {totals && (
                <TFoot>
                  {columns.map((c) => (
                    <TD key={c.key} numeric={c.numeric} className={c.className}>
                      {totals[c.key]}
                    </TD>
                  ))}
                </TFoot>
              )}
            </Table>
          </TableScroll>
        </>,
      )}
    </>
  );
}

/** Memoised: a parent re-render with the same rows and columns does not redraw every row. */
export const KeyTable = memo(KeyTableInner) as typeof KeyTableInner;
