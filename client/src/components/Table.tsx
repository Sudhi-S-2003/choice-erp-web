// The table pieces every table is built from, so they all look and behave alike (rule.md section 6). Each piece carries the
// visual standard; a screen adds only what is its own (a column's width, a cell's content).
//
//   <TableScroll label="Purchase orders" stickyFirst floatingHeader className="card">
//     <Table className="min-w-[880px]">
//       <THead tint="order">
//         <TH width="9rem">PO</TH>
//         <TH sort={sortOf('supplier')} onSort={() => sortBy('supplier')}>Supplier</TH>
//         <TH numeric width="10rem">Total</TH>
//       </THead>
//       <TBody>
//         {loading ? <TableLoading colSpan={3} /> : rows.length === 0 ? <TableEmpty colSpan={3} title="No purchase orders yet" /> : rows.map((p) => (
//           <TR key={p.id} onOpen={() => open(p)}>
//             <TD nowrap className="font-mono">{p.poNo}</TD>
//             <TD className="min-w-[12rem]">{p.supplier.name}</TD>
//             <TD numeric>{formatINR(p.grandTotal)}</TD>
//           </TR>
//         ))}
//       </TBody>
//       <TFoot>
//         <TD colSpan={2}>Total</TD>
//         <TD numeric>{formatINR(total)}</TD>
//       </TFoot>
//     </Table>
//   </TableScroll>
//
// The standard they hold:
// - Density: `normal` (40 px rows for a line of text) or `compact` (dense sheets, lines of a document), set once on Table.
//   Cells pad 12 px at the sides (16 px at the row's outer edges); `flush` drops a cell's padding for a cell that lays out
//   its own (a field in an entry grid). Padding is not overridden through `className`: pass `flush` and your own.
//   Text is `text-sm`; a size in Table's `className` (`text-xs` for a small sheet) replaces it.
// - The header (THead) is the `.table-head` band: small capitals, opaque, with a line under it, an optional tint
//   (`order`, `trip`, `alert`, `cash`). On a long list TableScroll floats a copy of it under the app's top bar.
// - Column widths that never move: give a TH a `width` (any CSS length) and the table gets a <colgroup> and a fixed
//   layout (index.css `table[data-layout='fixed']`), so a search or a filter that changes the rows cannot reshuffle the
//   columns. Columns without a width share what is left. Long text wraps inside its column; figures stay on one line, so
//   give a numeric column room for its longest figure. The widths are read from the TH written directly in THead (or
//   made by a .map there); `widths` on Table says them all at once instead.
// - Figures (`numeric` on TH and TD): right-aligned, tabular, on one line. `nowrap` keeps any other cell on one line
//   (document numbers, dates, badges); names, notes and addresses wrap (give them a `min-w-[12rem]`).
// - Sorting (TH `sort` + `onSort`), only where a screen already sorts: the header is a button with an arrow, and the
//   column says its order to screen readers (`aria-sort`). `nextSort()` gives the usual cycle.
// - Rows (TR): a light hover where there is a mouse; `selected` (the row the keyboard is on), `muted` (a disabled record),
//   `interactive` (pointer and keyboard ring) and `onOpen` (all of that, plus a Tab stop that Enter or Space opens:
//   components/rowAction.ts). Rows divide with a hairline (TBody). VirtualList rows work as they are: spread its
//   `measure` on a TR (`<TR {...measure}>`), and its spacer rows (`tableSpacer`) sit in the TBody between them.
// - Totals (TFoot): a line above, a light band, bold figures.
// - Nothing to show (TableEmpty): one row across every column with the shared EmptyState (or your own words). Loading
//   (TableLoading): the shared skeleton rows in one row across every column, announced to screen readers.
// Wide tables always sit in TableScroll (sideways scroll with edge shadows, `stickyFirst`, `floatingHeader`) and a
// filtered list's results in ResultsRegion (components/ResultsRegion.tsx); keyboard-first lists
// with phone cards use KeyTable, which is built from these.
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import {
  Children,
  createContext,
  forwardRef,
  isValidElement,
  useContext,
  type HTMLAttributes,
  type ReactElement,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type TableHTMLAttributes,
  type TdHTMLAttributes,
  type ThHTMLAttributes,
} from 'react';
import { EmptyState, type EmptyStateProps } from './EmptyState';
import { SkeletonRows } from './messages';
import { rowAction, ROW_FOCUS } from './rowAction';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

export type TableDensity = 'compact' | 'normal';
export type SortDirection = 'asc' | 'desc' | 'none';
export type CellAlign = 'left' | 'center' | 'right';
export type HeadTint = 'order' | 'trip' | 'alert' | 'cash';

