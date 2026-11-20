// F (point 13): reviewing a scanned document before anything is saved. The original sits beside what
// was read; each line shows the product the engine matched, how sure it is and why. Lines below the
// confidence threshold, unknown products, quantities it couldn't convert and (bills) lines not on the
// receiving note must be settled by a person: choose the product (searchable, keyboard-first), ask for
// a new product, fix the quantity, or leave the line off with a reason. Confirming creates a DRAFT order
// (billing reviews and submits it in order entry) or the supplier bill (through the 3-way check).
// Live, document-scan-service reads the upload by itself: the screen waits while it is being read, and offers to read it
// again when it could not be read.
import { useKeys } from '../../keyboard/useKeys';
import { AlertTriangle, ArrowLeft, Ban, CheckCircle2, ExternalLink, FilePlus2, FileCheck2, Info, Loader2, PackagePlus, RefreshCw, Trash2, Undo2 } from 'lucide-react';
import { useCallback, useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';

import type { ScanDetailView } from '../../api/scanViews';
import { Combobox, tokenMatch } from '../../components/Combobox';
import { Badge, MappedBadge, Button, CodeChip, DateField, EmptyState, Modal, NumberInput, PageHeader, Segmented, Select, SkeletonTable, SuggestInput, Table, TBody, TD, TH, THead, TR, cx, type Tone, TableScroll } from '../../components/ui';
import { useActor } from '../../hooks/useActor';
import { useAction, useBillPreview, useCustomer, useCustomerPicker, useGodowns, useItems, useProductGroups, useScan, type BillCheckView } from '../../hooks/useApi';
import { useDebouncedValue } from '../../hooks/useDebounce';
import { useSupplierRecord, useSupplierSearch } from '../../hooks/usePurchaseLists';
import { useScanActions } from '../../hooks/useScanActions';
import { countOf, formatDate, formatDateTime, formatINR, formatQty } from '../../lib/format';
import { shortGodown, usableGodowns } from '../../lib/godown';
import { rankItems } from '../../domain/lookups';
import { LINE_STATE_LABEL, SCAN_DESK, type LineAnalysis, type LineState, type ProductSuggestion, type ScanOverrides } from '../../domain/scan';
import { GST_RATES } from '../../domain/schemas';
import type { ItemView } from '../../domain/views';
import { askNote } from '../../store/noteDialog';
import { toast } from '../../store/toast';
import type { PaymentMode, PriceLevel, ScanKind } from '../../types';
import { loadDraftIntoEntry } from '../billing/OrderDetail';
import { ScanStatusBadge } from './ScanDesk';

const STATE_TONE: Record<LineState, Tone> = { MATCHED: 'emerald', NEEDS_CHOICE: 'amber', UNMATCHED: 'rose', PENDING_PRODUCT: 'violet', QTY_PROBLEM: 'amber', NOT_ON_PO: 'rose' };
const PRICE_LEVELS: PriceLevel[] = ['Cash & Carry', 'INSTITUTIONAL', 'Retail'];
const PRICE_LEVEL_OPTIONS = PRICE_LEVELS.map((p) => ({ value: p, label: p === 'INSTITUTIONAL' ? 'Institutional' : p }));
const UNIT_OPTIONS = ['Nos', 'Pack', 'Kg', 'Ltr'].map((u) => ({ value: u, label: u }));
/** "Choose…" first (no rate yet), then every GST rate. */
const GST_OPTIONS = [{ value: '', label: 'Choose…' }, ...GST_RATES.map((r) => ({ value: String(r), label: `${r}%` }))];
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
            <span className="min-w-0 break-words">{i.name}</span>
          </span>
          {cand.has(i.id) && <span className="shrink-0 text-[11px] font-semibold text-slate-500">{pct(cand.get(i.id)!)}</span>}
        </span>
      )}
    />
  );
}

