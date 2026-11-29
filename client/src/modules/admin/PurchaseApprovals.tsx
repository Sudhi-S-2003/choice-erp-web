// E: the supervisor's purchase queue — POs above the approval limit (approve, or reject with a note) and
// supplier bills whose 3-way check differences wait for acceptance. Both are asked of the server by status, a page at a
// time, with the server's count of everything waiting.
import { AlertTriangle, CheckCircle2, ClipboardCheck, XCircle } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { shortName } from '../../lib/format';
import { formatRate } from '../../lib/rate';
import { Button, EmptyState, PageHeader, Pagination, SectionTitle } from '../../components/ui';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { useActor } from '../../hooks/useActor';
import { useAction } from '../../hooks/useApi';
import { usePurchaseOrderPage } from '../../hooks/usePagedLists';
import { useSupplierBillPage } from '../../hooks/useSupervisorPages';
import { formatINR, formatQty, countText } from '../../lib/format';
import { formatInstant } from '../../lib/time';
import { usePurchaseActions } from '../../hooks/usePurchaseActions';
import { toast } from '../../store/toast';
import { askNote } from '../../store/noteDialog';
import { QUEUE_PAGE_SIZES, queueRead, useQueuePage } from './queue';

const WAITING_POS = ['AWAITING_APPROVAL'] as const;

