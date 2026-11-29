// Prices being worked out again (release 0.1.0, P6e): the updates at work or stopped, with their progress and the resume of one that
// stopped; a customer's price history; the badge a price carries meanwhile. While a price is being updated the one in force now shows.
import { Play } from 'lucide-react';
import type { ApiPriceRefresh, PriceState } from '../../../api/customerPrices';
import { DESK_ACCESS } from '../../../auth/deskAccess';
import { LoadFailed } from '../../../components/messages';
import { Badge, Button, EmptyState, Pagination, ResultsRegion, SkeletonTable, Table, TableScroll, TBody, TD, TH, THead, TR } from '../../../components/ui';
import { useActor } from '../../../hooks/useActor';
import { useAction } from '../../../hooks/useApi';
import { useCustomerPriceActions, useCustomerPriceHistory, usePriceRefreshes } from '../../../hooks/useCustomerPrices';
import { keysetBar, useKeysetPages, useLearnNext } from '../../../hooks/useKeysetPages';
import { useLevelName } from '../../../hooks/usePriceLevels';
import { formatRate } from '../../../lib/rate';
import { businessToday, formatBusinessDate, formatInstant } from '../../../lib/time';
import { FilteredEmpty } from '../../../components/FilteredEmpty';
import { SearchFilterBar } from '../../../components/SearchFilterBar';
import { range, useListFilters } from '../../../hooks/useListFilters';
import { toast } from '../../../store/toast';

export function PriceStateBadge({ state }: { state: PriceState }) {
  if (state === 'CURRENT') return null;
  return (
    <div className="mt-1">
      <Badge tone={state === 'STOPPED' ? 'rose' : 'blue'}>{state === 'STOPPED' ? 'Update stopped' : 'Being updated'}</Badge>
    </div>
  );
}

const CAUSE: Record<string, string> = {
  BASE: 'A list price changed',
  RULE: 'A wider rule changed',
  PERCENT: 'A customer’s price or level changed',
  LEVEL: 'A level’s fallback changed',
  ITEM: 'A product changed',
  DAILY: 'A price or rule began or ended today',
};

function Progress({ r }: { r: ApiPriceRefresh }) {
  const pct = r.total > 0 ? Math.min(100, Math.floor((r.done / r.total) * 100)) : null;
  return (
    <div className="min-w-[10rem]">
      <div className="text-xs text-slate-700">
        {r.done.toLocaleString('en-IN')}
        {r.total > 0 ? ` of ${r.total.toLocaleString('en-IN')}` : ''}, {r.changed.toLocaleString('en-IN')} changed
      </div>
      {pct !== null && (
        <div className="mt-1 h-1.5 rounded-full bg-slate-100" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Progress">
          <div className="h-full rounded-full bg-brand-500" style={{ width: `${pct}%` }} />
        </div>
      )}
    </div>
  );
}

