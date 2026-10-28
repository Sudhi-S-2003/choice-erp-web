// F (point 13): reviewing a scanned document before anything is saved. The original sits beside what
// was read; each line shows the product the engine matched, how sure it is and why. Lines below the
// confidence threshold, unknown products, quantities it couldn't convert and (bills) lines not on the
// receiving note must be settled by a person: choose the product (searchable, keyboard-first), ask for
// a new product, fix the quantity, or leave the line off with a reason. Confirming creates a DRAFT order
// (billing reviews and submits it in order entry) or the supplier bill (through the 3-way check).
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ArrowLeft, Ban, CheckCircle2, ExternalLink, FilePlus2, FileCheck2, Info, PackagePlus, Trash2, Undo2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Combobox, tokenMatch } from '../../components/Combobox';
import { Badge, Button, CodeChip, EmptyState, Modal, PageHeader, Segmented, cx, type Tone } from '../../components/ui';
import { useActor } from '../../hooks/useActor';
import { useAction, useCustomers, useGodowns, useItems, useProductGroups, useScan, useSuppliers } from '../../hooks/useApi';
import { formatDate, formatDateTime, formatINR, formatQty } from '../../lib/format';
import { shortGodown } from '../../lib/godown';
import { api } from '../../services/api';
import { rankItems } from '../../services/lookups';
import { LINE_STATE_LABEL, type LineAnalysis, type LineState, type ProductSuggestion, type ScanDetail, type ScanOverrides } from '../../services/scan';
import { GST_RATES } from '../../services/schemas';
import type { ItemView } from '../../services/views';
import { askNote } from '../../store/noteDialog';
import { toast } from '../../store/toast';
import type { PaymentMode, PriceLevel, ScanKind } from '../../types';
import { loadDraftIntoEntry } from '../billing/OrderDetail';
import { ScanStatusBadge, SimulatedBanner } from './ScanDesk';

const STATE_TONE: Record<LineState, Tone> = { MATCHED: 'emerald', NEEDS_CHOICE: 'amber', UNMATCHED: 'rose', PENDING_PRODUCT: 'violet', QTY_PROBLEM: 'amber', NOT_ON_PO: 'rose' };
const PRICE_LEVELS: PriceLevel[] = ['Cash & Carry', 'INSTITUTIONAL', 'Retail'];
const BASE: Record<ScanKind, string> = { CUSTOMER_ORDER: '/billing/scan', SUPPLIER_BILL: '/purchase/scan' };

const pct = (n: number) => `${Math.round(n * 100)}%`;
const num = (s: string | undefined) => (s == null || s.trim() === '' ? null : Number(s));

function Confidence({ value, how }: { value: number; how: LineAnalysis['how'] }) {
  if (how === 'PERSON') return <Badge tone="indigo">chosen</Badge>;
  if (how === 'NEW_PRODUCT') return <Badge tone="violet">new product</Badge>;
  const tone: Tone = value >= 0.8 ? 'emerald' : value >= 0.5 ? 'amber' : 'rose';
  return <Badge tone={tone}>{pct(value)}</Badge>;
}

/** The product picker: the engine's candidates first, then the whole catalogue by code / name / SKU. */
function ProductPicker({ items, line, value, onPick }: { items: ItemView[]; line: LineAnalysis; value: string | null; onPick: (id: string) => void }) {
  const cand = new Map(line.candidates.map((c) => [c.itemId, c.score]));
  const ordered = useMemo(() => [...items].sort((a, b) => (cand.get(b.id) ?? -1) - (cand.get(a.id) ?? -1)), [items, line]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Combobox<ItemView>
      options={ordered}
      value={items.find((i) => i.id === value) ?? null}
      getKey={(i) => i.id}
      getLabel={(i) => `${i.shortCode ? `${i.shortCode} · ` : ''}${i.name}`}
      filter={(i, q) => tokenMatch(q, i.name, i.sku, i.shortCode)}
      search={(opts, q) => (q.trim() ? rankItems(opts, q) : opts)}
      placeholder="Search code, name or SKU…"
      className="min-w-[240px] flex-1"
      inputClassName="w-full"
      onSelect={(i) => onPick(i.id)}
      renderOption={(i) => (
        <span className="flex items-center justify-between gap-2">
          <span className="flex min-w-0 items-center gap-1.5">
            <CodeChip code={i.shortCode} />
            <span className="truncate">{i.name}</span>
          </span>
          {cand.has(i.id) && <span className="shrink-0 text-[11px] font-semibold text-slate-500">{pct(cand.get(i.id)!)}</span>}
        </span>
      )}
    />
  );
}

