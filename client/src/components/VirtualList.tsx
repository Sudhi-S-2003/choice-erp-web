// Long registers (purchase orders, receiving notes, bills, payments, a supplier's ledger) render only the rows in view,
// with TanStack Virtual. Short lists render whole: below VIRTUAL_FROM rows nothing is measured, so small screens and
// printing behave as plain tables. Rows keep their own markup (a table row or a card); the list adds a spacer above and
// below for the rows out of view, so a table keeps its columns and its header.
//
// What scrolls (20 Nov 2026): the page. A register's box (TableScroll's, or the phone's card box) no longer has a height
// of its own, so it never scrolls down: the list follows the window (TanStack's window virtualizer), with `scrollMargin`
// set to where the rows start on the page, measured from `scrollRef` (the box) after every render, so a banner or a filter
// row appearing above the list keeps the right rows on screen. A box that does have a bounded height and scrolls (a
// screen that still sets its own, such as the reports table) keeps the box virtualizer, as before.
import { useVirtualizer, useWindowVirtualizer, type Virtualizer } from '@tanstack/react-virtual';
import { Fragment, useId, useLayoutEffect, useState, type ReactNode, type RefObject } from 'react';

/** Lists shorter than this render every row. */
export const VIRTUAL_FROM = 60;

/** Spread on each row's outer element so its real height is measured (rows of different heights). */
export interface RowMeasure {
  ref?: (el: Element | null) => void;
  'data-index'?: number;
  /** Which list the row belongs to: VirtualList finds where its rows start on the page by it. */
  'data-virtual-row'?: string;
}

interface VirtualListProps<T> {
  rows: readonly T[];
  /** The register's box: where the rows sit (and, if it has a bounded height of its own, what scrolls). */
  scrollRef: RefObject<HTMLElement | null>;
  /** A row's usual height in px; real heights are measured as rows appear. */
  estimate: number;
  getKey: (row: T) => string;
  children: (row: T, measure: RowMeasure) => ReactNode;
  /** Fills the height of the rows out of view: tableSpacer(columns) in a tbody, blockSpacer in a list. */
  spacer: (height: number) => ReactNode;
}

export function VirtualList<T>(p: VirtualListProps<T>) {
  if (p.rows.length < VIRTUAL_FROM) return <>{p.rows.map((r) => <Fragment key={p.getKey(r)}>{p.children(r, {})}</Fragment>)}</>;
  return <Virtualized {...p} />;
}

/** True when the box scrolls down on its own: a bounded height and overflow that scrolls. */
export function scrollsOnItsOwn(style: Pick<CSSStyleDeclaration, 'overflowY' | 'maxHeight' | 'height'>, box: Pick<HTMLElement, 'scrollHeight' | 'clientHeight'>): boolean {
  const overflows = style.overflowY === 'auto' || style.overflowY === 'scroll';
  const bounded = style.maxHeight !== 'none' || box.scrollHeight > box.clientHeight + 1;
  return overflows && bounded;
}

function Virtualized<T>(p: VirtualListProps<T>) {
  // Decided once the box is on the page (a layout effect: before the first paint, so no frame shows the wrong rows)
  const [mode, setMode] = useState<'window' | 'box' | null>(null);
  useLayoutEffect(() => {
    const box = p.scrollRef.current;
    setMode(box && scrollsOnItsOwn(getComputedStyle(box), box) ? 'box' : 'window');
  }, [p.scrollRef]);
  if (mode === 'box') return <InBox {...p} />;
  if (mode === 'window') return <InWindow {...p} />;
  // The first render, before the box is measured: the first screenful, as a plain list would show it
  return <>{p.rows.slice(0, 20).map((r) => <Fragment key={p.getKey(r)}>{p.children(r, {})}</Fragment>)}</>;
}

function InBox<T>({ rows, scrollRef, estimate, getKey, children, spacer }: VirtualListProps<T>) {
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => estimate,
    overscan: 10,
    getItemKey: (i) => getKey(rows[i]),
  });
  return <Rows virtualizer={virtualizer} rows={rows} margin={0} spacer={spacer} render={children} />;
}

function InWindow<T>({ rows, scrollRef, estimate, getKey, children, spacer }: VirtualListProps<T>) {
  const id = useId();
  const [margin, setMargin] = useState(0);
  // Where the rows start on the page: the element holding them (the tbody or the card list), else the box. Measured when
  // the rows change, and whenever the page changes height or the window its size (a banner or a filter row appearing
  // above the list moves it); a hidden list (the phone's while the table shows) is left alone.
  useLayoutEffect(() => {
    const measure = () => {
      const box = scrollRef.current;
      if (!box || !box.getClientRects().length) return;
      const first = box.querySelector(`[data-virtual-row="${CSS.escape(id)}"]`);
      const start = (first?.parentElement ?? box).getBoundingClientRect().top + window.scrollY;
      const next = Math.max(0, Math.round(start));
      setMargin((m) => (Math.abs(m - next) > 1 ? next : m));
    };
    measure();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    ro?.observe(document.documentElement);
    window.addEventListener('resize', measure);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [rows, scrollRef, id]);
  const virtualizer = useWindowVirtualizer({
    count: rows.length,
    estimateSize: () => estimate,
    overscan: 10,
    getItemKey: (i) => getKey(rows[i]),
    scrollMargin: margin,
  });
  return <Rows virtualizer={virtualizer} rows={rows} margin={margin} spacer={spacer} render={children} tag={id} />;
}

/** The rows in view between two spacers. Item positions include `margin` (the list's start on the page); the total does not. */
function Rows<T, S extends Element | Window>({ virtualizer, rows, margin, spacer, render, tag }: { virtualizer: Virtualizer<S, Element>; rows: readonly T[]; margin: number; spacer: (height: number) => ReactNode; render: (row: T, measure: RowMeasure) => ReactNode; tag?: string }) {
  const items = virtualizer.getVirtualItems();
  const top = items.length ? items[0].start - margin : 0;
  const bottom = virtualizer.getTotalSize() - (items.length ? items[items.length - 1].end - margin : 0);
  return (
    <>
      {top > 0 && spacer(top)}
      {items.map((v) => (
        <Fragment key={v.key}>{render(rows[v.index], { ref: virtualizer.measureElement, 'data-index': v.index, 'data-virtual-row': tag })}</Fragment>
      ))}
      {bottom > 0 && spacer(bottom)}
    </>
  );
}

/** The spacer for a table body: one empty row across every column. */
export const tableSpacer = (columns: number) => (height: number) => (
  <tr aria-hidden="true" style={{ height }}>
    <td colSpan={columns} className="p-0" />
  </tr>
);

/** The spacer for a list of cards. */
export const blockSpacer = (height: number) => <div aria-hidden="true" style={{ height }} />;

/**
 * Kept for the registers that pass it as their box's classes: nothing now. Their boxes used to be as tall as the window and
 * scroll on their own, next to the page's scrollbar; the page scrolls now (VirtualList follows the window, and the table's
 * header floats: components/TableScroll.tsx).
 */
export const SCROLL_BOX = '';
