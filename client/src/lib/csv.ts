// CSV export for reports and the activity log (blueprint Module K "Targeted Reporting").
// RFC 4180: comma-separated, CRLF line ends, a field is quoted when it holds a comma, quote or line
// break, and quotes inside it are doubled. A UTF-8 byte-order mark goes first so Excel shows ₹ and
// Malayalam/Tamil names correctly instead of guessing the Windows code page.

export type CsvCell = string | number | boolean | null | undefined;

/** Byte-order mark Excel needs to read the file as UTF-8. */
export const BOM = '﻿';

/**
 * Text starting with = + - @ (or a tab / carriage return) would run as a formula in Excel
 * (CSV injection). A leading apostrophe makes Excel keep it as text.
 */
const FORMULA_START = /^[=+\-@\t\r]/;

/**
 * Numbers are written as plain decimals: no ₹, no Indian digit grouping, a dot for the decimal
 * point. `decimals` fixes the places (2 for money); null writes up to 3 places without trailing
 * zeros, for quantities (17, 8.5, 2.375).
 */
export function csvNumber(n: number, decimals: number | null = 2) {
  if (!Number.isFinite(n)) return '';
  const fixed = decimals == null ? String(Math.round(n * 1000) / 1000) : n.toFixed(decimals);
  return /^-0(\.0+)?$/.test(fixed) ? fixed.slice(1) : fixed; // no "-0" / "-0.00"
}

export function csvCell(value: CsvCell, decimals: number | null = 2): string {
  if (value == null) return '';
  if (typeof value === 'number') return csvNumber(value, decimals);
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  const text = FORMULA_START.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** A whole sheet, BOM first. `decimals` may set a column's decimal places (default 2; null = quantity). */
export function toCsv(header: string[], rows: CsvCell[][], decimals: (number | null | undefined)[] = []): string {
  const line = (cells: CsvCell[]) => cells.map((c, i) => csvCell(c, decimals[i] === undefined ? 2 : decimals[i])).join(',');
  return BOM + [header.map((h) => csvCell(h)).join(','), ...rows.map(line)].join('\r\n') + '\r\n';
}

/** "Sales register" + 2026-10-01…2026-10-13 → "sales-register_2026-10-01_to_2026-10-13.csv" */
export function csvFileName(title: string, from?: string, to?: string) {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const range = from && to ? (from === to ? `_${from}` : `_${from}_to_${to}`) : from ? `_${from}` : '';
  return `${slug}${range}.csv`;
}

/**
 * A1: reads a CSV (the opening balances import): RFC 4180 quoting, CRLF or LF, a leading BOM, and the
 * apostrophe our own writer puts before formula-like text. Blank lines are dropped.
 */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const src = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.map((r) => r.map((c) => c.trim().replace(/^'(?=[=+\-@])/, ''))).filter((r) => r.some((c) => c !== ''));
}

/** Saves the CSV through a Blob link — no server round trip and no library. */
export function downloadCsv(fileName: string, csv: string) {
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