/** The order after a click on a sortable header: none, then ascending, then descending, then ascending again. */
export const nextSort = (current: SortDirection | undefined): Exclude<SortDirection, 'none'> => (current === 'asc' ? 'desc' : 'asc');

/** `aria-sort`'s words for each order. */
export const ARIA_SORT = { asc: 'ascending', desc: 'descending', none: 'none' } as const satisfies Record<SortDirection, string>;

const Density = createContext<TableDensity>('normal');

/** Cell padding by density: 12 px at the sides, 16 px at the row's outer edges (8 and 12 when compact). */
const PAD: Record<TableDensity, { th: string; td: string }> = {
  normal: { th: 'px-3 py-2.5 first:pl-4 last:pr-4', td: 'px-3 py-2.5 first:pl-4 last:pr-4' },
  compact: { th: 'px-2 py-2 first:pl-3 last:pr-3', td: 'px-2 py-1.5 first:pl-3 last:pr-3' },
};

const ALIGN: Record<CellAlign, string> = { left: 'text-left', center: 'text-center', right: 'text-right' };

const TINT: Record<HeadTint, string> = { order: 'tint-order', trip: 'tint-trip', alert: 'tint-alert', cash: 'tint-cash' };

/** A cell's classes from its options (shared by TH and TD). */
function cellClass(density: TableDensity, kind: 'th' | 'td', { align, numeric, nowrap, flush }: CellOptions) {
  return cx(
    !flush && PAD[density][kind],
    numeric ? 'text-right tabular-nums whitespace-nowrap' : align && ALIGN[align],
    nowrap && 'whitespace-nowrap',
  );
}

interface CellOptions {
  /** Text alignment; `numeric` sets right. */
  align?: CellAlign;
  /** An amount, a count or a quantity: right-aligned, tabular figures, on one line. */
  numeric?: boolean;
  /** Keep on one line (document numbers, dates, badges). */
  nowrap?: boolean;
  /** No padding of its own (a cell that lays out its own content, such as a field in an entry grid). */
  flush?: boolean;
}

/** A column's width: any CSS length ('12rem', '18%', '160px'), or nothing for a share of what is left. */
export type ColumnWidth = string | undefined;

export interface TableProps extends TableHTMLAttributes<HTMLTableElement> {
  /** `normal` (default) or `compact` for dense sheets; every cell inside follows it. */
  density?: TableDensity;
  /** Every column's width, in order: a <colgroup> and a fixed layout. Default: the `width`s of the TH in THead. */
  widths?: readonly ColumnWidth[];
  /** The least each column without a width (the name: customer, item, supplier) may get. Default 12rem. */
  flexMin?: string;
}

/**
 * The least a fixed-layout table may be: its fixed columns plus `flexMin` for every column without a width, and never less than a
 * `min-w-[NNNpx]` the screen gives. 27 Nov 2026 (the owner's screenshot): a fixed layout never widens a column for its content,
 * so a hand-written minimum a little short left the name column ~140 px and long item names painted over the next column. The
 * table now works it out itself, for every list.
 */
export function fixedTableMin(cols: readonly ColumnWidth[], flexMin: string, className?: string): string {
  const fixed = cols.filter(Boolean) as string[];
  const flexible = cols.length - fixed.length;
  const parts = [...fixed, ...Array.from({ length: flexible }, () => flexMin)];
  const sum = parts.length === 1 ? parts[0] : `calc(${parts.join(' + ')})`;
  const own = /(?:^|\s)min-w-\[(\d+(?:\.\d+)?(?:px|rem))\]/.exec(className ?? '')?.[1];
  return own ? `max(${own}, ${sum})` : sum;
}

/** The `width`s of the header cells written in THead (one row), column by column; null when none has one. */
export function headWidths(children: ReactNode): ColumnWidth[] | null {
  for (const child of Children.toArray(children)) {
    if (!isValidElement(child) || child.type !== THead) continue;
    const head = child.props as THeadProps;
    if (head.multiRow) return null;
    const widths: ColumnWidth[] = [];
    for (const cell of Children.toArray(head.children)) {
      if (!isValidElement(cell) || cell.type !== TH) continue;
      const { width, colSpan = 1 } = (cell as ReactElement<THProps>).props;
      // A header over several columns cannot say how its width splits: those columns share
      widths.push(colSpan > 1 ? undefined : width);
      for (let i = 1; i < colSpan; i++) widths.push(undefined);
    }
    return widths.some(Boolean) ? widths : null;
  }
  return null;
}

/** Whether classes set a text size of their own (`text-xs`, `sm:text-sm`, `!text-xs`); colours like `text-slate-600` do not. */
export const ownTextSize = (className?: string) => /(^|\s)([\w-]+:)*!?text-(xs|sm|base|lg|xl|\[[^\]]+\])(\s|$)/.test(className ?? '');

