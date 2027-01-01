// Stage 7: the month's GST returns from compliance-einvoice-service, for whoever holds reports:statutory_tax: the GSTR-1
// summary (B2B, B2C, credit notes, HSN, with the service's own checks) and the GSTR-2B match of the imported 2B against the
// purchase bills. Read-only: the figures are the service's; what it does not cover, it says.
// Web 0.1.0 (26 Nov 2026): the GSTR-3B summary, the CSV downloads and the GSTR-2B import (GstExtras.tsx), and the match's
// status filter (on the server).
import { AlertTriangle, CheckCircle2, FileUp, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import type { ApiGstr1, ApiGstr2b } from '../../api/compliance';
import { Badge, Button, MappedBadge, MonthField, Select, Pagination, ResultsRegion, SkeletonMetricGrid, SkeletonTable, Table, TableScroll, TBody, TD, TH, THead, TR, cx, type Tone } from '../../components/ui';
import { ErrorRef } from '../../components/messages';
import { useKeysetPages, useLearnNext } from '../../hooks/useKeysetPages';
import { cursorPageOf } from '../../hooks/useServerList';
import { useSession } from '../../auth/session';
import { LIVE, useAction } from '../../hooks/useApi';
import { invalidateLive } from '../../hooks/liveCache';
import { isApiError } from '../../api/errors';
import { toast } from '../../store/toast';
import { numberPendingLeftOutText } from '../../lib/docNo';
import { countOf, formatINR } from '../../lib/format';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { businessToday, formatInstant, monthOf } from '../../lib/time';
import { useRouteCan } from '../documents/StatutoryDialogs';
import { GstDownloads, Gstr2bImportDialog, Gstr3bSection, monthWords } from './GstExtras';

const loadLive = () => import('../../api/billingLive');

const MATCH: Record<string, { label: string; tone: Tone }> = {
  MATCHED: { label: 'Matched', tone: 'emerald' },
  VALUE_MISMATCH: { label: 'Values differ', tone: 'amber' },
  MISSING_IN_BOOKS: { label: 'In 2B, not in our books', tone: 'rose' },
  MISSING_IN_2B: { label: 'In our books, not in 2B', tone: 'rose' },
};

// The match's status filter (sent as the query's status; '' is every row)
const MATCH_FILTER = [{ value: '', label: 'Every status' }, ...Object.entries(MATCH).map(([value, m]) => ({ value, label: m.label }))];

const thisMonth = () => monthOf(businessToday());

function Block({ title, count, unit, taxable, tax, value }: { title: string; count: number; unit: string; taxable: number; tax: number; value: number }) {
  return (
    <div className="card p-4">
      <div className="text-xs font-medium text-slate-600">{title}</div>
      <div className="mt-0.5 text-xl font-semibold tracking-tight text-slate-900 tabular-nums">{formatINR(value)}</div>
      <div className="mt-0.5 text-xs text-slate-600">
        {countOf(count, unit)} · taxable {formatINR(taxable)} · tax {formatINR(tax)}
      </div>
    </div>
  );
}

export function GstReturns() {
  const company = useSession((s) => s.activeCompany);
  const [period, setPeriod] = useState(thisMonth());
  const valid = /^\d{4}-(0[1-9]|1[0-2])$/.test(period);
  const gstr1 = useQuery<ApiGstr1, Error>({
    queryKey: [LIVE, company, 'gstr1', period],
    queryFn: async ({ signal }) => (await loadLive()).getGstr1Summary(period, signal),
    enabled: !!company && valid,
    retry: false,
    placeholderData: (p) => p,
  });
  // The match pages on the server by cursor; its summary badges cover every row.
  // Web 0.1.0: filtered by
  // status there too, and a month's 2B imported from here
  const [matchStatus, setMatchStatus] = useState('');
  const [importing, setImporting] = useState(false);
  const can = useRouteCan();
  const twoB = useKeysetPages(`${period}|${matchStatus}`);
  const gstr2b = useQuery<ApiGstr2b, Error>({
    queryKey: [LIVE, company, 'gstr2b', period, matchStatus, twoB.cursor ?? '', twoB.pageSize],
    queryFn: async ({ signal }) => (await loadLive()).getGstr2bMatch(period, signal, { cursor: twoB.cursor, limit: twoB.pageSize }, { status: matchStatus }),
    enabled: !!company && valid,
    retry: false,
    placeholderData: (p) => p,
  });
  const matches = gstr2b.data && cursorPageOf(gstr2b.data, (r) => r);
  useLearnNext(twoB, matches, !gstr2b.isPlaceholderData);
  // Match again (0.2.0 step 5-15): the stored match worked out anew against the purchase bills as they are now; the 2B rows stay.
  // A month with no import, or one imported again meanwhile, is said in plain words; either way the match is read again
  const qc = useQueryClient();
  const rematch = useAction(
    async (p: string) => (await loadLive()).rematchGstr2b(p),
    (e) => (isApiError(e) && e.code === 'GSTR2B_NOT_IMPORTED' ? `No GSTR-2B is imported for ${monthWords(period)}, so there is nothing to match again. Import it first.` : isApiError(e) && e.code === 'GSTR2B_IMPORT_REPLACED' ? `GSTR-2B for ${monthWords(period)} was imported again meanwhile, so its match is new already. The match on screen is read again.` : null),
  );
  const matchAgain = () =>
    rematch.mutate(period, {
      onSuccess: (r) => toast.success(`GSTR-2B for ${monthWords(r.period)} matched again at ${formatInstant(r.matchedAt)}.`),
      onSettled: () => void invalidateLive(qc, 'gstReturns'),
    });
  if (!company) return <p className="card p-6 text-center text-sm text-slate-600">The GST returns come from the live books.</p>;
  const g = gstr1.data;
  const m = gstr2b.data;

  return (
    <div className="space-y-5">
      <section className="card flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-slate-900">GST returns</h2>
          <p className="text-sm text-slate-600">GSTR-1 outward supplies for the month, and the GSTR-2B match against purchase bills. One book: {company}.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-600">
            <span aria-hidden>Month</span>
            <MonthField ariaLabel="Return month" value={period} max={thisMonth()} onChange={setPeriod} />
          </div>
          {valid && <GstDownloads period={period} />}
          {valid && can('POST /compliance/gst/gstr-2b/import') && (
            <Button variant="secondary" offline="pause" onClick={() => setImporting(true)}>
              <FileUp className="h-4 w-4" /> Import GSTR-2B
            </Button>
          )}
        </div>
      </section>
      <Gstr2bImportDialog
        open={importing}
        period={period}
        importedAt={gstr2b.data?.imported && gstr2b.data.period === period ? (gstr2b.data.importedAt ?? null) : null}
        onClose={() => setImporting(false)}
        onImported={(p) => {
          setImporting(false);
          setPeriod(p);
        }}
      />

      {/* Both returns are the chosen month's: their place stays while another month loads, so the page never jumps */}
      <ResultsRegion className="space-y-5">
        <div className="space-y-3">
          <h3 className="text-title-sm font-semibold text-slate-900">GSTR-1 summary</h3>
          {gstr1.error ? (
            <p className="flex items-center gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span className="min-w-0">
                {gstr1.error.message}
                <ErrorRef error={gstr1.error} />
              </span>
            </p>
          ) : !g ? (
            <SkeletonMetricGrid />
          ) : (
            <div className={cx('space-y-3', gstr1.isFetching && 'opacity-60')}>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <Block title="B2B (registered buyers)" count={g.b2b.invoiceCount} unit="invoice" taxable={g.b2b.taxable} tax={g.b2b.tax} value={g.b2b.invoiceValue} />
                <Block title="B2C large" count={g.b2c.large.invoiceCount} unit="invoice" taxable={g.b2c.large.taxable} tax={g.b2c.large.tax} value={g.b2c.large.invoiceValue} />
                <Block title="B2C small" count={g.b2c.small.invoiceCount} unit="invoice" taxable={g.b2c.small.taxable} tax={g.b2c.small.tax} value={g.b2c.small.invoiceValue} />
                <Block title="Credit notes" count={g.creditNotes.totals.noteCount} unit="note" taxable={g.creditNotes.totals.taxable} tax={g.creditNotes.totals.tax} value={g.creditNotes.totals.noteValue} />
              </div>
              <div className="flex flex-wrap gap-2 text-xs">
                <Badge tone={g.checks.hsnTaxableMatchesInvoices ? 'emerald' : 'rose'}>
                  {g.checks.hsnTaxableMatchesInvoices ? <CheckCircle2 className="h-3 w-3" /> : <AlertTriangle className="h-3 w-3" />} HSN taxable {g.checks.hsnTaxableMatchesInvoices ? 'matches' : 'does not match'} the invoices
                </Badge>
                {g.checks.linesWithoutHsn > 0 && <Badge tone="rose">{countOf(g.checks.linesWithoutHsn, 'line')} without an HSN code</Badge>}
                {!!g.checks.unitsReportedAsOther?.length && <Badge tone="amber">Reported as OTH (others): {g.checks.unitsReportedAsOther.join(', ')}</Badge>}
                {g.checks.cancelledInvoicesExcluded > 0 && <Badge>{countOf(g.checks.cancelledInvoicesExcluded, 'cancelled invoice')} left out</Badge>}
                {numberPendingLeftOutText(g.checks.numberPendingExcluded) && <Badge tone="amber">{numberPendingLeftOutText(g.checks.numberPendingExcluded)}</Badge>}
                {g.creditNotes.irnPending > 0 && <Badge tone="amber">{countOf(g.creditNotes.irnPending, 'credit note')} waiting for an IRN</Badge>}
                {g.creditNotes.irnRefused > 0 && <Badge tone="rose">{countOf(g.creditNotes.irnRefused, 'credit note')} refused an IRN</Badge>}
                <Badge tone="indigo">Total {formatINR(g.totals.invoiceValue)} on {countOf(g.totals.invoiceCount, 'invoice')}</Badge>
              </div>
              {g.nilRated && g.nilRated.total > 0 && (
                // Table 8 (D2-52, piece 9e): nil-rated values; a bill of supply is reported here only, not in B2B or B2C
                <div className="card p-4 text-sm">
                  <div className="text-xs font-medium text-slate-600">
                    Nil-rated supplies (Table 8){g.nilRated.billsOfSupply > 0 ? ` · ${countOf(g.nilRated.billsOfSupply, 'bill of supply', 'bills of supply')}` : ''}
                  </div>
                  <dl className="mt-2 grid gap-x-6 gap-y-1 tabular-nums sm:grid-cols-2">
                    {(
                      [
                        ['Inter-state, registered buyers', g.nilRated.interRegistered],
                        ['Intra-state, registered buyers', g.nilRated.intraRegistered],
                        ['Inter-state, unregistered buyers', g.nilRated.interUnregistered],
                        ['Intra-state, unregistered buyers', g.nilRated.intraUnregistered],
                      ] as const
                    ).map(([label, value]) => (
                      <div key={label} className="flex items-baseline justify-between gap-3">
                        <dt className="min-w-0 text-slate-600">{label}</dt>
                        <dd className="shrink-0 text-slate-900">{formatINR(value)}</dd>
                      </div>
                    ))}
                  </dl>
                  <div className="mt-2 flex justify-between gap-3 border-t border-slate-200 pt-2 font-semibold tabular-nums">
                    <span>Total</span>
                    <span>{formatINR(g.nilRated.total)}</span>
                  </div>
                </div>
              )}
              {g.hsn.length > 0 && (
                // The page scrolls (no box of its own) and the header floats under the top bar; the widths hold the columns
                // whatever month is shown
                <TableScroll label="HSN summary" className="card" floatingHeader>
                  <Table className="min-w-[920px] tabular-nums">
                    <THead>
                      <TH width="6.5rem">HSN</TH>
                      <TH>Supply</TH>
                      <TH numeric width="4.5rem">GST</TH>
                      <TH width="5rem">UQC</TH>
                      <TH numeric width="9rem">Quantity</TH>
                      <TH numeric width="9rem">Taxable</TH>
                      <TH numeric width="8.5rem">Tax</TH>
                      <TH numeric width="9.5rem">Value</TH>
                    </THead>
                    <TBody>
                      {g.hsn.map((h) => (
                        <TR key={`${h.supplyType}-${h.hsnCode}-${h.uqc}-${h.gstRate}`}>
                          <TD className="font-mono text-xs">{h.hsnCode}</TD>
                          <TD className="text-xs">{h.supplyType}</TD>
                          <TD numeric>{h.gstRate}%</TD>
                          <TD className="font-mono text-xs">{h.uqc}</TD>
                          <TD numeric>{h.quantity.toLocaleString('en-IN', { maximumFractionDigits: 3 })}</TD>
                          <TD numeric>{formatINR(h.taxable)}</TD>
                          <TD numeric>{formatINR(h.totalTax)}</TD>
                          <TD numeric className="font-semibold">{formatINR(h.value)}</TD>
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

        <Gstr3bSection period={period} valid={valid} />

        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-title-sm font-semibold text-slate-900">GSTR-2B match</h3>
            {m?.imported && (
              <div className="w-full sm:w-64">
                <Select ariaLabel="Show matches" value={matchStatus} onChange={setMatchStatus} options={MATCH_FILTER} />
              </div>
            )}
          </div>
          {gstr2b.error ? (
            <p className="flex items-center gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span className="min-w-0">
                {gstr2b.error.message}
                <ErrorRef error={gstr2b.error} />
              </span>
            </p>
          ) : !m ? (
            <SkeletonTable columns={6} rows={6} widths={[1.2, 2, 1.4, 1, 1, 1]} tableOnly label="Loading GSTR-2B…" />
          ) : !m.imported ? (
            <div className="card flex flex-wrap items-center justify-between gap-3 p-4 text-sm text-slate-600">
              <p>No GSTR-2B has been imported for {monthWords(m.period)} yet, so there is nothing to match.</p>
              {can('POST /compliance/gst/gstr-2b/import') && (
                <Button size="sm" variant="secondary" offline="pause" onClick={() => setImporting(true)}>
                  <FileUp className="h-4 w-4" /> Import GSTR-2B
                </Button>
              )}
            </div>
          ) : (
            <div className={cx('space-y-3', gstr2b.isFetching && 'opacity-60')}>
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-slate-600">
                <p>
                  {m.matchedAt ? `Matched at ${formatInstant(m.matchedAt)}` : 'Matched when it was imported'}. A purchase bill entered or corrected since is not in it until it is matched again.
                </p>
                {can('POST /compliance/gst/gstr-2b/rematch') && (
                  <Button size="sm" variant="secondary" offline="pause" busy={rematch.isPending} busyLabel="Matching…" onClick={matchAgain}>
                    <RefreshCw className="h-4 w-4" /> Match again
                  </Button>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                {Object.entries(m.summary).map(([k, s]) => (
                  <Badge key={k} tone={MATCH[k]?.tone ?? 'slate'}>
                    {MATCH[k]?.label ?? k}: {s.count} · tax {formatINR(s.tax)}
                  </Badge>
                ))}
              </div>
              {m.items.length > 0 && (
                <TableScroll label="GSTR-2B match" className="card" floatingHeader>
                  <Table className="min-w-[920px] tabular-nums">
                    <THead>
                      <TH width="13rem">Status</TH>
                      <TH>Supplier</TH>
                      <TH width="9rem">Invoice</TH>
                      <TH numeric width="8.5rem">2B tax</TH>
                      <TH numeric width="8.5rem">Books tax</TH>
                      <TH numeric width="8.5rem">Difference</TH>
                    </THead>
                    <TBody>
                      {m.items.map((r) => (
                        <TR key={r.id ?? `${r.supplierGstin}-${r.invoiceNo}`} className="align-top">
                          <TD>
                            <MappedBadge map={MATCH} value={r.status} />
                          </TD>
                          <TD>
                            <div className="font-medium text-slate-900">{r.supplierName ?? '—'}</div>
                            <div className="font-mono text-xs text-slate-600">{r.supplierGstin}</div>
                          </TD>
                          <TD className="text-xs">
                            <div className="font-mono">{r.invoiceNo}</div>
                            {r.billRef && <div className="text-slate-600">bill {r.billRef}</div>}
                          </TD>
                          <TD numeric>{r.portal?.tax != null ? formatINR(r.portal.tax) : '—'}</TD>
                          <TD numeric>{r.books?.tax != null ? formatINR(r.books.tax) : '—'}</TD>
                          <TD numeric className={cx('font-semibold', (r.difference?.tax ?? 0) !== 0 && 'text-rose-700')}>{r.difference?.tax != null ? formatINR(r.difference.tax) : '—'}</TD>
                        </TR>
                      ))}
                    </TBody>
                  </Table>
                </TableScroll>
              )}
              {m.items.length === 0 && <p className="card p-4 text-sm text-slate-600">No invoice of {monthWords(m.period)} has this status.</p>}
              <Pagination {...twoB.bar(matches, gstr2b.isFetching)} noun="invoices" />
            </div>
          )}
        </div>
      </ResultsRegion>
    </div>
  );
}
