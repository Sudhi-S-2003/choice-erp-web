const inr = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** ₹2,86,223.00 — Indian digit grouping as Tally displays it. */
export const formatINR = (n: number) => `${n < 0 ? '-' : ''}₹${inr.format(Math.abs(n))}`;

/** Ledger style: ₹2,86,223.00 Dr / ₹500.00 Cr */
export const formatLedger = (n: number) => `₹${inr.format(Math.abs(n))} ${n >= 0 ? 'Dr' : 'Cr'}`;

export const formatSigned = (n: number) => `${n >= 0 ? '+' : '-'}₹${inr.format(Math.abs(n))}`;

export const formatQty = (n: number, precision: number) =>
  n.toLocaleString('en-IN', { minimumFractionDigits: precision, maximumFractionDigits: precision });

export const formatKm = (n: number) => n.toLocaleString('en-IN', { maximumFractionDigits: 1 });

export const formatDateTime = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

export const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });

/** Exp: 08/2027 */
export const formatExpiry = (iso: string) => {
  const d = new Date(iso);
  return `${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
};

export const daysUntil = (iso: string, now = new Date()) =>
  Math.ceil((new Date(iso).getTime() - now.getTime()) / (24 * 60 * 60 * 1000));