/** The book's updates (no customer), or those that cover one customer's prices. */
export function PriceRefreshes({ customerId = null }: { customerId?: string | null }) {
  const actor = useActor();
  const mayResume = actor.heldCan(DESK_ACCESS.priceRefreshResume);
  const levelName = useLevelName();
  const pages = useKeysetPages(customerId ?? 'book');
  const { data, isLoading, isFetching, isPlaceholderData, error, refetch } = usePriceRefreshes(customerId, { cursor: pages.cursor, limit: pages.pageSize });
  useLearnNext(pages, data, !isPlaceholderData);
  const rows = data?.rows ?? [];
  const bar = keysetBar(pages.page, pages.pageSize, rows.length, data?.nextCursor);
  const actions = useCustomerPriceActions();
  const resume = useAction((id: string) => actions.resumeRefresh(id));
  return (
    <ResultsRegion aria-busy={isFetching || undefined}>
      {error && !data ? (
        <LoadFailed error={error} onRetry={refetch} what="the updates" />
      ) : isLoading ? (
        <SkeletonTable columns={5} rows={3} tableOnly label="Loading the updates…" />
      ) : rows.length === 0 ? (
        <EmptyState compact title="No update at work" hint="Every customer price stands on the prices in force now." />
      ) : (
        <section className="card overflow-hidden">
          <TableScroll label="Price updates">
            <Table className="min-w-[46rem]">
              <THead>
                <TH>Why</TH>
                <TH>State</TH>
                <TH>Progress</TH>
                <TH>Started</TH>
                <TH width="8rem" />
              </THead>
              <TBody>
                {rows.map((r) => (
                  <TR key={r.id} hover={false}>
                    <TD>
                      {r.cause ? (CAUSE[r.cause] ?? r.cause) : 'Prices worked out again'}
                      <span className="block text-xs text-slate-600">{[r.why, r.kind === 'LEVEL' && r.key ? levelName(r.key) : null].filter(Boolean).join(' · ')}</span>
                    </TD>
                    <TD>
                      <Badge tone={r.state === 'STOPPED' ? 'rose' : 'blue'}>{r.state === 'STOPPED' ? 'Stopped' : 'At work'}</Badge>
                      {r.errorCode && <span className="block text-xs text-slate-600">{r.errorCode}</span>}
                    </TD>
                    <TD>
                      <Progress r={r} />
                    </TD>
                    <TD nowrap>{r.startedAt ? formatInstant(r.startedAt) : '—'}</TD>
                    <TD align="right">
                      {r.state === 'STOPPED' && mayResume && (
                        <Button size="sm" variant="secondary" offline="pause" busy={resume.isPending && resume.variables === r.id} busyLabel="Resuming…" onClick={() => resume.mutate(r.id, { onSuccess: () => toast.success('The update goes on from where it stood.') })}>
                          <Play className="h-3.5 w-3.5" /> Resume
                        </Button>
                      )}
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </TableScroll>
          <div className="border-t border-slate-100 px-4 py-2">
            <Pagination page={pages.page} pageSize={pages.pageSize} total={bar.total} more={bar.more} onPageChange={pages.setPage} onPageSizeChange={pages.setPageSize} noun="updates" loading={isFetching} />
          </div>
        </section>
      )}
    </ResultsRegion>
  );
}

const KIND: Record<string, string> = { FIXED: 'typed', PERCENT: 'a percentage', RULE: 'by a rule' };
const SOURCE: Record<string, string> = { MANUAL: 'by hand', IMPORT: 'CSV', RULE: 'worked out by the app', SEED: 'at setup', SAMPLES: 'from the bills' };

export function CustomerPriceHistory({ customerId }: { customerId: string }) {
  // Changed between two business days, sent to the server; other dates start again on page 1. In the address (27 Nov 2026)
  const f = useListFilters({ changed: range('changedFrom', 'changedTo') });
  const changed = f.values.changed;
  const pages = useKeysetPages(`${customerId}|${changed.from}~${changed.to}`);
  const { data, isLoading, isFetching, isPlaceholderData, error, refetch } = useCustomerPriceHistory(customerId, { cursor: pages.cursor, limit: pages.pageSize, from: changed.from || undefined, to: changed.to || undefined });
  useLearnNext(pages, data, !isPlaceholderData);
  const rows = data?.rows ?? [];
  const bar = keysetBar(pages.page, pages.pageSize, rows.length, data?.nextCursor);
  return (
    <ResultsRegion aria-busy={isFetching || undefined}>
      <SearchFilterBar
        className="mb-3"
        dates={[{ id: 'changed', label: 'Changed', placeholder: 'Changed any day', value: changed, onChange: (r) => f.set('changed', r), max: businessToday() }]}
        onClear={f.clear}
        keysName="Price history"
      />
      {error && !data ? (
        <LoadFailed error={error} onRetry={refetch} what="the price history" />
      ) : isLoading ? (
        <SkeletonTable columns={5} rows={6} tableOnly label="Loading the history…" />
      ) : rows.length === 0 ? (
        <FilteredEmpty compact filtered={f.active > 0} noun="price changes" onClear={f.clear} empty={{ title: 'No change yet' }} />
      ) : (
        <section className="card overflow-hidden">
          <TableScroll label="Price history">
            <Table className="min-w-[54rem]">
              <THead>
                <TH>When and who</TH>
                <TH>Product</TH>
                <TH numeric>From</TH>
                <TH numeric>To</TH>
                <TH>Reason</TH>
              </THead>
              <TBody>
                {rows.map((c) => (
                  <TR key={c.id} hover={false}>
                    <TD className="text-xs">
                      <div className="whitespace-nowrap">{formatInstant(c.at)}</div>
                      <div className="text-slate-600">
                        {c.byName ?? ''}
                        {c.source ? `, ${SOURCE[c.source] ?? c.source}` : ''}
                      </div>
                    </TD>
                    <TD>
                      {c.itemName ?? c.itemId}
                      {c.sku && <span className="block text-xs text-slate-600">{c.sku}</span>}
                    </TD>
                    <TD numeric>
                      {c.oldPrice != null ? formatRate(c.oldPrice) : '—'}
                      {c.oldKind && <span className="block text-xs text-slate-600">{KIND[c.oldKind] ?? c.oldKind}</span>}
                    </TD>
                    <TD numeric>
                      {c.newPrice != null ? formatRate(c.newPrice) : 'taken off'}
                      {c.newKind && <span className="block text-xs text-slate-600">{KIND[c.newKind] ?? c.newKind}</span>}
                    </TD>
                    <TD className="text-xs">
                      {c.reason ?? ''}
                      {c.detail && <span className="block text-slate-600">{c.detail}</span>}
                      {c.effectiveFrom && <span className="block text-slate-600">from {formatBusinessDate(c.effectiveFrom)}</span>}
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </TableScroll>
          <div className="border-t border-slate-100 px-4 py-2">
            <Pagination page={pages.page} pageSize={pages.pageSize} total={bar.total} more={bar.more} onPageChange={pages.setPage} onPageSizeChange={pages.setPageSize} noun="changes" loading={isFetching} />
          </div>
        </section>
      )}
    </ResultsRegion>
  );
}
