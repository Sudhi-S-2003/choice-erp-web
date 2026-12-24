
const inr = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** ₹2,86,223.00 — Indian digit grouping as Tally displays it. */
export const formatINR = (n: number) => `${n < 0 ? '-' : ''}₹${inr.format(Math.abs(n))}`;

/** Ledger style: ₹2,86,223.00 Dr / ₹500.00 Cr */
export const formatLedger = (n: number) => `₹${inr.format(Math.abs(n))} ${n >= 0 ? 'Dr' : 'Cr'}`;

export const formatSigned = (n: number) => `${n >= 0 ? '+' : '-'}₹${inr.format(Math.abs(n))}`;

export const formatQty = (n: number, precision: number) =>
  n.toLocaleString('en-IN', { minimumFractionDigits: precision, maximumFractionDigits: precision });

export const formatKm = (n: number) => n.toLocaleString('en-IN', { maximumFractionDigits: 1 });

// Dates and times (formatBusinessDate, formatInstant, formatExpiry, daysUntil, isExpired) live in ./time.ts, the one home.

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
export const countOf = (n: number, one: string, many = `${one}s`, capped = false) => `${n.toLocaleString('en-IN')}${capped ? '+' : ''} ${n === 1 ? one : many}`;

/** The parts that are set, joined as a sentence joins them: "a", "a and b", "a, b and c". */
/** A title inside a sentence: "Manifest TRIP-1" → "manifest TRIP-1"; "PO-7" and "e-Invoice" stay as they are. */
export const lowerFirst = (s: string) => (/^[A-Z][a-z ]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);

export const andList = (parts: readonly (string | false | null | undefined)[]) => {
  const xs = parts.filter((p): p is string => !!p);
  return xs.length > 1 ? `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}` : (xs[0] ?? '');
};

/** Just the word for n: plural(1, 'order') → "order", plural(5, 'order') → "orders", plural(2, 'is', 'are') → "are". */
export const plural = (n: number, one: string, many = `${one}s`) => (n === 1 ? one : many);

/** A list's count in Indian digit grouping; `capped` (the server counts a long list up to 1,000): "1,000+". */
export const countText = (n: number, capped = false) => `${n.toLocaleString('en-IN')}${capped ? '+' : ''}`;

/** The services count a list up to here (api/paging.ts): a one-row count of this many stands for it or more. */
export const LIST_COUNT_CAP = 1_000;

/** A count read from a list's page 1 alone (chips, badges), or a sum of such counts: "1,000+" from the cap on. */
export const listCount = (n: number) => countText(n, n >= LIST_COUNT_CAP);

/** An e-Way Bill number as the portal prints it: "321000000012" → "3210 0000 0012". */
export const groupEwb = (n: string) => n.replace(/(\d{4})(?=\d)/g, '$1 ');
