// Saving the CSV files the services build (exports, samples, reports, the activity log). The web builds none itself
// (0.2.0 9c): a file made from what a screen loaded would hold one page, not every row (the lists rule).

/** Byte-order mark the services put first, so Excel reads the file as UTF-8 (₹, Malayalam and Tamil names). */
export const BOM = '﻿';

/** "Sales register" + 2026-10-01…2026-10-13 → "sales-register_2026-10-01_to_2026-10-13.csv" */
export function csvFileName(title: string, from?: string, to?: string) {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const range = from && to ? (from === to ? `_${from}` : `_${from}_to_${to}`) : from ? `_${from}` : '';
  return `${slug}${range}.csv`;
}

/** Saves a CSV the API sent, its text untouched. */
export function downloadCsv(fileName: string, csv: string) {
  saveFile(fileName, new Blob([csv], { type: 'text/csv;charset=utf-8' }));
}

/** Hands a file the API sent to the browser to save, bytes untouched. */
export function saveFile(fileName: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
