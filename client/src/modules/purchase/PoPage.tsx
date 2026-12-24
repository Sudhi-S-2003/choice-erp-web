// E: one purchase order — the editor while it is a draft (or awaiting / approved, which an edit takes back
// to draft), then approval, "mark sent", the PDF, arrivals against it and its receiving progress.
import { AlertTriangle, ArrowLeft, Ban, CheckCircle2, ClipboardList, FileText, PackageCheck, Plus, Save, Send, ShieldCheck, Trash2, Truck, XCircle } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { shortName } from '../../lib/format';
import { SkeletonForm, SkeletonTable } from '../../components/LoadingStates';
import { ErrorRef, LoadFailed, Notice } from '../../components/messages';
import { moreMatches, SearchSelect } from '../../components/SearchSelect';
import { Badge, Button, CodeChip, DateField, Disclosure, EmptyState, Modal, NumberInput, PageHeader, SectionTitle, Select, cx, Table, TableScroll, TBody, TD, TextArea, TH, THead, TR } from '../../components/ui';
import { DESK_ACCESS, DESK_BY_NAME } from '../../auth/deskAccess';
import { StaffPicker } from '../../components/StaffPicker';
import { useNamesById } from '../../hooks/useNames';
import { useActor } from '../../hooks/useActor';
import { DocumentTotals } from '../../components/DocumentTotals';
import { useAction, useLookupsFor, useCompanyRules, useGodowns, usePurchaseOrder, useReorderFor } from '../../hooks/useApi';
import { useItemPicker, useSupplierRecord, useSupplierSearch, type ItemPick } from '../../hooks/usePurchaseLists';
import { usePurchaseActions } from '../../hooks/usePurchaseActions';
import { GST_RATE_CHOICES, poFormOf, poSourceKey, type PoSource } from './purchaseRules';
import { lineAmounts, orderTotals, round3 } from '../../lib/calc';
import { formatINR, formatQty } from '../../lib/format';
import { formatRate, PURCHASE_RATE_STEP, purchaseRateOf, purchaseRateProblem } from '../../lib/rate';
import { addDays, businessToday, formatBusinessDate, formatInstant } from '../../lib/time';
import { usableGodowns } from '../../lib/godown';
import { isApiError } from '../../api/errors';
import { EDITABLE_PO, REJECT_REASON_LABEL, type PoView } from '../../domain/purchase';
import type { ReorderSuggestion } from '../../domain/reorder';
import { toast } from '../../store/toast';
import { DocumentButton } from '../../components/DocumentButton';
import { HistoryPanel } from '../../components/HistoryPanel';
import { purchaseOrderDoc } from '../../lib/documentRefs';
import { GrnStatusBadge, PoStatusBadge } from './shared';
import { askNote } from '../../store/noteDialog';
import { confirmFinal } from '../../store/confirm';
import { arrivalReview, poStepReview } from './finalReviews';

interface Line {
  itemId: string;
  qty: string;
  rate: string;
  gstRate: number;
}

/** Stable empty pre-fill, so the editor's initial form doesn't change on every render. */
const NO_REORDER: ReorderSuggestion[] = [];

const inDays = (n: number) => addDays(businessToday(), n);

export default function PoPage() {
  const { id } = useParams();
  const { data: po, isLoading, error, refetch } = usePurchaseOrder(id);
  // Reorder from low stock: /purchase/orders/new?items=a,b&supplier=s pre-fills the new PO.
  const [params] = useSearchParams();
  const itemIds = useMemo(() => (id ? [] : (params.get('items') ?? '').split(',').filter(Boolean)), [id, params]);
  const { data: reorder, isLoading: reorderLoading } = useReorderFor(itemIds);
  const navigate = useNavigate();
  if ((id && isLoading) || (itemIds.length > 0 && reorderLoading)) return <PoLoading />;
  if (id && !po && error) return <LoadFailed error={error} onRetry={refetch} what="the purchase order" />;
  if (id && !po)
    return (
      <EmptyState
        icon={ClipboardList}
        title="Purchase order not found"
        description="The link may be old, or the order is in the other company's book. Open the purchase orders to find it."
        actionLabel="Purchase orders"
        onAction={() => navigate('/purchase/orders')}
      />
    );
  return <PoScreen key={po?.id ?? `new:${itemIds.join(',')}`} po={po ?? null} reorder={reorder ?? NO_REORDER} supplierId={params.get('supplier') ?? ''} />;
}

/** The PO's shape while it loads: its header fields, then its lines. */
function PoLoading() {
  return (
    <div className="space-y-5">
      <SkeletonForm fields={3} className="card p-5" />
      <SkeletonTable columns={6} rows={4} widths={[2.4, 1, 1.1, 0.8, 1.1, 1.1]} tableOnly label="Loading the purchase order lines…" />
    </div>
  );
}

