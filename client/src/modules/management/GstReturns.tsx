// Stage 7: the month's GST returns from compliance-einvoice-service, for whoever holds reports:statutory_tax: the GSTR-1
// summary (B2B, B2C, credit notes, HSN, with the service's own checks) and the GSTR-2B match of the imported 2B against the
// purchase bills. Read-only: the figures are the service's; what it does not cover, it says.
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { useState } from 'react';
import type { ApiGstr1, ApiGstr2b } from '../../api/compliance';
import { Badge, MappedBadge, MonthField, Pagination, ResultsRegion, SkeletonMetricGrid, SkeletonTable, Table, TableScroll, TBody, TD, TH, THead, TR, cx, type Tone } from '../../components/ui';
import { usePageState } from '../../hooks/usePager';
import { useSession } from '../../auth/session';
import { LIVE } from '../../hooks/useApi';
import { countOf, formatINR } from '../../lib/format';
import { useQuery } from '@tanstack/react-query';

const loadLive = () => import('../../api/billingLive');

const MATCH: Record<string, { label: string; tone: Tone }> = {
  MATCHED: { label: 'Matched', tone: 'emerald' },
  VALUE_MISMATCH: { label: 'Values differ', tone: 'amber' },
  MISSING_IN_BOOKS: { label: 'In 2B, not in our books', tone: 'rose' },
  MISSING_IN_2B: { label: 'In our books, not in 2B', tone: 'rose' },
};

const thisMonth = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }).slice(0, 7);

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
  // The match pages on the server (page and limit, no cursor); its summary badges cover every row
  const twoB = usePageState(period);
  const gstr2b = useQuery<ApiGstr2b, Error>({
    queryKey: [LIVE, company, 'gstr2b', period, twoB.page, twoB.pageSize],
    queryFn: async ({ signal }) => (await loadLive()).getGstr2bMatch(period, signal, { page: twoB.page, limit: twoB.pageSize }),
    enabled: !!company && valid,
    retry: false,
    placeholderData: (p) => p,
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
        <div className="flex items-center gap-1.5 text-xs font-medium text-slate-600">
          <span aria-hidden>Month</span>
          <MonthField ariaLabel="Return month" value={period} max={thisMonth()} onChange={setPeriod} />
        </div>
      </section>

      {/* Both returns are the chosen month's: their place stays while another month loads, so the page never jumps */}
      <ResultsRegion className="space-y-5">
        <div className="space-y-3">
          <h3 className="text-title-sm font-semibold text-slate-900">GSTR-1 summary</h3>
          {gstr1.error ? (
            <p className="flex items-center gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">
              <AlertTriangle className="h-4 w-4 shrink-0" /> {gstr1.error.message}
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
                {g.checks.cancelledInvoicesExcluded > 0 && <Badge>{countOf(g.checks.cancelledInvoicesExcluded, 'cancelled invoice')} left out</Badge>}
                {g.creditNotes.irnPending > 0 && <Badge tone="amber">{countOf(g.creditNotes.irnPending, 'credit note')} waiting for an IRN</Badge>}
                {g.creditNotes.irnRefused > 0 && <Badge tone="rose">{countOf(g.creditNotes.irnRefused, 'credit note')} refused an IRN</Badge>}
                <Badge tone="indigo">Total {formatINR(g.totals.invoiceValue)} on {countOf(g.totals.invoiceCount, 'invoice')}</Badge>
              </div>
              {g.hsn.length > 0 && (
                // The page scrolls (no box of its own) and the header floats under the top bar; the widths hold the columns
                // whatever month is shown
                <TableScroll label="HSN summary" className="card" floatingHeader>
                  <Table className="min-w-[860px] tabular-nums">
                    <THead>
                      <TH width="6.5rem">HSN</TH>
                      <TH>Supply</TH>
                      <TH numeric width="4.5rem">GST</TH>
                      <TH numeric width="9rem">Quantity</TH>
                      <TH numeric width="9rem">Taxable</TH>
                      <TH numeric width="8.5rem">Tax</TH>
                      <TH numeric width="9.5rem">Value</TH>
                    </THead>
                    <TBody>
                      {g.hsn.map((h) => (
                        <TR key={`${h.supplyType}-${h.hsnCode}-${h.gstRate}`}>
                          <TD className="font-mono text-xs">{h.hsnCode}</TD>
                          <TD className="text-xs">{h.supplyType}</TD>
                          <TD numeric>{h.gstRate}%</TD>
                          <TD numeric>
                            {h.quantity.toLocaleString('en-IN', { maximumFractionDigits: 3 })} {h.uom ?? ''}
                          </TD>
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

        <div className="space-y-3">
          <h3 className="text-title-sm font-semibold text-slate-900">GSTR-2B match</h3>
          {gstr2b.error ? (
            <p className="flex items-center gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">
              <AlertTriangle className="h-4 w-4 shrink-0" /> {gstr2b.error.message}
            </p>
          ) : !m ? (
            <SkeletonTable columns={6} rows={6} widths={[1.2, 2, 1.4, 1, 1, 1]} tableOnly label="Loading GSTR-2B…" />
          ) : !m.imported ? (
            <p className="card p-4 text-sm text-slate-600">No GSTR-2B has been imported for {m.period} yet, so there is nothing to match.</p>
          ) : (
            <div className={cx('space-y-3', gstr2b.isFetching && 'opacity-60')}>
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
                        <TR key={`${r.supplierGstin}-${r.invoiceNo}`} className="align-top">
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
              <Pagination page={twoB.page} pageSize={twoB.pageSize} total={m.pagination.totalItems} onPageChange={twoB.setPage} onPageSizeChange={twoB.setPageSize} noun="invoices" loading={gstr2b.isFetching} />
            </div>
          )}
        </div>
      </ResultsRegion>
    </div>
  );
}
