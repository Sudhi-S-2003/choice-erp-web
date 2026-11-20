import { BUSINESS_TIME_ZONE, MONTHS } from './dates';

const inr = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** ₹2,86,223.00 — Indian digit grouping as Tally displays it. */
export const formatINR = (n: number) => `${n < 0 ? '-' : ''}₹${inr.format(Math.abs(n))}`;

/** Ledger style: ₹2,86,223.00 Dr / ₹500.00 Cr */
export const formatLedger = (n: number) => `₹${inr.format(Math.abs(n))} ${n >= 0 ? 'Dr' : 'Cr'}`;

export const formatSigned = (n: number) => `${n >= 0 ? '+' : '-'}₹${inr.format(Math.abs(n))}`;

export const formatQty = (n: number, precision: number) =>
  n.toLocaleString('en-IN', { minimumFractionDigits: precision, maximumFractionDigits: precision });

export const formatKm = (n: number) => n.toLocaleString('en-IN', { maximumFractionDigits: 1 });

/** A date the API left empty (live answers can: a wanted-by, a delivery or an issue time not set yet) reads as a dash. */
const valid = (iso: string | null | undefined): Date | null => {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
};

export const formatDateTime = (iso: string | null | undefined) =>
  valid(iso)?.toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) ?? '—';

// 22 Nov 2026, the same in every browser: the day, month and year are read in India time, and the month name is the app's
// own three letters (the browser's locale data gives "Sept" in some browsers and versions). DateField shows the same.
const istDay = new Intl.DateTimeFormat('en-IN', { timeZone: BUSINESS_TIME_ZONE, day: '2-digit', month: 'numeric', year: 'numeric' });
export const formatDate = (iso: string | null | undefined) => {
  const d = valid(iso);
  if (!d) return '—';
  const part = (type: string) => istDay.formatToParts(d).find((p) => p.type === type)?.value ?? '';
  return `${part('day')} ${MONTHS[Number(part('month')) - 1]} ${part('year')}`;
};

/** Exp: 08/2027 */
export const formatExpiry = (iso: string) => {
  const d = new Date(iso);
  return `${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
};

export const daysUntil = (iso: string, now = new Date()) =>
  Math.ceil((new Date(iso).getTime() - now.getTime()) / (24 * 60 * 60 * 1000));

/** Local calendar day (YYYY-MM-DD) of a timestamp — the business day, not the UTC date. */
export const localDay = (iso: string) => new Date(iso).toLocaleDateString('en-CA');

/** 1,26,43,590 → "₹12.6 L"; for chart axes and tight tiles (Indian lakh / crore). */
export const formatINRCompact = (n: number) => {
  const a = Math.abs(n);
  const sign = n < 0 ? '-' : '';
  if (a >= 1e7) return `${sign}₹${(a / 1e7).toFixed(a >= 1e8 ? 0 : 2)} Cr`;
  if (a >= 1e5) return `${sign}₹${(a / 1e5).toFixed(a >= 1e6 ? 1 : 2)} L`;
  if (a >= 1e3) return `${sign}₹${(a / 1e3).toFixed(a >= 1e4 ? 0 : 1)}k`;
  return `${sign}₹${Math.round(a)}`;
};

/** 95 → "1 h 35 m" */
export const formatMinutes = (m: number | null) => (m == null ? '—' : m < 60 ? `${m} m` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} m` : ''}`);

/** A person's name without the bracketed note some staff names carry ("Manoj (godown)" → "Manoj"). */
export const shortName = (fullName: string) => fullName.split(' (')[0];

/**
 * A count with its noun in the right number, in Indian digit grouping: countOf(1, 'order') → "1 order",
 * countOf(12, 'order') → "12 orders", countOf(2, 'e-Way Bill') → "2 e-Way Bills". Give the plural when it is not the
 * noun plus "s": countOf(3, 'box', 'boxes'). Never "order(s)".
 */
export const countOf = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-IN')} ${n === 1 ? one : many}`;

/** The parts that are set, joined as a sentence joins them: "a", "a and b", "a, b and c". */
export const andList = (parts: readonly (string | false | null | undefined)[]) => {
  const xs = parts.filter((p): p is string => !!p);
  return xs.length > 1 ? `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}` : (xs[0] ?? '');
};

/** Just the word for n: plural(1, 'order') → "order", plural(5, 'order') → "orders", plural(2, 'is', 'are') → "are". */
export const plural = (n: number, one: string, many = `${one}s`) => (n === 1 ? one : many);