function Original({ scan }: { scan: ScanDetail }) {
  const isPdf = scan.file.mimeType === 'application/pdf';
  return (
    <div className="card overflow-hidden xl:sticky xl:top-20">
      <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2.5">
        <span className="text-sm font-semibold text-slate-900">Original</span>
        {/* Browsers refuse to open a data URL in a new tab, so an uploaded original is downloaded instead. */}
        <a
          href={scan.file.url}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:underline"
          download={scan.file.url.startsWith('data:') ? scan.file.name.replace(/\.(png|webp)$/i, '.jpg') : undefined}
        >
          {scan.file.url.startsWith('data:') ? 'Download original' : 'Open full size'} <ExternalLink className="h-3.5 w-3.5" />
        </a>
      </div>
      {isPdf ? (
        <object data={scan.file.url} type="application/pdf" className="h-[70vh] w-full" aria-label={scan.file.name}>
          <p className="p-4 text-sm text-slate-500">This browser can’t show the PDF here; open it full size.</p>
        </object>
      ) : (
        <img src={scan.file.url} alt={`Scanned ${scan.fileName}`} className="max-h-[50vh] w-full bg-slate-50 object-contain xl:max-h-[75vh]" />
      )}
      <div className="border-t border-slate-100 px-4 py-2 text-xs text-slate-500">
        {scan.fileName} · read by {scan.extraction.reader.name}
        {scan.extraction.notes.map((n) => (
          <div key={n} className="mt-1 text-slate-600">
            <Info className="mr-1 inline h-3.5 w-3.5" />
            {n}
          </div>
        ))}
      </div>
    </div>
  );
}

interface LineEdit {
  qty?: string;
  rate?: string;
  godownId?: string;
}

/** One review per document: the person's choices start fresh when another scan opens. */
export default function ScanReviewPage({ kind }: { kind: ScanKind }) {
  const { id } = useParams();
  return <ScanReview key={id} kind={kind} />;
}

