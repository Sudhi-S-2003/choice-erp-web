import { AlertTriangle, CheckCircle2, Flame, Info, ShieldAlert, ShieldCheck, X, XCircle } from 'lucide-react';
import { useEffect, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { useWritesPaused } from '../store/network';
import { useToasts } from '../store/toast';
import type { CreditStatus, HandoverStatus, OrderPriority, OrderStatus, TripStatus } from '../types';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');
export { cx };

type Variant = 'primary' | 'secondary' | 'success' | 'danger' | 'warning' | 'ghost' | 'dark';
type Size = 'sm' | 'md' | 'lg' | 'xl';

const VARIANTS: Record<Variant, string> = {
  primary: 'bg-brand-600 text-white shadow-sm shadow-brand-600/20 hover:bg-brand-700 focus-visible:ring-brand-500 disabled:bg-brand-300 disabled:shadow-none',
  secondary: 'bg-white text-slate-700 ring-1 ring-inset ring-slate-300 shadow-sm hover:bg-slate-50 hover:text-slate-900 focus-visible:ring-brand-500 disabled:text-slate-400',
  success: 'bg-emerald-600 text-white shadow-sm shadow-emerald-600/20 hover:bg-emerald-700 focus-visible:ring-emerald-500 disabled:bg-emerald-300 disabled:shadow-none',
  danger: 'bg-rose-600 text-white shadow-sm shadow-rose-600/20 hover:bg-rose-700 focus-visible:ring-rose-500 disabled:bg-rose-300 disabled:shadow-none',
  warning: 'bg-amber-500 text-white shadow-sm hover:bg-amber-600 focus-visible:ring-amber-500 disabled:bg-amber-300',
  ghost: 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 disabled:text-slate-300',
  dark: 'bg-slate-900 text-white shadow-sm hover:bg-slate-800 disabled:bg-slate-400',
};

const SIZES: Record<Size, string> = {
  sm: 'h-8 px-2.5 text-xs',
  md: 'h-9 px-3.5 text-sm',
  lg: 'min-h-[48px] px-4 text-base', // touch target for inventory & driver screens
  xl: 'min-h-[56px] px-5 text-base',
};

/** D: offline on a desktop screen, buttons of these variants (the ones that save) are disabled. */
const PAUSABLE: Variant[] = ['primary', 'success', 'danger', 'warning', 'dark'];
export const OFFLINE_PAUSED_TITLE = 'Offline: saving is paused until the connection is back';

/**
 * `offline`: D (offline mode) — on a desktop screen without a connection, saving buttons are disabled.
 * 'ok' keeps a button usable (print, download, navigation); 'pause' disables a secondary / ghost button that saves.
 */
export function Button({
  variant = 'primary',
  size = 'md',
  className,
  offline,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: Size; offline?: 'ok' | 'pause' }) {
  const paused = useWritesPaused() && (offline === 'pause' || (offline !== 'ok' && PAUSABLE.includes(variant)));
  return (
    <button
      type="button"
      {...props}
      disabled={props.disabled || paused}
      title={paused ? OFFLINE_PAUSED_TITLE : props.title}
      className={cx(
        'inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-xl font-semibold transition-all',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 active:scale-[0.98] disabled:cursor-not-allowed disabled:active:scale-100',
        VARIANTS[variant],
        SIZES[size],
        className,
      )}
    />
  );
}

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

export function Badge({ tone = 'slate', children, className, dot }: { tone?: Tone; children: ReactNode; className?: string; dot?: boolean }) {
  return (
    <span className={cx('inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-label-sm font-semibold ring-1 ring-inset', TONES[tone].pill, className)}>
      {dot && <span className={cx('h-1.5 w-1.5 rounded-full', TONES[tone].dot)} />}
      {children}
    </span>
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

export const StatusBadge = ({ status }: { status: OrderStatus }) => (
  <Badge tone={ORDER_STATUS[status].tone} dot>
    {ORDER_STATUS[status].label}
  </Badge>
);

export const TripBadge = ({ status }: { status: TripStatus }) => (
  <Badge tone={TRIP_STATUS[status].tone} dot>
    {TRIP_STATUS[status].label}
  </Badge>
);

/** C2 responsibility handovers. */
export const HANDOVER_STATUS: Record<HandoverStatus, { label: string; tone: Tone }> = {
  PENDING: { label: 'Waiting for answer', tone: 'amber' },
  ACCEPTED: { label: 'Accepted', tone: 'emerald' },
  DECLINED: { label: 'Declined', tone: 'slate' },
  FORCED: { label: 'Forced by supervisor', tone: 'violet' },
};

export const HandoverBadge = ({ status }: { status: HandoverStatus }) => <Badge tone={HANDOVER_STATUS[status].tone}>{HANDOVER_STATUS[status].label}</Badge>;

/** C2: a product's 3-letter billing shorthand, shown next to its name in billing. */
export const CodeChip = ({ code }: { code: string | null | undefined }) =>
  code ? <span className="rounded bg-slate-900 px-1 py-px font-mono text-[11px] font-bold leading-4 tracking-wider text-white">{code}</span> : null;

export const PriorityBadge = ({ priority }: { priority: OrderPriority }) =>
  priority === 'URGENT' ? (
    <Badge tone="rose">
      <Flame className="h-3 w-3" /> Urgent
    </Badge>
  ) : null;

const CREDIT_STAGE = {
  GOOD: { label: 'Good', tone: 'emerald' as Tone, Icon: ShieldCheck },
  WARN: { label: 'Warning', tone: 'amber' as Tone, Icon: AlertTriangle },
  BLOCK: { label: 'Blocked', tone: 'rose' as Tone, Icon: ShieldAlert },
};

export const CreditStageBadge = ({ stage }: { stage: 'GOOD' | 'WARN' | 'BLOCK' }) => {
  const { label, tone, Icon } = CREDIT_STAGE[stage];
  return (
    <Badge tone={tone}>
      <Icon className="h-3 w-3" /> {label}
    </Badge>
  );
};

const CREDIT_STATUS: Record<CreditStatus, { label: string; tone: Tone }> = {
  APPROVED: { label: 'Credit OK', tone: 'emerald' },
  WARNED: { label: 'Credit warned', tone: 'amber' },
  BLOCKED: { label: 'Credit blocked', tone: 'rose' },
  OVERRIDDEN: { label: 'Override approved', tone: 'violet' },
};

export const CreditStatusBadge = ({ status }: { status: CreditStatus | null }) =>
  status ? <Badge tone={CREDIT_STATUS[status].tone}>{CREDIT_STATUS[status].label}</Badge> : null;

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

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  size = 'md',
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  subtitle?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  const width = { sm: 'max-w-md', md: 'max-w-lg', lg: 'max-w-3xl', xl: 'max-w-5xl' }[size];
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 backdrop-blur-[2px] sm:items-center sm:p-4" onMouseDown={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        className={cx('flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl ring-1 ring-slate-900/5 sm:rounded-2xl', width)}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4 no-print">
          <div className="min-w-0">
            <h2 className="text-title-md font-semibold text-slate-900">{title}</h2>
            {subtitle && <p className="mt-0.5 text-sm text-slate-500">{subtitle}</p>}
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600" aria-label="Close">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 bg-slate-50/70 px-5 py-3 no-print">{footer}</div>}
      </div>
    </div>
  );
}

