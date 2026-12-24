// Rules & settings → Document numbering (ADMIN). Tally keeps billing until cut-over, so the
// go-live invoice, receipt and challan numbers move up with it. A series can only be set above
// every number it has already used this financial year.
// A1: per company. The screen shows the open company's series with its own prefixes (CTL CW / CR / CLU,
// FS FW / FR / FLU). A4: the credit-note series (CTL/CN-n, not zero-filled) issues numbers now and moves like the others.
// 0.2.0 step 4-1/4-5: a series Tally numbers (or whose numbering is not known yet) is read only, with the last number in Tally.
import { Info, Lock, Save } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ErrorBox, LoadFailed } from '../../components/messages';
import { isApiError } from '../../api/errors';
import type { NumberingRow } from '../../api/masterViews';
import { docNoTooLong } from '../../api/settings';
import { Badge, Button, NumberInput, SkeletonForm } from '../../components/ui';
import { tallyRefusalText } from '../../domain/tallyCodes';
import { formatDay } from '../../lib/time';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { useSession } from '../../auth/session';
import { useActor } from '../../hooks/useActor';
import { useAction, useCompanies, useNumbering } from '../../hooks/useApi';
import { screenSeriesKey, useAdminActions } from '../../hooks/useAdminActions';
import { formatNo } from '../../domain/numbering';
import { numberingSchema, type EditableSeries } from '../../domain/schemas';
import { confirmFinal, type FinalRequest } from '../../store/confirm';
import { toast } from '../../store/toast';
import { AdminOnly, SettingsShell } from './SettingsPage';

export default function DocumentNumbering() {
  return (
    <AdminOnly need={DESK_ACCESS.numbering}>
      <NumberingForm />
    </AdminOnly>
  );
}

const NONE: never[] = [];

