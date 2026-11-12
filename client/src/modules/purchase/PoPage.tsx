// E: one purchase order — the editor while it is a draft (or awaiting / approved, which an edit takes back
// to draft), then approval, "mark sent", the PDF, arrivals against it and its receiving progress.
import { mainGodownId } from '../../services/lookups';
import { AlertTriangle, ArrowLeft, Ban, CheckCircle2, FileText, PackageCheck, Plus, Save, Send, ShieldCheck, Trash2, Truck, XCircle } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { shortName } from '../../components/RoleSwitcherBar';
import { Badge, Button, CodeChip, Modal, PageHeader, SectionTitle, cx } from '../../components/ui';
import { DEMO_ACCESS, DEMO_BY_NAME } from '../../data/demoAccess';
import { useActor } from '../../hooks/useActor';
import { useAction, useGodowns, useItems, usePurchaseOrder, useReorderFor, useSettings, useSuppliers, useUsers } from '../../hooks/useApi';
import { lineAmounts, orderTotals, round3 } from '../../lib/calc';
import { formatDate, formatDateTime, formatINR, formatQty } from '../../lib/format';
import { pdfFileName } from '../../lib/pdf';
import { api } from '../../services/api';
import { EDITABLE_PO, REJECT_REASON_LABEL, type PoView } from '../../services/purchase';
import type { ReorderSuggestion } from '../../services/reorder';
import { heldByName } from '../../services/roles';
import { GST_RATES } from '../../services/schemas';
import { localDate } from '../../services/orders';
import { DESK_DEFAULT } from '../../store/session';
import { toast } from '../../store/toast';
import { DownloadButton } from '../documents/Downloads';
import { GrnStatusBadge, PoSheet, PoStatusBadge } from './shared';
import { askNote } from '../../store/noteDialog';

interface Line {
  itemId: string;
  qty: string;
  rate: string;
  gstRate: number;
}

/** Stable empty pre-fill, so the editor's initial form doesn't change on every render. */
const NO_REORDER: ReorderSuggestion[] = [];

const inDays = (n: number) => new Date(Date.now() + n * 24 * 60 * 60 * 1000).toLocaleDateString('en-CA');

export default function PoPage() {
  const { id } = useParams();
  const { data: po, isLoading } = usePurchaseOrder(id);
  // Reorder from low stock: /purchase/orders/new?items=a,b&supplier=s pre-fills the new PO.
  const [params] = useSearchParams();
  const itemIds = useMemo(() => (id ? [] : (params.get('items') ?? '').split(',').filter(Boolean)), [id, params]);
  const { data: reorder, isLoading: reorderLoading } = useReorderFor(itemIds);
  if (id && isLoading) return null;
  if (id && !po) return <p className="text-slate-500">Purchase order not found.</p>;
  if (itemIds.length > 0 && reorderLoading) return null;
  return <PoScreen key={po?.id ?? `new:${itemIds.join(',')}`} po={po ?? null} reorder={reorder ?? NO_REORDER} supplierId={params.get('supplier') ?? ''} />;
}