export function EmptyState({ icon, title, hint, action }: { icon: ReactNode; title: string; hint?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-14 text-center">
      <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-50 text-brand-400">{icon}</div>
      <p className="font-display text-title-md font-semibold text-slate-800">{title}</p>
      {hint && <p className="mt-1 max-w-sm text-sm text-slate-500">{hint}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Stat({ label, value, tone, sub }: { label: string; value: ReactNode; tone?: 'rose' | 'emerald' | 'amber'; sub?: ReactNode }) {
  const color = tone === 'rose' ? 'text-rose-600' : tone === 'emerald' ? 'text-emerald-600' : tone === 'amber' ? 'text-amber-600' : 'text-slate-900';
  return (
    <div className="min-w-0">
      <div className="text-label-sm font-medium uppercase tracking-wider text-slate-500">{label}</div>
      <div className={cx('mt-0.5 truncate text-title-md font-semibold tabular-nums', color)}>{value}</div>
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
      className={cx('card flex items-start gap-3 p-4 text-left', onClick && 'transition hover:-translate-y-0.5 hover:shadow-lift')}
    >
      <span className={cx('flex h-10 w-10 shrink-0 items-center justify-center rounded-xl', chip)}>{icon}</span>
      <span className="min-w-0">
        <span className="block text-label-md font-medium text-slate-500">{label}</span>
        <span className="mt-0.5 block truncate font-display text-title-lg font-bold text-slate-900 tabular-nums">{value}</span>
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
}: {
  value: T;
  options: { value: T; label: ReactNode }[];
  onChange: (v: T) => void;
  size?: 'sm' | 'lg';
}) {
  return (
    <div className="inline-flex rounded-xl bg-slate-100 p-1 ring-1 ring-inset ring-slate-200/70">
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          onClick={() => onChange(o.value)}
          className={cx(
            'inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg font-semibold transition-all',
            size === 'lg' ? 'min-h-[44px] px-4 text-sm' : 'px-3 py-1 text-xs',
            value === o.value ? 'bg-white text-slate-900 shadow-sm ring-1 ring-slate-900/5' : 'text-slate-500 hover:text-slate-800',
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
      <div>
        {eyebrow && <div className="mb-1 text-label-md font-semibold uppercase tracking-wider text-brand-600">{eyebrow}</div>}
        <h1 className="text-headline-sm font-bold text-slate-900">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-slate-500">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-2">
      <h2 className="text-title-sm font-semibold text-slate-900">{children}</h2>
      {action}
    </div>
  );
}

const TOAST_STYLE = {
  success: { cls: 'text-emerald-600', Icon: CheckCircle2 },
  error: { cls: 'text-rose-600', Icon: XCircle },
  warning: { cls: 'text-amber-500', Icon: AlertTriangle },
  info: { cls: 'text-brand-600', Icon: Info },
};

export function Toaster() {
  const { toasts, dismiss } = useToasts();
  return (
    <div className="pointer-events-none fixed bottom-20 right-4 z-[80] flex w-[min(92vw,400px)] flex-col gap-2 sm:bottom-4 no-print">
      {toasts.map((t) => {
        const { cls, Icon } = TOAST_STYLE[t.tone];
        return (
          <div key={t.id} className="pointer-events-auto flex items-start gap-2.5 rounded-xl bg-white px-3.5 py-3 text-sm text-slate-700 shadow-lift ring-1 ring-slate-900/10">
            <Icon className={cx('mt-0.5 h-4 w-4 shrink-0', cls)} />
            <span className="flex-1 whitespace-pre-line">{t.message}</span>
            <button type="button" onClick={() => dismiss(t.id)} className="text-slate-400 hover:text-slate-600" aria-label="Dismiss">
              <X className="h-4 w-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