function ScanReview({ kind }: { kind: ScanKind }) {
  const { id } = useParams();
  const navigate = useNavigate();
  const actor = useActor();
  const isOrder = kind === 'CUSTOMER_ORDER';
  // A person's choices: sent to the engine, which re-matches with them.
  const [partyId, setPartyId] = useState<string | null | undefined>(undefined);
  const [picks, setPicks] = useState<Record<number, string | null>>({});
  const [priceLevel, setPriceLevel] = useState<PriceLevel | undefined>(undefined);
  const [grnIds, setGrnIds] = useState<string[] | undefined>(undefined);
  const overrides = useMemo<ScanOverrides>(
    () => ({ ...(partyId !== undefined && { partyId }), ...(Object.keys(picks).length > 0 && { picks }), ...(priceLevel && { priceLevel }), ...(grnIds && { grnIds }) }),
    [partyId, picks, priceLevel, grnIds],
  );
  const { data: scan, error } = useScan(id, overrides);
  const [edits, setEdits] = useState<Record<number, LineEdit>>({});
  const [skipped, setSkipped] = useState<Record<number, string>>({});
  const [newFor, setNewFor] = useState<LineAnalysis | null>(null);
  // Order terms (customer orders) and bill header (supplier bills).
  const [deliveryRequired, setDeliveryRequired] = useState(true);
  const [paymentMode, setPaymentMode] = useState<PaymentMode>('CREDIT');
  const [head, setHead] = useState<{ no: string; date: string; checkTotal: boolean; note: string } | null>(null);
  useEffect(() => {
    if (scan && !head) setHead({ no: scan.extraction.docNo ?? '', date: scan.extraction.docDate ?? '', checkTotal: scan.extraction.totals?.total != null, note: '' });
  }, [scan, head]);

  const { data: items = [] } = useItems('');
  const { data: customers = [] } = useCustomers('');
  const { data: suppliers = [] } = useSuppliers();
  const { data: godowns = [] } = useGodowns();
  const a = scan?.analysis;
  const open = !!scan && (scan.status === 'READ' || scan.status === 'NEEDS_REVIEW');
  const canAct = open && (actor.holds(isOrder ? 'BILLING' : 'PURCHASE') || actor.holds('ADMIN'));
  const customer = isOrder && a?.party.partyId ? customers.find((c) => c.id === a.party.partyId) : undefined;
  useEffect(() => {
    if (customer && customer.creditLimit <= 0) setPaymentMode((m) => (m === 'CREDIT' ? 'CASH' : m));
  }, [customer]);

  const pick = (lineNo: number, itemId: string | null) => {
    setPicks((p) => ({ ...p, [lineNo]: itemId }));
    setEdits((e) => ({ ...e, [lineNo]: { ...e[lineNo], qty: undefined, rate: undefined, godownId: undefined } })); // re-read for the new product
  };

  /** Each line as it will be saved, and what still stops it. */
  const rows = useMemo(
    () =>
      (a?.lines ?? []).map((l) => {
        const e = edits[l.line.lineNo] ?? {};
        const qty = e.qty !== undefined ? num(e.qty) : l.qty;
        const rate = e.rate !== undefined ? num(e.rate) : l.rate;
        const godownId = e.godownId ?? l.godownId;
        const skip = skipped[l.line.lineNo];
        const item = items.find((i) => i.id === l.itemId);
        let block: string | null = null;
        if (!skip && open) {
          if (l.state === 'PENDING_PRODUCT') block = `waits for ${l.request?.requestNo} to be approved — or leave it off`;
          else if (!l.itemId) block = 'choose the product, ask for a new one, or leave it off';
          else if (l.state === 'NEEDS_CHOICE') block = 'confirm or change the product';
          else if (l.state === 'NOT_ON_PO') block = 'not on the receiving note: leave it off';
          else if (qty == null || !(qty > 0)) block = 'enter the quantity';
          else if (item && Math.abs(Math.round(qty * 10 ** item.uomPrecision) - qty * 10 ** item.uomPrecision) > 1e-6) block = `quantity is in whole ${item.primaryUom}`;
          else if (rate == null || rate < 0) block = 'enter the rate';
        }
        return { l, qty, rate, godownId, skip, item, block };
      }),
    [a, edits, skipped, items, open],
  );
  const blockers = rows.filter((r) => r.block);
  const used = rows.filter((r) => !r.skip && !r.block);
  const partyMissing = !a?.party.partyId || (a.party.needsChoice && !a.party.chosen);
  const bill = useMemo(
    () =>
      !isOrder && a?.party.partyId && head
        ? {
            supplierId: a.party.partyId,
            supplierBillNo: head.no.trim(),
            billDate: head.date,
            grnIds: a.grn?.ids ?? [],
            lines: used.map((r) => ({ poLineId: r.l.poLineId!, qty: r.qty!, rate: r.rate!, gstRate: r.l.gstRate ?? 0 })),
            supplierTotal: head.checkTotal && scan?.extraction.totals?.total != null ? scan.extraction.totals.total : undefined,
            note: head.note,
          }
        : null,
    [isOrder, a, head, used, scan],
  );
  const { data: check, error: checkError } = useQuery({
    queryKey: ['scan-bill-check', bill],
    queryFn: () => api.previewBill({ ...bill, supplierBillNo: bill!.supplierBillNo || '—' }),
    enabled: !!bill && bill.lines.length > 0 && bill.grnIds.length > 0 && !!bill.billDate,
    retry: false,
    placeholderData: (p) => p,
  });

  const toOrder = useAction(() =>
    api.scanToOrder(
      id!,
      {
        customerId: a!.party.partyId,
        priceLevel: a!.priceLevel,
        deliveryRequired,
        paymentMode,
        lines: used.map((r) => ({ lineNo: r.l.line.lineNo, itemId: r.l.itemId!, godownId: r.godownId!, quantity: r.qty!, unitPrice: r.rate! })),
        skipped: rows.filter((r) => r.skip).map((r) => ({ lineNo: r.l.line.lineNo, reason: r.skip })),
      },
      actor.id,
    ),
  );
  const toBill = useAction(() =>
    api.scanToBill(id!, { bill, lineMap: used.map((r) => ({ lineNo: r.l.line.lineNo, poLineId: r.l.poLineId! })), skipped: rows.filter((r) => r.skip).map((r) => ({ lineNo: r.l.line.lineNo, reason: r.skip })) }, actor.id),
  );
  const discard = useAction((note: string) => api.discardScan(id!, note, actor.id));

  const blocked = !canAct || partyMissing || blockers.length > 0 || used.length === 0 || (!isOrder && (!head?.no.trim() || !head?.date || !!a?.duplicateOf || !check || !!checkError));
  const confirm = useCallback(() => {
    if (blocked || toOrder.isPending || toBill.isPending) return;
    if (isOrder)
      toOrder.mutate(undefined, {
        onSuccess: async (r) => {
          loadDraftIntoEntry(await api.order(r.orderId));
          toast.success(`${r.scan.scanNo} confirmed: draft ${r.orderNo} is open in order entry. Review it and submit to the godown (F4).`);
          navigate('/billing/new');
        },
      });
    else
      toBill.mutate(undefined, {
        onSuccess: (r) => {
          toast[r.status === 'AWAITING_ACCEPTANCE' ? 'warning' : 'success'](
            `${r.scan.scanNo} confirmed: ${r.billRef} entered${r.status === 'AWAITING_ACCEPTANCE' ? ' — differences wait for the supervisor' : r.status === 'NOTED' ? ' with your note on the differences' : ': matches the PO and receipts'}.`,
          );
        },
      });
  }, [blocked, isOrder, toOrder, toBill, navigate]);

  // Keyboard-first: F4 confirms, as in order entry.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'F4' || (e.ctrlKey && e.key === 'Enter')) {
        e.preventDefault();
        confirm();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [confirm]);

  if (error) return <EmptyState icon={<Ban className="h-7 w-7" />} title="Scanned document not found" hint={(error as Error).message} action={<Link to={BASE[kind]}>Back to scans</Link>} />;
  if (!scan || !a || !head) return null;

  const askSkip = async (l: LineAnalysis) => {
    const note = await askNote({ title: `Leave line ${l.line.lineNo} off?`, message: `“${l.line.raw}” will not be on the ${isOrder ? 'order' : 'bill'}. Say why (kept with the scan).`, label: 'Reason', confirmLabel: 'Leave it off', tone: 'warning', placeholder: isOrder ? 'Not stocked; told the customer' : 'Not ordered; returned to the supplier' });
    if (note) setSkipped((s) => ({ ...s, [l.line.lineNo]: note }));
  };
  const askDiscard = async () => {
    const note = await askNote({ title: `Discard ${scan.scanNo}?`, message: 'Nothing was created from it; the scan stays in the list as discarded.', label: 'Reason', confirmLabel: 'Discard', tone: 'danger' });
    if (note) discard.mutate(note, { onSuccess: () => toast.info(`${scan.scanNo} discarded.`) });
  };

  const parties = isOrder ? customers.map((c) => ({ id: c.id, label: c.name, sub: `${c.code} · ${c.area} · ${c.phone}` })) : suppliers.map((s) => ({ id: s.id, label: s.name, sub: `${s.code} · ${s.gstin}` }));
  const party = parties.find((p) => p.id === a.party.partyId) ?? null;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow={isOrder ? 'Sales desk · scanned customer order' : 'Purchase · scanned supplier bill'}
        title={scan.scanNo}
        subtitle={
          <Link to={BASE[kind]} className="inline-flex items-center gap-1 text-brand-700 hover:text-brand-800">
            <ArrowLeft className="h-3.5 w-3.5" /> All scanned {isOrder ? 'orders' : 'bills'}
          </Link>
        }
        actions={<ScanStatusBadge status={scan.status} />}
      />
      {scan.simulated && <SimulatedBanner />}

      <div className="grid gap-5 xl:grid-cols-[340px_minmax(0,1fr)] 2xl:grid-cols-[420px_minmax(0,1fr)]">
        <Original scan={scan} />

        <div className="min-w-0 space-y-4">
          {!open && <Outcome scan={scan} items={items} />}

          {/* Party */}
          <section className="card p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="label">{isOrder ? 'Customer' : 'Supplier'}</div>
                <div className="text-sm text-slate-500">
                  Read: <b className="text-slate-800">{scan.extraction.party.name ?? '—'}</b>
                  {scan.extraction.party.phone && ` · ${scan.extraction.party.phone}`}
                  {scan.extraction.party.gstin && ` · GSTIN ${scan.extraction.party.gstin}`}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-sm">
                  {a.party.partyId ? <Confidence value={a.party.confidence} how={a.party.chosen ? 'PERSON' : 'AUTO'} /> : <Badge tone="rose">not matched</Badge>}
                  <span className="text-slate-600">{a.party.reason}</span>
                </div>
              </div>
              {canAct ? (
                <div className="flex w-full items-center gap-2 sm:w-80">
                  <Combobox
                    options={parties}
                    value={party}
                    getKey={(p) => p.id}
                    getLabel={(p) => p.label}
                    filter={(p, q) => tokenMatch(q, p.label, p.sub)}
                    onSelect={(p) => setPartyId(p.id)}
                    placeholder={isOrder ? 'Choose the customer…' : 'Choose the supplier…'}
                    className="flex-1"
                    renderOption={(p) => (
                      <span>
                        <span className="block font-medium">{p.label}</span>
                        <span className="block text-xs text-slate-500">{p.sub}</span>
                      </span>
                    )}
                  />
                  {a.party.needsChoice && a.party.partyId && !a.party.chosen && (
                    <Button size="sm" variant="secondary" offline="ok" onClick={() => setPartyId(a.party.partyId)}>
                      Confirm
                    </Button>
                  )}
                </div>
              ) : (
                <div className="text-sm font-semibold text-slate-900">{party?.label}</div>
              )}
            </div>
            {canAct && isOrder && (
              <div className="mt-4 flex flex-wrap items-end gap-4 border-t border-slate-100 pt-4">
                <label>
                  <span className="label">Price level</span>
                  <select className="input w-44" value={a.priceLevel ?? 'Cash & Carry'} onChange={(e) => setPriceLevel(e.target.value as PriceLevel)}>
                    {PRICE_LEVELS.map((p) => (
                      <option key={p} value={p}>
                        {p === 'INSTITUTIONAL' ? 'Institutional' : p}
                      </option>
                    ))}
                  </select>
                </label>
                <div>
                  <span className="label">Fulfilment</span>
                  <Segmented value={deliveryRequired} onChange={setDeliveryRequired} options={[{ value: true, label: 'Delivery' }, { value: false, label: 'Counter pickup' }]} />
                </div>
                <div>
                  <span className="label">Payment</span>
                  <Segmented
                    value={paymentMode}
                    onChange={setPaymentMode}
                    options={[...(customer && customer.creditLimit <= 0 ? [] : [{ value: 'CREDIT' as PaymentMode, label: 'Credit' }]), { value: 'CASH' as PaymentMode, label: 'Cash' }, { value: 'UPI' as PaymentMode, label: 'UPI' }]}
                  />
                </div>
              </div>
            )}
            {!isOrder && canAct && (
              <div className="mt-4 grid gap-3 border-t border-slate-100 pt-4 sm:grid-cols-3">
                <label>
                  <span className="label">Supplier bill no.</span>
                  <input className="input font-mono" value={head.no} onChange={(e) => setHead({ ...head, no: e.target.value })} />
                </label>
                <label>
                  <span className="label">Bill date</span>
                  <input type="date" className="input" value={head.date} onChange={(e) => setHead({ ...head, date: e.target.value })} />
                </label>
                <div>
                  <span className="label">Receiving notes</span>
                  {a.grn && a.grn.available.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {a.grn.available.map((g) => (
                        <label key={g.id} className={cx('flex cursor-pointer items-center gap-1.5 rounded-lg border px-2 py-1 text-xs', a.grn!.ids.includes(g.id) ? 'border-brand-400 bg-brand-50' : 'border-slate-200')}>
                          <input type="checkbox" checked={a.grn!.ids.includes(g.id)} onChange={(e) => setGrnIds(e.target.checked ? [...a.grn!.ids, g.id] : a.grn!.ids.filter((x) => x !== g.id))} />
                          <span className="font-mono font-semibold">{g.grnNo}</span>
                          <span className="text-slate-500">{g.supplierDocNo}</span>
                        </label>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500">{a.party.partyId ? 'No inspected receiving note is waiting for a bill.' : 'Choose the supplier first.'}</p>
                  )}
                </div>
                {a.grn && <p className="text-xs text-slate-500 sm:col-span-3">{a.grn.reason}{a.grn.poNos.length > 0 && ` · ${a.grn.poNos.join(', ')}`}</p>}
                {a.duplicateOf && (
                  <p className="flex items-center gap-2 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800 sm:col-span-3">
                    <AlertTriangle className="h-4 w-4" /> This bill number is already entered as <b className="font-mono">{a.duplicateOf}</b>. Discard this scan.
                  </p>
                )}
              </div>
            )}
          </section>

          {/* Lines */}
          <section className="card overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead className="table-head tint-order">
                <tr>
                  <th className="px-3 py-2.5">#</th>
                  <th className="px-3 py-2.5">As written → product</th>
                  <th className="px-3 py-2.5 text-right">Qty</th>
                  <th className="px-3 py-2.5 text-right">{isOrder ? 'Rate' : 'Billed rate'}</th>
                  {isOrder ? <th className="px-3 py-2.5">Godown</th> : <th className="px-3 py-2.5">PO line</th>}
                </tr>
              </thead>
              <tbody>
                {rows.map(({ l, qty, rate, godownId, skip, item, block }) => {
                  const lineNo = l.line.lineNo;
                  const e = edits[lineNo] ?? {};
                  const setEdit = (p: LineEdit) => setEdits((x) => ({ ...x, [lineNo]: { ...x[lineNo], ...p } }));
                  return (
                    <tr key={lineNo} className={cx('border-t border-slate-100 align-top', skip ? 'bg-slate-50 text-slate-400' : block ? 'tint-alert' : '')}>
                      <td className="px-3 py-3 font-mono text-xs">{lineNo}</td>
                      <td className="px-3 py-3">
                        <div className={cx('mb-1.5 font-medium', skip ? 'line-through' : 'text-slate-900')}>
                          “{l.line.raw}”
                          {l.line.legibility < 0.7 && <span className="ml-2 text-xs font-normal text-amber-700">writing unclear ({pct(l.line.legibility)} legible)</span>}
                        </div>
                        {skip ? (
                          <span className="text-xs">Left off: {skip}</span>
                        ) : (
                          <div className="space-y-1.5">
                            {canAct && l.state !== 'PENDING_PRODUCT' ? (
                              <div className="flex items-center gap-1.5">
                                <ProductPicker items={items} line={l} value={l.itemId} onPick={(itemId) => pick(lineNo, itemId)} />
                                {l.state === 'NEEDS_CHOICE' && l.itemId && (
                                  <Button size="sm" variant="secondary" offline="ok" onClick={() => pick(lineNo, l.itemId)}>
                                    Confirm
                                  </Button>
                                )}
                              </div>
                            ) : (
                              <div className="font-medium text-slate-900">{item ? item.name : l.request ? `${l.request.requestNo} (new product)` : '—'}</div>
                            )}
                            {open && (
                            <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                              {l.itemId && <Confidence value={l.confidence} how={l.how} />}
                              <Badge tone={STATE_TONE[l.state]}>{LINE_STATE_LABEL[l.state]}</Badge>
                              <span>{l.reason}</span>
                            </div>
                            )}
                            {l.request && (
                              <div className="text-xs text-violet-700">
                                {l.request.requestNo}: {l.request.status === 'PENDING' ? 'waiting for purchase or the supervisor' : l.request.status === 'REJECTED' ? `rejected — ${l.request.decisionNote}` : 'approved'}
                              </div>
                            )}
                            {block && <div className="text-xs font-semibold text-rose-700">To do: {block}</div>}
                          </div>
                        )}
                        {canAct && (
                          <div className="mt-1.5 flex flex-wrap gap-1">
                            {skip ? (
                              <Button size="sm" variant="ghost" offline="ok" onClick={() => setSkipped(({ [lineNo]: _, ...rest }) => rest)} title="Put the line back">
                                <Undo2 className="h-4 w-4" /> Put back
                              </Button>
                            ) : (
                              <>
                                {(l.state === 'UNMATCHED' || l.state === 'NEEDS_CHOICE') && (!l.request || l.request.status === 'REJECTED') && (
                                  <Button size="sm" variant="secondary" offline="pause" onClick={() => setNewFor(l)} title="Create as new product (needs approval)">
                                    <PackagePlus className="h-4 w-4" /> New product
                                  </Button>
                                )}
                                <Button size="sm" variant="ghost" offline="ok" onClick={() => void askSkip(l)} title="Leave this line off">
                                  <Trash2 className="h-4 w-4" /> Leave off
                                </Button>
                              </>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-3 text-right">
                        {!skip && (
                          <>
                            {canAct ? (
                              <input
                                type="number"
                                min={0}
                                step="any"
                                className={cx('input w-20 text-right', (l.qtyProblem && e.qty === undefined) || (!isOrder && l.expectedQty != null && qty !== l.expectedQty) ? 'border-amber-400 bg-amber-50' : '')}
                                value={e.qty ?? (l.qty ?? '')}
                                onChange={(x) => setEdit({ qty: x.target.value })}
                                aria-label={`Line ${lineNo} quantity`}
                              />
                            ) : (
                              <span className="tabular-nums">{qty ?? '—'}</span>
                            )}
                            <div className="mt-0.5 text-xs text-slate-500">{item?.primaryUom ?? l.line.unit ?? ''}</div>
                            {l.qtyNote && <div className="max-w-[160px] text-xs text-slate-500">{l.qtyNote}</div>}
                            {l.qtyProblem && e.qty === undefined && <div className="max-w-[160px] text-xs text-amber-700">{l.qtyProblem}</div>}
                            {!isOrder && l.expectedQty != null && <div className="text-xs text-slate-500">accepted {formatQty(l.expectedQty, item?.uomPrecision ?? 0)}</div>}
                          </>
                        )}
                      </td>
                      <td className="px-3 py-3 text-right">
                        {!skip && (
                          <>
                            {canAct ? (
                              <input
                                type="number"
                                min={0}
                                step="0.01"
                                className={cx('input w-24 text-right', l.rateNote ? 'border-amber-400 bg-amber-50' : '')}
                                value={e.rate ?? (l.rate ?? '')}
                                onChange={(x) => setEdit({ rate: x.target.value })}
                                aria-label={`Line ${lineNo} rate`}
                              />
                            ) : (
                              <span className="tabular-nums">{rate != null ? formatINR(rate) : '—'}</span>
                            )}
                            {!isOrder && l.expectedRate != null && <div className="text-xs text-slate-500">PO {formatINR(l.expectedRate)} · {l.gstRate}%</div>}
                            {open && l.rateNote && <div className="ml-auto max-w-[220px] text-xs text-amber-700">{l.rateNote}</div>}
                            {isOrder && l.line.rate != null && !l.rateNote && <div className="text-xs text-slate-500">written {formatINR(l.line.rate)}</div>}
                          </>
                        )}
                      </td>
                      <td className="px-3 py-3">
                        {!skip &&
                          (isOrder ? (
                            item && canAct ? (
                              <select className="input w-32" value={godownId ?? ''} onChange={(x) => setEdit({ godownId: x.target.value })} aria-label={`Line ${lineNo} godown`}>
                                {godowns.map((g) => {
                                  const avail = item.stock.find((s) => s.godownId === g.id)?.available ?? 0;
                                  return (
                                    <option key={g.id} value={g.id}>
                                      {shortGodown(g.name)} ({formatQty(avail, item.uomPrecision)})
                                    </option>
                                  );
                                })}
                              </select>
                            ) : (
                              <span className="text-xs text-slate-500">{godownId ? shortGodown(godowns.find((g) => g.id === godownId)?.name ?? '') : '—'}</span>
                            )
                          ) : (
                            <span className="font-mono text-xs text-slate-600">{l.poNo ?? '—'}</span>
                          ))}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>

          {!isOrder && open && (
            <BillCheck scan={scan} check={check} error={checkError as Error | null} head={head} setHead={setHead} canAct={canAct} />
          )}

          {canAct && (
            <section className="card p-4">
              {(blockers.length > 0 || partyMissing) && (
                <div className="mb-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                  <div className="font-semibold">Before you confirm</div>
                  <ul className="mt-1 list-disc pl-5 text-xs">
                    {partyMissing && <li>{a.party.partyId ? `Confirm the ${isOrder ? 'customer' : 'supplier'}` : `Choose the ${isOrder ? 'customer' : 'supplier'}`}</li>}
                    {blockers.map((r) => (
                      <li key={r.l.line.lineNo}>
                        Line {r.l.line.lineNo}: {r.block}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-slate-500">
                  {isOrder
                    ? `${used.length} line(s) go on a draft order at ${a.priceLevel} prices; ${rows.filter((r) => r.skip).length} left off. Nothing is reserved until you submit the draft.`
                    : `${used.length} line(s) billed against ${a.grn?.nos.join(', ') || '—'}; ${rows.filter((r) => r.skip).length} left off.`}{' '}
                  <span className="kbd">F4</span> confirms.
                </p>
                <div className="flex gap-2">
                  <Button variant="secondary" offline="pause" disabled={discard.isPending} onClick={() => void askDiscard()}>
                    <Ban className="h-4 w-4" /> Discard
                  </Button>
                  <Button disabled={blocked || toOrder.isPending || toBill.isPending} onClick={confirm}>
                    {isOrder ? <FilePlus2 className="h-4 w-4" /> : <FileCheck2 className="h-4 w-4" />}
                    {isOrder ? 'Confirm: create draft order' : 'Confirm: enter supplier bill'}
                    <span className="kbd ml-1 border-brand-400 bg-brand-500 text-brand-50">F4</span>
                  </Button>
                </div>
              </div>
            </section>
          )}
          {open && !canAct && <p className="text-sm text-slate-500">Read only: {isOrder ? 'billing' : 'purchase'} or the supervisor confirms scanned documents.</p>}
        </div>
      </div>

      {newFor && <NewProductModal scanId={scan.id} line={newFor} kind={kind} onClose={() => setNewFor(null)} />}
    </div>
  );
}

function BillCheck({
  scan,
  check,
  error,
  head,
  setHead,
  canAct,
}: {
  scan: ScanDetail;
  check: ReturnType<typeof api.previewBill> extends Promise<infer T> ? T | undefined : never;
  error: Error | null;
  head: { no: string; date: string; checkTotal: boolean; note: string };
  setHead: (h: { no: string; date: string; checkTotal: boolean; note: string }) => void;
  canAct: boolean;
}) {
  const { data: items = [] } = useItems('');
  const printed = scan.extraction.totals?.total;
  const name = (id: string | null) => items.find((i) => i.id === id)?.name ?? '';
  return (
    <section className="card p-4">
      <div className="grid gap-4 md:grid-cols-[1fr_260px]">
        <div className="space-y-3">
          {printed != null && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={head.checkTotal} disabled={!canAct} onChange={(e) => setHead({ ...head, checkTotal: e.target.checked })} />
              Check against the printed total <b className="tabular-nums">{formatINR(printed)}</b>
            </label>
          )}
          {error ? (
            <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">{error.message}</p>
          ) : check && check.flags.length > 0 ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              <div className="flex items-center gap-2 font-semibold">
                <AlertTriangle className="h-4 w-4" /> 3-way check: {check.flags.length} difference(s), {formatINR(check.total - check.expectedTotal)} vs PO × accepted
              </div>
              <ul className="mt-1 list-disc pl-5 text-xs">
                {check.flags.map((f, i) => (
                  <li key={i}>
                    {f.kind === 'TOTAL' ? 'Bill total (printed)' : `${{ QTY: 'Quantity', RATE: 'Rate', TAX: 'GST rate' }[f.kind]} · ${name(f.itemId)}`}: expected {f.kind === 'TAX' ? `${f.expected}%` : f.kind === 'QTY' ? f.expected : formatINR(f.expected)}, billed{' '}
                    {f.kind === 'TAX' ? `${f.billed}%` : f.kind === 'QTY' ? f.billed : formatINR(f.billed)} ({f.amount >= 0 ? '+' : '−'}
                    {formatINR(Math.abs(f.amount))})
                  </li>
                ))}
              </ul>
              {canAct && (
                <label className="mt-2 block">
                  <span className="label text-amber-800">Your note on the differences (or leave it for the supervisor to accept)</span>
                  <textarea className="input" rows={2} value={head.note} onChange={(e) => setHead({ ...head, note: e.target.value })} placeholder="Price rise agreed by phone; drumsticks not ordered, returned" />
                </label>
              )}
            </div>
          ) : check ? (
            <p className="flex items-center gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
              <CheckCircle2 className="h-4 w-4" /> Matches the PO rates and the accepted quantities.
            </p>
          ) : (
            <p className="text-xs text-slate-500">The 3-way check runs once a line is matched to a receiving note.</p>
          )}
        </div>
        {check && (
          <div className="rounded-xl bg-slate-50 p-4 text-sm ring-1 ring-inset ring-slate-200">
            {[
              ['Taxable value', check.subtotal],
              ...(check.isInterState ? [['Input IGST', check.igstAmount]] : [['Input CGST', check.cgstAmount], ['Input SGST', check.sgstAmount]]),
              ['Round-off', check.roundOff],
            ].map(([k, v]) => (
              <div key={k as string} className="flex justify-between py-0.5">
                <span className="text-slate-500">{k}</span>
                <span className="tabular-nums">{formatINR(v as number)}</span>
              </div>
            ))}
            <div className="mt-1 flex items-baseline justify-between border-t border-slate-200 pt-2">
              <span className="font-semibold">Bill total</span>
              <span className="font-display text-xl font-bold tabular-nums">{formatINR(check.total)}</span>
            </div>
            <div className="mt-1 text-xs text-slate-500">PO × accepted: {formatINR(check.expectedTotal)}</div>
          </div>
        )}
      </div>
    </section>
  );
}

/** What was created from a converted scan (or why it was discarded), line by line. */
function Outcome({ scan, items }: { scan: ScanDetail; items: ItemView[] }) {
  const name = (id: string | null) => items.find((i) => i.id === id)?.name ?? '—';
  const HOW: Record<string, { label: string; tone: Tone }> = { AUTO: { label: 'as read', tone: 'emerald' }, PERSON: { label: 'chosen on review', tone: 'indigo' }, SKIPPED: { label: 'left off', tone: 'slate' } };
  return (
    <section className={cx('card p-4', scan.status === 'DISCARDED' ? '' : 'tint-order')}>
      {scan.status === 'DISCARDED' ? (
        <p className="text-sm text-slate-700">
          Discarded by <b>{scan.discardedBy}</b>: {scan.discardReason}
        </p>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span>
              Confirmed by <b>{scan.confirmedBy}</b> {scan.confirmedAt && `on ${formatDateTime(scan.confirmedAt)}`}; scanned by {scan.scannedBy} on {formatDate(scan.scannedAt)}.
            </span>
            {scan.created && (
              <Link to={scan.created.kind === 'ORDER' ? `/billing/orders?open=${scan.created.id}` : `/purchase/bills?bill=${scan.created.id}`} className="inline-flex items-center gap-1 font-mono text-sm font-semibold text-brand-700 hover:underline">
                {scan.created.no} <ExternalLink className="h-3.5 w-3.5" />
              </Link>
            )}
          </div>
          <ul className="mt-3 space-y-1 text-xs">
            {scan.conversion.map((c) => (
              <li key={c.lineNo} className="flex flex-wrap items-center gap-2">
                <span className="font-mono">#{c.lineNo}</span>
                <Badge tone={HOW[c.how].tone}>{HOW[c.how].label}</Badge>
                {c.how === 'SKIPPED' ? <span className="text-slate-500">{c.note}</span> : <span>{name(c.itemId)} · {c.qty} @ {formatINR(c.rate ?? 0)}</span>}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

/** Create an unmatched line as a new product: pre-filled, editable, and it exists only once approved. */
function NewProductModal({ scanId, line, kind, onClose }: { scanId: string; line: LineAnalysis; kind: ScanKind; onClose: () => void }) {
  const actor = useActor();
  const { data: groups = [] } = useProductGroups();
  const s: ProductSuggestion | null = line.suggestion;
  const [f, setF] = useState({
    name: s?.name ?? line.line.description,
    primaryUom: s?.primaryUom ?? 'Nos',
    gstRate: String(s?.gstRate ?? ''),
    hsnCode: s?.hsnCode ?? '',
    shortCode: s?.shortCode ?? '',
    group: s?.group ?? '',
    purchaseRate: s?.purchaseRate != null ? String(s.purchaseRate) : '',
    sellingPrice: s?.sellingPrice != null ? String(s.sellingPrice) : '',
  });
  const request = useAction(() =>
    api.requestProduct(
      {
        name: f.name,
        primaryUom: f.primaryUom,
        gstRate: f.gstRate === '' ? undefined : Number(f.gstRate),
        hsnCode: f.hsnCode,
        shortCode: f.shortCode,
        group: f.group,
        purchaseRate: num(f.purchaseRate),
        sellingPrice: num(f.sellingPrice),
        source: { scanId, lineNo: line.line.lineNo },
      },
      actor.id,
    ),
  );
  const field = (label: string, el: ReactNode, hint?: string) => (
    <label className="block">
      <span className="label">{label}</span>
      {el}
      {hint && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}
    </label>
  );
  return (
    <Modal
      open
      onClose={onClose}
      title="Create as new product"
      subtitle={`From line ${line.line.lineNo}: “${line.line.raw}”. It goes to purchase or the supervisor for approval; it isn’t a product until then.`}
      footer={
        <>
          <Button variant="secondary" offline="ok" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={request.isPending}
            onClick={() => request.mutate(undefined, { onSuccess: (r) => (toast.success(`${r.requestNo} sent for approval: ${r.name}.`), onClose()) })}
          >
            <PackagePlus className="h-4 w-4" /> Ask for approval
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2">{field('Product name', <input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus />)}</div>
        {field(
          'Unit',
          <select className="input" value={f.primaryUom} onChange={(e) => setF({ ...f, primaryUom: e.target.value as typeof f.primaryUom })}>
            {['Nos', 'Pack', 'Kg', 'Ltr'].map((u) => (
              <option key={u}>{u}</option>
            ))}
          </select>,
          'Kg and Ltr allow 3 decimals; Nos and Pack are whole units.',
        )}
        {field(
          'Group',
          <>
            <input className="input" list="product-groups" value={f.group} onChange={(e) => setF({ ...f, group: e.target.value })} />
            <datalist id="product-groups">
              {groups.map((g) => (
                <option key={g} value={g} />
              ))}
            </datalist>
          </>,
        )}
        {field(
          'GST rate',
          <select className="input" value={f.gstRate} onChange={(e) => setF({ ...f, gstRate: e.target.value })}>
            <option value="">Choose…</option>
            {GST_RATES.map((r) => (
              <option key={r} value={r}>
                {r}%
              </option>
            ))}
          </select>,
          s ? `GST and HSN ${s.taxFrom}.` : undefined,
        )}
        {field('HSN code', <input className="input font-mono" inputMode="numeric" value={f.hsnCode} onChange={(e) => setF({ ...f, hsnCode: e.target.value })} placeholder="4, 6 or 8 digits" />)}
        {field('3-letter code (optional)', <input className="input font-mono uppercase" maxLength={3} value={f.shortCode} onChange={(e) => setF({ ...f, shortCode: e.target.value.toUpperCase() })} />, 'Must be unused.')}
        {kind === 'SUPPLIER_BILL'
          ? field('Purchase rate (₹)', <input type="number" min={0} step="0.01" className="input text-right" value={f.purchaseRate} onChange={(e) => setF({ ...f, purchaseRate: e.target.value })} />)
          : field('Selling price (₹, optional)', <input type="number" min={0} step="0.01" className="input text-right" value={f.sellingPrice} onChange={(e) => setF({ ...f, sellingPrice: e.target.value })} />, 'The approver sets the cost and the Cash & Carry price.')}
      </div>
    </Modal>
  );
}