function NumberingForm() {
  const admin = useAdminActions();
  const numbering = useNumbering();
  const all = numbering.data ?? NONE;
  const { data: companies = NONE } = useCompanies();
  // The series are the open book's: its name, not the first company in the list
  const book = useSession((s) => s.activeCompany);
  const company = companies.find((c) => c.code === book);
  const actor = useActor();
  const rows = all;
  const [form, setForm] = useState<Partial<Record<EditableSeries, string>>>({});
  useEffect(() => {
    setForm(Object.fromEntries(all.map((r) => [r.key, String(r.next)])));
  }, [all]);

  const errorFor = (key: EditableSeries, used: number): string | null => {
    const raw = form[key] ?? '';
    const n = Number(raw);
    if (!/^\d+$/.test(raw.trim())) return 'Enter a whole number';
    const r = numberingSchema.safeParse({ [key]: n });
    if (!r.success) return r.error.issues[0]?.message ?? 'Invalid number';
    if (n <= used) return `Must be above ${used} — the lowest allowed is ${used + 1}`;
    return null;
  };
  // A series Tally numbers (or not known yet) is read only: never sent (the service refuses it, 409 SERIES_NUMBERED_BY_TALLY)
  const changed = rows.filter((r) => r.editable && form[r.key] !== undefined && Number(form[r.key]) !== r.next);
  const invalid = changed.some((r) => errorFor(r.key, r.highestUsed));
  const fy = /\/(\d\d-\d\d)$/.exec(all[0]?.preview ?? '')?.[1] ?? '';

  const save = useAction(
    () => admin.updateNumbering(Object.fromEntries(changed.map((r) => [r.key, Number(form[r.key])])), actor.id),
    // Tally took the series over since the screen was read: the plain words, and the list is read again (useAdminActions)
    (e) => tallyRefusalText(e),
  );
  // 422 DOC_NO_TOO_LONG: the next number would make a document number past the GST limit. The service's
  // sentence shows against its series, with the highest next number it can take
  const tooLong = docNoTooLong(save.error);
  const tooLongKey = tooLong ? screenSeriesKey(tooLong.key, book) : null;
  const tooLongShown = !!tooLongKey && rows.some((r) => r.key === tooLongKey);

  return (
    <SettingsShell subtitle={`Next numbers to issue for ${company?.name ?? 'this company'}. Raise them to follow Tally until cut-over.`}>
      <div className="mb-4 flex gap-2.5 rounded-xl bg-sky-50 p-3 text-xs text-sky-900 ring-1 ring-inset ring-sky-200">
        <Info className="mt-0.5 h-4 w-4 shrink-0" />
        <span>
          Each company numbers its own documents, and every series restarts at 1 in a new financial year (the year of the document's date in India). A series
          can only move above the highest number already used this year — invoices, credit notes, opening bills, receipts and challans all count — so a number can never be
          issued twice. Every change is written to the activity log.
        </span>
      </div>
      {numbering.error && !numbering.data ? (
        <LoadFailed error={numbering.error} onRetry={numbering.refetch} what="the document numbering" />
      ) : numbering.isLoading ? (
        <SkeletonForm fields={5} />
      ) : (
        <section className="card divide-y divide-slate-100">
          {rows.map((r) => {
            const err = form[r.key] !== undefined && Number(form[r.key]) !== r.next ? errorFor(r.key, r.highestUsed) : null;
            const refused = tooLong && tooLongKey === r.key ? tooLong : null;
            const n = Number(form[r.key]);
            const preview = Number.isInteger(n) && n > 0 && n <= 99999 ? formatNo({ prefix: { INST: r.prefix, RET: r.prefix, LULU: r.prefix, CN: r.prefix } }, r.key, n, fy) : '—';
            if (!r.editable) return <TallySeriesRow key={r.key} row={r} />;
            return (
              <label key={r.key} className="grid gap-3 p-5 sm:grid-cols-[1fr_200px] sm:items-start">
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-slate-900">
                    <span className="font-mono">{r.prefix}</span> · {r.label}
                  </span>
                  <span className="mt-0.5 block text-xs text-slate-500">
                    Last used: <span className="font-mono">{r.lastUsed ?? 'none this year'}</span>
                  </span>
                  <span className="mt-0.5 block text-xs text-slate-500">
                    Next to issue: <b className="font-mono text-slate-800">{preview}</b>
                  </span>
                </span>
                <span className="block">
                  <NumberInput
                    inputMode="numeric"
                    min={1}
                    className={`text-right font-mono font-semibold ${err || refused ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-500/20' : ''}`}
                    aria-invalid={err || refused ? true : undefined}
                    value={form[r.key] ?? ''}
                    onChange={(e) => {
                      setForm({ ...form, [r.key]: e.target.value });
                      // A new figure for the refused series: the refusal was about the one before
                      if (refused) save.reset();
                    }}
                  />
                  {err && <span className="mt-1 block text-xs text-rose-600">{err}</span>}
                  {!err && refused && (
                    <span role="alert" className="mt-1 block text-xs text-rose-700">
                      {refused.message}
                      {refused.highestAllowed && refused.highestAllowed > 0 ? (
                        <button type="button" className="ml-1 font-semibold underline" onClick={() => (setForm({ ...form, [r.key]: String(refused.highestAllowed) }), save.reset())}>
                          Use {refused.highestAllowed}
                        </button>
                      ) : null}
                    </span>
                  )}
                </span>
              </label>
            );
          })}
          <div className="flex flex-wrap items-center justify-end gap-3 p-5">
            {tooLong && !tooLongShown && (
              <div className="w-full">
                <ErrorBox error={save.error} />
              </div>
            )}
            <Button
              disabled={!changed.length || invalid}
              busy={save.isPending}
              busyLabel="Saving…"
              onClick={() =>
                void confirmFinal({
                  ...numberingReview(
                    company?.name ?? 'this company',
                    changed.map((r) => ({ series: `${r.prefix} · ${r.label}`, from: r.next, to: Number(form[r.key]) })),
                  ),
                  send: () =>
                    save.mutateAsync(undefined, {
                      onSuccess: () => toast.success(`Next numbers saved for ${changed.length} series.`),
                      // Tally took a series over since the screen was read: read it again, so it shows read only
                      onError: (e) => void (isApiError(e) && e.code === 'SERIES_NUMBERED_BY_TALLY' && numbering.refetch()),
                    }),
                })
              }
            >
              <Save className="h-4 w-4" /> Save numbering
            </Button>
          </div>
        </section>
      )}
    </SettingsShell>
  );
}

/** Who numbers a read-only series, in words: Tally, or not known yet (the safe side: read only until tally-sync reads its type). */
export function seriesOwnerText(row: Pick<NumberingRow, 'numberedBy' | 'tallyVoucherType'>): { badge: string; note: string } {
  const type = row.tallyVoucherType ? ` (voucher type ${row.tallyVoucherType})` : '';
  if (row.numberedBy === 'TALLY')
    return { badge: 'Numbered by Tally', note: `Tally gives each number${type}: the app's documents show "Number pending from Tally" until it comes. Change the series in Tally, not here.` };
  if (row.numberedBy === 'UNKNOWN')
    return { badge: 'Read only', note: `Whether Tally numbers this series${type} is not known yet: it stays read only until the Tally sync reads its voucher type.` };
  return { badge: 'Read only', note: 'This series is numbered by its own service and is not set here.' };
}

/** "Last number in Tally": the number with its voucher date, or that Tally has given none yet. */
export function lastInTallyText(row: Pick<NumberingRow, 'lastInTally' | 'lastInTallyDate'>): string {
  if (!row.lastInTally) return 'none yet';
  return row.lastInTallyDate ? `${row.lastInTally} on ${formatDay(row.lastInTallyDate)}` : row.lastInTally;
}

/** A series the app does not number (0.2.0 step 4-1, D2-3): shown read only, with the last number Tally gave. */
function TallySeriesRow({ row }: { row: NumberingRow }) {
  const owner = seriesOwnerText(row);
  return (
    <div className="grid gap-3 p-5 sm:grid-cols-[1fr_200px] sm:items-start" data-series-readonly={row.key}>
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-900">
          <span>
            <span className="font-mono">{row.prefix}</span> · {row.label}
          </span>
          <Badge tone={row.numberedBy === 'TALLY' ? 'violet' : 'slate'}>
            <Lock className="h-3 w-3" aria-hidden /> {owner.badge}
          </Badge>
        </div>
        <p className="mt-0.5 text-xs text-slate-500">
          Last number in Tally: <span className="font-mono text-slate-800">{lastInTallyText(row)}</span>
        </p>
        {/* Tally's own number above is the last one; the app's figure counts only the numbers it gave itself */}
        {row.numberedBy !== 'TALLY' && (
          <p className="mt-0.5 text-xs text-slate-500">
            Last used in the app: <span className="font-mono">{row.lastUsed ?? 'none this year'}</span>
          </p>
        )}
        <p className="mt-1 text-xs text-slate-600">{owner.note}</p>
      </div>
      <div className="text-xs text-slate-500 sm:text-right">Not set here</div>
    </div>
  );
}

/** The review before the next numbers are saved (D2-50): each series moved, from and to. A series never moves back down. */
export function numberingReview(company: string, moved: readonly { series: string; from: number; to: number }[]): FinalRequest {
  return {
    title: `Save the next numbers for ${moved.length === 1 ? '1 series' : `${moved.length} series`}?`,
    document: 'Document numbering',
    party: company,
    lines: moved.map((m) => ({ label: m.series, value: `${m.from} → ${m.to}` })),
    // The numbers the app issues; a series can only move above what it has used, never back
    tally: false,
    confirmLabel: 'Save numbering',
  };
}
