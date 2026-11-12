// E: receiving notes (GRN) — arrivals waiting for the godown's inspection and inspected notes, with what
// was accepted into stock and what was not. ?grn=<id> opens one (activity log and PO links).
import { PackageCheck, Truck } from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { shortName } from '../../components/RoleSwitcherBar';
import { Badge, Button, EmptyState, Modal, PageHeader, Segmented } from '../../components/ui';
import { DEMO_ACCESS, DEMO_BY_NAME } from '../../data/demoAccess';
import { useActor } from '../../hooks/useActor';
import { useAction, usePurchaseOrders, useReceivingNotes, useUsers } from '../../hooks/useApi';
import { formatDate, formatDateTime, formatExpiry, formatQty } from '../../lib/format';
import { shortGodown } from '../../lib/godown';
import { api } from '../../services/api';
import { REJECT_REASON_LABEL, type GrnView } from '../../services/purchase';
import { heldByName } from '../../services/roles';
import { toast } from '../../store/toast';
import { ArrivalModal } from './PoPage';
import { GrnStatusBadge } from './shared';

const CONDITION_LABEL = { GOOD: 'Good', PACKAGING_DAMAGED: 'Packaging damaged', DAMAGED: 'Damaged' } as const;

export default function Receiving() {
  const { data: grns = [] } = useReceivingNotes();
  const { data: open = [] } = usePurchaseOrders(['SENT', 'PARTLY_RECEIVED']);
  const [params, setParams] = useSearchParams();
  const [filter, setFilter] = useState<'WAITING' | 'ALL'>('WAITING');
  const [poId, setPoId] = useState('');
  const [arrival, setArrival] = useState(false);
  const navigate = useNavigate();
  const actor = useActor();
  const canRecord = actor.heldCan(DEMO_ACCESS.grnArrival);
  const selected = grns.find((g) => g.id === params.get('grn')) ?? null;
  const shown = filter === 'WAITING' ? grns.filter((g) => g.status === 'AWAITING_INSPECTION') : grns;
  const po = open.find((p) => p.id === poId);

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Purchase"
        title="Receiving"
        subtitle="Step 1: record what arrived against a sent PO and assign it. Step 2: the godown person inspects every line on the phone app; only accepted goods enter stock."
        actions={
          canRecord && (
          <div className="flex items-center gap-2">
            <select className="input h-9 w-72" value={poId} onChange={(e) => setPoId(e.target.value)} aria-label="Purchase order">
              <option value="">Goods arrived against…</option>
              {open.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.poNo} · {p.supplier.name}
                </option>
              ))}
            </select>
            <Button disabled={!po} onClick={() => setArrival(true)}>
              <Truck className="h-4 w-4" /> Record arrival
            </Button>
          </div>
          )
        }
      />
      <Segmented
        value={filter}
        onChange={setFilter}
        options={[
          { value: 'WAITING', label: `Awaiting inspection · ${grns.filter((g) => g.status === 'AWAITING_INSPECTION').length}` },
          { value: 'ALL', label: `All · ${grns.length}` },
        ]}
      />
      {shown.length === 0 ? (
        <EmptyState icon={<PackageCheck className="h-7 w-7" />} title="Nothing waiting" hint="Receiving notes appear here when goods arrive against a sent purchase order." />
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[900px] text-sm">
            <thead className="table-head tint-trip">
              <tr>
                <th className="px-4 py-3">Receiving note</th>
                <th className="px-3 py-3">Supplier · PO</th>
                <th className="px-3 py-3">Delivery note</th>
                <th className="px-3 py-3">Godown</th>
                <th className="px-3 py-3">Inspection</th>
                <th className="px-3 py-3">Status</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((g) => (
                <tr key={g.id} onClick={() => setParams({ grn: g.id })} className="cursor-pointer border-t border-slate-100 hover:bg-brand-50/40">
                  <td className="px-4 py-3">
                    <div className="font-mono text-[13px] font-semibold">{g.grnNo}</div>
                    <div className="text-xs text-slate-500">{formatDateTime(g.createdAt)}</div>
                  </td>
                  <td className="px-3 py-3">
                    <div className="font-medium text-slate-900">{g.supplier.name}</div>
                    <button type="button" className="font-mono text-xs text-brand-700 hover:underline" onClick={(e) => (e.stopPropagation(), navigate(`/purchase/orders/${g.po.id}`))}>
                      {g.po.poNo}
                    </button>
                  </td>
                  <td className="px-3 py-3 text-slate-600">
                    {g.supplierDocNo}
                    <div className="text-xs text-slate-400">{formatDate(g.supplierDocDate)}</div>
                  </td>
                  <td className="px-3 py-3 text-slate-600">{shortGodown(g.godown.name)}</td>
                  <td className="px-3 py-3 text-slate-600">{g.status === 'INSPECTED' ? `${g.inspectedByUser ? shortName(g.inspectedByUser.fullName) : ''}, ${formatDateTime(g.inspectedAt!)}` : `Assigned to ${g.assignee ? shortName(g.assignee.fullName) : ''}`}</td>
                  <td className="px-3 py-3">
                    <span className="flex flex-wrap gap-1">
                      <GrnStatusBadge status={g.status} />
                      {g.billId && <Badge tone="violet">Billed</Badge>}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <GrnModal grn={selected} onClose={() => setParams({})} />
      {po && <ArrivalModal po={po} open={arrival} onClose={() => setArrival(false)} />}
    </div>
  );
}

export function GrnModal({ grn, onClose }: { grn: GrnView | null; onClose: () => void }) {
  const actor = useActor();
  const { data: users = [] } = useUsers();
  const reassign = useAction((to: string) => api.reassignGrn(grn!.id, to, actor.id));
  if (!grn) return null;
  const canReassign = grn.status === 'AWAITING_INSPECTION' && actor.heldCan(DEMO_ACCESS.grnReassign);
  return (
    <Modal open onClose={onClose} size="xl" title={`${grn.grnNo} · ${grn.supplier.name}`} subtitle={`${grn.po.poNo} · ${grn.supplierDocNo} of ${formatDate(grn.supplierDocDate)} · into ${grn.godown.name}`}>
      <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
        <GrnStatusBadge status={grn.status} />
        {grn.status === 'AWAITING_INSPECTION' ? (
          <span className="text-slate-600">
            Waiting for {grn.assignee ? shortName(grn.assignee.fullName) : ''} to inspect on the godown app.
            {canReassign && (
              <select
                className="input ml-2 inline-block h-8 w-44 py-0"
                value={grn.assignedTo}
                onChange={(e) => reassign.mutate(e.target.value, { onSuccess: () => toast.info(`${grn.grnNo} reassigned.`) })}
                aria-label="Reassign inspection"
              >
                {users
                  .filter((u) => heldByName(u, DEMO_BY_NAME.goodsInspector))
                  .map((u) => (
                    <option key={u.id} value={u.id}>
                      {shortName(u.fullName)}
                    </option>
                  ))}
              </select>
            )}
          </span>
        ) : (
          <span className="text-slate-600">
            Inspected by {grn.inspectedByUser ? shortName(grn.inspectedByUser.fullName) : ''} at {formatDateTime(grn.inspectedAt!)}
          </span>
        )}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[820px] text-sm tabular-nums">
          <thead className="table-head">
            <tr>
              <th className="px-3 py-2">Item</th>
              <th className="px-2 py-2 text-right">As per note</th>
              <th className="px-2 py-2 text-right">Received</th>
              <th className="px-2 py-2">Batch · expiry</th>
              <th className="px-2 py-2">Condition</th>
              <th className="px-2 py-2 text-right">Accepted</th>
              <th className="px-3 py-2">Not accepted</th>
            </tr>
          </thead>
          <tbody>
            {grn.lines.map((l) => (
              <tr key={l.id} className="border-t border-slate-100 align-top">
                <td className="px-3 py-2">
                  <div className="font-medium text-slate-900">{l.item.name}</div>
                  <div className="text-xs text-slate-500">ordered {formatQty(l.ordered, l.item.uomPrecision)} {l.item.primaryUom}</div>
                </td>
                <td className="px-2 py-2 text-right">{formatQty(l.deliveredQty, l.item.uomPrecision)}</td>
                <td className="px-2 py-2 text-right">{l.receivedQty == null ? '—' : formatQty(l.receivedQty, l.item.uomPrecision)}</td>
                <td className="px-2 py-2 text-xs">{l.batchNumber ? `${l.batchNumber} · ${formatExpiry(l.expiryDate!)}` : '—'}</td>
                <td className="px-2 py-2 text-xs">{l.condition ? CONDITION_LABEL[l.condition] : '—'}</td>
                <td className="px-2 py-2 text-right font-semibold text-emerald-700">{l.acceptedQty == null ? '—' : formatQty(l.acceptedQty, l.item.uomPrecision)}</td>
                <td className="px-3 py-2 text-xs text-rose-700">
                  {l.notAccepted.length === 0
                    ? '—'
                    : l.notAccepted.map((n) => (
                        <div key={n.reason}>
                          {formatQty(n.qty, l.item.uomPrecision)} {l.item.primaryUom} · {REJECT_REASON_LABEL[n.reason]}
                          {n.note ? ` — ${n.note}` : ''}
                        </div>
                      ))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-slate-500">Goods not accepted never enter stock; they are recorded for the supplier. Purchase returns and debit notes come in a later phase.</p>
    </Modal>
  );
}