function PoScreen({ po, reorder = NO_REORDER, supplierId = '' }: { po: PoView | null; reorder?: ReorderSuggestion[]; supplierId?: string }) {
  const actor = useActor();
  const navigate = useNavigate();
  const { data: godowns = [], refetch: refetchGodowns } = useGodowns();
  const { data: rules } = useCompanyRules();
  const purchase = usePurchaseActions();
  const canWork = actor.heldCan(DESK_ACCESS.poWork);
  const editable = !po || EDITABLE_PO.includes(po.status);
  const editing = editable && canWork;
  // A PO needs the item list and the godowns as well as its own route: a role without them is told why (U1)
  const readsItems = actor.can(DESK_ACCESS.itemsView);
  const readsGodowns = actor.can(DESK_ACCESS.godownsView);
  const ids = useId();

  // The form starts again only for a new record or a new save of it (its id and updatedAt), or other reorder figures. A
  // refresh of the shared lookups gives the same PO a new object and must not wipe what is being typed (U9).
  const source: PoSource = { po, reorder, supplierId };
  const sourceKey = poSourceKey(source);
  const sourceRef = useRef(source);
  sourceRef.current = source;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const initial = useMemo(() => poFormOf(sourceRef.current, inDays(3)), [sourceKey]);
  const [form, setForm] = useState(initial);
  // The lines' items named by id (0.2.0 B2: no item directory); a picked item comes with its own
  const lookups = useLookupsFor({ items: form.lines.map((l) => l.itemId) }, ['items']);
  useEffect(() => setForm(initial), [initial]);
  const dirty = JSON.stringify(form) !== JSON.stringify(initial);
  const [arrival, setArrival] = useState(false);

  // Suppliers searched on the server (name, code or GSTIN), the chosen one read on its own for its terms and state
  const [supplierText, setSupplierText] = useState('');
  const suppliers = useSupplierSearch(supplierText, editing);
  const supplierOptions = useMemo(() => suppliers.rows.map((s) => ({ value: s.id, label: `${s.code} · ${s.name}`, hint: [s.city, s.gstin].filter(Boolean).join(' · ') })), [suppliers.rows]);
  const { data: record } = useSupplierRecord(editing ? form.supplierId || null : null);
  const supplier = record?.id === form.supplierId ? record : suppliers.rows.find((s) => s.id === form.supplierId);
  const savedSupplier = po && po.supplierId === form.supplierId ? po.supplier : null;
  const supplierLabel = supplier ? `${supplier.code} · ${supplier.name}` : savedSupplier ? `${savedSupplier.code} · ${savedSupplier.name}` : undefined;
  const inter = supplier ? !!supplier.interState : !!(savedSupplier && po?.isInterState);

  // Items searched on the server (shortcode, name, SKU, brand or HSN), one open picker at a time; what a line shows of its
  // item comes from the pick, the catalogue already loaded, the saved line or the reorder list
  const [itemText, setItemText] = useState('');
  const picker = useItemPicker(itemText, editing && readsItems);
  const itemOptions = useMemo(() => picker.rows.map((x) => ({ value: x.id, label: `${x.shortCode ? `${x.shortCode} · ` : ''}${x.name}`, hint: [x.sku, x.brand].filter(Boolean).join(' · ') })), [picker.rows]);
  const [picked, setPicked] = useState<Record<string, ItemPick>>({});
  const known = useMemo(() => {
    const out = new Map<string, ItemPick>();
    for (const r of reorder) out.set(r.itemId, { id: r.itemId, name: r.name, sku: r.sku, brand: '', shortCode: null, hsnCode: '', primaryUom: r.uom, uomPrecision: r.precision, gstRate: r.gstRate, lastPurchaseRate: r.rate, totalAvailable: r.available });
    for (const l of po?.lines ?? []) out.set(l.itemId, { id: l.itemId, name: l.item.name, sku: l.item.sku, brand: '', shortCode: l.item.shortCode, hsnCode: l.item.hsnCode, primaryUom: l.item.primaryUom, uomPrecision: l.item.uomPrecision, gstRate: l.gstRate, lastPurchaseRate: l.item.lastPurchaseRate, totalAvailable: null });
    return out;
  }, [reorder, po]);
  const itemOf = (id: string): ItemPick | undefined => {
    if (!id) return undefined;
    const c = lookups.items?.get(id);
    return picked[id] ?? (c ? { id, name: c.name, sku: c.sku, brand: '', shortCode: c.shortCode, hsnCode: c.hsnCode, primaryUom: c.primaryUom, uomPrecision: c.uomPrecision, gstRate: c.gstRate, lastPurchaseRate: c.lastPurchaseRate, totalAvailable: c.totalAvailable } : known.get(id));
  };
  const itemMore = moreMatches(picker.rows.length, picker.total, picker.capped);
  const amounts = form.lines.map((l) => lineAmounts(round3(Number(l.qty) || 0), Number(l.rate) || 0, l.gstRate, inter));
  const totals = orderTotals(amounts, 0, 0, inter);
  // The service decides (strictly above the limit); this is the same rule, for the warning while typing
  const limit = rules?.poApprovalLimit ?? 50000;
  // A new PO goes to the first active godown until another is chosen. Only active godowns are offered (procurement does not
  // refuse an inactive one, but nothing can be received into it: U16), plus the godown the saved PO already names.
  const godownId = form.godownId || godowns.find((g) => g.active !== false)?.id || '';
  const godownChoices = usableGodowns(godowns, [po?.godownId, godownId]);
  const aboveLimit = totals.grandTotal > limit;
  const linesValid = form.lines.length > 0 && form.lines.every((l) => l.itemId && Number(l.qty) > 0 && (purchaseRateOf(l.rate) ?? 0) > 0) && new Set(form.lines.map((l) => l.itemId)).size === form.lines.length;
  const valid = !!form.supplierId && !!godownId && !!form.expectedDate && linesValid;

  const save = useAction(() =>
    purchase.savePo(
      { poId: po?.id, supplierId: form.supplierId, godownId, expectedDate: form.expectedDate, notes: form.notes, lines: form.lines.map((l) => ({ itemId: l.itemId, qty: Number(l.qty), rate: purchaseRateOf(l.rate)!, gstRate: l.gstRate })) },
      actor.id,
    ),
  );
  // 409 GODOWN_INACTIVE: the godown was made inactive after the form opened. The service's sentence shows
  // under the picker, and the godowns are read again so the inactive one leaves the choices
  const godownRefused = isApiError(save.error) && save.error.code === 'GODOWN_INACTIVE' ? save.error : null;
  useEffect(() => {
    if (godownRefused) void refetchGodowns();
  }, [godownRefused, refetchGodowns]);
  const submit = useAction(() => purchase.submitPo(po!.id, actor.id));
  const send = useAction(() => purchase.sendPo(po!.id, actor.id));
  const approve = useAction((note: string) => purchase.approvePo(po!.id, note, actor.id));
  const reject = useAction((note: string) => purchase.rejectPo(po!.id, note, actor.id));
  const cancel = useAction((note: string) => purchase.cancelPo(po!.id, note, actor.id));
  const shortClose = useAction((note: string) => purchase.shortClosePo(po!.id, note, actor.id));

  const setLine = (i: number, patch: Partial<Line>) => setForm((f) => ({ ...f, lines: f.lines.map((l, j) => (j === i ? { ...l, ...patch } : l)) }));
  const pickItem = (i: number, itemId: string) => {
    if (form.lines[i]?.itemId === itemId) return; // the same item again keeps the rate typed
    const it = picker.rows.find((x) => x.id === itemId) ?? itemOf(itemId);
    if (it) setPicked((p) => ({ ...p, [it.id]: it }));
    setLine(i, { itemId, rate: it?.lastPurchaseRate ? String(it.lastPurchaseRate) : '', gstRate: it?.gstRate ?? 5 });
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
              {/* The PO as procurement's one PDF: its prices need the cost view as well, or the route refuses it */}
              <DocumentButton label="PO PDF" title={`Purchase order ${po.poNo}`} doc={purchaseOrderDoc(po.id)} access={DESK_ACCESS.purchaseOrderPdf} alsoNeeds={DESK_ACCESS.purchaseOrderCost} icon={<FileText className="h-3.5 w-3.5" aria-hidden />} />
            </div>
          )
        }
      />

      {po?.status === 'DRAFT' && po.rejectedNote && (
        <div className="flex items-start gap-2 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
          <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            Rejected by {po.rejectedByUser ? shortName(po.rejectedByUser.fullName) : 'the supervisor'}
            {po.rejectedAt ? ` on ${formatInstant(po.rejectedAt)}` : ''}: <b>{po.rejectedNote}</b>. Change it and send it for approval again.
          </span>
        </div>
      )}
      {po?.status === 'AWAITING_APPROVAL' && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <span className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4" /> {formatINR(po.grandTotal)} is above the {formatINR(po.approvalLimit)} limit: waiting for the supervisor's approval.
          </span>
          {actor.can(DESK_ACCESS.poDecide) && (
            <span className="flex gap-2">
              <Button
                variant="success"
                size="sm"
                busy={approve.isPending}
                busyLabel="Approving…"
                disabled={reject.isPending}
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
                busy={reject.isPending}
                busyLabel="Rejecting…"
                disabled={approve.isPending}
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
          {po.approvalAt ? ` on ${formatInstant(po.approvalAt)}` : ''}
          {po.approvalNote ? `: ${po.approvalNote}` : ''}. Mark it sent once the PO PDF has gone to the supplier.
        </div>
      )}

      {editing ? (
        <section className="card p-5">
          {(!readsItems || !readsGodowns) && (
            <div className="mb-4">
              <Notice>
                A purchase order needs {!readsItems && !readsGodowns ? 'the item list and the godowns' : !readsItems ? 'the item list' : 'the godowns'}, which your role cannot read, so it cannot be saved here. Ask the supervisor to add
                them to your role.
              </Notice>
            </div>
          )}
          <div className="grid gap-4 md:grid-cols-4">
            {/* A <div> with label-for, not a wrapping <label>: a click in the open list would reach the label and reopen it */}
            <div className="md:col-span-2">
              <label htmlFor={`${ids}-supplier`} className="label">
                Supplier
              </label>
              <SearchSelect
                id={`${ids}-supplier`}
                placeholder="Choose a supplier…"
                value={form.supplierId}
                selectedLabel={supplierLabel}
                onSearch={setSupplierText}
                loading={suppliers.loading}
                more={moreMatches(suppliers.rows.length, suppliers.total, suppliers.capped)}
                onChange={(v) => setForm({ ...form, supplierId: v })}
                options={supplierOptions}
              />
              {suppliers.error && <span className="mt-1 block text-xs text-rose-700">Could not search the suppliers. {suppliers.error.message}<ErrorRef error={suppliers.error} /></span>}
              {supplier && (
                <span className="mt-1 block text-xs text-slate-600">
                  GSTIN {supplier.gstin} · {supplier.paymentTermsDays}-day terms · {inter ? 'inter-state: IGST' : 'CGST + SGST'}
                </span>
              )}
            </div>
            <div>
              <label htmlFor={`${ids}-godown`} className="label">
                Receive into
              </label>
              <Select id={`${ids}-godown`} value={godownId} onChange={(v) => setForm({ ...form, godownId: v })} options={godownChoices.map((g) => ({ value: g.id, label: g.name }))} />
              {godownRefused && (
                <span role="alert" className="mt-1 block text-xs font-medium text-rose-700">
                  {godownRefused.message}
                </span>
              )}
            </div>
            <div>
              <label htmlFor={`${ids}-expected`} className="label">
                Expected date
              </label>
              <DateField id={`${ids}-expected`} value={form.expectedDate} min={businessToday()} onChange={(expectedDate) => setForm({ ...form, expectedDate })} />
            </div>
          </div>

          {/* Below 1024 px: one card per line, with steppers for the quantity and the tax inside a fold */}
          <ul className="mt-5 space-y-3 lg:hidden" aria-label="Purchase order lines">
            {form.lines.map((l, i) => {
              const it = itemOf(l.itemId);
              const dup = !!l.itemId && form.lines.findIndex((x) => x.itemId === l.itemId) !== i;
              const step = 1;
              const bump = (by: number) => setLine(i, { qty: String(Math.max(0, round3((Number(l.qty) || 0) + by))) });
              return (
                <li key={i} className="rounded-xl border border-slate-200 p-3">
                  <div className="flex items-start gap-2">
                    {/* A <div> with label-for, not a wrapping <label>: a click in the open list would reach the label and reopen it */}
                    <div className="min-w-0 flex-1">
                      <label htmlFor={`${ids}-${i}`} className="label">
                        Item {i + 1}
                      </label>
                      <SearchSelect
                        id={`${ids}-${i}`}
                        large
                        className={cx(dup && 'border-rose-400')}
                        placeholder="Choose an item…"
                        value={l.itemId}
                        selectedLabel={it?.name}
                        onSearch={setItemText}
                        loading={picker.loading}
                        more={itemMore}
                        onChange={(v) => pickItem(i, v)}
                        options={itemOptions}
                      />
                    </div>
                    <button
                      type="button"
                      aria-label={`Remove line ${i + 1}`}
                      className="mt-6 inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-lg text-slate-600 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-30"
                      disabled={form.lines.length === 1}
                      onClick={() => setForm((f) => ({ ...f, lines: f.lines.filter((_, j) => j !== i) }))}
                    >
                      <Trash2 className="h-5 w-5" />
                    </button>
                  </div>
                  {it && (
                    <p className="mt-1 text-xs text-slate-600">
                      {[it.sku, it.hsnCode && `HSN ${it.hsnCode}`, it.totalAvailable != null && `available ${formatQty(it.totalAvailable, it.uomPrecision)} ${it.primaryUom}`].filter(Boolean).join(' · ')}
                    </p>
                  )}
                  {dup && <p className="text-xs text-rose-700">Already on this PO — change that line's quantity.</p>}
                  {/* One column under 375 px (13 Dec 2026, UI audit): beside the rate, the quantity box between its two 48 px
                      steppers was 20 px wide at 320 px */}
                  <div className="mt-2 grid grid-cols-1 gap-2 min-[375px]:grid-cols-2">
                    <div>
                      <span className="label">Quantity{it ? ` (${it.primaryUom})` : ''}</span>
                      <div className="flex items-stretch">
                        <button type="button" aria-label={`Less of line ${i + 1}`} className="h-12 w-12 shrink-0 rounded-l-lg border border-slate-300 text-lg font-semibold text-slate-700 hover:bg-slate-50" onClick={() => bump(-step)}>
                          −
                        </button>
                        <NumberInput min={0} inputMode="decimal" className="h-12 min-w-0 flex-1 rounded-none border-x-0 text-right" value={l.qty} onChange={(e) => setLine(i, { qty: e.target.value })} aria-label={`Line ${i + 1} quantity`} />
                        <button type="button" aria-label={`More of line ${i + 1}`} className="h-12 w-12 shrink-0 rounded-r-lg border border-slate-300 text-lg font-semibold text-slate-700 hover:bg-slate-50" onClick={() => bump(step)}>
                          +
                        </button>
                      </div>
                    </div>
                    <label>
                      <span className="label">Rate before GST</span>
                      <NumberInput min={0} step={PURCHASE_RATE_STEP} inputMode="decimal" className="h-12 text-right" value={l.rate} onChange={(e) => setLine(i, { rate: e.target.value })} aria-label={`Line ${i + 1} rate`} />
                      {purchaseRateProblem(l.rate) && <span className="mt-1 block text-xs text-rose-700">{purchaseRateProblem(l.rate)}</span>}
                    </label>
                  </div>
                  <Disclosure
                    className="mt-2 rounded-lg bg-slate-50 px-3 py-2"
                    summaryClassName="min-h-[40px] text-sm"
                    panelClassName="pt-2"
                    summary={
                      <span className="flex items-center justify-between gap-2">
                        <span className="text-slate-700">
                          GST {l.gstRate}% · taxable {formatINR(amounts[i].taxableAmount)}
                        </span>
                        <span className="font-semibold tabular-nums text-slate-900">{formatINR(amounts[i].lineTotal)}</span>
                      </span>
                    }
                  >
                    <div>
                      <label htmlFor={`${ids}-${i}-gst`} className="label">
                        GST rate
                      </label>
                      <Select id={`${ids}-${i}-gst`} ariaLabel={`Line ${i + 1} GST`} className="min-h-[48px]" value={String(l.gstRate)} onChange={(v) => setLine(i, { gstRate: Number(v) })} options={GST_RATE_CHOICES} />
                    </div>
                    <dl className="mt-2 space-y-0.5 text-xs text-slate-700">
                      {inter ? (
                        <div className="flex justify-between">
                          <dt>IGST</dt>
                          <dd className="tabular-nums">{formatINR(amounts[i].igstAmount)}</dd>
                        </div>
                      ) : (
                        <>
                          <div className="flex justify-between">
                            <dt>CGST</dt>
                            <dd className="tabular-nums">{formatINR(amounts[i].cgstAmount)}</dd>
                          </div>
                          <div className="flex justify-between">
                            <dt>SGST</dt>
                            <dd className="tabular-nums">{formatINR(amounts[i].sgstAmount)}</dd>
                          </div>
                        </>
                      )}
                    </dl>
                  </Disclosure>
                </li>
              );
            })}
          </ul>
          <TableScroll label="Order lines" className="mt-5 hidden lg:block">
            <Table density="compact" className="min-w-[820px]">
              <THead>
                <TH>Item</TH>
                <TH numeric className="w-28">
                  Quantity
                </TH>
                <TH numeric className="w-32">
                  Rate (before GST)
                </TH>
                <TH numeric className="w-24">
                  GST
                </TH>
                <TH numeric className="w-32">
                  Taxable
                </TH>
                <TH numeric className="w-32">
                  Line total
                </TH>
                <TH className="w-10" />
              </THead>
              <TBody>
                {form.lines.map((l, i) => {
                  const it = itemOf(l.itemId);
                  const dup = !!l.itemId && form.lines.findIndex((x) => x.itemId === l.itemId) !== i;
                  return (
                    <TR key={i} className="align-top">
                      <TD>
                        <SearchSelect
                          className={cx(dup && 'border-rose-400')}
                          placeholder="Choose an item…"
                          value={l.itemId}
                          selectedLabel={it?.name}
                          onSearch={setItemText}
                          loading={picker.loading}
                          more={itemMore}
                          onChange={(v) => pickItem(i, v)}
                          options={itemOptions}
                          ariaLabel={`Line ${i + 1} item`}
                        />
                        {it && (
                          <span className="mt-1 flex items-center gap-1.5 text-xs text-slate-600">
                            <CodeChip code={it.shortCode} /> {[it.sku, it.hsnCode && `HSN ${it.hsnCode}`, `last purchase ${formatRate(it.lastPurchaseRate)} / ${it.primaryUom}`, it.totalAvailable != null && `available ${formatQty(it.totalAvailable, it.uomPrecision)}`].filter(Boolean).join(' · ')}
                          </span>
                        )}
                        {dup && <span className="text-xs text-rose-600">Already on this PO — change that line's quantity.</span>}
                      </TD>
                      <TD>
                        <NumberInput min={0} inputMode="decimal" className="text-right" value={l.qty} onChange={(e) => setLine(i, { qty: e.target.value })} aria-label={`Line ${i + 1} quantity`} placeholder={it?.primaryUom ?? ''} />
                      </TD>
                      <TD>
                        <NumberInput min={0} step={PURCHASE_RATE_STEP} inputMode="decimal" className="text-right" value={l.rate} onChange={(e) => setLine(i, { rate: e.target.value })} aria-label={`Line ${i + 1} rate`} />
                        {purchaseRateProblem(l.rate) && <span className="mt-1 block text-xs text-rose-700">{purchaseRateProblem(l.rate)}</span>}
                      </TD>
                      <TD>
                        <Select ariaLabel={`Line ${i + 1} GST`} className="text-right" value={String(l.gstRate)} onChange={(v) => setLine(i, { gstRate: Number(v) })} options={GST_RATE_CHOICES} />
                      </TD>
                      <TD numeric className="text-slate-600">
                        {formatINR(amounts[i].taxableAmount)}
                      </TD>
                      <TD numeric className="font-semibold">
                        {formatINR(amounts[i].lineTotal)}
                      </TD>
                      <TD>
                        <button
                          type="button"
                          aria-label="Remove line"
                          className="rounded p-1.5 text-slate-600 hover:text-rose-600 disabled:opacity-30"
                          disabled={form.lines.length === 1}
                          onClick={() => setForm((f) => ({ ...f, lines: f.lines.filter((_, j) => j !== i) }))}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </TD>
                    </TR>
                  );
                })}
              </TBody>
            </Table>
          </TableScroll>
          <button type="button" className="mt-3 inline-flex min-h-[44px] items-center gap-1 text-sm font-semibold text-brand-700" onClick={() => setForm((f) => ({ ...f, lines: [...f.lines, { itemId: '', qty: '', rate: '', gstRate: 5 }] }))}>
            <Plus className="h-4 w-4" /> Add item
          </button>

          <div className="mt-5 grid gap-4 md:grid-cols-[1fr_320px]">
            <label>
              <span className="label">Notes for the supplier (optional)</span>
              <TextArea minRows={3} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Deliver frozen goods before 10 am; cold-chain vehicle only" />
            </label>
            <div className="rounded-xl bg-slate-50 p-4 ring-1 ring-inset ring-slate-200">
              <DocumentTotals className="w-full" taxable={totals.subtotal} cgst={totals.cgstAmount} sgst={totals.sgstAmount} igst={totals.igstAmount} interState={inter} roundOff={totals.roundOff} showRoundOff grandTotal={totals.grandTotal} totalLabel="PO total" />
            </div>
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
                busy={cancel.isPending}
                busyLabel="Cancelling…"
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
              disabled={!valid || (!dirty && !!po)}
              busy={save.isPending}
              busyLabel="Saving…"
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
              <Button
                disabled={dirty}
                busy={submit.isPending}
                busyLabel="Sending…"
                onClick={() =>
                  void confirmFinal({ ...poStepReview(po, 'submit'), send: () => submit.mutateAsync(undefined, { onSuccess: () => toast.success(`${po.poNo} sent to the supervisor for approval.`) }) })
                }
              >
                <ShieldCheck className="h-4 w-4" /> Send for approval
              </Button>
            )}
            {po && ((po.status === 'DRAFT' && !po.needsApproval) || po.status === 'APPROVED') && (
              <Button
                variant="success"
                disabled={dirty}
                busy={send.isPending}
                busyLabel="Marking sent…"
                onClick={() =>
                  void confirmFinal({ ...poStepReview(po, 'send'), send: () => send.mutateAsync(undefined, { onSuccess: () => toast.success(`${po.poNo} marked sent. Download the PO PDF for the supplier.`) }) })
                }
              >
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
              busy={cancel.isPending}
              busyLabel="Cancelling…"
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
              busy={shortClose.isPending}
              busyLabel="Closing…"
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
      {po && (po.status === 'SENT' || po.status === 'PARTLY_RECEIVED') && (actor.heldByName(DESK_BY_NAME.arrivalStaff) || actor.can(DESK_ACCESS.grnArrival)) && (
        <div className="flex justify-end">
          <Button onClick={() => setArrival(true)}>
            <Truck className="h-4 w-4" /> Record goods arrived
          </Button>
        </div>
      )}
      {/* 0.2.0 part 5-20b: the PO's trail (purchase:po_read); its amounts read "[amount hidden]" without the cost view */}
      {po && <HistoryPanel of={{ kind: 'purchaseOrder', id: po.id }} />}
      {po && <ArrivalModal po={po} open={arrival} onClose={() => setArrival(false)} />}
    </div>
  );
}

/** Read-only PO once sent: lines with ordered / received / not accepted / accepted / pending, and its receiving notes. */
function PoDetail({ po }: { po: PoView }) {
  const navigate = useNavigate();
  const actor = useActor();
  return (
    <>
      <section className="card p-5">
        <div className="mb-4 grid gap-3 text-sm sm:grid-cols-4">
          <div>
            <div className="label">Supplier</div>
            {actor.can(DESK_ACCESS.supplierLedgerView) ? (
              <Link to={`/purchase/suppliers/${po.supplierId}`} className="font-semibold text-brand-700 hover:underline">
                {po.supplier.name}
              </Link>
            ) : (
              <span className="font-semibold text-slate-900">{po.supplier.name}</span>
            )}
          </div>
          <div>
            <div className="label">Receive into</div>
            {po.godown.name}
          </div>
          <div>
            <div className="label">Expected</div>
            {formatBusinessDate(po.expectedDate)}
          </div>
          <div>
            <div className="label">Sent</div>
            {po.sentAt ? `${formatInstant(po.sentAt)} by ${po.sentByUser ? shortName(po.sentByUser.fullName) : ''}` : '—'}
          </div>
        </div>
        {(po.status === 'CLOSED' || po.status === 'CANCELLED') && po.closedReason && (
          <p className="mb-3 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
            {po.status === 'CLOSED' ? 'Short-closed' : 'Cancelled'}: {po.closedReason}
          </p>
        )}
        <TableScroll label="Lines received">
          <Table density="compact" className="min-w-[860px] tabular-nums">
            <THead>
              <TH>Item</TH>
              <TH numeric>Rate</TH>
              <TH numeric>Ordered</TH>
              <TH numeric>Arrived, to inspect</TH>
              <TH numeric>Received</TH>
              <TH numeric>Not accepted</TH>
              <TH numeric>Accepted</TH>
              <TH numeric>Pending</TH>
              <TH numeric>Line total</TH>
            </THead>
            <TBody>
              {po.lines.map((l) => {
                const q = (n: number) => (n ? formatQty(n, l.item.uomPrecision) : <span className="text-slate-300">—</span>);
                return (
                  <TR key={l.id}>
                    <TD>
                      <div className="font-medium text-slate-900">{l.item.name}</div>
                      <div className="text-xs text-slate-600">
                        {l.item.sku} · {l.gstRate}% GST · {l.item.primaryUom}
                      </div>
                    </TD>
                    <TD numeric>{formatRate(l.rate)}</TD>
                    <TD numeric className="font-semibold">
                      {formatQty(l.qty, l.item.uomPrecision)}
                    </TD>
                    <TD numeric className="text-amber-700">
                      {q(l.progress.inspecting)}
                    </TD>
                    <TD numeric>{q(l.progress.received)}</TD>
                    <TD numeric className="text-rose-700">
                      {q(l.progress.notAccepted)}
                    </TD>
                    <TD numeric className="text-emerald-700">
                      {q(l.progress.accepted)}
                    </TD>
                    <TD numeric className="font-semibold">
                      {l.progress.shortClosed ? <span className="text-slate-400">closed ({formatQty(l.progress.shortClosed, l.item.uomPrecision)})</span> : q(l.progress.pending)}
                    </TD>
                    <TD numeric>{formatINR(l.lineTotal)}</TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        </TableScroll>
        <div className="mt-4 flex justify-end">
          <div className="w-full sm:w-80">
            <div className="rounded-xl bg-slate-50 p-4 ring-1 ring-inset ring-slate-200">
              <DocumentTotals className="w-full" taxable={po.subtotal} cgst={po.cgstAmount} sgst={po.sgstAmount} igst={po.igstAmount} interState={po.isInterState} roundOff={po.roundOff} showRoundOff grandTotal={po.grandTotal} totalLabel="PO total" />
            </div>
          </div>
        </div>
      </section>
      <section className="card p-5">
        <SectionTitle>Receiving notes</SectionTitle>
        {po.grns.length === 0 ? (
          <p className="text-sm text-slate-600">Nothing has arrived against this PO yet.</p>
        ) : (
          <ul className="divide-y divide-slate-100 text-sm">
            {po.grns.map((g) => (
              <li key={g.id}>
                <button type="button" onClick={() => navigate(`/purchase/receiving?grn=${g.id}`)} className="flex w-full flex-wrap items-center justify-between gap-2 py-2 text-left hover:bg-slate-50">
                  <span className="flex items-center gap-2">
                    <PackageCheck className="h-4 w-4 text-slate-400" /> <span className="font-mono font-semibold">{g.grnNo}</span>
                    <span className="text-slate-600">
                      {g.supplierDocNo} · {formatInstant(g.createdAt)}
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
  // The inspector is searched on the server among those whose roles grant goods inspection by name (StaffPicker)
  const purchase = usePurchaseActions();
  const openQty = (l: PoView['lines'][number]) => round3(Math.max(0, l.qty - l.progress.accepted - l.progress.inspecting));
  const blank = () => ({
    doc: '',
    date: businessToday(),
    vehicle: '',
    assignedTo: actor.heldByName(DESK_BY_NAME.goodsInspector) ? actor.id : '',
    qty: Object.fromEntries(po.lines.map((l) => [l.id, String(openQty(l))])) as Record<string, string>,
  });
  const [f, setF] = useState(blank);
  const inspectorField = useId();
  const dateField = useId();
  // The inspector chosen (this person by default when they can inspect), named for the review
  const assignedTo = f.assignedTo;
  const inspectorName = useNamesById('users', assignedTo ? [assignedTo] : []).get(assignedTo)?.fullName;
  useEffect(() => {
    if (open) setF(blank());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, po.id]);
  const record = useAction(() =>
    purchase.recordArrival(
      { poId: po.id, supplierDocNo: f.doc, supplierDocDate: f.date, vehicleNo: f.vehicle, assignedTo, lines: po.lines.map((l) => ({ poLineId: l.id, qty: Number(f.qty[l.id]) || 0 })) },
      actor.id,
    ),
  );
  const any = po.lines.some((l) => Number(f.qty[l.id]) > 0);
  // D2-50: the review opens only when the arrival is complete (the button's own checks). Procurement takes no request key
  // for an arrival: the same supplier note again is refused (DUPLICATE_DOC)
  const recordNow = async () => {
    if (!f.doc.trim() || !any || !assignedTo) return;
    await confirmFinal({
      ...arrivalReview({
        po,
        supplierDocNo: f.doc,
        inspector: inspectorName ? shortName(inspectorName) : 'the godown',
        lines: po.lines.map((l) => ({ name: l.item.name, qty: Number(f.qty[l.id]) || 0, precision: l.item.uomPrecision, uom: l.item.primaryUom })),
      }),
      send: () =>
        record.mutateAsync(undefined, {
          onSuccess: (g) => {
            toast.success(`${g.grnNo} recorded and assigned for inspection.`);
            onClose();
          },
        }),
    });
  };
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
            disabled={!f.doc.trim() || !any || !assignedTo}
            busy={record.isPending}
            busyLabel="Recording…"
            onClick={() => void recordNow()}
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
        <div>
          <label htmlFor={dateField} className="label">
            Its date
          </label>
          <DateField id={dateField} value={f.date} max={businessToday()} onChange={(date) => setF({ ...f, date })} />
        </div>
        <label>
          <span className="label">Vehicle (optional)</span>
          <input className="input" value={f.vehicle} onChange={(e) => setF({ ...f, vehicle: e.target.value })} placeholder="KL-01-AB-1234" />
        </label>
        {/* A <div> with label-for, not a wrapping <label>: a click in the open list would reach the label and reopen it */}
        <div className="sm:col-span-2">
          <label htmlFor={inspectorField} className="label">
            Inspection by
          </label>
          <StaffPicker
            holds={DESK_BY_NAME.goodsInspector[0]}
            id={inspectorField}
            placeholder="Choose who inspects"
            value={assignedTo}
            onChange={(v) => setF({ ...f, assignedTo: v })}
          />
        </div>
      </div>
      <TableScroll label="Lines arriving" className="mt-4">
        <Table density="compact" className="min-w-[480px] tabular-nums">
          <THead>
            <TH>Item</TH>
            <TH numeric>Ordered</TH>
            <TH numeric>Still open</TH>
            <TH numeric className="w-36">
              Arrived (as per note)
            </TH>
          </THead>
          <TBody>
            {po.lines.map((l) => {
              const open = openQty(l);
              const q = Number(f.qty[l.id]) || 0;
              return (
                <TR key={l.id} className="align-top">
                  <TD>
                    <div className="font-medium text-slate-900">{l.item.name}</div>
                    {q > open && (
                      <span className="mt-0.5 inline-flex items-center gap-1 text-xs text-amber-700">
                        <AlertTriangle className="h-3.5 w-3.5" /> {formatQty(round3(q - open), l.item.uomPrecision)} {l.item.primaryUom} over the PO — flagged; the godown will not accept the excess
                      </span>
                    )}
                  </TD>
                  <TD numeric>{formatQty(l.qty, l.item.uomPrecision)}</TD>
                  <TD numeric>{formatQty(open, l.item.uomPrecision)}</TD>
                  <TD>
                    <NumberInput min={0} inputMode="decimal" className="text-right" value={f.qty[l.id] ?? ''} onChange={(e) => setF({ ...f, qty: { ...f.qty, [l.id]: e.target.value } })} aria-label={`${l.item.name} arrived`} />
                  </TD>
                </TR>
              );
            })}
          </TBody>
        </Table>
      </TableScroll>
      <p className="mt-3 text-xs text-slate-600">
        Not accepted at inspection: {Object.values(REJECT_REASON_LABEL).join(', ').toLowerCase()}. Those goods never enter stock.
      </p>
    </Modal>
  );
}
