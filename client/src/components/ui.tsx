import { AlertTriangle, Flame, Loader2, ShieldAlert, ShieldCheck } from 'lucide-react';
import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { useWritesPaused } from '../store/network';
import { MetricValue } from './MetricValue';
import { Tooltip } from './Tooltip';
import type { CreditStatus, OrderPriority, OrderStatus, TripStatus } from '../types';

// The shared pieces (rule.md, section 6), exported here with the rest so every screen imports from one place
export { Dialog, Modal, type DialogProps } from './Dialog';
export { Toaster } from './Toaster';
export { Menu, MENU_BUTTON, type MenuItem } from './Menu';
export { ErrorBox, Notice, SkeletonRows } from './messages';
export { EmptyState, type EmptyStateProps } from './EmptyState';
export { Pagination, type PaginationProps } from './Pagination';
export { SkeletonTable, SkeletonMetricGrid, SkeletonForm, PageLoadingIndicator } from './LoadingStates';
export { DialogHost } from './DialogHost';
export { Tooltip, OverflowText } from './Tooltip';
export { TableScroll } from './TableScroll';
export { Table, THead, TH, TBody, TR, TD, TFoot, TableEmpty, TableLoading, nextSort, type TableDensity, type SortDirection, type ColumnWidth } from './Table';
export { ResultsRegion } from './ResultsRegion';
// The shared form controls in place of the browser's own (19 Nov 2026): consistent in every browser
export { DateField } from './DateField';
export { DateTimeText } from './DateTimeText';
export { NumberInput } from './NumberInput';
export { SuggestInput } from './SuggestInput';
export { Disclosure } from './Disclosure';
export { Select } from './Select';
export { FileButton } from './FileButton';
export { MonthField } from './MonthField';
export { TextArea, type TextAreaProps } from './TextArea';
// Pieces that screens had each written for themselves (27 Nov 2026, the owner's review)
export { ButtonKey } from './ButtonKey';
export { Field, type FieldProps } from './Field';
export { HeroStat } from './HeroStat';
export { DetailRow } from './DetailRow';
export { IconButton, type IconButtonProps } from './IconButton';
export { ToggleChip } from './ToggleChip';
export { StatMetricGrid as MetricGrid } from './StatMetric';
export { confirm } from '../store/confirm';
export { toast } from '../store/toast';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');
export { cx };

type Variant = 'primary' | 'secondary' | 'success' | 'danger' | 'warning' | 'ghost' | 'dark';
type Size = 'sm' | 'md' | 'lg' | 'xl';

const VARIANTS: Record<Variant, string> = {
  primary: 'bg-brand-600 text-white shadow-sm shadow-brand-600/20 hover:bg-brand-700 focus-visible:ring-brand-500',
  secondary: 'bg-white text-slate-700 ring-1 ring-inset ring-slate-300 shadow-sm hover:bg-slate-50 hover:text-slate-900 focus-visible:ring-brand-500 disabled:text-slate-400',
  success: 'bg-emerald-600 text-white shadow-sm shadow-emerald-600/20 hover:bg-emerald-700 focus-visible:ring-emerald-500',
  danger: 'bg-rose-600 text-white shadow-sm shadow-rose-600/20 hover:bg-rose-700 focus-visible:ring-rose-500',
  warning: 'bg-amber-500 text-white shadow-sm hover:bg-amber-600 focus-visible:ring-amber-500',
  ghost: 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 disabled:text-slate-300',
  dark: 'bg-slate-900 text-white shadow-sm hover:bg-slate-800',
};

/** A solid button that cannot be used is grey, never a paler green or blue that still looks ready (26 Dec 2026); a busy one keeps its colour. */
const SOLID_OFF = 'disabled:bg-slate-200 disabled:text-slate-500 disabled:shadow-none';

const SIZES: Record<Size, string> = {
  // On a touch screen (phone or tablet) the small sizes grow to a finger-sized target; a mouse keeps the dense ones
  sm: 'h-8 whitespace-nowrap px-2.5 text-xs [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:px-3',
  md: 'h-9 whitespace-nowrap px-3.5 text-sm [@media(pointer:coarse)]:h-12',
  // Touch targets for the phone desks: a long label ("Complete pick & stage for dispatch") wraps rather than running off a phone
  lg: 'min-h-[48px] px-4 py-2 text-center text-base leading-snug',
  xl: 'min-h-[56px] px-5 py-2 text-center text-base leading-snug',
};

