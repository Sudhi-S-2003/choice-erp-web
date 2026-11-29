// One fact on a record's page, "E-MAIL   asha@…": the label over the value on a phone, beside it (180 px) from 640 px. Rows
// sit in a card with `divide-y`. 27 Nov 2026: the staff page, the vehicle page and the home page each had their own copy.
// A long value without spaces (an e-mail address) wraps inside the card instead of running out of it.
import type { ReactNode } from 'react';

export function DetailRow({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="grid gap-1 px-5 py-3 sm:grid-cols-[180px_1fr] sm:gap-4">
      <div className="text-label-sm font-semibold uppercase tracking-wider text-slate-500">{label}</div>
      <div className="break-words text-sm text-slate-900">{children}</div>
    </div>
  );
}
