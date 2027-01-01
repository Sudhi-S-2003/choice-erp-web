// E: the supervisor's purchase queue — POs above the approval limit (approve, or reject with a note) and
// supplier bills whose 3-way check differences wait for acceptance. Both are asked of the server by status, a page at a
// time, with the server's count of everything waiting.
// 0.2.0 step 2a-2: each queue pages by cursor (useServerList, its own keys in the address); a PO's lines are read when opened.
import { AlertTriangle, CheckCircle2, ChevronDown, ClipboardCheck, XCircle } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { shortName } from '../../lib/format';
import { formatRate } from '../../lib/rate';
import { Button, EmptyState, PageHeader, Pagination, SectionTitle, cx } from '../../components/ui';
import { LoadFailed } from '../../components/messages';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { useActor } from '../../hooks/useActor';
import { useAction, usePurchaseOrder } from '../../hooks/useApi';
import { usePurchaseOrderPage } from '../../hooks/usePagedLists';
import { useSupplierBillPage } from '../../hooks/useSupervisorPages';
import { countOf, formatINR, formatQty, countText } from '../../lib/format';
import { formatInstant } from '../../lib/time';
import { usePurchaseActions } from '../../hooks/usePurchaseActions';
import { toast } from '../../store/toast';
import { askNote } from '../../store/noteDialog';
import { QUEUE_PAGE_SIZES, queueRead } from './queue';
import { useServerList } from '../../hooks/useServerList';
import { docNoText, numberOr } from '../../lib/docNo';

const WAITING_POS = ['AWAITING_APPROVAL'] as const;

export default function PurchaseApprovals() {
  // Each queue pages by cursor with its own keys in the address (?pos.cursor=, ?bills.size=), newest first
  const poList = useServerList({ filters: {}, sorts: ['createdAt'] as const, sort: { by: 'createdAt', order: 'desc' }, prefix: 'pos', pageSizes: QUEUE_PAGE_SIZES, defaultSize: QUEUE_PAGE_SIZES[0] });
  const billList = useServerList({ filters: {}, sorts: ['createdAt'] as const, sort: { by: 'createdAt', order: 'desc' }, prefix: 'bills', pageSizes: QUEUE_PAGE_SIZES, defaultSize: QUEUE_PAGE_SIZES[0] });
  const posQuery = usePurchaseOrderPage({ ...poList.query, statuses: WAITING_POS });
  const billsQuery = useSupplierBillPage({ ...billList.query, status: 'AWAITING_ACCEPTANCE' });
  const pos = posQuery.data?.rows ?? [];
  const posCount = poList.count(posQuery.data);
  const held = billsQuery.data?.rows ?? [];
  const heldCount = billList.count(billsQuery.data);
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
        <SectionTitle>Purchase orders awaiting approval{posCount.total !== null ? ` · ${countText(posCount.total, posCount.capped)}` : ''}</SectionTitle>
        {queueRead(posQuery, 'the purchase orders waiting') ??
          (pos.length === 0 && !poList.cursor ? (
            <EmptyState icon={<ClipboardCheck className="h-7 w-7" />} title="No purchase order is waiting" />
          ) : (
            <div className="space-y-3">
              <div className="grid gap-4 lg:grid-cols-2">
                {pos.map((po) => (
                  <div key={po.id} className="card tint-order p-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <button type="button" onClick={() => navigate(`/purchase/orders/${po.id}`)} className="inline-flex items-center font-mono text-sm font-semibold text-brand-700 hover:underline [@media(pointer:coarse)]:min-h-[44px] [@media(pointer:coarse)]:min-w-[44px]">
                          {po.poNo}
                        </button>
                        <div className="font-medium text-slate-900">{po.supplier.name}</div>
                        <div className="text-xs text-slate-500">
                          Raised by {po.createdByUser ? shortName(po.createdByUser.fullName) : 'someone'} · {formatInstant(po.updatedAt)} · into {po.godown.name}
                        </div>
                      </div>
                      <div className="sm:text-right">
                        <div className="font-display text-xl font-bold tabular-nums">{formatINR(po.grandTotal)}</div>
                        <div className="text-xs text-amber-700">limit {formatINR(po.approvalLimit)}</div>
                      </div>
                    </div>
                    <PoLines poId={po.id} lineCount={po.lineCount} />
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
              <Pagination {...poList.bar(posQuery.data, posQuery.isFetching)} noun="purchase orders" keyboard={false} />
            </div>
          ))}
      </section>

      <section>
        <SectionTitle>Supplier bills with differences{heldCount.total !== null ? ` · ${countText(heldCount.total, heldCount.capped)}` : ''}</SectionTitle>
        {queueRead(billsQuery, 'the supplier bills waiting') ??
          (held.length === 0 && !billList.cursor ? (
            <EmptyState icon={<ClipboardCheck className="h-7 w-7" />} title="No bill differences waiting" />
          ) : (
            <div className="space-y-3">
              <div className="grid gap-4 lg:grid-cols-2">
                {held.map((b) => (
                  <div key={b.id} className="card tint-alert p-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <button type="button" onClick={() => navigate(`/purchase/bills?bill=${b.id}`)} className="inline-flex items-center font-mono text-sm font-semibold text-brand-700 hover:underline [@media(pointer:coarse)]:min-h-[44px] [@media(pointer:coarse)]:min-w-[44px]">
                          {docNoText(b.billRef)}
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
                            const note = await askNote({ title: `Accept the difference on ${numberOr(b.billRef, 'the bill')}?`, message: 'The bill can then be paid as billed.', label: 'Why is the difference accepted?', confirmLabel: 'Accept difference', tone: 'success' });
                            if (note) accept.mutate({ id: b.id, note }, { onSuccess: () => toast.success(`${numberOr(b.billRef, 'Bill')} accepted; it can be paid.`) });
                          }}
                        >
                          <CheckCircle2 className="h-4 w-4" /> Accept difference<span className="sr-only"> on {numberOr(b.billRef, 'the bill')}</span>
                        </Button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
              <Pagination {...billList.bar(billsQuery.data, billsQuery.isFetching)} noun="supplier bills" keyboard={false} />
            </div>
          ))}
      </section>
    </div>
  );
}

/** A waiting PO's lines with their rates against the last bought, read when asked for (the list rows carry a line count, never the lines). */
function PoLines({ poId, lineCount }: { poId: string; lineCount: number }) {
  const [open, setOpen] = useState(false);
  const { data: po, isLoading, error, refetch } = usePurchaseOrder(open ? poId : undefined);
  return (
    <div className="mt-3">
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="inline-flex min-h-[32px] items-center gap-1 text-sm font-medium text-brand-700 hover:underline">
        <ChevronDown className={cx('h-4 w-4 transition-transform', open && 'rotate-180')} aria-hidden="true" />
        {open ? 'Hide the lines' : `Show the ${countOf(lineCount, 'line')}`}
      </button>
      {open &&
        (error && !po ? (
          <LoadFailed error={error} onRetry={refetch} what="the lines" />
        ) : isLoading || !po ? (
          <p className="mt-1 text-sm text-slate-600">Reading the lines…</p>
        ) : (
          <ul className="mt-1 space-y-0.5 text-sm">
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
        ))}
    </div>
  );
}