function PoScreen({ po, reorder = NO_REORDER, supplierId = '' }: { po: PoView | null; reorder?: ReorderSuggestion[]; supplierId?: string }) {
  const actor = useActor();
  const navigate = useNavigate();
  const { data: suppliers = [] } = useSuppliers();
  const { data: godowns = [] } = useGodowns();
  const { data: items = [] } = useItems('');
  const { data: settings } = useSettings();
  const canWork = actor.heldCan(DEMO_ACCESS.poWork);
  const editable = !po || EDITABLE_PO.includes(po.status);

  const initial = useMemo(
    () => ({
      supplierId: po?.supplierId ?? (supplierId || reorder.find((r) => r.supplierId)?.supplierId || ''),
      godownId: po?.godownId ?? mainGodownId(),
      expectedDate: po?.expectedDate ?? inDays(3),
      notes: po?.notes ?? (reorder.length ? 'Reorder: stock at or below reorder level.' : ''),
      lines:
        po?.lines.map((l) => ({ itemId: l.itemId, qty: String(l.qty), rate: String(l.rate), gstRate: l.gstRate })) ??
        (reorder.length
          ? reorder.map((r) => ({ itemId: r.itemId, qty: r.suggestedQty > 0 ? String(r.suggestedQty) : '', rate: String(r.rate), gstRate: r.gstRate }))
          : [{ itemId: '', qty: '', rate: '', gstRate: 5 }]),
    }),
    [po, reorder, supplierId],
  );
  const [form, setForm] = useState(initial);
  useEffect(() => setForm(initial), [initial]);
  const dirty = JSON.stringify(form) !== JSON.stringify(initial);
  const [arrival, setArrival] = useState(false);

  const supplier = suppliers.find((s) => s.id === form.supplierId);
  const inter = !!supplier?.interState;
  const amounts = form.lines.map((l) => lineAmounts(round3(Number(l.qty) || 0), Number(l.rate) || 0, l.gstRate, inter));
  const totals = orderTotals(amounts);
  const limit = settings?.poApprovalLimit ?? 50000;
  const aboveLimit = totals.grandTotal > limit;
  const linesValid = form.lines.length > 0 && form.lines.every((l) => l.itemId && Number(l.qty) > 0 && Number(l.rate) > 0) && new Set(form.lines.map((l) => l.itemId)).size === form.lines.length;
  const valid = !!form.supplierId && !!form.godownId && !!form.expectedDate && linesValid;

  const save = useAction(() =>
    api.savePo(
      { poId: po?.id, supplierId: form.supplierId, godownId: form.godownId, expectedDate: form.expectedDate, notes: form.notes, lines: form.lines.map((l) => ({ itemId: l.itemId, qty: Number(l.qty), rate: Number(l.rate), gstRate: l.gstRate })) },
      actor.id,
    ),
  );
  const submit = useAction(() => api.submitPo(po!.id, actor.id));
  const send = useAction(() => api.sendPo(po!.id, actor.id));
  const approve = useAction((note: string) => api.approvePo(po!.id, note, actor.id));
  const reject = useAction((note: string) => api.rejectPo(po!.id, note, actor.id));
  const cancel = useAction((note: string) => api.cancelPo(po!.id, note, actor.id));
  const shortClose = useAction((note: string) => api.shortClosePo(po!.id, note, actor.id));

  const setLine = (i: number, patch: Partial<Line>) => setForm((f) => ({ ...f, lines: f.lines.map((l, j) => (j === i ? { ...l, ...patch } : l)) }));
  const pickItem = (i: number, itemId: string) => {
    const it = items.find((x) => x.id === itemId);
    setLine(i, { itemId, rate: it ? String(it.lastPurchaseRate) : '', gstRate: it?.gstRate ?? 5 });
  };

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow={po ? `Purchase order · ${po.supplier.code}` : 'Purchase'}
        title={po ? po.poNo : 'New purchase order'}
        subtitle={
          <Link to="/purchase/orders" className="inline-flex items-center gap-1 text-brand-700 hover:text-brand-800">
            <ArrowLeft className="h-3.5 w-3.5" /> Purchase orders
          </Link>
        }
        actions={
          po && (
            <div className="flex flex-wrap items-center gap-2">
              <PoStatusBadge status={po.status} />
              <DownloadButton label="PO PDF" icon={<FileText className="h-3.5 w-3.5" />} fileName={pdfFileName(po.poNo, 'purchase-order')} build={() => [<PoSheet key="po" po={po} />]} />
            </div>
          )
        }
      />

      {po?.status === 'DRAFT' && po.rejectedNote && (
        <div className="flex items-start gap-2 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
          <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            Rejected by {po.rejectedByUser ? shortName(po.rejectedByUser.fullName) : 'the supervisor'}
            {po.rejectedAt ? ` on ${formatDateTime(po.rejectedAt)}` : ''}: <b>{po.rejectedNote}</b>. Change it and send it for approval again.
          </span>
        </div>
      )}
      {po?.status === 'AWAITING_APPROVAL' && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <span className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4" /> {formatINR(po.grandTotal)} is above the {formatINR(po.approvalLimit)} limit: waiting for the supervisor's approval.
          </span>
          {actor.can(DEMO_ACCESS.poDecide) && (
            <span className="flex gap-2">
              <Button
                variant="success"
                size="sm"
                disabled={approve.isPending}
                onClick={async () => {
                  const note = await askNote({ title: `Approve ${po.poNo}?`, message: 'Purchase can then send it to the supplier.', label: 'Approval note', required: false, confirmLabel: 'Approve', tone: 'success' });
                  if (note !== null) approve.mutate(note, { onSuccess: () => toast.success(`${po.poNo} approved.`) });
                }}
              >
                <CheckCircle2 className="h-4 w-4" /> Approve
              </Button>
              <Button
                variant="danger"
                size="sm"
                disabled={reject.isPending}
                onClick={async () => {
                  const note = await askNote({ title: `Reject ${po.poNo}?`, message: 'It goes back to purchase as a draft.', label: 'Why is it rejected?', confirmLabel: 'Reject', tone: 'danger' });
                  if (note) reject.mutate(note, { onSuccess: () => toast.warning(`${po.poNo} rejected; back to purchase as a draft.`) });
                }}
              >
                <XCircle className="h-4 w-4" /> Reject
              </Button>
            </span>
          )}
        </div>
      )}
      {po?.status === 'APPROVED' && (
        <div className="flex items-center gap-2 rounded-2xl border border-violet-200 bg-violet-50 p-4 text-sm text-violet-900">
          <CheckCircle2 className="h-4 w-4" /> Approved by {po.approvedByUser ? shortName(po.approvedByUser.fullName) : 'the supervisor'}
          {po.approvalAt ? ` on ${formatDateTime(po.approvalAt)}` : ''}
          {po.approvalNote ? `: ${po.approvalNote}` : ''}. Mark it sent once the PO PDF has gone to the supplier.
        </div>
      )}

      {editable && canWork ? (
        <section className="card p-5">
          <div className="grid gap-4 md:grid-cols-4">
            <label className="md:col-span-2">
              <span className="label">Supplier</span>
              <select className="input" value={form.supplierId} onChange={(e) => setForm({ ...form, supplierId: e.target.value })}>
                <option value="">Choose a supplier…</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.code} · {s.name}
                  </option>
                ))}
              </select>
              {supplier && (
                <span className="mt-1 block text-xs text-slate-500">
                  GSTIN {supplier.gstin} · {supplier.paymentTermsDays}-day terms · {inter ? 'inter-state: IGST' : 'CGST + SGST'}
                </span>
              )}
            </label>
            <label>
              <span className="label">Receive into</span>
              <select className="input" value={form.godownId} onChange={(e) => setForm({ ...form, godownId: e.target.value })}>
                {godowns.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span className="label">Expected date</span>
              <input type="date" className="input" value={form.expectedDate} min={localDate()} onChange={(e) => setForm({ ...form, expectedDate: e.target.value })} />
            </label>
          </div>

          <div className="mt-5 overflow-x-auto">
            <table className="w-full min-w-[820px] text-sm">
              <thead className="table-head">
                <tr>
                  <th className="px-3 py-2">Item</th>
                  <th className="w-28 px-2 py-2 text-right">Quantity</th>
                  <th className="w-32 px-2 py-2 text-right">Rate (before GST)</th>
                  <th className="w-24 px-2 py-2 text-right">GST</th>
                  <th className="w-32 px-2 py-2 text-right">Taxable</th>
                  <th className="w-32 px-2 py-2 text-right">Line total</th>
                  <th className="w-10 px-2 py-2" />
                </tr>
              </thead>
              <tbody>
                {form.lines.map((l, i) => {
                  const it = items.find((x) => x.id === l.itemId);
                  const dup = !!l.itemId && form.lines.findIndex((x) => x.itemId === l.itemId) !== i;
                  return (
                    <tr key={i} className="border-t border-slate-100 align-top">
                      <td className="px-3 py-2">
                        <select className={cx('input', dup && 'border-rose-400')} value={l.itemId} onChange={(e) => pickItem(i, e.target.value)} aria-label={`Line ${i + 1} item`}>
                          <option value="">Choose an item…</option>
                          {items.map((x) => (
                            <option key={x.id} value={x.id}>
                              {x.shortCode ? `${x.shortCode} · ` : ''}
                              {x.name}
                            </option>
                          ))}
                        </select>
                        {it && (
                          <span className="mt-1 flex items-center gap-1.5 text-xs text-slate-500">
                            <CodeChip code={it.shortCode} /> {it.sku} · HSN {it.hsnCode} · last purchase {formatINR(it.lastPurchaseRate)} / {it.primaryUom} · available {formatQty(it.totalAvailable, it.uomPrecision)}
                          </span>
                        )}
                        {dup && <span className="text-xs text-rose-600">Already on this PO — change that line's quantity.</span>}
                      </td>
                      <td className="px-2 py-2">
                        <input type="number" min={0} inputMode="decimal" className="input text-right" value={l.qty} onChange={(e) => setLine(i, { qty: e.target.value })} aria-label={`Line ${i + 1} quantity`} placeholder={it?.primaryUom ?? ''} />
                      </td>
                      <td className="px-2 py-2">
                        <input type="number" min={0} step="0.01" inputMode="decimal" className="input text-right" value={l.rate} onChange={(e) => setLine(i, { rate: e.target.value })} aria-label={`Line ${i + 1} rate`} />
                      </td>
                      <td className="px-2 py-2">
                        <select className="input text-right" value={l.gstRate} onChange={(e) => setLine(i, { gstRate: Number(e.target.value) })} aria-label={`Line ${i + 1} GST`}>
                          {GST_RATES.map((r) => (
                            <option key={r} value={r}>
                              {r}%
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-2 py-2 text-right tabular-nums text-slate-600">{formatINR(amounts[i].taxableAmount)}</td>
                      <td className="px-2 py-2 text-right font-semibold tabular-nums">{formatINR(amounts[i].lineTotal)}</td>
                      <td className="px-2 py-2">
                        <button
                          type="button"
                          aria-label="Remove line"
                          className="rounded p-1.5 text-slate-400 hover:text-rose-600 disabled:opacity-30"
                          disabled={form.lines.length === 1}
                          onClick={() => setForm((f) => ({ ...f, lines: f.lines.filter((_, j) => j !== i) }))}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <button type="button" className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-brand-700" onClick={() => setForm((f) => ({ ...f, lines: [...f.lines, { itemId: '', qty: '', rate: '', gstRate: 5 }] }))}>
              <Plus className="h-3.5 w-3.5" /> Add item
            </button>
          </div>

          <div className="mt-5 grid gap-4 md:grid-cols-[1fr_320px]">
            <label>
              <span className="label">Notes for the supplier (optional)</span>
              <textarea className="input" rows={3} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Deliver frozen goods before 10 am; cold-chain vehicle only" />
            </label>
            <PoTotals subtotal={totals.subtotal} cgst={totals.cgstAmount} sgst={totals.sgstAmount} igst={totals.igstAmount} roundOff={totals.roundOff} total={totals.grandTotal} />
          </div>
          {aboveLimit && (
            <p className="mt-3 flex items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
              <ShieldCheck className="h-4 w-4" /> Above the {formatINR(limit)} approval limit: the supervisor approves this PO before it can be sent.
            </p>
          )}

          <div className="mt-5 flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-4">
            {dirty && po && <span className="mr-auto text-xs text-amber-700">Unsaved changes{po.status !== 'DRAFT' ? ' — saving takes the PO back to draft' : ''}.</span>}
            {po && ['DRAFT', 'AWAITING_APPROVAL', 'APPROVED'].includes(po.status) && (
              <Button
                variant="ghost"
                offline="pause"
                disabled={cancel.isPending}
                onClick={async () => {
                  const note = await askNote({ title: `Cancel ${po.poNo}?`, label: 'Why is it cancelled?', confirmLabel: 'Cancel PO', tone: 'danger' });
                  if (note) cancel.mutate(note, { onSuccess: () => toast.info(`${po.poNo} cancelled.`) });
                }}
              >
                <Ban className="h-4 w-4" /> Cancel PO
              </Button>
            )}
            <Button
              variant={dirty || !po ? 'primary' : 'secondary'}
              disabled={!valid || (!dirty && !!po) || save.isPending}
              onClick={() =>
                save.mutate(undefined, {
                  onSuccess: (p) => {
                    toast.success(`${p.poNo} saved as a draft (${formatINR(p.grandTotal)}).`);
                    if (!po) navigate(`/purchase/orders/${p.id}`, { replace: true });
                  },
                })
              }
            >
              <Save className="h-4 w-4" /> {po ? 'Save changes' : 'Save draft'}
            </Button>
            {po?.status === 'DRAFT' && po.needsApproval && (
              <Button disabled={dirty || submit.isPending} onClick={() => submit.mutate(undefined, { onSuccess: () => toast.info(`${po.poNo} sent to the supervisor for approval.`) })}>
                <ShieldCheck className="h-4 w-4" /> Send for approval
              </Button>
            )}
            {po && ((po.status === 'DRAFT' && !po.needsApproval) || po.status === 'APPROVED') && (
              <Button variant="success" disabled={dirty || send.isPending} onClick={() => send.mutate(undefined, { onSuccess: () => toast.success(`${po.poNo} marked sent. Download the PO PDF for the supplier.`) })}>
                <Send className="h-4 w-4" /> Mark as sent
              </Button>
            )}
          </div>
        </section>
      ) : (
        po && <PoDetail po={po} />
      )}

      {po && !editable && canWork && (
        <div className="flex flex-wrap justify-end gap-2">
          {po.status === 'SENT' && po.grns.length === 0 && (
            <Button
              variant="ghost"
              offline="pause"
              disabled={cancel.isPending}
              onClick={async () => {
                const note = await askNote({ title: `Cancel ${po.poNo}?`, label: 'Why is it cancelled?', confirmLabel: 'Cancel PO', tone: 'danger' });
                if (note) cancel.mutate(note, { onSuccess: () => toast.info(`${po.poNo} cancelled.`) });
              }}
            >
              <Ban className="h-4 w-4" /> Cancel PO
            </Button>
          )}
          {po.status === 'PARTLY_RECEIVED' && (
            <Button
              variant="secondary"
              offline="pause"
              disabled={shortClose.isPending}
              onClick={async () => {
                const note = await askNote({ title: `Short-close ${po.poNo}?`, message: 'What is still pending will no longer be expected.', label: 'Why will the rest not come?', confirmLabel: 'Short-close', tone: 'warning' });
                if (note) shortClose.mutate(note, { onSuccess: () => toast.info(`${po.poNo} short-closed.`) });
              }}
            >
              <Ban className="h-4 w-4" /> Short-close
            </Button>
          )}
        </div>
      )}
      {/* Purchase or the godown in any role they hold (by name), or the supervisor only while acting as the supervisor */}
      {po && (po.status === 'SENT' || po.status === 'PARTLY_RECEIVED') && (actor.heldByName(DEMO_BY_NAME.arrivalStaff) || actor.can(DEMO_ACCESS.grnArrival)) && (
        <div className="flex justify-end">
          <Button onClick={() => setArrival(true)}>
            <Truck className="h-4 w-4" /> Record goods arrived
          </Button>
        </div>
      )}
      {po && <ArrivalModal po={po} open={arrival} onClose={() => setArrival(false)} />}
    </div>
  );
}

function PoTotals({ subtotal, cgst, sgst, igst, roundOff, total }: { subtotal: number; cgst: number; sgst: number; igst: number; roundOff: number; total: number }) {
  const row = (label: string, v: number) => (
    <div className="flex justify-between py-0.5 text-sm">
      <span className="text-slate-500">{label}</span>
      <span className="tabular-nums">{formatINR(v)}</span>
    </div>
  );
  return (
    <div className="rounded-xl bg-slate-50 p-4 ring-1 ring-inset ring-slate-200">
      {row('Taxable value', subtotal)}
      {igst > 0 ? row('IGST', igst) : (
        <>
          {row('CGST', cgst)}
          {row('SGST', sgst)}
        </>
      )}
      {row('Round-off', roundOff)}
      <div className="mt-1 flex items-baseline justify-between border-t border-slate-200 pt-2">
        <span className="font-semibold text-slate-900">PO total</span>
        <span className="font-display text-xl font-bold tabular-nums">{formatINR(total)}</span>
      </div>
    </div>
  );
}

/** Read-only PO once sent: lines with ordered / received / not accepted / accepted / pending, and its receiving notes. */
function PoDetail({ po }: { po: PoView }) {
  const navigate = useNavigate();
  return (
    <>
      <section className="card p-5">
        <div className="mb-4 grid gap-3 text-sm sm:grid-cols-4">
          <div>
            <div className="label">Supplier</div>
            <Link to={`/purchase/suppliers/${po.supplierId}`} className="font-semibold text-brand-700 hover:underline">
              {po.supplier.name}
            </Link>
          </div>
          <div>
            <div className="label">Receive into</div>
            {po.godown.name}
          </div>
          <div>
            <div className="label">Expected</div>
            {formatDate(po.expectedDate)}
          </div>
          <div>
            <div className="label">Sent</div>
            {po.sentAt ? `${formatDateTime(po.sentAt)} by ${po.sentByUser ? shortName(po.sentByUser.fullName) : ''}` : '—'}
          </div>
        </div>
        {(po.status === 'CLOSED' || po.status === 'CANCELLED') && po.closedReason && (
          <p className="mb-3 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
            {po.status === 'CLOSED' ? 'Short-closed' : 'Cancelled'}: {po.closedReason}
          </p>
        )}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-sm tabular-nums">
            <thead className="table-head">
              <tr>
                <th className="px-3 py-2">Item</th>
                <th className="px-2 py-2 text-right">Rate</th>
                <th className="px-2 py-2 text-right">Ordered</th>
                <th className="px-2 py-2 text-right">Arrived, to inspect</th>
                <th className="px-2 py-2 text-right">Received</th>
                <th className="px-2 py-2 text-right">Not accepted</th>
                <th className="px-2 py-2 text-right">Accepted</th>
                <th className="px-2 py-2 text-right">Pending</th>
                <th className="px-3 py-2 text-right">Line total</th>
              </tr>
            </thead>
            <tbody>
              {po.lines.map((l) => {
                const q = (n: number) => (n ? formatQty(n, l.item.uomPrecision) : <span className="text-slate-300">—</span>);
                return (
                  <tr key={l.id} className="border-t border-slate-100">
                    <td className="px-3 py-2">
                      <div className="font-medium text-slate-900">{l.item.name}</div>
                      <div className="text-xs text-slate-500">
                        {l.item.sku} · {l.gstRate}% GST · {l.item.primaryUom}
                      </div>
                    </td>
                    <td className="px-2 py-2 text-right">{formatINR(l.rate)}</td>
                    <td className="px-2 py-2 text-right font-semibold">{formatQty(l.qty, l.item.uomPrecision)}</td>
                    <td className="px-2 py-2 text-right text-amber-700">{q(l.progress.inspecting)}</td>
                    <td className="px-2 py-2 text-right">{q(l.progress.received)}</td>
                    <td className="px-2 py-2 text-right text-rose-700">{q(l.progress.notAccepted)}</td>
                    <td className="px-2 py-2 text-right text-emerald-700">{q(l.progress.accepted)}</td>
                    <td className="px-2 py-2 text-right font-semibold">{l.progress.shortClosed ? <span className="text-slate-400">closed ({formatQty(l.progress.shortClosed, l.item.uomPrecision)})</span> : q(l.progress.pending)}</td>
                    <td className="px-3 py-2 text-right">{formatINR(l.lineTotal)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="mt-4 flex justify-end">
          <div className="w-80">
            <PoTotals subtotal={po.subtotal} cgst={po.cgstAmount} sgst={po.sgstAmount} igst={po.igstAmount} roundOff={po.roundOff} total={po.grandTotal} />
          </div>
        </div>
      </section>
      <section className="card p-5">
        <SectionTitle>Receiving notes</SectionTitle>
        {po.grns.length === 0 ? (
          <p className="text-sm text-slate-500">Nothing has arrived against this PO yet.</p>
        ) : (
          <ul className="divide-y divide-slate-100 text-sm">
            {po.grns.map((g) => (
              <li key={g.id}>
                <button type="button" onClick={() => navigate(`/purchase/receiving?grn=${g.id}`)} className="flex w-full flex-wrap items-center justify-between gap-2 py-2 text-left hover:bg-slate-50">
                  <span className="flex items-center gap-2">
                    <PackageCheck className="h-4 w-4 text-slate-400" /> <span className="font-mono font-semibold">{g.grnNo}</span>
                    <span className="text-slate-500">
                      {g.supplierDocNo} · {formatDateTime(g.createdAt)}
                    </span>
                  </span>
                  <span className="flex items-center gap-2">
                    {g.billId && <Badge tone="violet">Billed</Badge>}
                    <GrnStatusBadge status={g.status} />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

/** Step 1 of receiving: what the supplier's delivery note says arrived, and who inspects it. */
export function ArrivalModal({ po, open, onClose }: { po: PoView; open: boolean; onClose: () => void }) {
  const actor = useActor();
  const { data: users = [] } = useUsers();
  const godownPeople = users.filter((u) => heldByName(u, DEMO_BY_NAME.goodsInspector));
  const openQty = (l: PoView['lines'][number]) => round3(Math.max(0, l.qty - l.progress.accepted - l.progress.inspecting));
  const blank = () => ({
    doc: '',
    date: localDate(),
    vehicle: '',
    assignedTo: actor.heldByName(DEMO_BY_NAME.goodsInspector) ? actor.id : DESK_DEFAULT.INVENTORY,
    qty: Object.fromEntries(po.lines.map((l) => [l.id, String(openQty(l))])) as Record<string, string>,
  });
  const [f, setF] = useState(blank);
  useEffect(() => {
    if (open) setF(blank());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, po.id]);
  const record = useAction(() =>
    api.recordArrival(
      { poId: po.id, supplierDocNo: f.doc, supplierDocDate: f.date, vehicleNo: f.vehicle, assignedTo: f.assignedTo, lines: po.lines.map((l) => ({ poLineId: l.id, qty: Number(f.qty[l.id]) || 0 })) },
      actor.id,
    ),
  );
  const any = po.lines.some((l) => Number(f.qty[l.id]) > 0);
  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={`Goods arrived · ${po.poNo}`}
      subtitle={`${po.supplier.name} → ${po.godown.name}. The godown person checks every line before anything enters stock.`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
          <Button
            disabled={!f.doc.trim() || !any || !f.assignedTo || record.isPending}
            onClick={() =>
              record.mutate(undefined, {
                onSuccess: (g) => {
                  toast.success(`${g.grnNo} recorded and assigned for inspection.`);
                  onClose();
                },
              })
            }
          >
            <Truck className="h-4 w-4" /> Record arrival
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-4">
        <label className="sm:col-span-2">
          <span className="label">Supplier delivery note / invoice no.</span>
          <input className="input" value={f.doc} onChange={(e) => setF({ ...f, doc: e.target.value })} placeholder="DN-4471" />
        </label>
        <label>
          <span className="label">Its date</span>
          <input type="date" className="input" value={f.date} max={localDate()} onChange={(e) => setF({ ...f, date: e.target.value })} />
        </label>
        <label>
          <span className="label">Vehicle (optional)</span>
          <input className="input" value={f.vehicle} onChange={(e) => setF({ ...f, vehicle: e.target.value })} placeholder="KL-01-AB-1234" />
        </label>
        <label className="sm:col-span-2">
          <span className="label">Inspection by</span>
          <select className="input" value={f.assignedTo} onChange={(e) => setF({ ...f, assignedTo: e.target.value })}>
            {godownPeople.map((u) => (
              <option key={u.id} value={u.id}>
                {shortName(u.fullName)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <table className="mt-4 w-full text-sm tabular-nums">
        <thead className="text-left text-[11px] uppercase tracking-wider text-slate-500">
          <tr>
            <th className="py-2">Item</th>
            <th className="text-right">Ordered</th>
            <th className="text-right">Still open</th>
            <th className="w-36 text-right">Arrived (as per note)</th>
          </tr>
        </thead>
        <tbody>
          {po.lines.map((l) => {
            const open = openQty(l);
            const q = Number(f.qty[l.id]) || 0;
            return (
              <tr key={l.id} className="border-t border-slate-100 align-top">
                <td className="py-2">
                  <div className="font-medium text-slate-900">{l.item.name}</div>
                  {q > open && (
                    <span className="mt-0.5 inline-flex items-center gap-1 text-xs text-amber-700">
                      <AlertTriangle className="h-3.5 w-3.5" /> {formatQty(round3(q - open), l.item.uomPrecision)} {l.item.primaryUom} over the PO — flagged; the godown will not accept the excess
                    </span>
                  )}
                </td>
                <td className="py-2 text-right">{formatQty(l.qty, l.item.uomPrecision)}</td>
                <td className="py-2 text-right">{formatQty(open, l.item.uomPrecision)}</td>
                <td className="py-2 pl-3">
                  <input type="number" min={0} inputMode="decimal" className="input text-right" value={f.qty[l.id] ?? ''} onChange={(e) => setF({ ...f, qty: { ...f.qty, [l.id]: e.target.value } })} aria-label={`${l.item.name} arrived`} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="mt-3 text-xs text-slate-500">
        Not accepted at inspection: {Object.values(REJECT_REASON_LABEL).join(', ').toLowerCase()}. Those goods never enter stock.
      </p>
    </Modal>
  );
}