/** D: offline on a desktop screen, buttons of these variants (the ones that save) are disabled. */
const PAUSABLE: Variant[] = ['primary', 'success', 'danger', 'warning', 'dark'];
export const OFFLINE_PAUSED_TITLE = 'Offline: saving is paused until the connection is back';

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant;
  size?: Size;
  offline?: 'ok' | 'pause';
  /** Working: disabled, same width, a small spinner and `busyLabel` ("Saving…") in place of the label. */
  busy?: boolean;
  busyLabel?: ReactNode;
  /**
   * A hint shown with the app's own Tooltip (on hover and keyboard focus), in place of the browser's `title` bubble. A
   * disabled button gets no pointer events in Chromium, so then a text hint falls back to `title`, as the offline note does.
   * An icon-only button still needs its `aria-label`.
   */
  tooltip?: ReactNode;
};

/**
 * `offline`: D (offline mode) — on a desktop screen without a connection, saving buttons are disabled.
 * 'ok' keeps a button usable (print, download, navigation); 'pause' disables a secondary / ghost button that saves.
 * The ref reaches the <button> (a dialog can focus it).
 */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'primary', size = 'md', className, offline, busy = false, busyLabel, tooltip, children, ...props },
  ref,
) {
  const paused = useWritesPaused() && (offline === 'pause' || (offline !== 'ok' && PAUSABLE.includes(variant)));
  // Busy (saving): not natively disabled, which would throw keyboard focus onto the page; marked aria-disabled and its
  // clicks swallowed instead (a form's Enter submits by clicking its default button, so that is blocked too)
  const waiting = busy && !props.disabled && !paused;
  const off = props.disabled || paused;
  const native = paused ? OFFLINE_PAUSED_TITLE : props.title ?? (off && typeof tooltip === 'string' ? tooltip : undefined);
  const button = (
    <button
      ref={ref}
      type="button"
      {...props}
      disabled={props.disabled || paused}
      aria-disabled={waiting || undefined}
      aria-busy={busy || undefined}
      onClick={
        waiting
          ? (e) => {
              e.preventDefault();
              e.stopPropagation();
            }
          : props.onClick
      }
      // A dialog focuses its footer's main button first when it has no field (components/Dialog.tsx firstFocus)
      data-variant={variant}
      title={native}
      className={cx(
        // Colours change softly (fast, standard easing) and a press sinks it a touch; no press movement under reduced motion
        'inline-flex items-center justify-center gap-1.5 rounded-xl font-semibold transition-[color,background-color,border-color,box-shadow,transform] duration-fast ease-standard',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 active:scale-[0.98] disabled:cursor-not-allowed disabled:active:scale-100 motion-reduce:active:scale-100',
        VARIANTS[variant],
        !busy && PAUSABLE.includes(variant) && SOLID_OFF,
        SIZES[size],
        busy && 'cursor-progress disabled:cursor-progress active:scale-100',
        className,
      )}
    >
      {busy ? (
        <>
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          {busyLabel ?? children}
        </>
      ) : (
        children
      )}
    </button>
  );
  return tooltip && !off ? <Tooltip content={tooltip}>{button}</Tooltip> : button;
});

export type Tone = 'slate' | 'blue' | 'emerald' | 'amber' | 'rose' | 'violet' | 'indigo' | 'teal';

