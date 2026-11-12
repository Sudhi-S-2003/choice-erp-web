// A1: Rules & settings → Opening balances (supervisor, per company). Download the sample, put your rows in, upload it:
// every row is checked and previewed with totals, then posted as OPENING entries (audited). Opening stock
// replaces the real-data estimate. Re-importing replaces a kind's earlier entries, with a confirmation, until
// go-live is marked.
import { CheckCircle2, Download, FileUp, Lock, Rocket, Upload, XCircle } from 'lucide-react';
import { useRef, useState } from 'react';
import { Badge, Button, Segmented, cx } from '../../components/ui';
import { DEMO_ACCESS } from '../../data/demoAccess';
import { useActor } from '../../hooks/useActor';
import { useAction, useOpeningStatus } from '../../hooks/useApi';
import { downloadCsv } from '../../lib/csv';
import { formatDateTime, formatINR } from '../../lib/format';
import { api } from '../../services/api';
import { OPENING_KIND_LABEL, type OpeningPreview } from '../../services/opening';
import { askNote } from '../../store/noteDialog';
import { toast } from '../../store/toast';
import type { OpeningKind } from '../../types';
import { AdminOnly, SettingsShell } from './SettingsPage';

const KINDS: OpeningKind[] = ['STOCK', 'CUSTOMER_BILLS', 'SUPPLIER_BILLS', 'CASH_BANK'];
const HINT: Record<OpeningKind, string> = {
  STOCK: 'item (SKU or Tally name), godown (code or name), qty, rate; batch and expiry (YYYY-MM-DD) optional. Replaces the estimated stock.',
  CUSTOMER_BILLS: 'customer (code or Tally ledger name), bill_ref, bill_date, due_date (blank = bill date + credit days), amount — one row per open bill.',
  SUPPLIER_BILLS: "supplier (code or Tally ledger name), bill_no (the supplier's), bill_date, due_date (blank = + payment terms), amount.",
  CASH_BANK: 'account (the Tally ledger), kind CASH or BANK, amount (negative for an overdraft).',
};
const FILE_NAME: Record<OpeningKind, string> = { STOCK: 'opening-stock', CUSTOMER_BILLS: 'opening-customer-bills', SUPPLIER_BILLS: 'opening-supplier-bills', CASH_BANK: 'opening-cash-bank' };

export default function OpeningBalances() {
  return (
    <AdminOnly need={DEMO_ACCESS.openingBalances}>
      <OpeningScreen />
    </AdminOnly>
  );
}

