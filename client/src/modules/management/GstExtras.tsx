// The GST returns tab's other parts (web 0.1.0, 26 Nov 2026), beside the GSTR-1 summary and the GSTR-2B match in
// GstReturns.tsx:
// - GSTR-3B summary: GET /compliance/gst/gstr-3b/summary (reports:statutory_tax): output tax after credit notes (3.1a), ITC
//   as per the purchase bills and as per the imported 2B, and the indicative cash per head (not the amount payable: the
//   service says what it leaves out).
// - Downloads: the GSTR-1 sections, the 3B and the 2B match as the service's CSVs (reports:statutory_export), fetched with the
//   book's header and saved under the service's file name.
// - Import GSTR-2B: the portal's JSON read in the browser (domain/statutory.ts readGstr2bFile), shown before anything is sent
//   (invoices, totals, what is left out and why), then POST /compliance/gst/gstr-2b/import (reports:statutory_export), which
//   replaces the month's import.
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Download, FileUp } from 'lucide-react';
import { useState } from 'react';
import type { ApiGstr3b, Gstr1Section } from '../../api/compliance';
import { useSession } from '../../auth/session';
import { FileButton } from '../../components/FileButton';
import { Badge, Button, Menu, Modal, SkeletonMetricGrid, Table, TableScroll, TBody, TD, TH, THead, TR, cx, type MenuItem } from '../../components/ui';
import { ErrorRef } from '../../components/messages';
import { GSTR2B_MAX_ROWS, readGstr2bFile, skippedWords, type Gstr2bFile } from '../../domain/statutory';
import { LIVE, useAction } from '../../hooks/useApi';
import { invalidateLive } from '../../hooks/liveCache';
import { numberPendingLeftOutText } from '../../lib/docNo';
import { countOf, formatINR } from '../../lib/format';
import { MONTH_NAMES, formatInstant } from '../../lib/time';
import { toast } from '../../store/toast';
import { saveDownload, useRouteCan } from '../documents/StatutoryDialogs';

const loadLive = () => import('../../api/billingLive');

/** "November 2026" for 2026-11. */
export const monthWords = (period: string) => {
  const [y, m] = period.split('-').map(Number);
  return m >= 1 && m <= 12 ? `${MONTH_NAMES[m - 1]} ${y}` : period;
};

const GSTR1_FILES: { section: Gstr1Section; label: string }[] = [
  { section: 'B2B', label: 'GSTR-1 B2B invoices' },
  { section: 'B2C', label: 'GSTR-1 B2C invoices' },
  { section: 'HSN', label: 'GSTR-1 HSN summary' },
  { section: 'CDNR', label: 'GSTR-1 credit notes, registered' },
  { section: 'CDNUR', label: 'GSTR-1 credit notes, unregistered' },
];

/** The month's CSVs, for whoever holds reports:statutory_export (each route's own permission). */
export function GstDownloads({ period }: { period: string }) {
  const can = useRouteCan();
  const [busy, setBusy] = useState(false);
  const get = (fetch: () => Promise<{ blob: Blob; fileName: string | null }>, fallback: string) => {
    setBusy(true);
    void saveDownload(fetch, fallback).finally(() => setBusy(false));
  };
  const items: MenuItem[] = [
    ...(can('GET /compliance/gst/gstr-1/export')
      ? GSTR1_FILES.map((f): MenuItem => ({ key: f.section, label: f.label, onSelect: () => get(async () => (await loadLive()).downloadGstr1Csv(period, f.section), `GSTR1-${f.section}-${period}.csv`) }))
      : []),
    ...(can('GET /compliance/gst/gstr-3b/export') ? [{ key: '3b', label: 'GSTR-3B summary', onSelect: () => get(async () => (await loadLive()).downloadGstr3bCsv(period), `GSTR3B-${period}.csv`) }] : []),
    ...(can('GET /compliance/gst/gstr-2b/export') ? [{ key: '2b', label: 'GSTR-2B match (every row)', onSelect: () => get(async () => (await loadLive()).downloadGstr2bCsv(period), `GSTR2B-MATCH-${period}.csv`) }] : []),
  ];
  if (!items.length) return null;
  return (
    <Menu
      label={
        <>
          <Download className="h-4 w-4" aria-hidden /> {busy ? 'Downloading…' : 'Download CSV'}
        </>
      }
      ariaLabel={`Download a CSV for ${monthWords(period)}`}
      items={items}
      buttonClassName="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-xl bg-white px-3.5 text-sm font-semibold text-slate-700 shadow-sm ring-1 ring-inset ring-slate-300 hover:bg-slate-50 [@media(pointer:coarse)]:h-12"
    />
  );
}

