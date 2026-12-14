// The short review a final post shows before it goes (D2-50, store/confirm.ts `confirmFinal`), also under a reason prompt
// for a final step (store/noteDialog.ts `review`): the document, the party, the figures that matter, up to eight lines
// (bills settled and their balance after, items and godowns) and the fixed line about Tally.
import { AlertTriangle } from 'lucide-react';
import { FINAL_LINES_SHOWN, FINAL_LOCAL_LINE, FINAL_TALLY_LINE, type FinalReview } from '../store/confirm';

export function FinalReviewView({ review, failed = false }: { review: FinalReview; failed?: boolean }) {
  const { document, party, figures = [], lines = [], tally = true } = review;
  const shown = lines.slice(0, FINAL_LINES_SHOWN);
  const more = lines.length - shown.length;
  return (
    <div className="space-y-3 text-sm" data-final-review>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
        <dt className="text-slate-500">Document</dt>
        <dd className="text-right font-medium text-slate-900">{document}</dd>
        {party && (
          <>
            <dt className="text-slate-500">Party</dt>
            <dd className="text-right font-medium text-slate-900">{party}</dd>
          </>
        )}
        {figures.map((f) => (
          <div key={f.label} className="contents">
            <dt className="text-slate-500">{f.label}</dt>
            <dd className="text-right font-semibold tabular-nums text-slate-900">{f.value}</dd>
          </div>
        ))}
      </dl>
      {shown.length > 0 && (
        <ul className="divide-y divide-slate-100 rounded-xl ring-1 ring-slate-200">
          {shown.map((l, i) => (
            <li key={i} className="flex items-start justify-between gap-3 px-3 py-2">
              <span className="min-w-0">
                <span className="block break-words text-slate-800">{l.label}</span>
                {l.detail && <span className="block text-xs text-slate-500">{l.detail}</span>}
              </span>
              {l.value !== undefined && <span className="shrink-0 tabular-nums text-slate-900">{l.value}</span>}
            </li>
          ))}
          {more > 0 && <li className="px-3 py-2 text-slate-500">and {more} more</li>}
        </ul>
      )}
      <p className="flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2 font-medium text-amber-900 ring-1 ring-amber-600/25">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        {tally ? FINAL_TALLY_LINE : FINAL_LOCAL_LINE}
      </p>
      {failed && (
        <p role="alert" className="rounded-xl bg-rose-50 px-3 py-2 text-rose-800 ring-1 ring-rose-600/20">
          It did not go through. Press the button again to retry the same request, or Cancel.
        </p>
      )}
    </div>
  );
}