/**
 * The table itself: full width, body text size. Give it a `min-w-[...]` inside a TableScroll so columns never squash.
 * With column widths (TH `width`, or `widths`) it lays out from a <colgroup>, so the rows cannot move the columns.
 */
export const Table = forwardRef<HTMLTableElement, TableProps>(function Table({ density = 'normal', widths, flexMin = '12rem', className, children, style, ...rest }, ref) {
  const cols = widths && widths.some(Boolean) ? widths : headWidths(children);
  // A size in `className` (`text-xs` for a small sheet) replaces the body size: both on one element, Tailwind's order
  // would let text-sm win whatever was written
  const size = ownTextSize(className) ? undefined : 'text-sm';
  // A fixed layout gets the minimum its columns need (see fixedTableMin): the name column never squeezed under its content
  const computed = cols ? fixedTableMin(cols, flexMin, className) : undefined;
  // A minimum given in `style` (KeyTable's `minWidth`) counts too: the larger of the two
  const given = style?.minWidth;
  const minWidth = computed && given != null ? `max(${typeof given === 'number' ? `${given}px` : given}, ${computed})` : computed;
  return (
    <Density.Provider value={density}>
      <table ref={ref} data-density={density} data-layout={cols ? 'fixed' : undefined} className={cx('w-full', size, className)} style={minWidth ? { ...style, minWidth } : style} {...rest}>
        {cols && (
          <colgroup>
            {cols.map((w, i) => (
              <col key={i} style={w ? { width: w } : undefined} />
            ))}
          </colgroup>
        )}
        {children}
      </table>
    </Density.Provider>
  );
});

export interface THeadProps extends HTMLAttributes<HTMLTableSectionElement> {
  /** A type tint for the band (orders, trips, problems, cash), as the list's rows are tinted. */
  tint?: HeadTint;
  /** The children are whole rows (`<tr>`s) instead of the cells of one header row. */
  multiRow?: boolean;
}

/** The header band. Its children are the header cells (TH) of one row, wrapped in the row for you. */
export function THead({ tint, multiRow = false, className, children, ...rest }: THeadProps) {
  return (
    <thead className={cx('table-head', tint && TINT[tint], className)} {...rest}>
      {multiRow ? children : <tr>{children}</tr>}
    </thead>
  );
}

export interface THProps extends Omit<ThHTMLAttributes<HTMLTableCellElement>, 'align' | 'width'>, CellOptions {
  /** This column's order, where the screen sorts by it: `aria-sort` says it, an arrow shows it. */
  sort?: SortDirection;
  /** Makes the header a button that changes the order (the screen keeps the order and passes `sort` back). */
  onSort?: () => void;
  /** The column's width (any CSS length): the table then keeps every column's width, whatever rows it shows. */
  width?: string;
}

/** A column header (`scope="col"` unless you say otherwise). */
export function TH({ align, numeric, nowrap, flush, sort, onSort, width, style, className, children, ...rest }: THProps) {
  const density = useContext(Density);
  const Arrow = sort === 'asc' ? ArrowUp : sort === 'desc' ? ArrowDown : ArrowUpDown;
  const arrow = sort !== undefined && <Arrow aria-hidden="true" className={cx('h-3.5 w-3.5 shrink-0', sort === 'none' ? 'text-slate-300' : 'text-slate-600')} />;
  return (
    <th
      scope="col"
      aria-sort={sort ? ARIA_SORT[sort] : undefined}
      className={cx('table-th', cellClass(density, 'th', { align, numeric, nowrap, flush }), className)}
      style={width ? { width, ...style } : style}
      {...rest}
    >
      {onSort ? (
        <button
          type="button"
          onClick={onSort}
          // The header's own look (small capitals) carried into the button; the arrow sits on the figures' side of a
          // numeric column's label, so the label stays lined up with the figures under it
          className={cx(
            '-mx-1 inline-flex items-center gap-1 rounded px-1 font-semibold uppercase tracking-wider transition-colors duration-fast ease-standard hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 [@media(pointer:coarse)]:min-h-[44px]',
            sort && sort !== 'none' && 'text-slate-700',
          )}
        >
          {numeric && arrow}
          {children}
          {!numeric && arrow}
        </button>
      ) : (
        children
      )}
    </th>
  );
}

export type TBodyProps = HTMLAttributes<HTMLTableSectionElement>;

/** The rows, divided by a hairline. The ref reaches the <tbody> (KeyTable finds its rows there). */
export const TBody = forwardRef<HTMLTableSectionElement, TBodyProps>(function TBody({ className, ...rest }, ref) {
  return <tbody ref={ref} className={cx('divide-y divide-slate-100', className)} {...rest} />;
});