export default function PurchaseApprovals() {
  const poPage = useQueuePage();
  const billPage = useQueuePage();
  const posQuery = usePurchaseOrderPage({ page: poPage.page, limit: poPage.size, statuses: WAITING_POS });
  const billsQuery = useSupplierBillPage({ page: billPage.page, limit: billPage.size, status: 'AWAITING_ACCEPTANCE' });
  const pos = posQuery.data?.rows ?? [];
  const posTotal = posQuery.data?.total ?? 0;
  const held = billsQuery.data?.rows ?? [];
  const heldTotal = billsQuery.data?.total ?? 0;
  const actor = useActor();
  const navigate = useNavigate();
  const purchase = usePurchaseActions();
  const approve = useAction(({ id, note }: { id: string; note: string }) => purchase.approvePo(id, note, actor.id));
  const reject = useAction(({ id, note }: { id: string; note: string }) => purchase.rejectPo(id, note, actor.id));
  const accept = useAction(({ id, note }: { id: string; note: string }) => purchase.acceptBill(id, note, actor.id));
  const approvesPos = actor.can(DESK_ACCESS.poDecide);
  const acceptsBills = actor.can(DESK_ACCESS.billAcceptDifference);

  return (
    <div className="space-y-5">
      <PageHeader eyebrow="Supervisor" title="Purchase approvals" subtitle="Purchase orders above the approval limit, and supplier bills that differ from the PO and the goods accepted." />
      <section>
        <SectionTitle>Purchase orders awaiting approval{posQuery.data ? ` · ${countText(posTotal, posQuery.data?.capped)}` : ''}</SectionTitle>
        {queueRead(posQuery, 'the purchase orders waiting') ??
          (posTotal === 0 ? (
            <EmptyState icon={<ClipboardCheck className="h-7 w-7" />} title="No purchase order is waiting" />
          ) : (
            <div className="space-y-3">
              <div className="grid gap-4 lg:grid-cols-2">
                {pos.map((po) => (
                  <div key={po.id} className="card tint-order p-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <button type="button" onClick={() => navigate(`/purchase/orders/${po.id}`)} className="font-mono text-sm font-semibold text-brand-700 hover:underline">
                          {po.poNo}
                        </button>
                        <div className="font-medium text-slate-900">{po.supplier.name}</div>
                        <div className="text-xs text-slate-500">
                          Raised by {po.createdByUser ? shortName(po.createdByUser.fullName) : ''} · {formatInstant(po.updatedAt)} · into {po.godown.name}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="font-display text-xl font-bold tabular-nums">{formatINR(po.grandTotal)}</div>
                        <div className="text-xs text-amber-700">limit {formatINR(po.approvalLimit)}</div>
                      </div>
                    </div>
                    <ul className="mt-3 space-y-0.5 text-sm">
                      {po.lines.map((l) => (
                        <li key={l.id} className="flex justify-between gap-2">
                          <span className="text-slate-700">
                            {formatQty(l.qty, l.item.uomPrecision)} {l.item.primaryUom} {l.item.name} @ {formatRate(l.rate)}
                            {l.rate !== l.item.lastPurchaseRate && <span className="text-xs text-amber-700"> (last {formatRate(l.item.lastPurchaseRate)})</span>}
                          </span>
                          <span className="tabular-nums">{formatINR(l.lineTotal)}</span>
                        </li>
                      ))}
                    </ul>
                    {approvesPos && (
                      <div className="mt-4 flex justify-end gap-2">
                        <Button
                          variant="danger"
                          size="sm"
                          disabled={approve.isPending}
                          busy={reject.isPending && reject.variables?.id === po.id}
                          busyLabel="Rejecting…"
                          onClick={async () => {
                            const note = await askNote({ title: `Reject ${po.poNo}?`, message: 'It goes back to purchase as a draft.', label: 'Why is it rejected?', confirmLabel: 'Reject', tone: 'danger' });
                            if (note) reject.mutate({ id: po.id, note }, { onSuccess: () => toast.warning(`${po.poNo} rejected; back to purchase.`) });
                          }}
                        >
                          <XCircle className="h-4 w-4" /> Reject<span className="sr-only"> {po.poNo}</span>
                        </Button>
                        <Button
                          variant="success"
                          size="sm"
                          disabled={reject.isPending}
                          busy={approve.isPending && approve.variables?.id === po.id}
                          busyLabel="Approving…"
                          onClick={async () => {
                            const note = await askNote({ title: `Approve ${po.poNo}?`, message: 'Purchase can then send it to the supplier.', label: 'Approval note', required: false, confirmLabel: 'Approve', tone: 'success' });
                            if (note !== null) approve.mutate({ id: po.id, note }, { onSuccess: () => toast.success(`${po.poNo} approved; purchase can send it.`) });
                          }}
                        >
                          <CheckCircle2 className="h-4 w-4" /> Approve<span className="sr-only"> {po.poNo}</span>
                        </Button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
              <Pagination page={poPage.page} pageSize={poPage.size} total={posTotal} more={posQuery.data?.capped} onPageChange={poPage.setPage} onPageSizeChange={poPage.setSize} pageSizeOptions={QUEUE_PAGE_SIZES} loading={posQuery.isFetching} noun="purchase orders" keyboard={false} />
            </div>
          ))}
      </section>

      <section>
        <SectionTitle>Supplier bills with differences{billsQuery.data ? ` · ${countText(heldTotal, billsQuery.data?.capped)}` : ''}</SectionTitle>
        {queueRead(billsQuery, 'the supplier bills waiting') ??
          (heldTotal === 0 ? (
            <EmptyState icon={<ClipboardCheck className="h-7 w-7" />} title="No bill differences waiting" />
          ) : (
            <div className="space-y-3">
              <div className="grid gap-4 lg:grid-cols-2">
                {held.map((b) => (
                  <div key={b.id} className="card tint-alert p-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <button type="button" onClick={() => navigate(`/purchase/bills?bill=${b.id}`)} className="font-mono text-sm font-semibold text-brand-700 hover:underline">
                          {b.billRef}
                        </button>
                        <div className="font-medium text-slate-900">{b.supplier.name}</div>
                        <div className="text-xs text-slate-500">
                          Bill {b.supplierBillNo} · {b.grns.map((g) => g.poNo).join(', ')}
                        </div>
                      </div>
                      <div className="font-display text-xl font-bold tabular-nums">{formatINR(b.total)}</div>
                    </div>
                    <ul className="mt-3 space-y-1 text-sm text-amber-900">
                      {b.flagTexts.map((t) => (
                        <li key={t} className="flex gap-1.5">
                          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {t}
                        </li>
                      ))}
                    </ul>
                    {acceptsBills && (
                      <div className="mt-4 flex justify-end">
                        <Button
                          variant="success"
                          size="sm"
                         
                          busy={accept.isPending && accept.variables?.id === b.id}
                          busyLabel="Accepting…"
                          onClick={async () => {
                            const note = await askNote({ title: `Accept the difference on ${b.billRef}?`, message: 'The bill can then be paid as billed.', label: 'Why is the difference accepted?', confirmLabel: 'Accept difference', tone: 'success' });
                            if (note) accept.mutate({ id: b.id, note }, { onSuccess: () => toast.success(`${b.billRef} accepted; it can be paid.`) });
                          }}
                        >
                          <CheckCircle2 className="h-4 w-4" /> Accept difference<span className="sr-only"> on {b.billRef}</span>
                        </Button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
              <Pagination page={billPage.page} pageSize={billPage.size} total={heldTotal} more={billsQuery.data?.capped} onPageChange={billPage.setPage} onPageSizeChange={billPage.setSize} pageSizeOptions={QUEUE_PAGE_SIZES} loading={billsQuery.isFetching} noun="supplier bills" keyboard={false} />
            </div>
          ))}
      </section>
    </div>
  );
}
