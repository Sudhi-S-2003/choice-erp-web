// A1: Rules & settings → Opening balances (supervisor, per company). Download the sample, put your rows in, upload it:
// every row is checked and previewed with totals, then posted as OPENING entries (audited). Each kind goes to the service
// that owns it (api/opening.ts); the status and the go-live are one call for all of them. Re-importing replaces a kind's
// earlier entries, with a confirmation, until go-live is marked.
import { CheckCircle2, Download, FileUp, Lock, Rocket, Upload, XCircle } from 'lucide-react';
import { useState } from 'react';
import { LoadFailed } from '../../components/messages';
import { Badge, Button, FileButton, Segmented, Table, TableScroll, TBody, TD, TH, THead, TR, cx } from '../../components/ui';
import type { ApiOpeningPreview, OpeningKind } from '../../api/opening';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { useAdminActions } from '../../hooks/useAdminActions';
import { useAction, useOpeningStatus } from '../../hooks/useApi';
import { countOf, formatINR } from '../../lib/format';
import { formatInstant } from '../../lib/time';
import { OPENING_KIND_LABEL } from '../../domain/opening';
import { confirmFinal, type FinalRequest } from '../../store/confirm';
import { askNote } from '../../store/noteDialog';
import { toast } from '../../store/toast';
import { AdminOnly, SettingsShell } from './SettingsPage';

const KINDS: OpeningKind[] = ['STOCK', 'CUSTOMER_BILLS', 'SUPPLIER_BILLS', 'CASH_BANK'];
const HINT: Record<OpeningKind, string> = {
  STOCK: 'item (SKU or Tally name), godown (code or name), qty, rate; batch and expiry (YYYY-MM-DD) optional.',
  CUSTOMER_BILLS: 'customer (code or Tally ledger name), bill_ref, bill_date, due_date (blank = worked out from the bill date and the customer’s credit terms, days or cycle), amount — one row per open bill.',
  SUPPLIER_BILLS: "supplier (code or Tally ledger name), bill_no (the supplier's), bill_date, due_date (blank = + payment terms), amount.",
  CASH_BANK: 'account (the Tally ledger), kind CASH or BANK, amount (negative for an overdraft).',
};

/** A figure the person may not see (stock is valued at cost): a dash, not a zero. */
const money = (n: number | null | undefined) => (n == null ? '—' : formatINR(n));

export default function OpeningBalances() {
  return (
    <AdminOnly need={DESK_ACCESS.openingBalances}>
      <OpeningScreen />
    </AdminOnly>
  );
}