const TONES: Record<Tone, { pill: string; dot: string }> = {
  slate: { pill: 'bg-slate-100 text-slate-700 ring-slate-500/15', dot: 'bg-slate-400' },
  blue: { pill: 'bg-sky-50 text-sky-700 ring-sky-600/20', dot: 'bg-sky-500' },
  emerald: { pill: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20', dot: 'bg-emerald-500' },
  amber: { pill: 'bg-amber-50 text-amber-800 ring-amber-600/25', dot: 'bg-amber-500' },
  rose: { pill: 'bg-rose-50 text-rose-700 ring-rose-600/20', dot: 'bg-rose-500' },
  violet: { pill: 'bg-violet-50 text-violet-700 ring-violet-600/20', dot: 'bg-violet-500' },
  indigo: { pill: 'bg-brand-50 text-brand-700 ring-brand-600/20', dot: 'bg-brand-500' },
  teal: { pill: 'bg-teal-50 text-teal-700 ring-teal-600/20', dot: 'bg-teal-500' },
};

/** A status's label and tone, as the screens' status maps hold them. */
export interface StatusLook {
  label: string;
  tone: Tone;
}

/** A code as words for a person: `REVERSED` → "Reversed", `PART_A` → "Part a". */
export const humanCode = (code: string) => {
  const words = code.replace(/_/g, ' ').trim().toLowerCase();
  return words ? words[0].toUpperCase() + words.slice(1) : code;
};

/**
 * A status's look from its map. A value the screen does not know (the server added one before this screen did) shows as
 * its own words, in grey, instead of breaking the screen: `MAP[status].tone` throws on an unknown status.
 */
export function lookOf(map: Readonly<Partial<Record<string, StatusLook>>>, key: string | null | undefined): StatusLook {
  // Own keys only: a status such as "constructor" must not pick up the object prototype's
  const known = key && Object.prototype.hasOwnProperty.call(map, key) ? map[key] : undefined;
  return known ?? { label: key ? humanCode(key) : 'Unknown', tone: 'slate' };
}

export function Badge({ tone = 'slate', children, className, dot }: { tone?: Tone; children: ReactNode; className?: string; dot?: boolean }) {
  // An unknown tone (a value from data) falls back to grey rather than throwing
  const look = TONES[tone] ?? TONES.slate;
  return (
    // One line from 640 px. A long one on a phone, or in a fixed column narrower than its words (index.css `[data-badge]`), wraps
    // inside its pill, between words only: the pill is never narrower than its longest word. A status column takes its width
    // from its statuses (./statusWidth.ts), so a status is always one line there
    <span data-badge="" className={cx('inline-flex min-w-min max-w-full items-center gap-1 rounded-full px-2 py-0.5 text-label-sm font-semibold ring-1 ring-inset [overflow-wrap:normal] sm:whitespace-nowrap [&>svg]:shrink-0', look.pill, className)}>
      {dot && <span className={cx('h-1.5 w-1.5 shrink-0 rounded-full', look.dot)} />}
      {children}
    </span>
  );
}

/** A badge for a status read from data, by the screen's map; an unknown value shows as its own words in grey. */
export function MappedBadge({ map, value, dot, className }: { map: Readonly<Partial<Record<string, StatusLook>>>; value: string | null | undefined; dot?: boolean; className?: string }) {
  const { label, tone } = lookOf(map, value);
  return (
    <Badge tone={tone} dot={dot} className={className}>
      {label}
    </Badge>
  );
}

export const ORDER_STATUS: Record<OrderStatus, { label: string; tone: Tone }> = {
  DRAFT: { label: 'Draft', tone: 'slate' },
  CREDIT_HOLD: { label: 'Credit Hold', tone: 'rose' },
  PRICE_HOLD: { label: 'Price approval', tone: 'rose' },
  PENDING_INVENTORY: { label: 'Pending Inventory', tone: 'blue' },
  DISCREPANCY_FLAGGED: { label: 'Discrepancy', tone: 'amber' },
  RECHECK: { label: 'Recheck', tone: 'amber' },
  VERIFIED: { label: 'Verified', tone: 'emerald' },
  LOADING: { label: 'Loading', tone: 'indigo' },
  LOAD_CHECKED: { label: 'Load Checked', tone: 'violet' },
  COMPLETED_COUNTER: { label: 'Counter Completed', tone: 'violet' },
  ASSIGNED_TO_VEHICLE: { label: 'Released', tone: 'indigo' },
  OUT_FOR_DELIVERY: { label: 'Out for Delivery', tone: 'teal' },
  DELIVERED: { label: 'Delivered', tone: 'emerald' },
  RETURNED_TO_DEPOT: { label: 'Returned to depot', tone: 'amber' },
  CANCELLED: { label: 'Cancelled', tone: 'slate' },
};

export const TRIP_STATUS: Record<TripStatus, { label: string; tone: Tone }> = {
  LOADING: { label: 'Loading', tone: 'amber' },
  LOAD_CHECKED: { label: 'Load Checked', tone: 'violet' },
  STAGED: { label: 'Released', tone: 'blue' },
  OUT_FOR_DELIVERY: { label: 'On Route', tone: 'teal' },
  TRIP_CLOSED: { label: 'Trip Closed', tone: 'slate' },
  CANCELLED: { label: 'Cancelled', tone: 'slate' },
};

export const StatusBadge = ({ status }: { status: OrderStatus }) => {
  const { label, tone } = lookOf(ORDER_STATUS, status);
  return (
    <Badge tone={tone} dot>
      {label}
    </Badge>
  );
};

export const TripBadge = ({ status }: { status: TripStatus }) => {
  const { label, tone } = lookOf(TRIP_STATUS, status);
  return (
    <Badge tone={tone} dot>
      {label}
    </Badge>
  );
};

/** C2: a product's 3-letter billing shorthand, shown next to its name in billing. */
export const CodeChip = ({ code }: { code: string | null | undefined }) =>
  code ? <span className="inline-block shrink-0 whitespace-nowrap rounded bg-slate-900 px-1 py-px font-mono text-[11px] font-bold leading-4 tracking-wider text-white">{code}</span> : null;

export const PriorityBadge = ({ priority }: { priority: OrderPriority }) =>
  priority === 'URGENT' ? (
    <Badge tone="rose">
      <Flame className="h-3 w-3" /> Urgent
    </Badge>
  ) : null;

export const CREDIT_STAGE = {
  GOOD: { label: 'Good', tone: 'emerald' as Tone, Icon: ShieldCheck },
  WARN: { label: 'Warning', tone: 'amber' as Tone, Icon: AlertTriangle },
  BLOCK: { label: 'Blocked', tone: 'rose' as Tone, Icon: ShieldAlert },
};

export const CreditStageBadge = ({ stage }: { stage: 'GOOD' | 'WARN' | 'BLOCK' }) => {
  const known = CREDIT_STAGE[stage] as (typeof CREDIT_STAGE)[keyof typeof CREDIT_STAGE] | undefined;
  if (!known) return <Badge>{humanCode(String(stage))}</Badge>;
  const { label, tone, Icon } = known;
  return (
    <Badge tone={tone}>
      <Icon className="h-3 w-3" /> {label}
    </Badge>
  );
};

export const CREDIT_STATUS: Record<CreditStatus, { label: string; tone: Tone }> = {
  APPROVED: { label: 'Credit OK', tone: 'emerald' },
  WARNED: { label: 'Credit warned', tone: 'amber' },
  BLOCKED: { label: 'Credit blocked', tone: 'rose' },
  OVERRIDDEN: { label: 'Override approved', tone: 'violet' },
};

export const CreditStatusBadge = ({ status }: { status: CreditStatus | null }) => {
  if (!status) return null;
  const { label, tone } = lookOf(CREDIT_STATUS, status);
  return <Badge tone={tone}>{label}</Badge>;
};

export function Avatar({ name, className }: { name: string; className?: string }) {
  const initials = name
    .split(/\s+/)
    .filter((w) => /^[A-Za-z]/.test(w))
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase();
  return (
    <span className={cx('inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-gradient text-xs font-bold text-white shadow-sm', className)}>
      {initials}
    </span>
  );
}

export function Stat({ label, value, tone, sub }: { label: string; value: ReactNode; tone?: 'rose' | 'emerald' | 'amber'; sub?: ReactNode }) {
  const color = tone === 'rose' ? 'text-rose-600' : tone === 'emerald' ? 'text-emerald-600' : tone === 'amber' ? 'text-amber-600' : 'text-slate-900';
  return (
    <div className="metric min-w-0">
      <div className="text-label-sm font-medium uppercase tracking-wider text-slate-500">{label}</div>
      <MetricValue value={value} size="md" className={cx('mt-0.5 font-semibold', color)} />
      {sub && <div className="text-label-sm text-slate-500">{sub}</div>}
    </div>
  );
}

export function KpiTile({
  label,
  value,
  sub,
  icon,
  accent = 'indigo',
  onClick,
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  icon: ReactNode;
  accent?: 'indigo' | 'emerald' | 'amber' | 'rose' | 'teal' | 'violet';
  onClick?: () => void;
}) {
  const chip = {
    indigo: 'bg-brand-50 text-brand-600',
    emerald: 'bg-emerald-50 text-emerald-600',
    amber: 'bg-amber-50 text-amber-600',
    rose: 'bg-rose-50 text-rose-600',
    teal: 'bg-teal-50 text-teal-600',
    violet: 'bg-violet-50 text-violet-600',
  }[accent];
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={cx(
        'metric card flex min-w-0 items-start gap-3 p-4 text-left',
        onClick && 'transition hover:-translate-y-0.5 hover:shadow-lift focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500',
      )}
    >
      <span className={cx('metric-icon flex h-10 w-10 shrink-0 items-center justify-center rounded-xl', chip)} aria-hidden="true">
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-label-md font-medium text-slate-500">{label}</span>
        <MetricValue value={value} size="lg" withIcon className="mt-0.5 font-display font-bold text-slate-900" />
        {sub && <span className="mt-0.5 block text-xs text-slate-500">{sub}</span>}
      </span>
    </Tag>
  );
}

