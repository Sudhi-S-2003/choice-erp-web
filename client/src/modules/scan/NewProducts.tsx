// F (point 13): products asked for from unmatched scanned lines. Purchase or the supervisor approves
// (setting the cost and the Cash & Carry selling price) or rejects with a reason; the person who asked
// can't approve their own request. Only an approved request creates the product.
import { Check, PackagePlus, X } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge, Button, CodeChip, EmptyState, Modal, PageHeader, Segmented, cx, type Tone } from '../../components/ui';
import { DEMO_ACCESS } from '../../data/demoAccess';
import { useActor } from '../../hooks/useActor';
import { useAction, useProductRequests } from '../../hooks/useApi';
import { formatDateTime, formatINR } from '../../lib/format';
import { api } from '../../services/api';
import { askNote } from '../../store/noteDialog';
import { toast } from '../../store/toast';
import type { ProductRequestStatus } from '../../types';

type Row = Awaited<ReturnType<typeof api.productRequests>>[number];

const STATUS: Record<ProductRequestStatus, { label: string; tone: Tone }> = {
  PENDING: { label: 'Waiting for approval', tone: 'amber' },
  APPROVED: { label: 'Approved', tone: 'emerald' },
  REJECTED: { label: 'Rejected', tone: 'slate' },
};

export default function NewProducts() {
  const { data: rows = [] } = useProductRequests();
  const actor = useActor();
  const [filter, setFilter] = useState<ProductRequestStatus | 'ALL'>('PENDING');
  const [approving, setApproving] = useState<Row | null>(null);
  const canDecide = actor.heldCan(DEMO_ACCESS.productDecide);
  const reject = useAction(({ id, note }: { id: string; note: string }) => api.rejectProduct(id, note, actor.id));
  const shown = rows.filter((r) => filter === 'ALL' || r.status === filter);

  const askReject = async (r: Row) => {
    const note = await askNote({ title: `Reject ${r.requestNo}?`, message: `“${r.name}” will not be created. The scanned line stays to be matched or left off.`, label: 'Reason', confirmLabel: 'Reject', tone: 'danger' });
    if (note) reject.mutate({ id: r.id, note }, { onSuccess: () => toast.info(`${r.requestNo} rejected.`) });
  };

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Purchase"
        title="New products"
        subtitle="Products asked for from scanned lines that matched nothing on the item master. Approve to create the product (you set its cost and selling price), or reject with a reason. Whoever asked can’t approve their own request."
        actions={<Segmented value={filter} onChange={setFilter} options={[{ value: 'PENDING', label: 'Waiting' }, { value: 'APPROVED', label: 'Approved' }, { value: 'REJECTED', label: 'Rejected' }, { value: 'ALL', label: 'All' }]} />}
      />
      {shown.length === 0 ? (
        <EmptyState icon={<PackagePlus className="h-7 w-7" />} title={filter === 'PENDING' ? 'Nothing waiting for approval' : 'No requests here'} hint="Unmatched lines on a scanned order or bill can be sent here with “New product”." />
      ) : (
        <div className="space-y-3">
          {shown.map((r) => (
            <div key={r.id} className={cx('card p-4', r.status === 'PENDING' && 'tint-order')}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-slate-500">{r.requestNo}</span>
                    <Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge>
                    {r.sku && <span className="font-mono text-xs font-semibold text-emerald-700">{r.sku}</span>}
                  </div>
                  <div className="mt-1 flex items-center gap-2 text-title-sm font-semibold text-slate-900">
                    {r.name} <CodeChip code={r.shortCode} />
                  </div>
                  <div className="mt-0.5 text-sm text-slate-600">
                    {r.primaryUom} · GST {r.gstRate}% · HSN {r.hsnCode} · {r.group}
                    {r.purchaseRate != null && ` · cost ${formatINR(r.purchaseRate)}`}
                    {r.sellingPrice != null && ` · sells ${formatINR(r.sellingPrice)}`}
                  </div>
                  <div className="mt-1 text-xs text-slate-500">
                    Asked by {r.requestedByName} on {formatDateTime(r.requestedAt)}
                    {r.source && (
                      <>
                        {' '}
                        from{' '}
                        <Link className="font-mono font-semibold text-brand-700 hover:underline" to={`${r.scanKind === 'SUPPLIER_BILL' ? '/purchase/scan' : '/billing/scan'}/${r.source.scanId}`}>
                          {r.scanNo}
                        </Link>{' '}
                        line {r.source.lineNo}: “{r.source.raw}”
                      </>
                    )}
                    {r.decidedByName && (
                      <>
                        {' '}
                        · {r.status === 'APPROVED' ? 'approved' : 'rejected'} by {r.decidedByName}
                        {r.decisionNote && `: ${r.decisionNote}`}
                      </>
                    )}
                  </div>
                </div>
                {r.status === 'PENDING' && canDecide && (
                  <div className="flex gap-2">
                    <Button variant="secondary" disabled={reject.isPending} offline="pause" onClick={() => void askReject(r)}>
                      <X className="h-4 w-4" /> Reject
                    </Button>
                    <Button variant="success" disabled={r.requestedBy === actor.id} title={r.requestedBy === actor.id ? 'You asked for it: someone else approves it' : undefined} onClick={() => setApproving(r)}>
                      <Check className="h-4 w-4" /> Approve…
                    </Button>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
      {approving && <ApproveModal row={approving} onClose={() => setApproving(null)} />}
    </div>
  );
}

function ApproveModal({ row, onClose }: { row: Row; onClose: () => void }) {
  const actor = useActor();
  const [f, setF] = useState({ purchaseRate: row.purchaseRate != null ? String(row.purchaseRate) : '', sellingPrice: row.sellingPrice != null ? String(row.sellingPrice) : '', mrp: row.mrp != null ? String(row.mrp) : '', note: '' });
  const approve = useAction(() =>
    api.approveProduct(row.id, { purchaseRate: f.purchaseRate === '' ? undefined : Number(f.purchaseRate), sellingPrice: f.sellingPrice === '' ? undefined : Number(f.sellingPrice), mrp: f.mrp === '' ? null : Number(f.mrp), note: f.note }, actor.id),
  );
  return (
    <Modal
      open
      onClose={onClose}
      title={`Approve ${row.requestNo}`}
      subtitle={`${row.name} becomes a product with the next CTL code. Selling prices start at the Cash & Carry price for every level; billing can still choose a rate per order.`}
      footer={
        <>
          <Button variant="secondary" offline="ok" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="success" disabled={approve.isPending} onClick={() => approve.mutate(undefined, { onSuccess: (r) => (toast.success(`${r.item.name} created as ${r.item.sku}.`), onClose()) })}>
            <Check className="h-4 w-4" /> Approve and create
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <label>
          <span className="label">Purchase rate (₹)</span>
          <input type="number" min={0} step="0.01" className="input text-right" value={f.purchaseRate} onChange={(e) => setF({ ...f, purchaseRate: e.target.value })} autoFocus />
        </label>
        <label>
          <span className="label">Cash & Carry price (₹)</span>
          <input type="number" min={0} step="0.01" className="input text-right" value={f.sellingPrice} onChange={(e) => setF({ ...f, sellingPrice: e.target.value })} />
        </label>
        <label>
          <span className="label">MRP (₹, optional)</span>
          <input type="number" min={0} step="0.01" className="input text-right" value={f.mrp} onChange={(e) => setF({ ...f, mrp: e.target.value })} />
        </label>
        <label className="sm:col-span-3">
          <span className="label">Note (optional)</span>
          <input className="input" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="Customer orders it weekly" />
        </label>
      </div>
    </Modal>
  );
}
