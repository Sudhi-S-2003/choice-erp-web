// The one tooltip: a short label or the full text of something shortened, shown on hover (after a short pause), at once on
// keyboard focus, and on a tap for touch. Escape, leaving, scrolling or a tap elsewhere hides it. It is drawn in a layer of
// its own (position: fixed, kept 8 px inside the screen, flipped below when there is no room above), so a table's scroll
// box or a card's rounded corner never clips it. Never the only way to do something; essential text stays on screen.
// Use it, never a native `title` attribute: a title shows late, only to a mouse, in the system's own style. An icon-only
// control keeps its `aria-label` as its name; the tooltip describes it.
//
//   <Tooltip content="Switch book (F3)"><button …/></Tooltip>          a label for an icon or a short control
//   <OverflowText text={customer.name} className="font-medium" />       a shortened line; the whole of it on hover or focus
import { cloneElement, isValidElement, useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactElement, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

const GAP = 8;
const EDGE = 8;
const HOVER_DELAY_MS = 350;

type Side = 'top' | 'bottom';

interface Position {
  top: number;
  left: number;
  side: Side;
}

type Box = Pick<DOMRect, 'top' | 'bottom' | 'left' | 'width' | 'height'>;

/** Where the tooltip goes: above (or below) the anchor, centred on it, never closer than 8 px to the screen's edges. */
export function placeTooltip(anchor: Box, tip: Pick<Box, 'width' | 'height'>, prefer: Side, vw: number, vh: number): Position {
  const roomAbove = anchor.top - GAP - EDGE;
  const roomBelow = vh - anchor.bottom - GAP - EDGE;
  const side: Side = prefer === 'top' ? (tip.height <= roomAbove || roomAbove >= roomBelow ? 'top' : 'bottom') : tip.height <= roomBelow || roomBelow >= roomAbove ? 'bottom' : 'top';
  const top = side === 'top' ? anchor.top - GAP - tip.height : anchor.bottom + GAP;
  const left = Math.min(Math.max(anchor.left + anchor.width / 2 - tip.width / 2, EDGE), Math.max(vw - tip.width - EDGE, EDGE));
  return { top: Math.max(top, EDGE), left, side };
}

export interface TooltipProps {
  /** What it says. Nothing (null, '') shows nothing, so a caller can pass a value that may be empty. */
  content: ReactNode;
  /** One element that takes focus (a button or link), or any element when `focusable` makes the wrapper a Tab stop. */
  children: ReactNode;
  side?: Side;
  /** For text that is not a control: the wrapper becomes a Tab stop, so keyboard and touch can reach the tooltip. */
  focusable?: boolean;
  disabled?: boolean;
  /** The wrapper is a block (for a line of text that shortens) instead of an inline-flex span. */
  block?: boolean;
  /** The wrapper's classes. */
  className?: string;
  /** The wrapper's inline style (a bar segment's width). */
  style?: CSSProperties;
}

export function Tooltip({ content, children, side = 'top', focusable = false, disabled = false, block = false, className, style }: TooltipProps) {
  const id = useId();
  const anchor = useRef<HTMLSpanElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<Position | null>(null);
  const empty = content === null || content === undefined || content === '' || content === false;
  const active = open && !disabled && !empty;

  const clear = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  const show = useCallback((delay: number) => {
    clear();
    if (delay) timer.current = setTimeout(() => setOpen(true), delay);
    else setOpen(true);
  }, []);
  const hide = useCallback(() => {
    clear();
    setOpen(false);
    setPos(null);
  }, []);

  useLayoutEffect(() => {
    const at = anchor.current;
    if (!active || !at || !tip.current) return;
    const place = () => {
      if (at.isConnected && tip.current) setPos(placeTooltip(at.getBoundingClientRect(), tip.current.getBoundingClientRect(), side, document.documentElement.clientWidth, window.innerHeight));
    };
    // A dialog still moving into place (its entrance, index.css .dialog-motion) is the frame of anything fixed inside it
    // and moves the anchor: place the tooltip once it has settled (it stays hidden until then, a few hundred ms at most)
    const settling = at.closest('dialog')?.getAnimations?.() ?? [];
    if (!settling.length) {
      place();
      return;
    }
    let live = true;
    void Promise.allSettled(settling.map((a) => a.finished)).then(() => live && place());
    return () => {
      live = false;
    };
  }, [active, side, content]);

  // While shown: Escape, a scroll anywhere or a resize hides it; a tap outside hides it on touch
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') hide();
    };
    const onDown = (e: PointerEvent) => {
      if (anchor.current && !anchor.current.contains(e.target as Node)) hide();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('scroll', hide, true);
    window.addEventListener('resize', hide);
    document.addEventListener('pointerdown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', hide, true);
      window.removeEventListener('resize', hide);
      document.removeEventListener('pointerdown', onDown);
    };
  }, [active, hide]);

  useEffect(() => clear, []);

  // The control inside is described by the tooltip; a plain element is wrapped as it is
  const child = isValidElement(children) && !focusable ? cloneElement(children as ReactElement<{ 'aria-describedby'?: string }>, { 'aria-describedby': active ? id : undefined }) : children;

  return (
    <>
      <span
        ref={anchor}
        className={cx(block ? 'block min-w-0' : 'inline-flex', focusable && 'rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500', className)}
        style={style}
        tabIndex={focusable ? 0 : undefined}
        aria-describedby={focusable && active ? id : undefined}
        onPointerEnter={(e) => e.pointerType === 'mouse' && show(HOVER_DELAY_MS)}
        onPointerLeave={(e) => e.pointerType === 'mouse' && hide()}
        // A tap: touch has no hover, so a tap toggles it (a tap on a control also focuses it, which shows it)
        onPointerUp={(e) => {
          if (e.pointerType !== 'mouse' && focusable) {
            if (open) hide();
            else show(0);
          }
        }}
        onFocus={() => show(0)}
        onBlur={hide}
      >
        {child}
      </span>
      {active &&
        createPortal(
          <div
            ref={tip}
            id={id}
            role="tooltip"
            className="pointer-events-none fixed z-[70] max-w-[min(20rem,calc(100vw-16px))] break-words rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs font-medium leading-snug text-white shadow-lg"
            style={pos ? { top: pos.top, left: pos.left } : { top: -9999, left: -9999 }}
          >
            {content}
          </div>,
          // Inside a modal it belongs to the dialog (the page body is under the dialog's top layer)
          anchor.current?.closest('dialog') ?? document.body,
        )}
    </>
  );
}

/**
 * One line that shortens with "…" when there is no room, and shows the whole of `text` in the tooltip, only when it is
 * actually cut. A Tab stop only then, so keyboard and touch users can read the rest. `children` replaces what is drawn
 * (a figure with its own markup); `text` stays what the tooltip says.
 */
export function OverflowText({ text, children, className, style, side }: { text?: string | null; children?: ReactNode; className?: string; style?: CSSProperties; side?: Side }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [cut, setCut] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const check = () => setCut(el.scrollWidth > el.clientWidth + 1);
    check();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(check) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, [text, children]);
  const tip = cut && text ? text : null;
  return (
    <Tooltip content={tip} focusable={!!tip} side={side} block>
      <span ref={ref} className={cx('block truncate', className)} style={style}>
        {children ?? text}
      </span>
    </Tooltip>
  );
}