export function Segmented<T extends string | boolean>({
  value,
  options,
  onChange,
  size = 'sm',
  ariaLabel,
}: {
  value: T;
  options: { value: T; label: ReactNode }[];
  onChange: (v: T) => void;
  size?: 'sm' | 'lg';
  /** What the choice is about, for screen readers ("Show"). */
  ariaLabel?: string;
}) {
  // Wraps onto a second line on a narrow phone rather than running off the screen
  return (
    <div className="inline-flex max-w-full flex-wrap gap-0.5 rounded-xl bg-slate-100 p-1 ring-1 ring-inset ring-slate-200/70" role="group" aria-label={ariaLabel}>
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          onClick={() => onChange(o.value)}
          aria-pressed={value === o.value}
          className={cx(
            'inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500',
            // 48 px on touch screens (the phone desks' finger size); a mouse keeps the smaller control
            size === 'lg' ? 'min-h-[44px] px-3 text-sm min-[400px]:px-4 [@media(pointer:coarse)]:min-h-[48px]' : 'min-h-[28px] px-3 py-1 text-xs [@media(pointer:coarse)]:min-h-[48px]',
            value === o.value ? 'bg-white text-slate-900 shadow-sm ring-1 ring-slate-900/5' : 'text-slate-600 hover:text-slate-900',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function PageHeader({ title, subtitle, actions, eyebrow }: { title: string; subtitle?: ReactNode; actions?: ReactNode; eyebrow?: string }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0 max-w-full">
        {eyebrow && <div className="mb-1 text-label-md font-semibold uppercase tracking-wider text-brand-600">{eyebrow}</div>}
        <h1 className="break-words text-title-lg font-bold text-slate-900 sm:text-headline-sm">{title}</h1>
        {/* A back link in the subtitle gets a finger-sized target on touch screens */}
        {subtitle && <p className="mt-1 max-w-prose text-sm text-slate-600 [overflow-wrap:anywhere] [@media(pointer:coarse)]:[&_a]:inline-flex [@media(pointer:coarse)]:[&_a]:min-h-[44px] [@media(pointer:coarse)]:[&_a]:items-center">{subtitle}</p>}
      </div>
      {actions && <div className="flex max-w-full flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <h2 className="min-w-0 break-words text-title-sm font-semibold text-slate-900">{children}</h2>
      {/* Never wider than the row (13 Dec 2026, UI audit): an action that is a sentence or a row of chips wraps onto its own
          line and then inside it, instead of keeping its one-line width (Counter closing ran 215 px past a 320 px phone) */}
      {action && <div className="min-w-0 max-w-full shrink-0">{action}</div>}
    </div>
  );
}