function OpeningScreen() {
  const { data: status, error, refetch } = useOpeningStatus();
  const admin = useAdminActions();
  const [kind, setKind] = useState<OpeningKind>('STOCK');
  const [file, setFile] = useState<{ name: string; text: string } | null>(null);
  const [preview, setPreview] = useState<ApiOpeningPreview | null>(null);

  const sample = useAction((k: OpeningKind) => admin.downloadOpeningSample(k));
  const check = useAction(({ k, text }: { k: OpeningKind; text: string }) => admin.previewOpening(k, text));
  const post = useAction(({ replace }: { replace: boolean }) => admin.postOpening(kind, file!.text, preview?.importId ?? null, replace));
  const goLive = useAction(() => admin.markGoLive());

  const pickKind = (k: OpeningKind) => {
    setKind(k);
    setFile(null);
    setPreview(null);
  };

  const load = async (f: File | undefined) => {
    if (!f) {
      // The file was removed: nothing left to check or post
      setFile(null);
      setPreview(null);
      return;
    }
    const text = await f.text();
    setFile({ name: f.name, text });
    setPreview(null);
    // Checked against this book's masters now; nothing is posted until the button below
    check.mutate({ k: kind, text }, { onSuccess: setPreview });
  };

  const submit = async () => {
    if (!preview || !file) return;
    let replace = false;
    const review = openingReview(OPENING_KIND_LABEL[kind], file.name, preview);
    const done = {
      onSuccess: (p: { posted: number }) => {
        toast.success(`${OPENING_KIND_LABEL[kind]}: ${countOf(p.posted, 'row')} posted as OPENING entries.`);
        setFile(null);
        setPreview(null);
      },
    };
    // D2-50: posting with nothing to replace is the final review; replacing keeps its typed word, with the same review
    if (!preview.replaces) return void confirmFinal({ ...review, send: () => post.mutateAsync({ replace: false }, done) });
    if (preview.replaces) {
      const typed = await askNote({
        title: `Replace the earlier ${OPENING_KIND_LABEL[kind].toLowerCase()}?`,
        message: `${preview.replaces} earlier opening entr${preview.replaces === 1 ? 'y is' : 'ies are'} replaced by this file. Allowed until go-live.`,
        label: 'Type REPLACE to confirm',
        confirmLabel: 'Replace and post',
        tone: 'warning',
        review,
      });
      if (typed === null) return;
      if (typed.trim().toUpperCase() !== 'REPLACE') return toast.error('Not posted: type REPLACE to confirm.');
      replace = true;
    }
    post.mutate({ replace }, done);
  };

  const markLive = async () => {
    const typed = await askNote({
      title: 'Mark go-live?',
      message: 'Opening balances are locked for good: no more imports in this company, for any kind.',
      label: 'Type GO LIVE to confirm',
      confirmLabel: 'Mark go-live',
      tone: 'danger',
      review: { document: 'Go-live of the opening balances', figures: [{ label: 'Then', value: 'No more opening imports in this company, for any kind' }], tally: false },
    });
    if (typed === null) return;
    if (typed.trim().toUpperCase() !== 'GO LIVE') return toast.error('Not marked: type GO LIVE to confirm.');
    goLive.mutate(undefined, { onSuccess: () => toast.success('Go-live marked: opening balances locked.') });
  };

  const locked = !!status?.goLiveAt;
  // A go-live that did not finish leaves some kinds locked: those take no more files
  const kindLocked = !!status?.goLive.find((g) => g.kind === kind)?.goLiveAt;
  const blocked = preview?.blocked ?? null;
  const rowCount = preview?.pagination.totalItems ?? 0;

  return (
    <SettingsShell subtitle="Opening stock, customer and supplier bills, cash and bank — imported from CSV at go-live.">
      {error && !status && (
        <div className="mb-4">
          <LoadFailed error={error} onRetry={refetch} what="the opening balances" />
        </div>
      )}
      {locked && (
        <div className="mb-4 flex items-center gap-2.5 rounded-xl bg-slate-50 p-3 text-xs text-slate-700 ring-1 ring-inset ring-slate-200">
          <Lock className="h-4 w-4 shrink-0" /> Go-live marked {formatInstant(status!.goLiveAt!)}
          {status!.goLiveBy ? ` by ${status!.goLiveBy}` : ''}: opening balances are locked.
        </div>
      )}

      <section className="card mb-4 p-4">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {KINDS.map((k) => (
            <div key={k} className="rounded-xl bg-slate-50 p-3 ring-1 ring-inset ring-slate-200">
              <div className="text-label-sm font-semibold uppercase tracking-wider text-slate-500">{OPENING_KIND_LABEL[k]}</div>
              <div className="mt-1 text-sm font-semibold text-slate-900">{countOf(status?.counts[k].entries ?? 0, 'entry', 'entries')}</div>
              <div className="text-xs text-slate-600 tabular-nums">{status ? money(status.counts[k].total) : '—'}</div>
              {!locked && status?.goLive.find((g) => g.kind === k)?.goLiveAt && (
                <Badge tone="slate" className="mt-1">
                  <Lock className="h-3 w-3" /> Locked
                </Badge>
              )}
            </div>
          ))}
        </div>
      </section>

      <section className="card p-4">
        <div className="-mx-1 overflow-x-auto px-1 pb-1">
          <Segmented value={kind} onChange={pickKind} options={KINDS.map((k) => ({ value: k, label: OPENING_KIND_LABEL[k] }))} />
        </div>
        <p className="mt-3 text-xs text-slate-600">
          <b>Columns:</b> {HINT[kind]}
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button
            variant="secondary"
            offline="pause"
            busy={sample.isPending}
            busyLabel="Downloading…"
            onClick={() => sample.mutate(kind, { onSuccess: (r) => toast.success(`${r.fileName} downloaded.`) })}
          >
            <Download className="h-4 w-4" /> Download sample CSV
          </Button>
          <FileButton
            label="Upload CSV"
            icon={<FileUp className="h-4 w-4" aria-hidden />}
            accept=".csv,text/csv"
            offline="pause"
            disabled={locked || kindLocked}
            busy={check.isPending}
            busyLabel="Checking…"
            fileName={file?.name ?? null}
            onFiles={([f]) => void load(f)}
          />
        </div>
        <p className="mt-2 text-xs text-slate-500">
          {kindLocked && !locked
            ? `${OPENING_KIND_LABEL[kind]} are locked: mark go-live again below to lock the rest.`
            : "The sample uses this book's own names, with example quantities and amounts. Replace its rows with your figures before uploading."}
        </p>

        {preview && (
          <div className="mt-4">
            <div className="mb-2 flex flex-wrap items-center gap-2 text-sm">
              <Badge tone="emerald">
                <CheckCircle2 className="h-3.5 w-3.5" /> {preview.valid} ready
              </Badge>
              {preview.invalid > 0 && (
                <Badge tone="rose">
                  <XCircle className="h-3.5 w-3.5" /> {preview.invalid} refused
                </Badge>
              )}
              <span className="text-slate-600">
                Total <b className="tabular-nums text-slate-900">{formatINR(preview.total)}</b>
              </span>
              {preview.replaces > 0 && <Badge tone="amber">Replaces {preview.replaces} earlier entr{preview.replaces === 1 ? 'y' : 'ies'}</Badge>}
            </div>
            {blocked && <p className="mb-2 rounded-lg bg-rose-50 p-2 text-xs text-rose-700 ring-1 ring-inset ring-rose-200">{blocked}</p>}
            {rowCount > preview.items.length && (
              <p className="mb-2 text-xs text-slate-500">
                Showing {preview.items.length} of {rowCount} rows{preview.invalid > 0 ? ', refused rows first' : ''}.
              </p>
            )}
            {/* No box of its own (the page is the one scroller): a long file's header row floats under the top bar instead */}
            <TableScroll label="Rows in the file" className="rounded-xl ring-1 ring-slate-200" floatingHeader>
              <Table density="compact" className="min-w-[560px]">
                <THead>
                  <TH>Line</TH>
                  {preview.columns.map((c) => (
                    <TH key={c}>{c}</TH>
                  ))}
                  <TH numeric>Value</TH>
                </THead>
                <TBody className="text-xs">
                  {preview.items.map((r) => (
                    <TR key={r.line} hover={false} className={cx(!r.ok && 'bg-rose-50')}>
                      <TD className="text-slate-500">{r.line}</TD>
                      {r.cells.map((c, i) => (
                        <TD key={i}>{c}</TD>
                      ))}
                      {/* A refused row's reason wraps; an amount stays on one line */}
                      <TD align="right" className="tabular-nums">
                        {r.ok ? <span className="whitespace-nowrap">{formatINR(r.amount)}</span> : <span className="font-medium text-rose-700">{r.error}</span>}
                      </TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </TableScroll>
            <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
              {preview.invalid > 0 && <span className="text-xs text-rose-700">Fix the refused rows and upload the file again.</span>}
              <Button disabled={!!blocked || preview.invalid > 0 || preview.valid === 0} busy={post.isPending} busyLabel="Posting…" onClick={() => void submit()}>
                <Upload className="h-4 w-4" /> Post {countOf(preview.valid, 'row')} as opening
              </Button>
            </div>
          </div>
        )}
      </section>

      {status && status.cashBank.length > 0 && (
        <section className="card mt-4 p-4">
          <h3 className="text-sm font-semibold text-slate-900">Cash and bank at opening</h3>
          <ul className="mt-2 divide-y divide-slate-100 text-sm">
            {status.cashBank.map((c) => (
              <li key={`${c.account}-${c.kind}`} className="flex justify-between gap-3 py-1.5">
                <span className="min-w-0 break-words">
                  {c.account} <span className="text-xs text-slate-500">· {c.kind}</span>
                </span>
                <span className="tabular-nums">{formatINR(c.amount)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {status && status.imports.length > 0 && (
        <section className="card mt-4 p-4">
          <h3 className="text-sm font-semibold text-slate-900">Imports</h3>
          <ul className="mt-2 divide-y divide-slate-100 text-xs text-slate-600">
            {status.imports.map((i) => (
              <li key={i.id} className="flex flex-wrap justify-between gap-2 py-1.5">
                <span>
                  <b className="text-slate-800">{i.label}</b> · {countOf(i.rows, 'row')}{i.replaced ? ' · replaced earlier entries' : ''}
                </span>
                <span>
                  {money(i.total)} · {formatInstant(i.at)} · {i.byName}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {status && !locked && (
        <div className="mt-4 flex justify-end">
          <Button variant="danger" offline="pause" onClick={() => void markLive()} busy={goLive.isPending} busyLabel="Locking…">
            <Rocket className="h-4 w-4" /> Mark go-live (lock opening balances)
          </Button>
        </div>
      )}
    </SettingsShell>
  );
}

/**
 * The review before opening balances are posted (D2-50): the kind, the file, the rows and their total, and what it replaces.
 * Opening entries never go to Tally (Tally already holds them), so the fixed line is the local one.
 */
export function openingReview(kind: string, file: string, p: Pick<ApiOpeningPreview, 'valid' | 'total' | 'replaces'>): FinalRequest {
  return {
    title: `Post ${countOf(p.valid, 'row')} as opening ${kind.toLowerCase()}?`,
    document: `${kind} from ${file}`,
    figures: [
      { label: 'Rows', value: p.valid.toLocaleString('en-IN') },
      { label: 'Total', value: formatINR(p.total) },
      ...(p.replaces ? [{ label: 'Replaces', value: countOf(p.replaces, 'earlier entry', 'earlier entries') }] : []),
    ],
    tally: false,
    confirmLabel: `Post ${countOf(p.valid, 'row')}`,
  };
}
