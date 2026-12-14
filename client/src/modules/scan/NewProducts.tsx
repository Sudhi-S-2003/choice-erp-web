// F (point 13): products asked for from unmatched scanned lines. Purchase or the supervisor approves
// (setting the cost and the Cash & Carry selling price) or rejects with a reason; the person who asked
// can't approve their own request. Only an approved request creates the product.
import { Check, PackagePlus, Pencil, Undo2, X } from 'lucide-react';
import { useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { SearchedSelect } from '../../components/MasterPicker';
import { MappedBadge, Button, CodeChip, ErrorBox, Modal, NumberInput, PageHeader, PageLoadingIndicator, Pagination, ResultsRegion, Select, SkeletonTable, cx, type Tone, Tooltip } from '../../components/ui';
import { LoadFailed } from '../../components/messages';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { useActor } from '../../hooks/useActor';
import { useAction } from '../../hooks/useApi';
import { useAppMutation } from '../../hooks/useAppMutation';
import { useProductRequestPage } from '../../hooks/useGodownPages';
import { usePageState } from '../../hooks/usePager';
import { useProductGroupOptions, useProductUnitOptions } from '../../hooks/useProductLists';
import { GST_RATES } from '../../domain/schemas';
import { requestBody, requestFormProblem, type RequestForm } from '../../domain/productRequest';
import { WaitingForConnection } from '../inventory/PhoneSkeletons';
import { readProblem } from '../inventory/readProblem';
import { formatRate, PURCHASE_RATE_STEP, purchaseRateOf, purchaseRateProblem, rateOf, rateProblem, RATE_STEP } from '../../lib/rate';
import { businessToday, formatInstant } from '../../lib/time';
import { isRangeSet } from '../../components/DateRangeField';
import { FilteredEmpty } from '../../components/FilteredEmpty';
import { SearchFilterBar } from '../../components/SearchFilterBar';
import { oneOf, range, useListFilters } from '../../hooks/useListFilters';
import type { ProductRequestView } from '../../api/scanViews';
import { isApiError } from '../../api/errors';
import { useScanActions } from '../../hooks/useScanActions';
import { askNote } from '../../store/noteDialog';
import { toast } from '../../store/toast';
import type { ProductRequestStatus } from '../../types';

type Row = ProductRequestView;

const STATUS: Record<ProductRequestStatus, { label: string; tone: Tone }> = {
  PENDING: { label: 'Waiting for approval', tone: 'amber' },
  APPROVED: { label: 'Approved', tone: 'emerald' },
  REJECTED: { label: 'Rejected', tone: 'slate' },
  WITHDRAWN: { label: 'Withdrawn', tone: 'slate' },
};
/** How a decided request reads after its status: by whom. */
const DECIDED: Record<ProductRequestStatus, string> = {
  PENDING: 'decided',
  APPROVED: 'approved',
  REJECTED: 'rejected',
  WITHDRAWN: 'withdrawn',
};

export default function NewProducts() {
  const actor = useActor();
  // The status and the days in the address (27 Nov 2026: in memory before), in the shared bar
  const f = useListFilters({ status: oneOf(['APPROVED', 'REJECTED', 'WITHDRAWN', 'ALL'] as const, 'status'), asked: range() });
  const filter: ProductRequestStatus | 'ALL' = f.values.status || 'PENDING';
  // One page at a time from the server with the status filter, and its count of every request (back to page 1 on a new filter)
  // The days they were asked for, sent to the server
  const asked = f.values.asked;
  const pages = usePageState(`${filter}|${asked.from}~${asked.to}`);
  const listQ = useProductRequestPage({ page: pages.page, limit: pages.pageSize, status: filter === 'ALL' ? undefined : filter, from: asked.from, to: asked.to });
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
  // The requester's own request, while it waits: corrected, or taken back (0.2.0 piece 9d)
  const [editing, setEditing] = useState<Row | null>(null);
  const canOwn = actor.can(DESK_ACCESS.productRequestOwn);
  const withdraw = useAction(({ id, note }: { id: string; note: string }) => scanActions.withdrawProductRequest(id, note));
  const askWithdraw = async (r: Row) => {
    const note = await askNote({
      title: `Withdraw ${r.requestNo}?`,
      message: `“${r.name}” will not be created. The scanned line is free to be matched, asked for again or left off.`,
      label: 'Why (optional)',
      required: false,
      confirmLabel: 'Withdraw request',
      tone: 'danger',
    });
    if (note !== null) withdraw.mutate({ id: r.id, note }, { onSuccess: () => toast.info(`${r.requestNo} withdrawn.`) });
  };

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Purchase"
        title="New products"
        subtitle="Products asked for from scanned lines that matched nothing on the item master. Approve to create the product (you set its cost and selling price), or reject with a reason. Whoever asked can’t approve their own request."
      />
      {/* One bar (27 Nov 2026; the status sat in the header, the days apart): "All" first, the list opens on Waiting */}
      <SearchFilterBar
        dates={[{ id: 'asked', label: 'Asked', placeholder: 'Asked any day', value: asked, onChange: (r) => f.set('asked', r), max: businessToday() }]}
        chips={{
          id: 'status',
          label: 'Status',
          value: filter,
          allValue: 'ALL',
          defaultValue: 'PENDING',
          onChange: (v) => f.set('status', v === 'PENDING' ? '' : (v as 'APPROVED' | 'REJECTED' | 'WITHDRAWN' | 'ALL')),
          options: [
            { value: 'PENDING', label: 'Waiting' },
            { value: 'APPROVED', label: 'Approved' },
            { value: 'REJECTED', label: 'Rejected' },
            { value: 'WITHDRAWN', label: 'Withdrawn' },
          ],
        }}
        count={listQ.data ? { total: listQ.data.total, capped: listQ.data.capped, noun: ['request', 'requests'] } : undefined}
        onClear={f.clear}
        keysName="New products"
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
          <FilteredEmpty
            filtered={isRangeSet(asked)}
            noun="requests"
            onClear={f.clear}
            empty={{ icon: <PackagePlus className="h-7 w-7" />, title: filter === 'PENDING' ? 'Nothing waiting for approval' : 'No requests here', hint: 'Unmatched lines on a scanned order or bill can be sent here with “New product”.' }}
          />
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
                      {r.status === 'PENDING' && !r.groupId && ' (not on the list when asked for)'}
                      {r.purchaseRate != null && ` · cost ${formatRate(r.purchaseRate)}`}
                      {r.sellingPrice != null && ` · sells ${formatRate(r.sellingPrice)}`}
                    </div>
                    <div className="mt-1 text-xs text-slate-500">
                      Asked by {r.requestedByName} on {formatInstant(r.requestedAt)}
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
                          · {DECIDED[r.status]} by {r.decidedByName}
                          {r.decisionNote && `: ${r.decisionNote}`}
                        </>
                      )}
                    </div>
                  </div>
                  {r.status === 'PENDING' && canOwn && r.requestedBy === actor.id && (
                    <div className="flex gap-2">
                      <Button variant="secondary" offline="pause" onClick={() => setEditing(r)}>
                        <Pencil className="h-4 w-4" /> Change…
                      </Button>
                      <Button variant="ghost" busy={withdraw.isPending && withdraw.variables?.id === r.id} busyLabel="Withdrawing…" offline="pause" onClick={() => void askWithdraw(r)}>
                        <Undo2 className="h-4 w-4" /> Withdraw
                      </Button>
                    </div>
                  )}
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
              total={listQ.data?.total ?? 0} more={listQ.data?.capped}
              onPageChange={pages.setPage}
              onPageSizeChange={pages.setPageSize}
              loading={refreshing}
              noun="product requests"
            />
          </div>
        )}
      </ResultsRegion>
      {approving && <ApproveModal row={approving} onClose={() => setApproving(null)} />}
      {editing && <EditRequestModal row={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function ApproveModal({ row, onClose }: { row: Row; onClose: () => void }) {
  const actor = useActor();
  const [f, setF] = useState({ purchaseRate: row.purchaseRate != null ? String(row.purchaseRate) : '', sellingPrice: row.sellingPrice != null ? String(row.sellingPrice) : '', mrp: row.mrp != null ? String(row.mrp) : '', note: '' });
  const scanActions = useScanActions();
  // Left as asked for, the service reads the group by its id, or by its name when it was to be added
  const [groupId, setGroupId] = useState(row.groupId ?? '');
  const [groupText, setGroupText] = useState<string | null>(null);
  const groups = useProductGroupOptions(groupText ?? '', groupText !== null);
  const approve = useAppMutation(
    () =>
      scanActions.approveProduct(
        row.id,
        { purchaseRate: purchaseRateOf(f.purchaseRate)!, sellingPrice: rateOf(f.sellingPrice)!, mrp: f.mrp === '' ? null : Number(f.mrp), groupId: groupId && groupId !== row.groupId ? groupId : undefined, note: f.note },
        actor.id,
      ),
    { quietError: true, success: (r) => `${r.name} created${r.sku ? ` as ${r.sku}` : ''}.`, onSuccess: onClose },
  );
  const refusal = approve.error && isApiError(approve.error) && approve.error.code === 'GROUP_NOT_ON_LIST' ? `${row.group} is not on the list of groups: choose a group here, or have it added in Brands, groups & units first.` : approve.error?.message;
  // Both prices are needed; selling at or above cost, and the MRP at or above the selling price (the service checks too)
  const cost = purchaseRateOf(f.purchaseRate) ?? 0;
  const sell = rateOf(f.sellingPrice) ?? 0;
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
            onClick={() => approve.mutate()}
          >
            <Check className="h-4 w-4" /> Approve and create
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <label>
          <span className="label">Purchase rate (₹)</span>
          <NumberInput min={0} step={PURCHASE_RATE_STEP} className="text-right" value={f.purchaseRate} onChange={(e) => setF({ ...f, purchaseRate: e.target.value })} autoFocus />
          {purchaseRateProblem(f.purchaseRate) && <span className="mt-1 block text-xs text-rose-700">{purchaseRateProblem(f.purchaseRate)}</span>}
        </label>
        <label>
          <span className="label">Cash & Carry price (₹)</span>
          <NumberInput min={0} step={RATE_STEP} className="text-right" value={f.sellingPrice} onChange={(e) => setF({ ...f, sellingPrice: e.target.value })} />
          {rateProblem(f.sellingPrice) && <span className="mt-1 block text-xs text-rose-700">{rateProblem(f.sellingPrice)}</span>}
        </label>
        <label>
          <span className="label">MRP (₹, optional)</span>
          <NumberInput min={0} step="0.01" className="text-right" value={f.mrp} onChange={(e) => setF({ ...f, mrp: e.target.value })} />
        </label>
        <div className="sm:col-span-3">
          <label htmlFor="approve-group" className="label">
            Group
          </label>
          <SearchedSelect id="approve-group" value={groupId} onChange={setGroupId} found={groups} onSearch={setGroupText} name={row.groupId ? row.group : undefined} placeholder={`${row.group} (as asked for)`} />
          {!row.groupId && <span className="mt-1 block text-xs text-slate-500">{row.group} was not on the list when it was asked for. If it has been added since, leave this as it is; else choose a group.</span>}
        </div>
        <label className="sm:col-span-3">
          <span className="label">Note (optional)</span>
          <input className="input" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="Customer orders it weekly" />
        </label>
        {approve.error && (
          <div className="sm:col-span-3">
            <ErrorBox error={approve.error}>{refusal}</ErrorBox>
          </div>
        )}
      </div>
    </Modal>
  );
}

const GST_OPTIONS = [{ value: '', label: 'Choose…' }, ...GST_RATES.map((r) => ({ value: String(r), label: `${r}%` }))];

/**
 * The requester corrects their own waiting request (0.2.0 piece 9d): the same fields as when it was asked for; the scanned
 * line stays. A supplier bill's request asks the purchase rate, an order's the selling price, as the first form did.
 */
function EditRequestModal({ row, onClose }: { row: Row; onClose: () => void }) {
  const ids = useId();
  const bill = row.scanKind === 'SUPPLIER_BILL';
  const [f, setF] = useState<RequestForm>({
    name: row.name,
    unitId: row.unitId ?? '',
    gstRate: String(row.gstRate),
    hsnCode: row.hsnCode,
    shortCode: row.shortCode ?? '',
    groupId: row.groupId ?? '',
    newGroup: row.groupId ? '' : row.group,
    groupIsNew: !row.groupId,
  });
  const [purchaseRate, setPurchaseRate] = useState(row.purchaseRate != null ? String(row.purchaseRate) : '');
  const [sellingPrice, setSellingPrice] = useState(row.sellingPrice != null ? String(row.sellingPrice) : '');
  const [groupText, setGroupText] = useState<string | null>(null);
  const [unitText, setUnitText] = useState<string | null>(null);
  const groups = useProductGroupOptions(groupText ?? '', groupText !== null);
  const units = useProductUnitOptions(unitText ?? '', unitText !== null);
  const scanActions = useScanActions();
  const rateWrong = bill ? (purchaseRate === '' ? null : purchaseRateProblem(purchaseRate)) : sellingPrice === '' ? null : rateProblem(sellingPrice);
  const problem = requestFormProblem(f) ?? rateWrong;
  const save = useAppMutation(
    () =>
      scanActions.updateProductRequest(
        row.id,
        requestBody(f, {
          purchaseRate: bill ? (purchaseRate === '' ? null : purchaseRateOf(purchaseRate)) : row.purchaseRate,
          sellingPrice: sellingPrice === '' ? null : rateOf(sellingPrice),
          mrp: row.mrp,
        }),
      ),
    { quietError: true, success: (r) => `${r.requestNo} changed: ${r.name}.`, onSuccess: onClose },
  );
  return (
    <Modal
      open
      onClose={onClose}
      title={`Change ${row.requestNo}`}
      subtitle={`Only while it waits for approval.${row.source ? ` From line ${row.source.lineNo}: “${row.source.raw}”.` : ''}`}
      footer={
        <>
          <Button variant="secondary" offline="ok" onClick={onClose}>
            Cancel
          </Button>
          <Button offline="pause" disabled={!!problem} busy={save.isPending} busyLabel="Saving…" tooltip={problem ?? undefined} onClick={() => save.mutate()}>
            <Check className="h-4 w-4" /> Save changes
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block sm:col-span-2">
          <span className="label">Product name</span>
          <input className="input" value={f.name} maxLength={80} onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus />
        </label>
        <div>
          <label htmlFor={`${ids}-unit`} className="label">
            Unit
          </label>
          <SearchedSelect id={`${ids}-unit`} value={f.unitId} onChange={(unitId) => setF({ ...f, unitId })} found={units} onSearch={setUnitText} name={f.unitId === row.unitId ? row.primaryUom : undefined} />
        </div>
        <div>
          {f.groupIsNew ? (
            <label className="block">
              <span className="label">Group to be added</span>
              <input className="input" value={f.newGroup} maxLength={60} onChange={(e) => setF({ ...f, newGroup: e.target.value })} />
            </label>
          ) : (
            <>
              <label htmlFor={`${ids}-group`} className="label">
                Group
              </label>
              <SearchedSelect id={`${ids}-group`} value={f.groupId} onChange={(groupId) => setF({ ...f, groupId })} found={groups} onSearch={setGroupText} name={f.groupId === row.groupId ? row.group : undefined} />
            </>
          )}
          <label className="mt-1 flex items-center gap-2 text-xs text-slate-700 [@media(pointer:coarse)]:min-h-[48px]">
            <input type="checkbox" className="h-4 w-4" checked={f.groupIsNew} onChange={(e) => setF({ ...f, groupIsNew: e.target.checked })} />
            The group is not on the list
          </label>
        </div>
        <div>
          <label htmlFor={`${ids}-gst`} className="label">
            GST rate
          </label>
          <Select id={`${ids}-gst`} value={f.gstRate} onChange={(gstRate) => setF({ ...f, gstRate })} options={GST_OPTIONS} />
        </div>
        <label className="block">
          <span className="label">HSN code</span>
          <input className="input font-mono" inputMode="numeric" value={f.hsnCode} onChange={(e) => setF({ ...f, hsnCode: e.target.value })} placeholder="4, 6 or 8 digits" />
        </label>
        <label className="block">
          <span className="label">3-letter code (optional)</span>
          <input className="input font-mono uppercase" maxLength={3} value={f.shortCode} onChange={(e) => setF({ ...f, shortCode: e.target.value.toUpperCase() })} />
        </label>
        {bill ? (
          <label className="block">
            <span className="label">Purchase rate (₹)</span>
            <NumberInput min={0} step={PURCHASE_RATE_STEP} className="text-right" value={purchaseRate} onChange={(e) => setPurchaseRate(e.target.value)} />
            {rateWrong && <span className="mt-1 block text-xs text-rose-700">{rateWrong}</span>}
          </label>
        ) : (
          <label className="block">
            <span className="label">Selling price (₹, optional)</span>
            <NumberInput min={0} step={RATE_STEP} className="text-right" value={sellingPrice} onChange={(e) => setSellingPrice(e.target.value)} />
            {rateWrong && <span className="mt-1 block text-xs text-rose-700">{rateWrong}</span>}
          </label>
        )}
        {save.error && (
          <div className="sm:col-span-2">
            <ErrorBox error={save.error} />
          </div>
        )}
      </div>
    </Modal>
  );
}
