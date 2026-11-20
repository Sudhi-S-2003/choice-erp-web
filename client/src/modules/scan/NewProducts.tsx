// F (point 13): products asked for from unmatched scanned lines. Purchase or the supervisor approves
// (setting the cost and the Cash & Carry selling price) or rejects with a reason; the person who asked
// can't approve their own request. Only an approved request creates the product.
import { Check, PackagePlus, X } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { MappedBadge, Button, CodeChip, EmptyState, Modal, NumberInput, PageHeader, PageLoadingIndicator, Pagination, ResultsRegion, Segmented, SkeletonTable, cx, type Tone, Tooltip } from '../../components/ui';
import { LoadFailed } from '../../components/messages';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { useActor } from '../../hooks/useActor';
import { useAction } from '../../hooks/useApi';
import { useProductRequestPage } from '../../hooks/useGodownPages';
import { usePageState } from '../../hooks/usePager';
import { WaitingForConnection } from '../inventory/PhoneSkeletons';
import { readProblem } from '../inventory/readProblem';
import { formatDateTime, formatINR } from '../../lib/format';
import type { ProductRequestView } from '../../api/scanViews';
import { useScanActions } from '../../hooks/useScanActions';
import { askNote } from '../../store/noteDialog';
import { toast } from '../../store/toast';
import type { ProductRequestStatus } from '../../types';

type Row = ProductRequestView;

const STATUS: Record<ProductRequestStatus, { label: string; tone: Tone }> = {
  PENDING: { label: 'Waiting for approval', tone: 'amber' },
  APPROVED: { label: 'Approved', tone: 'emerald' },
  REJECTED: { label: 'Rejected', tone: 'slate' },
};

export default function NewProducts() {
  const actor = useActor();
  const [filter, setFilter] = useState<ProductRequestStatus | 'ALL'>('PENDING');
  // One page at a time from the server with the status filter, and its count of every request (back to page 1 on a new filter)
  const pages = usePageState(filter);
  const listQ = useProductRequestPage({ page: pages.page, limit: pages.pageSize, status: filter === 'ALL' ? undefined : filter });
  const shown = listQ.data?.rows ?? [];
  const problem = readProblem(listQ);
  const refreshing = listQ.isFetching && !listQ.isLoading;
  const [approving, setApproving] = useState<Row | null>(null);
  const canDecide = actor.heldCan(DESK_ACCESS.productDecide);
  const scanActions = useScanActions();
  const reject = useAction(({ id, note }: { id: string; note: string }) => scanActions.rejectProduct(id, note, actor.id));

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
      {/* The list keeps its place while the filter changes: a shorter answer never pulls the page up */}
      <ResultsRegion aria-busy={refreshing || undefined}>
        {problem === 'loading' ? (
          <SkeletonTable columns={3} rows={4} label="Loading the product requests…" />
        ) : problem === 'offline' ? (
          <WaitingForConnection what="the product requests" />
        ) : problem === 'failed' ? (
          <LoadFailed error={listQ.error} onRetry={listQ.refetch} what="the product requests" />
        ) : shown.length === 0 ? (
          <EmptyState icon={<PackagePlus className="h-7 w-7" />} title={filter === 'PENDING' ? 'Nothing waiting for approval' : 'No requests here'} hint="Unmatched lines on a scanned order or bill can be sent here with “New product”." />
        ) : (
          <div className="relative space-y-3">
            <PageLoadingIndicator active={refreshing} />
            {shown.map((r) => (
              <div key={r.id} className={cx('card p-4', r.status === 'PENDING' && 'tint-order')}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-slate-500">{r.requestNo}</span>
                      <MappedBadge map={STATUS} value={r.status} />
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
                      <Button
                        variant="secondary"
                       
                        busy={reject.isPending && reject.variables?.id === r.id}
                        busyLabel="Rejecting…"
                        offline="pause"
                        onClick={() => void askReject(r)}
                      >
                        <X className="h-4 w-4" /> Reject
                      </Button>
                      <Tooltip content={r.requestedBy === actor.id ? 'You asked for it: someone else approves it' : null} focusable={r.requestedBy === actor.id}>
                        <Button variant="success" disabled={r.requestedBy === actor.id} onClick={() => setApproving(r)}>
                          <Check className="h-4 w-4" /> Approve…
                        </Button>
                      </Tooltip>
                    </div>
                  )}
                </div>
              </div>
            ))}
            <Pagination
              page={pages.page}
              pageSize={pages.pageSize}
              total={listQ.data?.total ?? 0}
              onPageChange={pages.setPage}
              onPageSizeChange={pages.setPageSize}
              loading={refreshing}
              noun="product requests"
            />
          </div>
        )}
      </ResultsRegion>
      {approving && <ApproveModal row={approving} onClose={() => setApproving(null)} />}
    </div>
  );
}

function ApproveModal({ row, onClose }: { row: Row; onClose: () => void }) {
  const actor = useActor();
  const [f, setF] = useState({ purchaseRate: row.purchaseRate != null ? String(row.purchaseRate) : '', sellingPrice: row.sellingPrice != null ? String(row.sellingPrice) : '', mrp: row.mrp != null ? String(row.mrp) : '', note: '' });
  const scanActions = useScanActions();
  const approve = useAction(() => scanActions.approveProduct(row.id, { purchaseRate: Number(f.purchaseRate), sellingPrice: Number(f.sellingPrice), mrp: f.mrp === '' ? null : Number(f.mrp), note: f.note }, actor.id));
  // Both prices are needed; selling at or above cost, and the MRP at or above the selling price (the service checks too)
  const cost = Number(f.purchaseRate);
  const sell = Number(f.sellingPrice);
  const ready = f.purchaseRate !== '' && f.sellingPrice !== '' && cost > 0 && sell >= cost && (f.mrp === '' || Number(f.mrp) >= sell);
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
          <Button
            variant="success"
            offline="pause"
            disabled={!ready}
            busy={approve.isPending}
            busyLabel="Creating…"
            tooltip={!ready ? 'Enter the purchase rate and a selling price at or above it (an MRP at or above that)' : undefined}
            onClick={() => approve.mutate(undefined, { onSuccess: (r) => (toast.success(`${r.name} created${r.sku ? ` as ${r.sku}` : ''}.`), onClose()) })}
          >
            <Check className="h-4 w-4" /> Approve and create
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <label>
          <span className="label">Purchase rate (₹)</span>
          <NumberInput min={0} step="0.01" className="text-right" value={f.purchaseRate} onChange={(e) => setF({ ...f, purchaseRate: e.target.value })} autoFocus />
        </label>
        <label>
          <span className="label">Cash & Carry price (₹)</span>
          <NumberInput min={0} step="0.01" className="text-right" value={f.sellingPrice} onChange={(e) => setF({ ...f, sellingPrice: e.target.value })} />
        </label>
        <label>
          <span className="label">MRP (₹, optional)</span>
          <NumberInput min={0} step="0.01" className="text-right" value={f.mrp} onChange={(e) => setF({ ...f, mrp: e.target.value })} />
        </label>
        <label className="sm:col-span-3">
          <span className="label">Note (optional)</span>
          <input className="input" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="Customer orders it weekly" />
        </label>
      </div>
    </Modal>
  );
}