function Heads({ title, igst, cgst, sgst, total, note, tone }: { title: string; igst: number; cgst: number; sgst: number; total?: number; note?: string; tone?: 'amber' }) {
  return (
    <div className={cx('card p-4', tone === 'amber' && 'ring-1 ring-amber-200')}>
      <div className="text-xs font-medium text-slate-600">{title}</div>
      <div className="mt-0.5 text-xl font-semibold tracking-tight text-slate-900 tabular-nums">{formatINR(total ?? igst + cgst + sgst)}</div>
      <div className="mt-0.5 text-xs text-slate-600 tabular-nums">
        IGST {formatINR(igst)} · CGST {formatINR(cgst)} · SGST {formatINR(sgst)}
      </div>
      {note && <div className="mt-1 text-xs text-slate-500">{note}</div>}
    </div>
  );
}

/** The month's GSTR-3B as the service works it out. */
export function Gstr3bSection({ period, valid }: { period: string; valid: boolean }) {
  const company = useSession((s) => s.activeCompany);
  const q = useQuery<ApiGstr3b, Error>({
    queryKey: [LIVE, company, 'gstr3b', period],
    queryFn: async ({ signal }) => (await loadLive()).getGstr3bSummary(period, signal),
    enabled: !!company && valid,
    retry: false,
    placeholderData: (p) => p,
  });
  const g = q.data;
  return (
    <div className="space-y-3">
      <h3 className="text-title-sm font-semibold text-slate-900">GSTR-3B summary</h3>
      {q.error ? (
        <p className="flex items-center gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span className="min-w-0">
            {q.error.message}
            <ErrorRef error={q.error} />
          </span>
        </p>
      ) : !g ? (
        <SkeletonMetricGrid />
      ) : (
        <div className={cx('space-y-3', q.isFetching && 'opacity-60')}>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Heads title="Output tax (3.1a), after credit notes" igst={g.outwardTaxable.igst} cgst={g.outwardTaxable.cgst} sgst={g.outwardTaxable.sgst} total={g.outwardTaxable.tax} note={`On taxable ${formatINR(g.outwardTaxable.taxable)}; credit notes took off ${formatINR(g.creditNotes.tax)}`} />
            <Heads title="ITC as per purchase bills" igst={g.itcAsPerBooks.igst} cgst={g.itcAsPerBooks.cgst} sgst={g.itcAsPerBooks.sgst} total={g.itcAsPerBooks.total} note={countOf(g.itcAsPerBooks.billCount, 'bill')} />
            {g.itcAsPer2b.imported ? (
              <Heads title="ITC as per GSTR-2B" igst={g.itcAsPer2b.igst} cgst={g.itcAsPer2b.cgst} sgst={g.itcAsPer2b.sgst} total={g.itcAsPer2b.total} note={`${countOf(g.itcAsPer2b.rowCount, 'invoice')} with credit available`} />
            ) : (
              <div className="card p-4 text-sm text-slate-600">
                <div className="text-xs font-medium text-slate-600">ITC as per GSTR-2B</div>
                <p className="mt-1">No GSTR-2B imported for {monthWords(period)} yet.</p>
              </div>
            )}
            <Heads title="Indicative cash" igst={g.indicativeCash.igst} cgst={g.indicativeCash.cgst} sgst={g.indicativeCash.sgst} tone="amber" note="Output tax less book ITC per head, no cross-use: not the amount payable." />
          </div>
          {g.checks.cancelledInvoicesExcluded > 0 && <Badge>{countOf(g.checks.cancelledInvoicesExcluded, 'cancelled invoice')} left out</Badge>}
          {numberPendingLeftOutText(g.checks.numberPendingExcluded) && <Badge tone="amber">{numberPendingLeftOutText(g.checks.numberPendingExcluded)}</Badge>}
          {g.interStateToUnregistered.length > 0 && (
            <TableScroll label="Inter-state supplies to unregistered buyers (3.2)" className="card">
              <Table className="min-w-[520px] tabular-nums">
                <THead>
                  <TH>Place of supply (3.2)</TH>
                  <TH numeric width="10rem">
                    Taxable
                  </TH>
                  <TH numeric width="9rem">
                    IGST
                  </TH>
                </THead>
                <TBody>
                  {g.interStateToUnregistered.map((r) => (
                    <TR key={r.placeOfSupply}>
                      <TD className="break-words">{r.placeOfSupply}</TD>
                      <TD numeric>{formatINR(r.taxable)}</TD>
                      <TD numeric>{formatINR(r.igst)}</TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </TableScroll>
          )}
          {g.notCovered.length > 0 && (
            <ul className="space-y-1 px-1 text-xs text-slate-600">
              {g.notCovered.map((n) => (
                <li key={n}>· Not covered: {n}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

/** The month's 2B import: choose the portal's JSON, read it, see what goes in, then send it. */
export function Gstr2bImportDialog({ open, period, importedAt, onClose, onImported }: { open: boolean; period: string; importedAt: string | null; onClose: () => void; onImported: (period: string) => void }) {
  // Mounted only while open: a new opening starts with no file
  return open ? <OpenImportDialog period={period} importedAt={importedAt} onClose={onClose} onImported={onImported} /> : null;
}

function OpenImportDialog({ period, importedAt, onClose, onImported }: { period: string; importedAt: string | null; onClose: () => void; onImported: (period: string) => void }) {
  const qc = useQueryClient();
  const [file, setFile] = useState<{ name: string; read: Gstr2bFile } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const send = useAction(async (a: { period: string; read: Gstr2bFile }) => (await loadLive()).importGstr2b(a.period, a.read.rows));
  // The file's own month wins (the portal writes it); a flat file without one goes in as the month on screen
  const target = file?.read.period ?? period;
  const choose = async (f: File | undefined) => {
    setFile(null);
    setProblem(null);
    if (!f) return;
    try {
      const read = readGstr2bFile(await f.text());
      if (!read.rows.length) setProblem('The file has no invoice the import can take.');
      else if (read.rows.length > GSTR2B_MAX_ROWS) setProblem(`The file has ${read.rows.length.toLocaleString('en-IN')} invoices; one import takes at most ${GSTR2B_MAX_ROWS.toLocaleString('en-IN')}.`);
      setFile({ name: f.name, read });
    } catch (e) {
      setProblem((e as Error).message);
    }
  };
  const r = file?.read;
  const ready = !!r && !problem && r.rows.length > 0;
  const replaces = target === period && importedAt;
  return (
    <Modal
      open
      onClose={onClose}
      size="md"
      title="Import GSTR-2B"
      subtitle="The JSON downloaded from the GST portal (Returns > GSTR-2B > Download JSON). Invoice rows are matched against the purchase bills."
      dismissible={!send.isPending}
      dirty={!!file}
      footer={
        <>
          <Button variant="secondary" offline="ok" onClick={onClose} disabled={send.isPending}>
            Cancel
          </Button>
          <Button
            offline="pause"
            disabled={!ready}
            busy={send.isPending}
            busyLabel="Importing…"
            onClick={() =>
              r &&
              send.mutate(
                { period: target, read: r },
                {
                  onSuccess: (res) => {
                    toast.success(`GSTR-2B for ${monthWords(res.period)} imported: ${countOf(res.storedInvoices, 'invoice')}.`);
                    void invalidateLive(qc, 'gstReturns');
                    onImported(res.period);
                  },
                },
              )
            }
          >
            <FileUp className="h-4 w-4" /> Import {r ? countOf(r.rows.length, 'invoice') : ''}
          </Button>
        </>
      }
    >
      <div className="space-y-4 text-sm">
        <FileButton label="Choose the GSTR-2B JSON" accept=".json,application/json" onFiles={([f]) => void choose(f)} autoFocus />
        {problem && (
          <p className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-rose-700" role="alert">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {problem}
          </p>
        )}
        {r && !problem && (
          <div className="space-y-3">
            <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
              <div>
                <dt className="text-xs text-slate-500">Return month</dt>
                <dd className="font-medium text-slate-900">{monthWords(target)}</dd>
              </div>
              {r.gstin && (
                <div>
                  <dt className="text-xs text-slate-500">For GSTIN</dt>
                  <dd className="font-mono text-xs">{r.gstin}</dd>
                </div>
              )}
              <div>
                <dt className="text-xs text-slate-500">Invoices</dt>
                <dd className="text-slate-900">{countOf(r.rows.length, 'invoice')}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Taxable · tax</dt>
                <dd className="tabular-nums text-slate-900">
                  {formatINR(r.totals.taxable)} · {formatINR(r.totals.tax)}
                </dd>
              </div>
              {r.totals.itcBlocked > 0 && (
                <div className="sm:col-span-2">
                  <dt className="text-xs text-slate-500">Credit not available (marked N on the portal)</dt>
                  <dd className="tabular-nums text-slate-900">{formatINR(r.totals.itcBlocked)}</dd>
                </div>
              )}
            </dl>
            {target !== period && <p className="rounded-xl bg-amber-50 px-3 py-2 text-amber-800">The file is for {monthWords(target)}, not {monthWords(period)}: it goes in as {monthWords(target)}, and the page moves there.</p>}
            {replaces && <p className="rounded-xl bg-amber-50 px-3 py-2 text-amber-800">This replaces the GSTR-2B imported for {monthWords(period)} on {formatInstant(importedAt)}.</p>}
            {Object.keys(r.skipped).length > 0 && (
              <p className="text-xs text-slate-600">
                Left out (the match takes invoices only): {Object.entries(r.skipped)
                  .map(([k, n]) => `${n.toLocaleString('en-IN')} ${skippedWords(k)}`)
                  .join(', ')}
                .
              </p>
            )}
            {r.refused.length > 0 && (
              <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3 text-xs text-amber-900">
                <div className="font-semibold">Not imported: the service would refuse these</div>
                <ul className="mt-1 space-y-0.5 break-words">
                  {r.refused.map((t) => (
                    <li key={t}>· {t}</li>
                  ))}
                </ul>
              </div>
            )}
            <p className="text-xs text-slate-500">From {file?.name}. Nothing is sent until you press Import.</p>
          </div>
        )}
      </div>
    </Modal>
  );
}