/**
 * The original's address: the file is fetched with the book's header (an
 * <img> or <object> cannot send it, and the server forbids framing) and shown from a blob address, freed on leaving.
 */
function useOriginalUrl(scan: ScanDetailView): { url: string | null; failed: string | null } {
  const [state, setState] = useState<{ url: string | null; failed: string | null }>({ url: null, failed: null });
  useEffect(() => {
    const ctl = new AbortController();
    let made: string | null = null;
    void import('../../api/billingLive')
      .then((m) => m.getDocumentFile(scan.id, ctl.signal))
      .then(({ blob }) => {
        made = URL.createObjectURL(blob);
        setState({ url: made, failed: null });
      })
      .catch((e: Error) => {
        if (!ctl.signal.aborted) setState({ url: null, failed: e.message });
      });
    return () => {
      ctl.abort();
      if (made) URL.revokeObjectURL(made);
    };
  }, [scan.id]);
  return state;
}

function Original({ scan }: { scan: ScanDetailView }) {
  const isPdf = scan.file.mimeType === 'application/pdf';
  const { url, failed } = useOriginalUrl(scan);
  const download = !!url && (url.startsWith('data:') || url.startsWith('blob:'));
  return (
    <div className="card overflow-hidden xl:sticky xl:top-20">
      <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2.5">
        <span className="text-sm font-semibold text-slate-900">Original</span>
        {/* Browsers refuse to open a data URL in a new tab, so an uploaded original is downloaded instead. */}
        {url && (
          <a
            href={url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:underline [@media(pointer:coarse)]:min-h-[44px]"
            download={download ? (url.startsWith('data:') ? scan.file.name.replace(/\.(png|webp)$/i, '.jpg') : scan.file.name) : undefined}
          >
            {download ? 'Download original' : 'Open full size'} <ExternalLink className="h-3.5 w-3.5" />
          </a>
        )}
      </div>
      {!url ? (
        failed ? (
          <p className="flex h-40 items-center justify-center bg-slate-50 px-4 text-center text-sm text-slate-600" role="alert">
            The original could not be shown: {failed}
          </p>
        ) : (
          <div role="status" className="h-64 animate-pulse bg-slate-100 motion-reduce:animate-none xl:h-[60vh]">
            <span className="sr-only">Loading the original…</span>
          </div>
        )
      ) : isPdf ? (
        <object data={url} type="application/pdf" className="h-[70vh] w-full" aria-label={scan.file.name}>
          <p className="p-4 text-sm text-slate-600">This browser can’t show the PDF here; download it.</p>
        </object>
      ) : (
        <img src={url} alt={`Scanned ${scan.fileName}`} className="max-h-[50vh] w-full bg-slate-50 object-contain xl:max-h-[75vh]" />
      )}
      <div className="border-t border-slate-100 px-4 py-2 text-xs text-slate-600 [overflow-wrap:anywhere]">
        {scan.fileName}
        {scan.extraction.reader.name && ` · read by ${scan.extraction.reader.name}`}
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
  const scanActions = useScanActions();
  const isOrder = kind === 'CUSTOMER_ORDER';
  const fieldId = useId();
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
  const { data: godowns = [] } = useGodowns();
  const a = scan?.analysis;
  // The party picker searches the server as the person types (issue 11: it loaded every customer or supplier); the chosen
  // party is read on its own, for its label and, on an order, its credit limit
  const [partyText, setPartyText] = useState('');
  const partyQuery = useDebouncedValue(partyText);
  const { data: customerMatches } = useCustomerPicker(partyQuery, isOrder);
  const supplierMatches = useSupplierSearch(partyQuery, !isOrder);
  const matchedPartyId = a?.party.partyId ?? null;
  const { data: customerRecord } = useCustomer(isOrder ? matchedPartyId : null);
  const { data: supplierRecord } = useSupplierRecord(isOrder ? null : matchedPartyId);
  // Open for review: read (or read badly). A document still being read waits; one that could not be read can be read
  // again or discarded.
  const open = !!scan && (scan.status === 'READ' || scan.status === 'NEEDS_REVIEW' || scan.status === 'UNREADABLE');
  const canAct = open && actor.heldCan(SCAN_DESK[kind]);
  const customer = isOrder && matchedPartyId && customerRecord?.id === matchedPartyId ? customerRecord : undefined;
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
          else if (isOrder && !godownId) block = 'choose the godown';
        }
        return { l, qty, rate, godownId, skip, item, block };
      }),
    [a, edits, skipped, items, open, isOrder],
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
  // The 3-way check (POST /payables/bills/preview): the same check the bill will go through, nothing saved
  const { data: check, error: checkError } = useBillPreview(bill && bill.lines.length > 0 && bill.grnIds.length > 0 && bill.billDate ? { ...bill, supplierBillNo: bill.supplierBillNo || '—' } : null);

  const leftOff = rows.filter((r) => r.skip).map((r) => ({ lineNo: r.l.line.lineNo, reason: r.skip }));
  const toOrder = useAction(() =>
    scanActions.toOrder(
      id!,
      {
        customerId: a!.party.partyId!,
        priceLevel: a!.priceLevel,
        deliveryRequired,
        paymentMode,
        lines: used.map((r) => ({ lineNo: r.l.line.lineNo, itemId: r.l.itemId!, godownId: r.godownId!, quantity: r.qty!, unitPrice: r.rate! })),
        skipped: leftOff,
      },
      actor.id,
    ),
  );
  const toBill = useAction(() => scanActions.toBill(id!, { bill: bill!, lineMap: used.map((r) => ({ lineNo: r.l.line.lineNo, poLineId: r.l.poLineId! })), skipped: leftOff }, actor.id));
  const discard = useAction((note: string) => scanActions.discard(id!, note, actor.id));
  const readAgain = useAction(() => scanActions.readAgain(id!));

  const blocked = !canAct || partyMissing || blockers.length > 0 || used.length === 0 || (!isOrder && (!head?.no.trim() || !head?.date || !!a?.duplicateOf || !check || !!checkError));
  const scanNo = scan?.scanNo ?? '';
  const confirm = useCallback(() => {
    // F4 on a scan already confirmed or discarded: say so, rather than nothing happening
    if (!open) {
      toast.info(`${scanNo || 'This scan'} is already done: there is nothing to confirm.`, { key: 'scan-confirm' });
      return;
    }
    if (blocked || toOrder.isPending || toBill.isPending) return;
    if (isOrder)
      toOrder.mutate(undefined, {
        onSuccess: async (r) => {
          try {
            loadDraftIntoEntry(await scanActions.loadOrder(r.orderId));
            toast.success(`${scanNo} confirmed: draft ${r.orderNo} is open in order entry. Review it and submit to the godown (F4).`);
            navigate('/billing/new');
          } catch {
            toast.success(`${scanNo} confirmed: draft ${r.orderNo} saved. Open it from the orders list to submit it.`);
            navigate(`/billing/orders?open=${r.orderId}`);
          }
        },
      });
    else
      toBill.mutate(undefined, {
        onSuccess: (r) => {
          toast[r.billStatus === 'AWAITING_ACCEPTANCE' ? 'warning' : 'success'](
            `${scanNo} confirmed: ${r.billRef} entered${r.billStatus === 'AWAITING_ACCEPTANCE' ? '; differences wait for the supervisor' : r.billStatus === 'NOTED' ? ' with your note on the differences' : ': matches the PO and receipts'}.`,
          );
        },
      });
  }, [open, blocked, isOrder, toOrder, toBill, navigate, scanActions, scanNo]);

  // Keyboard-first: F4 confirms, as in order entry (keyboard/keys.ts scanConfirm). Through the key engine, so it wins over
  // the shell's F4 (Contra) here and an open dialog blocks it.
  useKeys('Scanned document', [{ id: 'scanConfirm', run: () => confirm() }]);

  if (error && !scan) return <EmptyState icon={<Ban className="h-7 w-7" />} title="Scanned document not found" hint={error.message} action={<Link to={BASE[kind]}>Back to scans</Link>} />;
  if (!scan || !a || !head)
    return (
      <div className="space-y-5" role="status" aria-busy="true">
        <span className="sr-only">Opening the scanned document…</span>
        <div aria-hidden className="space-y-2">
          <span className="block h-3 w-40 animate-pulse rounded bg-slate-200/80 motion-reduce:animate-none" />
          <span className="block h-7 w-72 max-w-full animate-pulse rounded bg-slate-200/80 motion-reduce:animate-none" />
        </div>
        <div aria-hidden className="grid gap-5 xl:grid-cols-[340px_minmax(0,1fr)] 2xl:grid-cols-[420px_minmax(0,1fr)]">
          <div className="card h-64 animate-pulse bg-slate-100 motion-reduce:animate-none xl:h-[60vh]" />
          <SkeletonTable columns={5} rows={8} widths={[2.4, 1, 1, 1, 1.2]} tableOnly label="Reading the lines…" />
        </div>
      </div>
    );

  const askSkip = async (l: LineAnalysis) => {
    const note = await askNote({ title: `Leave line ${l.line.lineNo} off?`, message: `“${l.line.raw}” will not be on the ${isOrder ? 'order' : 'bill'}. Say why (kept with the scan).`, label: 'Reason', confirmLabel: 'Leave it off', tone: 'warning', placeholder: isOrder ? 'Not stocked; told the customer' : 'Not ordered; returned to the supplier' });
    if (note) setSkipped((s) => ({ ...s, [l.line.lineNo]: note }));
  };
  const askDiscard = async () => {
    const note = await askNote({ title: `Discard ${scan.scanNo}?`, message: 'Nothing was created from it; the scan stays in the list as discarded.', label: 'Reason', confirmLabel: 'Discard', tone: 'danger' });
    if (note) discard.mutate(note, { onSuccess: () => toast.info(`${scan.scanNo} discarded.`) });
  };

  const customerParty = (c: { id: string; name: string; code: string; area: string; phone: string }) => ({ id: c.id, label: c.name, sub: `${c.code} · ${c.area} · ${c.phone}` });
  const supplierParty = (s: { id: string; name: string; code: string; gstin: string }) => ({ id: s.id, label: s.name, sub: `${s.code} · ${s.gstin}` });
  const parties = isOrder ? (customerMatches?.rows ?? []).map(customerParty) : supplierMatches.rows.map(supplierParty);
  const party = !matchedPartyId ? null : isOrder ? (customer ? customerParty(customer) : null) : supplierRecord?.id === matchedPartyId ? supplierParty(supplierRecord) : null;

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
      {scan.status === 'READING' && (
        <div className="flex items-start gap-3 rounded-xl border border-violet-200 bg-violet-50 px-4 py-3 text-sm text-violet-900" role="status">
          <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin" />
          <span>
            <b>Being read.</b> The server is reading the document; this page fills in by itself in a few seconds.{scan.readError && ` ${scan.readError}`}
          </span>
        </div>
      )}
      {scan.status === 'UNREADABLE' && (
        <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900" role="alert">
          <span className="flex min-w-0 items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              <b>This document could not be read.</b> {scan.readError ?? ''} Read it again, or discard it and scan a clearer photo.
            </span>
          </span>
          {canAct && (
            <Button size="sm" variant="secondary" offline="pause" busy={readAgain.isPending} busyLabel="Asking…" onClick={() => readAgain.mutate(undefined, { onSuccess: () => toast.info(`${scan.scanNo}: reading it again.`) })}>
              <RefreshCw className="h-4 w-4" /> Read again
            </Button>
          )}
        </div>
      )}

      <div className="grid gap-5 xl:grid-cols-[340px_minmax(0,1fr)] 2xl:grid-cols-[420px_minmax(0,1fr)]">
        <Original scan={scan} />

        <div className="min-w-0 space-y-4">
          {!open && scan.status !== 'READING' && <Outcome scan={scan} items={items} />}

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
                    onQueryChange={setPartyText}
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
                {/* The label beside the field, not round it: a click in the open list must not reach the field again */}
                <div>
                  <label htmlFor={`${fieldId}-price-level`} className="label">
                    Price level
                  </label>
                  <Select id={`${fieldId}-price-level`} className="w-44" value={a.priceLevel ?? 'Cash & Carry'} onChange={(v) => setPriceLevel(v as PriceLevel)} options={PRICE_LEVEL_OPTIONS} />
                </div>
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
                <div>
                  <label htmlFor={`${fieldId}-bill-date`} className="label">
                    Bill date
                  </label>
                  <DateField id={`${fieldId}-bill-date`} value={head.date} onChange={(date) => setHead({ ...head, date })} />
                </div>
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
          <TableScroll label="Scanned lines" className="card">
            <Table className="min-w-[760px]">
              <THead tint="order">
                <TH>#</TH>
                <TH>As written → product</TH>
                <TH align="right">Qty</TH>
                <TH align="right">{isOrder ? 'Rate' : 'Billed rate'}</TH>
                {isOrder ? <TH>Godown</TH> : <TH>PO line</TH>}
              </THead>
              <TBody>
                {rows.map(({ l, qty, rate, godownId, skip, item, block }) => {
                  const lineNo = l.line.lineNo;
                  const e = edits[lineNo] ?? {};
                  const setEdit = (p: LineEdit) => setEdits((x) => ({ ...x, [lineNo]: { ...x[lineNo], ...p } }));
                  return (
                    // An entry row: a line left off is grey, one still to settle keeps its alert tint (no hover over either)
                    <TR key={lineNo} hover={false} muted={!!skip} className={cx('align-top', skip ? 'bg-slate-50' : block && 'tint-alert')}>
                      <TD className="font-mono text-xs">{lineNo}</TD>
                      <TD>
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
                              <Button size="sm" variant="ghost" offline="ok" onClick={() => setSkipped(({ [lineNo]: _, ...rest }) => rest)} tooltip="Put the line back">
                                <Undo2 className="h-4 w-4" /> Put back
                              </Button>
                            ) : (
                              <>
                                {(l.state === 'UNMATCHED' || l.state === 'NEEDS_CHOICE') && (!l.request || l.request.status === 'REJECTED') && (
                                  <Button size="sm" variant="secondary" offline="pause" onClick={() => setNewFor(l)} tooltip="Create as new product (needs approval)">
                                    <PackagePlus className="h-4 w-4" /> New product
                                  </Button>
                                )}
                                <Button size="sm" variant="ghost" offline="ok" onClick={() => void askSkip(l)} tooltip="Leave this line off">
                                  <Trash2 className="h-4 w-4" /> Leave off
                                </Button>
                              </>
                            )}
                          </div>
                        )}
                      </TD>
                      <TD align="right">
                        {!skip && (
                          <>
                            {canAct ? (
                              <NumberInput
                                min={0}
                                step="any"
                                className={cx('w-20 text-right', (l.qtyProblem && e.qty === undefined) || (!isOrder && l.expectedQty != null && qty !== l.expectedQty) ? 'border-amber-400 bg-amber-50' : '')}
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
                      </TD>
                      <TD align="right">
                        {!skip && (
                          <>
                            {canAct ? (
                              <NumberInput
                                min={0}
                                step="0.01"
                                className={cx('w-24 text-right', l.rateNote ? 'border-amber-400 bg-amber-50' : '')}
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
                      </TD>
                      <TD>
                        {!skip &&
                          (isOrder ? (
                            item && canAct ? (
                              // Each usable godown with what this item has there
                              <Select
                                className="w-32"
                                value={godownId ?? ''}
                                onChange={(v) => setEdit({ godownId: v })}
                                ariaLabel={`Line ${lineNo} godown`}
                                options={usableGodowns(godowns, [godownId]).map((g) => ({ value: g.id, label: `${shortGodown(g.name)} (${formatQty(item.stock.find((s) => s.godownId === g.id)?.available ?? 0, item.uomPrecision)})` }))}
                              />
                            ) : (
                              <span className="text-xs text-slate-500">{godownId ? shortGodown(godowns.find((g) => g.id === godownId)?.name ?? '') : '—'}</span>
                            )
                          ) : (
                            <span className="font-mono text-xs text-slate-600">{l.poNo ?? '—'}</span>
                          ))}
                      </TD>
                    </TR>
                  );
                })}
              </TBody>
            </Table>
          </TableScroll>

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
                    ? `${countOf(used.length, 'line')} go on a draft order at ${a.priceLevel} prices; ${rows.filter((r) => r.skip).length} left off. Nothing is reserved until you submit the draft.`
                    : `${countOf(used.length, 'line')} billed against ${a.grn?.nos.join(', ') || '—'}; ${rows.filter((r) => r.skip).length} left off.`}{' '}
                  <span className="kbd">F4</span> confirms.
                </p>
                <div className="flex flex-wrap justify-end gap-2">
                  <Button variant="secondary" offline="pause" disabled={toOrder.isPending || toBill.isPending} busy={discard.isPending} busyLabel="Discarding…" onClick={() => void askDiscard()}>
                    <Ban className="h-4 w-4" /> Discard
                  </Button>
                  <Button disabled={blocked || discard.isPending} busy={toOrder.isPending || toBill.isPending} busyLabel={isOrder ? 'Creating the draft…' : 'Entering the bill…'} onClick={confirm}>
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
  scan: ScanDetailView;
  check: BillCheckView | undefined;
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
                <AlertTriangle className="h-4 w-4" /> 3-way check: {countOf(check.flags.length, 'difference')}, {formatINR(check.total - check.expectedTotal)} vs PO × accepted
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
function Outcome({ scan, items }: { scan: ScanDetailView; items: ItemView[] }) {
  const name = (id: string | null) => items.find((i) => i.id === id)?.name ?? '—';
  const HOW: Record<string, { label: string; tone: Tone }> = { AUTO: { label: 'as read', tone: 'emerald' }, PERSON: { label: 'chosen on review', tone: 'indigo' }, SKIPPED: { label: 'left off', tone: 'slate' } };
  return (
    <section className={cx('card p-4', scan.status === 'DISCARDED' ? '' : 'tint-order')}>
      {scan.status === 'DISCARDED' ? (
        <p className="text-sm text-slate-700">
          Discarded{scan.discardedBy && <> by <b>{scan.discardedBy}</b></>}: {scan.discardReason}
        </p>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span>
              Confirmed{scan.confirmedBy && <> by <b>{scan.confirmedBy}</b></>} {scan.confirmedAt && `on ${formatDateTime(scan.confirmedAt)}`}; scanned{scan.scannedBy && ` by ${scan.scannedBy}`} on {formatDate(scan.scannedAt)}.
            </span>
            {scan.created && (
              <Link to={scan.created.kind === 'ORDER' ? `/billing/orders?open=${scan.created.id}` : `/purchase/bills?bill=${scan.created.id}`} className="inline-flex items-center gap-1 font-mono text-sm font-semibold text-brand-700 hover:underline">
                {scan.created.no ?? (scan.created.kind === 'ORDER' ? 'Open the draft order' : 'Open the supplier bill')} <ExternalLink className="h-3.5 w-3.5" />
              </Link>
            )}
          </div>
          <ul className="mt-3 space-y-1 text-xs">
            {scan.conversion.map((c) => (
              <li key={c.lineNo} className="flex flex-wrap items-center gap-2">
                <span className="font-mono">#{c.lineNo}</span>
                <MappedBadge map={HOW} value={c.how} />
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
  const scanActions = useScanActions();
  const request = useAction(() =>
    scanActions.requestProduct(
      {
        name: f.name.trim(),
        primaryUom: f.primaryUom,
        gstRate: Number(f.gstRate),
        hsnCode: f.hsnCode.trim(),
        shortCode: f.shortCode.trim() || null,
        group: f.group.trim(),
        purchaseRate: num(f.purchaseRate),
        sellingPrice: num(f.sellingPrice),
        source: { documentId: scanId, lineNo: line.line.lineNo },
      },
      actor.id,
    ),
  );
  // What the service checks first: a name of 3 or more letters, a GST rate, an HSN of 4, 6 or 8 digits, and a group
  const incomplete = f.name.trim().length < 3 || f.gstRate === '' || !/^(\d{4}|\d{6}|\d{8})$/.test(f.hsnCode.trim()) || !f.group.trim() || (f.shortCode.trim() !== '' && !/^[A-Za-z]{3}$/.test(f.shortCode.trim()));
  const ids = useId();
  // A field round its control; a dropdown or a suggestion box (htmlFor) has its label beside it instead, so a click in its
  // open list never reaches the field again
  const field = (label: string, el: ReactNode, hint?: string, htmlFor?: string) =>
    htmlFor ? (
      <div className="block">
        <label htmlFor={htmlFor} className="label">
          {label}
        </label>
        {el}
        {hint && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}
      </div>
    ) : (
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
            offline="pause"
            disabled={incomplete}
            busy={request.isPending}
            busyLabel="Sending…"
            tooltip={incomplete ? 'Name, GST rate, HSN code (4, 6 or 8 digits) and group are needed' : undefined}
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
          <Select id={`${ids}-unit`} value={f.primaryUom} onChange={(v) => setF({ ...f, primaryUom: v as typeof f.primaryUom })} options={UNIT_OPTIONS} />,
          'Kg and Ltr allow 3 decimals; Nos and Pack are whole units.',
          `${ids}-unit`,
        )}
        {field(
          'Group',
          // Any group may be typed; the ones already used are offered as you type
          <SuggestInput id={`${ids}-group`} value={f.group} onChange={(group) => setF({ ...f, group })} suggestions={groups} />,
          undefined,
          `${ids}-group`,
        )}
        {field(
          'GST rate',
          <Select id={`${ids}-gst`} value={f.gstRate} onChange={(gstRate) => setF({ ...f, gstRate })} options={GST_OPTIONS} />,
          s ? `GST and HSN ${s.taxFrom}.` : undefined,
          `${ids}-gst`,
        )}
        {field('HSN code', <input className="input font-mono" inputMode="numeric" value={f.hsnCode} onChange={(e) => setF({ ...f, hsnCode: e.target.value })} placeholder="4, 6 or 8 digits" />)}
        {field('3-letter code (optional)', <input className="input font-mono uppercase" maxLength={3} value={f.shortCode} onChange={(e) => setF({ ...f, shortCode: e.target.value.toUpperCase() })} />, 'Must be unused.')}
        {kind === 'SUPPLIER_BILL'
          ? field('Purchase rate (₹)', <NumberInput min={0} step="0.01" className="text-right" value={f.purchaseRate} onChange={(e) => setF({ ...f, purchaseRate: e.target.value })} />)
          : field('Selling price (₹, optional)', <NumberInput min={0} step="0.01" className="text-right" value={f.sellingPrice} onChange={(e) => setF({ ...f, sellingPrice: e.target.value })} />, 'The approver sets the cost and the Cash & Carry price.')}
      </div>
    </Modal>
  );
}
