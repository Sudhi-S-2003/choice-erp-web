// Inline SVG charts for the management dashboard (no chart library). Marks follow the dataviz
// specs: bars ≤ 24px with a 4px rounded data end, 2px surface gaps between stacked segments,
// hairline grid, values in text tokens, and a hover tooltip on every bar.
import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { cx } from '../../components/ui';
import { formatINR, formatINRCompact } from '../../lib/format';

export interface Series {
  key: string;
  label: string;
  color: string;
}

/** Clean axis maximum: 1 / 2 / 2.5 / 5 × 10ⁿ above the data. */
function niceMax(v: number) {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  return ([1, 2, 2.5, 5, 10].map((m) => m * p).find((m) => m >= v) ?? 10 * p);
}

const H = 220;
const PAD = { l: 52, r: 8, t: 8, b: 26 };
/** The room a day's label takes ("13 Dec"): with narrower days, only every second, third… day is named, the last always. */
const LABEL_ROOM = 44;

/** Stacked columns over days (one stack per day, one segment per series). */
export function StackedColumns({
  data,
  series,
  xLabel,
  onSelect,
}: {
  data: { key: string; values: Record<string, number>; total: number; tooltip: ReactNode }[];
  series: Series[];
  xLabel: (key: string) => string;
  onSelect?: (key: string) => void;
}) {
  // Drawn at the width it has, never scaled: its words stay readable on a phone
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(640);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => el.clientWidth > 0 && setW(el.clientWidth);
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  const [hover, setHover] = useState<number | null>(null);
  // Touch has no hover: the first tap on a day shows its figures, a second tap opens it
  const lastPointer = useRef<string>('mouse');
  const most = Math.max(0, ...data.map((d) => d.total));
  const max = niceMax(most);
  // The chart is one Tab stop: Left and Right move between days, Enter opens one, Escape hides the figures
  const onKey = (e: KeyboardEvent<SVGSVGElement>) => {
    if (!data.length) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      setHover((h) => Math.min(Math.max((h ?? (e.key === 'ArrowRight' ? -1 : data.length)) + (e.key === 'ArrowRight' ? 1 : -1), 0), data.length - 1));
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      setHover(e.key === 'Home' ? 0 : data.length - 1);
    } else if (e.key === 'Enter' && hover != null) onSelect?.(data[hover].key);
    else if (e.key === 'Escape' && hover != null) {
      // Taken here, so the same press does not also go back a screen (the shell's Esc); with no day shown it does
      e.preventDefault();
      setHover(null);
    }
  };
  const plotW = W - PAD.l - PAD.r;
  const plotH = H - PAD.t - PAD.b;
  const slot = plotW / Math.max(1, data.length);
  const nth = Math.ceil(LABEL_ROOM / slot);
  const bar = Math.min(24, slot * 0.6);
  const y = (v: number) => PAD.t + plotH - (v / max) * plotH;
  // No sale on any day: the base line alone, never a scale of parts of a rupee
  const ticks = most > 0 ? [0, 0.25, 0.5, 0.75, 1].map((f) => f * max) : [0];

  return (
    <div ref={box} className="relative">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-auto w-full rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
        role="img"
        aria-label={`Daily sales by customer type. Use the left and right arrow keys to read each day${onSelect ? ', Enter to open it' : ''}.`}
        tabIndex={0}
        onKeyDown={onKey}
        onBlur={() => setHover(null)}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} stroke={t === 0 ? '#cdd6d9' : '#ecf5f9'} strokeWidth={1} />
            <text x={PAD.l - 8} y={y(t) + 3.5} textAnchor="end" className="fill-slate-400 text-[11px] tabular-nums">
              {formatINRCompact(t)}
            </text>
          </g>
        ))}
        {data.map((d, i) => {
          const x = PAD.l + slot * i + (slot - bar) / 2;
          let base = 0;
          const segs = series.filter((s) => (d.values[s.key] ?? 0) > 0);
          return (
            <g key={d.key}>
              {segs.map((s, si) => {
                const v = d.values[s.key];
                const top = si === segs.length - 1;
                const y0 = y(base);
                const y1 = y(base + v);
                base += v;
                // 2px surface gap between stacked segments; only the top segment gets the rounded end.
                const h = Math.max(0, y0 - y1 - (si > 0 ? 2 : 0));
                const yTop = y1;
                const r = top ? Math.min(4, h) : 0;
                const path = `M${x},${yTop + h} L${x},${yTop + r} Q${x},${yTop} ${x + r},${yTop} L${x + bar - r},${yTop} Q${x + bar},${yTop} ${x + bar},${yTop + r} L${x + bar},${yTop + h} Z`;
                return <path key={s.key} d={path} fill={s.color} opacity={hover == null || hover === i ? 1 : 0.45} />;
              })}
              <text x={x + bar / 2} y={H - 8} textAnchor="middle" className={cx('text-[11px]', hover === i ? 'fill-slate-900 font-semibold' : 'fill-slate-400')}>
                {(data.length - 1 - i) % nth === 0 ? xLabel(d.key) : ''}
              </text>
              {/* Hit target: the whole day slot, taller than the mark. */}
              <rect
                x={PAD.l + slot * i}
                y={PAD.t}
                width={slot}
                height={plotH + PAD.b}
                fill="transparent"
                className={onSelect ? 'cursor-pointer' : undefined}
                onPointerDown={(e) => (lastPointer.current = e.pointerType)}
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(null)}
                onClick={() => {
                  if (lastPointer.current !== 'mouse' && hover !== i) setHover(i);
                  else onSelect?.(d.key);
                }}
              />
            </g>
          );
        })}
      </svg>
      {hover != null && data[hover] && (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none absolute top-0 z-10 w-52 max-w-full rounded-xl bg-white p-3 text-xs shadow-lift ring-1 ring-slate-900/10"
          style={{ left: `clamp(0px, calc(${((PAD.l + slot * hover + slot / 2) / W) * 100}% - 104px), calc(100% - 208px))` }}
        >
          {data[hover].tooltip}
        </div>
      )}
    </div>
  );
}

/** Legend row: a swatch beside ink-coloured text (identity never rides on text colour). */
export function Legend({ series, values }: { series: Series[]; values?: Record<string, ReactNode> }) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
      {series.map((s) => (
        <span key={s.key} className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} />
          {s.label}
          {values && <b className="tabular-nums text-slate-900">{values[s.key]}</b>}
        </span>
      ))}
    </div>
  );
}

/** Horizontal bar with the value at its tip (no axis needed). */
export function HBar({ value, max, color, label, onClick }: { value: number; max: number; color: string; label: ReactNode; onClick?: () => void }) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag type={onClick ? 'button' : undefined} onClick={onClick} className={cx('block w-full text-left', onClick && 'group')}>
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className={cx('text-slate-600', onClick && 'group-hover:text-brand-700')}>{label}</span>
        <span className="font-semibold tabular-nums text-slate-900">{formatINR(value)}</span>
      </div>
      <div className="mt-1 h-2 rounded-full bg-slate-100">
        <div className="h-full rounded-full" style={{ width: `${max > 0 ? Math.max(value > 0 ? 1.5 : 0, (value / max) * 100) : 0}%`, background: color }} />
      </div>
    </Tag>
  );
}
