// E: one supplier — payables ageing, open bills, the running ledger (bills Cr, payments Dr) and payments.
// Review 19 Nov 2026: the ledger pages on the server, newest entries first (GET /purchase/suppliers/:id/ledger with `page`,
// `limit` and `sortOrder=desc`); each entry keeps the running balance the service works out over the whole ledger.
// 0.1.0 (M4): a supplier is deactivated and brought back here with a reason; its bills, payments and ledger go on.
// 0.2.0 step 2a-2: the entries page by cursor (useServerList; cursor and size in the address); the open bills and the ageing
// come with page 1 only, so they are read from page 1 (one entry) whatever page of entries is on screen.
import { ArrowLeft, CalendarClock, ClipboardList, Pencil, Power, RotateCcw, ShieldAlert, Wallet } from 'lucide-react';
import { useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { PageLoadingIndicator, SkeletonMetricGrid, SkeletonTable } from '../../components/LoadingStates';
import { LoadFailed, Notice } from '../../components/messages';
import { Badge, Button, EmptyState, KpiTile, PageHeader, SectionTitle, Tooltip, cx, MetricGrid, Table, TableScroll, TBody, TD, TH, THead, TR } from '../../components/ui';
import { VirtualList, tableSpacer } from '../../components/VirtualList';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { useActor } from '../../hooks/useActor';
import { useAppMutation } from '../../hooks/useAppMutation';
import { useServerList } from '../../hooks/useServerList';
import { useSupplierLedgerPage, useSupplierLedgerSummary } from '../../hooks/usePurchaseLists';
import { useSupplierMasterActions } from '../../hooks/useSupplierMaster';
import { Pagination } from '../../components/Pagination';
import { countOf, formatINR } from '../../lib/format';
import { businessToday, formatBusinessDate, formatInstant } from '../../lib/time';
import { DateRangeField, formatRange, isRangeSet } from '../../components/DateRangeField';
import { range } from '../../hooks/useListFilters';
import { askReason } from '../../store/noteDialog';
import { stateName } from '../../lib/gstStates';
import { AGE_BUCKETS } from '../../domain/collections';
import { BUCKET_STYLE } from '../billing/Customers';
import { PayModal } from './Payments';
import { BillStatusBadge } from './shared';
import { SupplierForm } from './Suppliers';
import { TallyFreshness } from '../../components/TallyFreshness';
import { DocNo } from '../../components/DocNo';
import { docNoText } from '../../lib/docNo';

export default function SupplierLedger() {
  const { id } = useParams();
  // The ledger one page at a time from the server by cursor, newest first (the route's one order); another supplier opens on page 1
  // The entries between two business days, asked of the server
  // The ledger's entry days live in the address (?from=&to=; 27 Nov 2026) with the cursor and size: a refresh or Back from a bill keeps them
  const ledgerList = useServerList({ filters: { period: range('from', 'to') }, sorts: ['date'] as const, sort: { by: 'date', order: 'desc' } });
  const period = ledgerList.values.period;
  const setPeriod = (r: typeof period) => ledgerList.set('period', r);
  // The supplier, its open bills and the ageing: page 1 of its ledger (they come with page 1 only, whatever page is on screen)
  const summary = useSupplierLedgerSummary(id);
  const ledgerPage = useSupplierLedgerPage(id, ledgerList.query, period);
  const { isLoading, isFetching, error, refetch } = summary;
  // The last page stays on screen while the next loads, but never another supplier's
  const data = summary.data?.supplier.id === id ? summary.data : undefined;
  const page = ledgerPage.data?.supplier.id === id ? ledgerPage.data : undefined;
  const ledgerBox = useRef<HTMLDivElement>(null);
  const actor = useActor();
  const navigate = useNavigate();
  const [paying, setPaying] = useState(false);
  const [editing, setEditing] = useState(false);
  const master = useSupplierMasterActions();
  const status = useAppMutation((v: { id: string; on: boolean; reason: string }) => (v.on ? master.reactivate(v.id, v.reason) : master.deactivate(v.id, v.reason)), {
    success: (s) => (s.active ? `${s.name} is in use again.` : `${s.name} is deactivated.`),
  });
  if (!data)
    return isLoading || (isFetching && !error) ? (
      <div className="space-y-5">
        <SkeletonMetricGrid />
        <SkeletonTable columns={5} rows={8} widths={[1, 2.2, 1, 1, 1.1]} tableOnly label="Loading the supplier's ledger…" />
      </div>
    ) : error ? (
      <div className="space-y-3">
        <LoadFailed error={error} onRetry={refetch} what="the supplier's ledger" />
        <Link to="/purchase/suppliers" className="inline-flex items-center gap-1 text-sm text-brand-700 hover:text-brand-800">
          <ArrowLeft className="h-3.5 w-3.5" /> Suppliers
        </Link>
      </div>
    ) : (
      <EmptyState icon={ClipboardList} title="Supplier not found" description="The link may be old. Open the suppliers list to find them." actionLabel="Suppliers" onAction={() => navigate('/purchase/suppliers')} />
    );
  const s = data.supplier;
  const canEdit = actor.heldCan(DESK_ACCESS.supplierManage);
  const canPay = actor.heldCan(DESK_ACCESS.supplierPay);
  const canRetire = actor.heldCan(DESK_ACCESS.supplierRetire);
  const setInUse = async (on: boolean) => {
    const reason = await askReason(
      on
        ? { title: `Bring ${s.name} back?`, message: 'It shows in the pickers and can be given new purchase orders again.', confirmLabel: 'Bring back', tone: 'primary' }
        : {
            title: `Deactivate ${s.name}?`,
            message: 'It leaves the pickers and gets no new purchase orders. Orders already raised, its bills, payments and ledger go on. You can bring it back later.',
            confirmLabel: 'Deactivate',
            tone: 'danger',
          },
      300,
    );
    if (reason) status.mutate({ id: s.id, on, reason });
  };
  const seeBills = actor.can(DESK_ACCESS.billsView);
  const seePayments = actor.can(DESK_ACCESS.paymentsView);
  const total = data.buckets.reduce((x, b) => x + b.amount, 0);
  const entries = page?.rows ?? [];
  const refreshing = ledgerPage.isFetching;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow={`${s.code} · ${stateName(s.stateCode)}${s.interState ? ' · inter-state (IGST)' : ''}`}
        title={s.name}
        subtitle={
          <Link to="/purchase/suppliers" className="inline-flex items-center gap-1 text-brand-700 hover:text-brand-800">
            <ArrowLeft className="h-3.5 w-3.5" /> Suppliers
          </Link>
        }
        actions={
          (canEdit || canPay || canRetire) && (
            <>
              {canRetire && (
                <Button variant="secondary" busy={status.isPending} busyLabel="Saving…" onClick={() => void setInUse(!s.active)}>
                  {s.active ? <Power className="h-4 w-4" /> : <RotateCcw className="h-4 w-4" />} {s.active ? 'Deactivate' : 'Bring back'}
                </Button>
              )}
              {canEdit && (
                <Button variant="secondary" onClick={() => setEditing(true)}>
                  <Pencil className="h-4 w-4" /> Edit
                </Button>
              )}
              {canPay && (
                <Button onClick={() => setPaying(true)} disabled={s.outstanding <= 0}>
                  <Wallet className="h-4 w-4" /> Pay
                </Button>
              )}
            </>
          )
        }
      />
      <TallyFreshness className="mb-3" />
      {!s.active && (
        <Notice>
          Deactivated{s.deactivatedAt ? ` ${formatInstant(s.deactivatedAt)}` : ''}
          {s.deactivateReason ? `: ${s.deactivateReason}` : ''}. No new purchase orders; its bills and payments go on.
        </Notice>
      )}
      <MetricGrid columns={4}>
        <KpiTile icon={<Wallet className="h-5 w-5" />} accent="violet" label="Payable (Cr)" value={formatINR(s.outstanding)} sub={`${countOf(s.openBills, 'open bill')} · ledger ${formatINR(data.closingBalance)}`} />
        <KpiTile icon={<ShieldAlert className="h-5 w-5" />} accent="rose" label="Overdue" value={formatINR(s.overdue)} sub={s.oldestOverdueDays ? `oldest ${countOf(s.oldestOverdueDays, 'day')} past due` : 'nothing past due'} />
        <KpiTile icon={<CalendarClock className="h-5 w-5" />} accent="amber" label="Terms" value={`${s.paymentTermsDays} days`} sub={s.nextDue ? `next due ${formatBusinessDate(s.nextDue)}` : 'no bill coming due'} />
        <KpiTile icon={<ClipboardList className="h-5 w-5" />} label="Open purchase orders" value={s.openPos} sub={`GSTIN ${s.gstin}`} onClick={actor.can(DESK_ACCESS.poView) ? () => navigate('/purchase/orders') : undefined} />
      </MetricGrid>

      <section className="card p-5">
        <SectionTitle action={<span className="block text-xs text-slate-600">By days past each bill's due date (bill date + {s.paymentTermsDays} days)</span>}>Payables ageing</SectionTitle>
        {total > 0 && (
          <div className="mb-3 flex h-3 gap-0.5 overflow-hidden rounded-full">
            {data.buckets
              .filter((b) => b.amount > 0)
              .map((b) => (
                // The bucket's words and amount are on screen below; the tooltip repeats them over the bar for a mouse
                <Tooltip key={b.key} content={`${b.label}: ${formatINR(b.amount)}`} block className={BUCKET_STYLE[b.key].bar} style={{ width: `${(b.amount / total) * 100}%` }}>
                  <span aria-hidden="true" className="block h-full" />
                </Tooltip>
              ))}
          </div>
        )}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          {data.buckets.map((b) => (
            <div key={b.key} className="rounded-xl border border-slate-200 px-3 py-2">
              <span className="flex items-center gap-1.5 text-xs text-slate-600">
                <span className={cx('h-2 w-2 rounded-full', BUCKET_STYLE[b.key].bar)} />
                {b.key === 'CURRENT' ? AGE_BUCKETS[0].label : `${b.label} past due`}
              </span>
              <span className="block text-sm font-semibold tabular-nums">{formatINR(b.amount)}</span>
            </div>
          ))}
        </div>
      </section>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
        <section className="card p-5">
          <SectionTitle>Open bills</SectionTitle>
          {data.openBills.length === 0 ? (
            <p className="text-sm text-slate-600">Nothing to pay — the account is clear.</p>
          ) : (
            <TableScroll label="Open bills">
              <Table density="compact" className="min-w-[420px] tabular-nums">
                <THead>
                  <TH>Bill</TH>
                  <TH>Due</TH>
                  <TH numeric>Pending</TH>
                </THead>
                <TBody>
                  {data.openBills.map((b) => (
                    <TR key={b.id} className="align-top">
                      <TD>
                        {b.status === 'OPENING' || !seeBills ? (
                          <span className="text-xs font-semibold"><DocNo no={b.billRef} short /></span>
                        ) : (
                          <Link to={`/purchase/bills?bill=${b.id}`} className="font-mono text-xs font-semibold text-brand-700 hover:underline">
                            {docNoText(b.billRef)}
                          </Link>
                        )}
                        <div className="flex flex-wrap items-center gap-1 text-xs text-slate-600">
                          <span className="[overflow-wrap:anywhere]">{b.supplierBillNo}</span> {b.status !== 'MATCHED' && <BillStatusBadge status={b.status} />}
                        </div>
                      </TD>
                      <TD nowrap className={cx(b.overdueDays > 0 && 'text-rose-700')}>
                        {formatBusinessDate(b.dueDate)}
                        {b.overdueDays > 0 && <div className="text-xs">{countOf(b.overdueDays, 'day')} late</div>}
                      </TD>
                      <TD numeric className="font-semibold">
                        {formatINR(b.pending)}
                      </TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </TableScroll>
          )}
        </section>

        <section className="card p-5">
          <SectionTitle action={<span className="block text-xs text-slate-600">Newest first; each balance is the running balance after that entry</span>}>Ledger</SectionTitle>
          <DateRangeField label="Entry date" placeholder="Every entry" value={period} onChange={setPeriod} max={businessToday()} className="mb-3 w-full sm:w-[15.5rem]" />
          {isRangeSet(period) && entries.length === 0 && !refreshing && <p className="mb-3 text-sm text-slate-600">No ledger entry {formatRange(period, 'text')}.</p>}
          <div className="relative">
            <PageLoadingIndicator active={refreshing} />
            {ledgerPage.error && <LoadFailed error={ledgerPage.error} onRetry={ledgerPage.refetch} what="this page of the ledger" />}
            {/* Fixed column widths: another page of entries never moves the columns */}
            <TableScroll label="Ledger" scrollRef={ledgerBox}>
              <Table density="compact" className="min-w-[720px] tabular-nums">
                <THead>
                  <TH width="7rem">Date</TH>
                  <TH>Entry</TH>
                  <TH numeric width="8.5rem">
                    Bill (Cr)
                  </TH>
                  <TH numeric width="8.5rem">
                    Paid (Dr)
                  </TH>
                  <TH numeric width="9rem">
                    Balance
                  </TH>
                </THead>
                <TBody>
                  <VirtualList rows={entries} scrollRef={ledgerBox} estimate={57} getKey={(e) => e.id} spacer={tableSpacer(5)}>
                    {(e, measure) => (
                      <TR {...measure} className="align-top">
                        <TD nowrap className="text-xs text-slate-600">
                          {formatBusinessDate(e.date)}
                        </TD>
                        <TD>
                          {(e.kind === 'PAYMENT' && seePayments) || (e.kind === 'BILL' && seeBills) ? (
                            <Link to={e.kind === 'PAYMENT' ? `/purchase/payments?pay=${e.paymentId}` : `/purchase/bills?bill=${e.billId}`} className="whitespace-nowrap font-mono text-xs font-semibold text-brand-700 hover:underline">
                              {docNoText(e.ref)}
                            </Link>
                          ) : (
                            <span className="text-xs font-semibold text-slate-700"><DocNo no={e.ref} short /></span>
                          )}
                          {e.kind === 'PAYMENT' && (
                            <Badge tone="emerald" className="ml-1">
                              Paid
                            </Badge>
                          )}
                          <div className="break-words text-xs text-slate-600">{e.detail}</div>
                        </TD>
                        <TD numeric>{e.credit ? formatINR(e.credit) : ''}</TD>
                        <TD numeric className="text-emerald-700">
                          {e.debit ? formatINR(e.debit) : ''}
                        </TD>
                        <TD numeric className="font-semibold">
                          {formatINR(e.balance)}
                        </TD>
                      </TR>
                    )}
                  </VirtualList>
                </TBody>
              </Table>
            </TableScroll>
            <Pagination {...ledgerList.bar(page, refreshing)} noun="ledger lines" />
          </div>
          <p className="mt-2 text-right text-xs text-slate-600">Closing balance {formatINR(data.closingBalance)} = open bills</p>
        </section>
      </div>
      <PayModal open={paying} onClose={() => setPaying(false)} supplierId={s.id} />
      {editing && <SupplierForm onClose={() => setEditing(false)} supplier={s} />}
    </div>
  );
}