export interface TRProps extends HTMLAttributes<HTMLTableRowElement> {
  /** The row the keyboard is on, or the chosen one: a brand tint (also on a pinned first cell). Visual only; set
   *  `aria-selected` yourself where the table's role takes it. */
  selected?: boolean;
  /** A disabled or finished record: grey text. */
  muted?: boolean;
  /** A click on the row does something: the pointer, and the keyboard ring if it takes focus. */
  interactive?: boolean;
  /** Opens the row's record: click, and a Tab stop that Enter or Space opens (rowAction); implies `interactive`. */
  onOpen?: () => void;
  /** The light hover tint (where there is a mouse). On by default; off for a sheet that is only read. */
  hover?: boolean;
  /** Part of the row above (a note under a document line): no hairline between them. */
  joined?: boolean;
}

/** A body row. The ref reaches the <tr> (VirtualList measures it: `<TR {...measure}>`). */
export const TR = forwardRef<HTMLTableRowElement, TRProps>(function TR({ selected = false, muted = false, interactive = false, onOpen, hover = true, joined = false, className, onClick, onKeyDown, ...rest }, ref) {
  const action = onOpen ? rowAction(onOpen) : null;
  return (
    <tr
      ref={ref}
      tabIndex={action ? action.tabIndex : undefined}
      {...rest}
      data-selected={selected || undefined}
      onClick={
        onClick || action
          ? (e: MouseEvent<HTMLTableRowElement>) => {
              onClick?.(e);
              if (action && !e.defaultPrevented) action.onClick();
            }
          : undefined
      }
      onKeyDown={
        onKeyDown || action
          ? (e: KeyboardEvent<HTMLTableRowElement>) => {
              onKeyDown?.(e);
              if (action && !e.defaultPrevented) action.onKeyDown(e);
            }
          : undefined
      }
      className={cx(
        (interactive || action) && cx('cursor-pointer', ROW_FOCUS),
        selected ? 'bg-brand-50' : hover && 'hover:bg-slate-50',
        muted && 'text-slate-400',
        // TBody's divide-y outranks a plain border-t-0, so this one is marked important
        joined && '!border-t-0',
        className,
      )}
    />
  );
});

export type TDProps = Omit<TdHTMLAttributes<HTMLTableCellElement>, 'align'> & CellOptions;

/** A body (or totals) cell. */
export function TD({ align, numeric, nowrap, flush, className, ...rest }: TDProps) {
  const density = useContext(Density);
  return <td className={cx(cellClass(density, 'td', { align, numeric, nowrap, flush }), className)} {...rest} />;
}

export interface TFootProps extends HTMLAttributes<HTMLTableSectionElement> {
  /** The children are whole rows (`<tr>`s) instead of the cells of one totals row. */
  multiRow?: boolean;
}

/** The totals: a line above, a light opaque band, bold figures. Its children are the cells (TD) of one row. */
export function TFoot({ multiRow = false, className, children, ...rest }: TFootProps) {
  return (
    <tfoot className={cx('table-foot', className)} {...rest}>
      {multiRow ? children : <tr>{children}</tr>}
    </tfoot>
  );
}

export interface TableEmptyProps extends Partial<EmptyStateProps> {
  /** How many columns the table has (the row spans them all). */
  colSpan: number;
  /** Your own words or element in place of the shared EmptyState. */
  children?: ReactNode;
}

/**
 * The row a table shows when it has nothing: the shared EmptyState (compact, inside the table) with your title, why it is
 * empty and the next step, or your own `children`. A failed read is not empty: show LoadFailed instead (messages.tsx).
 */
export function TableEmpty({ colSpan, children, title = 'Nothing to show', compact = true, ...empty }: TableEmptyProps) {
  const density = useContext(Density);
  return (
    <tr>
      <td colSpan={colSpan} className={children === undefined ? 'p-0' : cx(PAD[density].td, 'py-8 text-center text-sm text-slate-500')}>
        {children ?? <EmptyState title={title} compact={compact} {...empty} />}
      </td>
    </tr>
  );
}

export interface TableLoadingProps {
  /** How many columns the table has (the row spans them all). */
  colSpan: number;
  /** How many skeleton rows (default 8). */
  rows?: number;
  /** How many bars per skeleton row (default: the column count). */
  columns?: number;
  /** What screen readers hear. */
  label?: string;
}

/** The rows' shape while the first page loads: the shared skeleton rows, in one row across every column. */
export function TableLoading({ colSpan, rows = 8, columns, label = 'Loading the list…' }: TableLoadingProps) {
  return (
    <tr aria-busy="true">
      <td colSpan={colSpan} className="p-0">
        <span role="status" className="sr-only">
          {label}
        </span>
        <SkeletonRows rows={rows} columns={columns ?? colSpan} />
      </td>
    </tr>
  );
}