function OpeningScreen() {
  const { data: status } = useOpeningStatus();
  const actor = useActor();
  const [kind, setKind] = useState<OpeningKind>('STOCK');
  const [file, setFile] = useState<{ name: string; text: string } | null>(null);
  const [preview, setPreview] = useState<OpeningPreview | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const post = useAction(({ replace }: { replace: boolean }) => api.postOpening(kind, file!.text, replace, actor.id));
  const goLive = useAction(() => api.markGoLive(actor.id));

  const pickKind = (k: OpeningKind) => {
    setKind(k);
    setFile(null);
    setPreview(null);
  };

  const sample = async () => {
    const name = `${FILE_NAME[kind]}-sample.csv`;
    downloadCsv(name, await api.openingSample(kind));
    toast.success(`${name} downloaded.`);
  };

  const load = async (f: File | undefined) => {
    if (!f) return;
    const text = await f.text();
    setFile({ name: f.name, text });
    try {
      setPreview(await api.previewOpening(kind, text));
    } catch (e) {
      setPreview(null);
      toast.error(e instanceof Error ? e.message : String(e));
    }
    if (input.current) input.current.value = '';
  };

  const submit = async () => {
    if (!preview || !file) return;
    let replace = false;
    if (preview.replaces) {
      const typed = await askNote({
        title: `Replace the earlier ${OPENING_KIND_LABEL[kind].toLowerCase()}?`,
        message: `${preview.replaces} earlier opening entr${preview.replaces === 1 ? 'y is' : 'ies are'} replaced by this file${kind === 'STOCK' ? ' (estimated stock included)' : ''}. Allowed until go-live.`,
        label: 'Type REPLACE to confirm',
        confirmLabel: 'Replace and post',
        tone: 'warning',
      });
      if (typed === null) return;
      if (typed.trim().toUpperCase() !== 'REPLACE') return toast.error('Not posted: type REPLACE to confirm.');
      replace = true;
    }
    post.mutate(
      { replace },
      {
        onSuccess: (p) => {
          toast.success(`${OPENING_KIND_LABEL[kind]}: ${p.valid} row(s) posted as OPENING entries.`);
          setFile(null);
          setPreview(null);
        },
      },
    );
  };

  const markLive = async () => {
    const typed = await askNote({
      title: 'Mark go-live?',
      message: `Opening balances are locked for good: no more imports in this company.${status?.stockEstimated ? ' Stock is still the ESTIMATE — import opening stock first.' : ''}`,
      label: 'Type GO LIVE to confirm',
      confirmLabel: 'Mark go-live',
      tone: 'danger',
    });
    if (typed === null) return;
    if (typed.trim().toUpperCase() !== 'GO LIVE') return toast.error('Not marked: type GO LIVE to confirm.');
    goLive.mutate(undefined, { onSuccess: () => toast.success('Go-live marked: opening balances locked.') });
  };

  const locked = !!status?.goLiveAt;
  const blocked = preview?.blocked ?? null;

  return (
    <SettingsShell subtitle="Opening stock, customer and supplier bills, cash and bank — imported from CSV at go-live.">
      {status?.stockEstimated && (
        <div className="mb-4 flex gap-2.5 rounded-xl bg-amber-50 p-3 text-xs text-amber-900 ring-1 ring-inset ring-amber-200">
          <Badge tone="amber">Estimated opening stock</Badge>
          <span>
            Stock in this book is an <b>interim estimate</b> ({status.estimatedBatches} item(s), about 10 days of sampled sales). Import the opening stock to replace it. Balances
            are zero until imported.
          </span>
        </div>
      )}
      {locked && (
        <div className="mb-4 flex items-center gap-2.5 rounded-xl bg-slate-50 p-3 text-xs text-slate-700 ring-1 ring-inset ring-slate-200">
          <Lock className="h-4 w-4" /> Go-live marked {formatDateTime(status!.goLiveAt!)} by {status!.goLiveBy}: opening balances are locked.
        </div>
      )}

      <section className="card mb-4 p-4">
        <div className="grid gap-2 sm:grid-cols-4">
          {KINDS.map((k) => (
            <div key={k} className="rounded-xl bg-slate-50 p-3 ring-1 ring-inset ring-slate-200">
              <div className="text-label-sm font-semibold uppercase tracking-wider text-slate-500">{OPENING_KIND_LABEL[k]}</div>
              <div className="mt-1 text-sm font-semibold text-slate-900">{status?.counts[k].entries ?? 0} entries</div>
              <div className="text-xs text-slate-600 tabular-nums">{formatINR(status?.counts[k].total ?? 0)}</div>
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
          <Button variant="secondary" offline="ok" onClick={() => void sample()}>
            <Download className="h-4 w-4" /> Download sample CSV
          </Button>
          <Button variant="secondary" offline="ok" disabled={locked} onClick={() => input.current?.click()}>
            <FileUp className="h-4 w-4" /> Upload CSV
          </Button>
          <input ref={input} type="file" accept=".csv,text/csv" className="hidden" aria-label="Opening balances CSV" onChange={(e) => void load(e.target.files?.[0])} />
          {file && <span className="self-center text-xs text-slate-500">{file.name}</span>}
        </div>
        <p className="mt-2 text-xs text-slate-500">The sample uses this book's own names, with example quantities and amounts. Replace its rows with your figures before uploading.</p>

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
            <div className="max-h-[420px] overflow-auto rounded-xl ring-1 ring-slate-200">
              <table className="w-full min-w-[560px] text-xs">
                <thead className="table-head sticky top-0">
                  <tr>
                    <th className="px-2 py-1.5">Line</th>
                    {preview.columns.map((c) => (
                      <th key={c} className="px-2 py-1.5">
                        {c}
                      </th>
                    ))}
                    <th className="px-2 py-1.5 text-right">Value</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {preview.rows.map((r) => (
                    <tr key={r.line} className={cx(!r.ok && 'bg-rose-50')}>
                      <td className="px-2 py-1 text-slate-500">{r.line}</td>
                      {r.cells.map((c, i) => (
                        <td key={i} className="px-2 py-1">
                          {c}
                        </td>
                      ))}
                      <td className="px-2 py-1 text-right tabular-nums">{r.ok ? formatINR(r.amount) : <span className="font-medium text-rose-700">{r.error}</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
              {preview.invalid > 0 && <span className="text-xs text-rose-700">Fix the refused rows and upload the file again.</span>}
              <Button disabled={!!blocked || preview.invalid > 0 || post.isPending} onClick={() => void submit()}>
                <Upload className="h-4 w-4" /> Post {preview.valid} row(s) as opening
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
              <li key={c.account} className="flex justify-between py-1.5">
                <span>
                  {c.account} <span className="text-xs text-slate-500">· {c.kind}</span>
                </span>
                <span className="tabular-nums">{formatINR(c.amount)}</span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-[11px] text-slate-500">Held for the cash book and bank reconciliation of Phase 2.</p>
        </section>
      )}

      {status && status.imports.length > 0 && (
        <section className="card mt-4 p-4">
          <h3 className="text-sm font-semibold text-slate-900">Imports</h3>
          <ul className="mt-2 divide-y divide-slate-100 text-xs text-slate-600">
            {status.imports.map((i) => (
              <li key={i.id} className="flex flex-wrap justify-between gap-2 py-1.5">
                <span>
                  <b className="text-slate-800">{i.label}</b> · {i.rows} row(s){i.replaced ? ' · replaced earlier entries' : ''}
                </span>
                <span>
                  {formatINR(i.total)} · {formatDateTime(i.at)} · {i.byName}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {!locked && (
        <div className="mt-4 flex justify-end">
          <Button variant="danger" onClick={() => void markLive()} disabled={goLive.isPending}>
            <Rocket className="h-4 w-4" /> Mark go-live (lock opening balances)
          </Button>
        </div>
      )}
    </SettingsShell>
  );
}
