// E: the supervisor's purchase queue — POs above the approval limit (approve, or reject with a note) and
// supplier bills whose 3-way check differences wait for acceptance.
import { AlertTriangle, CheckCircle2, ClipboardCheck, XCircle } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { shortName } from '../../components/RoleSwitcherBar';
import { Button, EmptyState, PageHeader, SectionTitle } from '../../components/ui';
import { DEMO_ACCESS } from '../../data/demoAccess';
import { useActor } from '../../hooks/useActor';
import { useAction, usePurchaseOrders, useSupplierBills } from '../../hooks/useApi';
import { formatDateTime, formatINR, formatQty } from '../../lib/format';
import { api } from '../../services/api';
import { toast } from '../../store/toast';
import { askNote } from '../../store/noteDialog';

export default function PurchaseApprovals() {
  const { data: pos = [] } = usePurchaseOrders(['AWAITING_APPROVAL']);
  const { data: bills = [] } = useSupplierBills();
  const held = bills.filter((b) => b.status === 'AWAITING_ACCEPTANCE');
  const actor = useActor();
  const navigate = useNavigate();
  const approve = useAction(({ id, note }: { id: string; note: string }) => api.approvePo(id, note, actor.id));
  const reject = useAction(({ id, note }: { id: string; note: string }) => api.rejectPo(id, note, actor.id));
  const accept = useAction(({ id, note }: { id: string; note: string }) => api.acceptBill(id, note, actor.id));
  const approvesPos = actor.can(DEMO_ACCESS.poDecide);
  const acceptsBills = actor.can(DEMO_ACCESS.billAcceptDifference);

  return (
    <div className="space-y-5">
      <PageHeader eyebrow="Supervisor" title="Purchase approvals" subtitle="Purchase orders above the approval limit, and supplier bills that differ from the PO and the goods accepted." />
      <section>
        <SectionTitle>Purchase orders awaiting approval · {pos.length}</SectionTitle>
        {pos.length === 0 ? (
          <EmptyState icon={<ClipboardCheck className="h-7 w-7" />} title="No purchase order is waiting" />
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {pos.map((po) => (
              <div key={po.id} className="card tint-order p-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <button type="button" onClick={() => navigate(`/purchase/orders/${po.id}`)} className="font-mono text-sm font-semibold text-brand-700 hover:underline">
                      {po.poNo}
                    </button>
                    <div className="font-medium text-slate-900">{po.supplier.name}</div>
                    <div className="text-xs text-slate-500">
                      Raised by {po.createdByUser ? shortName(po.createdByUser.fullName) : ''} · {formatDateTime(po.updatedAt)} · into {po.godown.name}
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
                        {formatQty(l.qty, l.item.uomPrecision)} {l.item.primaryUom} {l.item.name} @ {formatINR(l.rate)}
                        {l.rate !== l.item.lastPurchaseRate && <span className="text-xs text-amber-700"> (last {formatINR(l.item.lastPurchaseRate)})</span>}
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
                      disabled={reject.isPending}
                      onClick={async () => {
                        const note = await askNote({ title: `Reject ${po.poNo}?`, message: 'It goes back to purchase as a draft.', label: 'Why is it rejected?', confirmLabel: 'Reject', tone: 'danger' });
                        if (note) reject.mutate({ id: po.id, note }, { onSuccess: () => toast.warning(`${po.poNo} rejected; back to purchase.`) });
                      }}
                    >
                      <XCircle className="h-4 w-4" /> Reject
                    </Button>
                    <Button
                      variant="success"
                      size="sm"
                      disabled={approve.isPending}
                      onClick={async () => {
                        const note = await askNote({ title: `Approve ${po.poNo}?`, message: 'Purchase can then send it to the supplier.', label: 'Approval note', required: false, confirmLabel: 'Approve', tone: 'success' });
                        if (note !== null) approve.mutate({ id: po.id, note }, { onSuccess: () => toast.success(`${po.poNo} approved; purchase can send it.`) });
                      }}
                    >
                      <CheckCircle2 className="h-4 w-4" /> Approve
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <section>
        <SectionTitle>Supplier bills with differences · {held.length}</SectionTitle>
        {held.length === 0 ? (
          <EmptyState icon={<ClipboardCheck className="h-7 w-7" />} title="No bill differences waiting" />
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {held.map((b) => (
              <div key={b.id} className="card tint-alert p-5">
                <div className="flex items-start justify-between gap-3">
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
                      disabled={accept.isPending}
                      onClick={async () => {
                        const note = await askNote({ title: `Accept the difference on ${b.billRef}?`, message: 'The bill can then be paid as billed.', label: 'Why is the difference accepted?', confirmLabel: 'Accept difference', tone: 'success' });
                        if (note) accept.mutate({ id: b.id, note }, { onSuccess: () => toast.success(`${b.billRef} accepted; it can be paid.`) });
                      }}
                    >
                      <CheckCircle2 className="h-4 w-4" /> Accept difference
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
