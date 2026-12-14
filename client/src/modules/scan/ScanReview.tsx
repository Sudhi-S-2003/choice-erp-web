// F (point 13): reviewing a scanned document before anything is saved. The original sits beside what
// was read; each line shows the product the engine matched, how sure it is and why. Lines below the
// confidence threshold, unknown products, quantities it couldn't convert and (bills) lines not on the
// receiving note must be settled by a person: choose the product (searchable, keyboard-first), ask for
// a new product, fix the quantity, or leave the line off with a reason. Confirming creates a DRAFT order
// (billing reviews and submits it in order entry) or the supplier bill (through the 3-way check).
// Live, document-scan-service reads the upload by itself: the screen waits while it is being read, and offers to read it
// again when it could not be read.
import { useKeys } from '../../keyboard/useKeys';
import { AlertTriangle, ArrowLeft, Ban, CheckCircle2, ExternalLink, FilePlus2, FileCheck2, Info, Link2, Loader2, PackagePlus, RefreshCw, Trash2, Undo2 } from 'lucide-react';
import { useCallback, useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';

import type { ScanDetailView } from '../../api/scanViews';
import { Combobox, tokenMatch } from '../../components/Combobox';
import { SearchedSelect } from '../../components/MasterPicker';
import { moreMatches, SearchSelect } from '../../components/SearchSelect';
import { rankedItemChoices } from '../../components/ItemSearchField';
import { Badge, MappedBadge, Button, DateField, EmptyState, ErrorBox, Modal, NumberInput, PageHeader, Segmented, Select, SkeletonTable, Table, TBody, TD, TextArea, TH, THead, TR, cx, type Tone, TableScroll } from '../../components/ui';
import { useActor } from '../../hooks/useActor';
import { useAction, useBillPreview, useCustomer, useCustomerPicker, useGodowns, useItemPicker, useItemViews, useScan, type BillCheckView } from '../../hooks/useApi';
import { useAppMutation } from '../../hooks/useAppMutation';
import { useDebouncedValue } from '../../hooks/useDebounce';
import { useProductGroupOptions, useProductUnitOptions } from '../../hooks/useProductLists';
import { useSupplierRecord, useSupplierSearch } from '../../hooks/usePurchaseLists';
import { useScanActions } from '../../hooks/useScanActions';
import { countOf, formatINR, formatQty } from '../../lib/format';
import { formatRate, PURCHASE_RATE_STEP, purchaseRateOf, purchaseRateProblem, rateOf, rateProblem, RATE_STEP } from '../../lib/rate';
import { isPhone } from '../../lib/documentPdf';
import { formatBusinessDate, formatInstant } from '../../lib/time';
import { shortGodown, usableGodowns } from '../../lib/godown';
import { LINE_STATE_LABEL, SCAN_DESK, type LineAnalysis, type LineState, type ProductSuggestion, type ScanOverrides } from '../../domain/scan';
import { GST_RATES } from '../../domain/schemas';
import type { ItemView } from '../../domain/views';
import { askNote } from '../../store/noteDialog';
import { confirmFinal } from '../../store/confirm';
import { billEntryReview } from '../purchase/finalReviews';
import { toast } from '../../store/toast';
import type { PaymentMode, PriceLevel, ScanKind } from '../../types';
import { loadDraftIntoEntry } from '../billing/OrderDetail';
import { ScanStatusBadge } from './ScanDesk';
import { LinkExistingDialog } from './LinkExisting';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { CostRuleQuestions } from '../purchase/CostRuleQuestions';
import { costRuleRefusal, costRulesReady, mergeQuestions, type BillCostQuestion, type CostChoice, type CostChoices } from '../../domain/costRule';
import { useLevelName, usePriceLevels } from '../../hooks/usePriceLevels';
import { numberOr } from '../../lib/docNo';

/** No cost-rule question yet: a stable empty list. */
const NO_QUESTIONS: BillCostQuestion[] = [];
/** No item ids: a stable empty list. */
const NO_IDS: string[] = [];

const STATE_TONE: Record<LineState, Tone> = { MATCHED: 'emerald', NEEDS_CHOICE: 'amber', UNMATCHED: 'rose', PENDING_PRODUCT: 'violet', QTY_PROBLEM: 'amber', NOT_ON_PO: 'rose' };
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

/**
 * The product picker: the engine's candidates first (each read by id once the list opens), then the catalogue searched on
 * the server by code, name or SKU as you type (29 Nov 2026: it filtered the whole catalogue, read into the browser).
 */
function ProductPicker({ line, value, name, onPick }: { line: LineAnalysis; value: string | null; name?: string; onPick: (id: string) => void }) {
  // null until the list first opens: nothing is asked before someone looks
  const [text, setText] = useState<string | null>(null);
  const term = (text ?? '').trim();
  const found = useItemPicker(term, {}, term !== '');
  const candidateIds = useMemo(() => (text === null ? NO_IDS : line.candidates.map((c) => c.itemId)), [text, line.candidates]);
  const candidates = useItemViews(candidateIds);
  const options = useMemo(() => {
    const rows = term ? (found.data?.rows ?? []) : line.candidates.flatMap((c) => candidates.items.get(c.itemId) ?? []);
    return rankedItemChoices(rows, line.candidates);
  }, [term, found.data, line.candidates, candidates.items]);
  return (
    <SearchSelect
      value={value ?? ''}
      onChange={onPick}
      options={options}
      search
      onSearch={setText}
      loading={term ? found.isFetching : candidates.loading}
      more={term ? moreMatches(found.data?.rows.length ?? 0, found.data?.total, found.data?.capped) : undefined}
      selectedLabel={name}
      ariaLabel={`Product for line ${line.line.lineNo}`}
      placeholder="Search code, name or SKU…"
      searchPlaceholder="Code, name or SKU"
      className="min-w-[240px] flex-1"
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
        // A frame, not an <object>: the site's policy (sws.toml) allows no plug-in content
        isPhone() ? (
          <p className="p-4 text-sm text-slate-600">This browser can’t show the PDF here; download it.</p>
        ) : (
          <iframe title={scan.file.name} src={url} className="h-[70vh] w-full border-0" />
        )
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
  const { data: levels } = usePriceLevels(isOrder);
  const levelName = useLevelName();
  const levelOptions = useMemo(() => (levels ?? []).filter((l) => l.active).map((l) => ({ value: l.code, label: l.name })), [levels]);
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

  // The names of the products the lines and the outcome hold, each read by id (29 Nov 2026: the whole catalogue and every batch
  // were read for them before)
  const labelIds = useMemo(() => [...(scan?.analysis?.lines ?? []).flatMap((l) => (l.itemId ? [l.itemId] : [])), ...(scan?.conversion ?? []).flatMap((c) => (c.itemId ? [c.itemId] : []))], [scan]);
  const { items } = useItemViews(labelIds);
  const { data: godowns = [] } = useGodowns();
  const a = scan?.analysis;
  // The party picker searches the server as the person types (issue 11: it loaded every customer or supplier); the chosen
  // party is read on its own, for its label and, on an order, its credit limit
  const [partyText, setPartyText] = useState('');
  const partyQuery = useDebouncedValue(partyText);
  const customerSearch = useCustomerPicker(partyQuery, isOrder);
  // A supplier's last bill is still entered: deactivated ones are offered too, marked
  const supplierMatches = useSupplierSearch(partyQuery, !isOrder, true);
  const matchedPartyId = a?.party.partyId ?? null;
  const { data: customerRecord } = useCustomer(isOrder ? matchedPartyId : null);
  const { data: supplierRecord } = useSupplierRecord(isOrder ? null : matchedPartyId);
  // Open for review: read (or read badly). A document still being read waits; one that could not be read can be read
  // again or discarded.
  const open = !!scan && (scan.status === 'READ' || scan.status === 'NEEDS_REVIEW' || scan.status === 'UNREADABLE');
  const canAct = open && actor.heldCan(SCAN_DESK[kind]);
  // Web 0.1.0: link the scan to an order or bill keyed in already (POST /documents/:id/verify and /link)
  const [linking, setLinking] = useState(false);
  const mayLink = canAct && actor.can(DESK_ACCESS.scanVerifyLink);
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
        const rateWrong = e.rate === undefined ? null : isOrder ? rateProblem(e.rate) : purchaseRateProblem(e.rate);
        const rate = e.rate !== undefined ? (isOrder ? rateOf(e.rate) : purchaseRateOf(e.rate)) : l.rate;
        const godownId = e.godownId ?? l.godownId;
        const skip = skipped[l.line.lineNo];
        const item = l.itemId ? items.get(l.itemId) : undefined;
        let block: string | null = null;
        if (!skip && open) {
          if (l.state === 'PENDING_PRODUCT') block = `waits for ${l.request?.requestNo} to be approved — or leave it off`;
          else if (!l.itemId) block = 'choose the product, ask for a new one, or leave it off';
          else if (l.state === 'NEEDS_CHOICE') block = 'confirm or change the product';
          else if (l.state === 'NOT_ON_PO') block = 'not on the receiving note: leave it off';
          else if (qty == null || !(qty > 0)) block = 'enter the quantity';
          else if (item && Math.abs(Math.round(qty * 10 ** item.uomPrecision) - qty * 10 ** item.uomPrecision) > 1e-6) block = `quantity is in whole ${item.primaryUom}`;
          else if (rateWrong) block = rateWrong;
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
  // S3 A6: the lines the preview asks the cost rule of, with any the last check before converting added; AVERAGE until changed
  const [costChoices, setCostChoices] = useState<CostChoices>({});
  const [lateQuestions, setLateQuestions] = useState<BillCostQuestion[]>(NO_QUESTIONS);
  const costQuestions = useMemo(() => mergeQuestions(check?.costQuestions ?? NO_QUESTIONS, lateQuestions), [check, lateQuestions]);
  const lineName = (poLineId: string) => used.find((r) => r.l.poLineId === poLineId)?.item?.name ?? rows.find((r) => r.l.poLineId === poLineId)?.l.line.description ?? 'This line';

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
  // The bill goes through procurement's preview once more, then with each asked line's cost rule (hooks/useScanActions.ts)
  const toBill = useAction(
    () => scanActions.toBill(id!, { bill: bill!, lineMap: used.map((r) => ({ lineNo: r.l.line.lineNo, poLineId: r.l.poLineId! })), skipped: leftOff }, actor.id, { shown: costQuestions, choices: costChoices }),
    costRuleRefusal,
  );
  const discard = useAction((note: string) => scanActions.discard(id!, note, actor.id));
  const readAgain = useAction(() => scanActions.readAgain(id!));

  const blocked = !canAct || partyMissing || blockers.length > 0 || used.length === 0 || (!isOrder && (!head?.no.trim() || !head?.date || !!a?.duplicateOf || !check || !!checkError || !costRulesReady(costQuestions, costChoices)));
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
    else if (bill && check)
      // D2-50: the bill goes to Tally as a Purchase voucher, so the button and F4 open the review (after the checks above)
      // and only F or the review's button enters it. The scan service takes no request key: a scan already converted, and
      // the same supplier bill number, are refused
      void confirmFinal({
        ...billEntryReview({
          supplierName: supplierRecord?.id === bill.supplierId ? supplierRecord.name : 'the supplier',
          supplierBillNo: bill.supplierBillNo,
          billDate: bill.billDate,
          check,
          grnNos: a?.grn?.nos,
          lines: used.map((r) => ({ name: r.item?.name ?? r.l.line.description, qty: r.qty ?? 0, rate: r.rate ?? 0, gstRate: r.l.gstRate ?? 0, precision: r.item?.uomPrecision })),
        }),
        title: `Confirm ${scanNo} as supplier bill ${bill.supplierBillNo}?`,
        send: () =>
          toBill.mutateAsync(undefined, {
            onSuccess: (round) => {
              // The last check named a line that asks the cost rule: shown now, nothing entered
              if (round.kind === 'ask') {
                setLateQuestions(round.questions);
                toast.info("Say how this bill's rate applies to the lots below, then confirm again.", { key: 'scan-cost-rule' });
                return;
              }
              const r = round.result;
              toast[r.billStatus === 'AWAITING_ACCEPTANCE' ? 'warning' : 'success'](
                `${scanNo} confirmed: ${numberOr(r.billRef, 'bill')} entered${r.billStatus === 'AWAITING_ACCEPTANCE' ? '; differences wait for the supervisor' : r.billStatus === 'NOTED' ? ' with your note on the differences' : ': matches the PO and receipts'}.`,
              );
            },
          }),
      });
  }, [open, blocked, isOrder, toOrder, toBill, navigate, scanActions, scanNo, bill, check, supplierRecord, a, used]);
  const setCostChoice = useCallback((poLineId: string, c: CostChoice) => setCostChoices((xs) => ({ ...xs, [poLineId]: c })), []);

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
  const supplierParty = (s: { id: string; name: string; code: string; gstin: string; active: boolean }) => ({ id: s.id, label: `${s.name}${s.active ? '' : ' (inactive)'}`, sub: `${s.code} · ${s.gstin}` });
  const parties = isOrder ? (customerSearch.data?.rows ?? []).map(customerParty) : supplierMatches.rows.map(supplierParty);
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
                    source={isOrder ? customerSearch : undefined}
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
                  <Select id={`${fieldId}-price-level`} className="w-44" value={a.priceLevel ?? 'CASH_AND_CARRY'} onChange={(v) => setPriceLevel(v as PriceLevel)} options={levelOptions} />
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
                  <input className="input font-mono" value={head.no} maxLength={100} onChange={(e) => setHead({ ...head, no: e.target.value })} />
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
                                <ProductPicker line={l} value={l.itemId} name={item?.name} onPick={(itemId) => pick(lineNo, itemId)} />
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
                                {l.request.requestNo}: {l.request.status === 'PENDING' ? 'waiting for purchase or the supervisor' : l.request.status === 'REJECTED' ? `rejected — ${l.request.decisionNote}` : l.request.status === 'WITHDRAWN' ? 'withdrawn by the requester' : 'approved'}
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
                                {(l.state === 'UNMATCHED' || l.state === 'NEEDS_CHOICE') && (!l.request || l.request.status === 'REJECTED' || l.request.status === 'WITHDRAWN') && (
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
                                step={isOrder ? RATE_STEP : PURCHASE_RATE_STEP}
                                className={cx('w-24 text-right', l.rateNote ? 'border-amber-400 bg-amber-50' : '')}
                                value={e.rate ?? (l.rate ?? '')}
                                onChange={(x) => setEdit({ rate: x.target.value })}
                                aria-label={`Line ${lineNo} rate`}
                              />
                            ) : (
                              <span className="tabular-nums">{rate != null ? formatRate(rate) : '—'}</span>
                            )}
                            {!isOrder && l.expectedRate != null && <div className="text-xs text-slate-500">PO {formatRate(l.expectedRate)} · {l.gstRate}%</div>}
                            {open && l.rateNote && <div className="ml-auto max-w-[220px] text-xs text-amber-700">{l.rateNote}</div>}
                            {isOrder && l.line.rate != null && !l.rateNote && <div className="text-xs text-slate-500">written {formatRate(l.line.rate)}</div>}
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
            <BillCheck scan={scan} check={check} error={checkError as Error | null} head={head} setHead={setHead} canAct={canAct} costRules={{ questions: costQuestions, choices: costChoices, onChange: setCostChoice, nameOf: lineName }} />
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
                    ? `${countOf(used.length, 'line')} go on a draft order at ${levelName(a.priceLevel)} prices; ${rows.filter((r) => r.skip).length} left off. Nothing is reserved until you submit the draft.`
                    : `${countOf(used.length, 'line')} billed against ${a.grn?.nos.join(', ') || '—'}; ${rows.filter((r) => r.skip).length} left off.`}{' '}
                  <span className="kbd">F4</span> {isOrder ? 'confirms.' : 'opens the review before the bill is entered.'}
                </p>
                <div className="flex flex-wrap justify-end gap-2">
                  {mayLink && (
                    <Button variant="secondary" offline="pause" disabled={toOrder.isPending || toBill.isPending || discard.isPending} onClick={() => setLinking(true)}>
                      <Link2 className="h-4 w-4" /> Entered already? Link it
                    </Button>
                  )}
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
          {mayLink && <LinkExistingDialog scan={scan} open={linking} onClose={() => setLinking(false)} />}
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
  costRules,
}: {
  scan: ScanDetailView;
  check: BillCheckView | undefined;
  error: Error | null;
  head: { no: string; date: string; checkTotal: boolean; note: string };
  setHead: (h: { no: string; date: string; checkTotal: boolean; note: string }) => void;
  canAct: boolean;
  /** S3 A6: the lines that ask the cost rule (procurement's preview), the answers, and each line's name. */
  costRules: { questions: readonly BillCostQuestion[]; choices: CostChoices; onChange: (poLineId: string, c: CostChoice) => void; nameOf: (poLineId: string) => string };
}) {
  // The flagged lines' products, each read by id (the review's own lines read the same ones: one answer each)
  const flagIds = useMemo(() => (check?.flags ?? []).flatMap((f) => (f.itemId ? [f.itemId] : [])), [check]);
  const { items } = useItemViews(flagIds);
  const printed = scan.extraction.totals?.total;
  const name = (id: string | null) => (id ? items.get(id)?.name : undefined) ?? '';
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
            <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">{costRuleRefusal(error) ?? error.message}</p>
          ) : check && check.flags.length > 0 ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              <div className="flex items-center gap-2 font-semibold">
                <AlertTriangle className="h-4 w-4" /> 3-way check: {countOf(check.flags.length, 'difference')}, {formatINR(check.total - check.expectedTotal)} vs PO × accepted
              </div>
              <ul className="mt-1 list-disc pl-5 text-xs">
                {check.flags.map((f, i) => (
                  <li key={i}>
                    {f.kind === 'TOTAL' ? 'Bill total (printed)' : `${{ QTY: 'Quantity', RATE: 'Rate', TAX: 'GST rate' }[f.kind]} · ${name(f.itemId)}`}: expected {f.kind === 'TAX' ? `${f.expected}%` : f.kind === 'QTY' ? f.expected : (f.kind === 'RATE' ? formatRate : formatINR)(f.expected)}, billed{' '}
                    {f.kind === 'TAX' ? `${f.billed}%` : f.kind === 'QTY' ? f.billed : (f.kind === 'RATE' ? formatRate : formatINR)(f.billed)} ({f.amount >= 0 ? '+' : '−'}
                    {formatINR(Math.abs(f.amount))})
                  </li>
                ))}
              </ul>
              {canAct && (
                <label className="mt-2 block">
                  <span className="label text-amber-800">Your note on the differences (or leave it for the supervisor to accept)</span>
                  <TextArea minRows={2} value={head.note} onChange={(e) => setHead({ ...head, note: e.target.value })} placeholder="Price rise agreed by phone; drumsticks not ordered, returned" />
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
      {/* S3 A6: the cost-rule question, the same as Enter supplier bill; asked only of the lines procurement's preview marks */}
      {canAct && <CostRuleQuestions questions={costRules.questions} nameOf={costRules.nameOf} choices={costRules.choices} onChange={costRules.onChange} dim={false} />}
    </section>
  );
}

/** What was created from a converted scan (or why it was discarded), line by line. */
function Outcome({ scan, items }: { scan: ScanDetailView; items: ReadonlyMap<string, ItemView> }) {
  const name = (id: string | null) => (id ? items.get(id)?.name : undefined) ?? '—';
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
              Confirmed{scan.confirmedBy && <> by <b>{scan.confirmedBy}</b></>} {scan.confirmedAt && `on ${formatInstant(scan.confirmedAt)}`}; scanned{scan.scannedBy && ` by ${scan.scannedBy}`} on {formatBusinessDate(scan.scannedAt)}.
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
                {c.how === 'SKIPPED' ? <span className="text-slate-500">{c.note}</span> : <span>{name(c.itemId)} · {c.qty} @ {formatRate(c.rate ?? 0)}</span>}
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
  const s: ProductSuggestion | null = line.suggestion;
  const [f, setF] = useState({
    name: s?.name ?? line.line.description,
    unitId: s?.unitId ?? '',
    gstRate: String(s?.gstRate ?? ''),
    hsnCode: s?.hsnCode ?? '',
    shortCode: s?.shortCode ?? '',
    groupId: s?.groupId ?? '',
    newGroup: s?.groupIsNew ? s.group : '',
    purchaseRate: s?.purchaseRate != null ? String(s.purchaseRate) : '',
    sellingPrice: s?.sellingPrice != null ? String(s.sellingPrice) : '',
  });
  // A group the list does not have is asked for by its name (whoever keeps the lists adds it, or the approver chooses another)
  const [groupIsNew, setGroupIsNew] = useState(!!s?.groupIsNew);
  const [groupText, setGroupText] = useState<string | null>(null);
  const [unitText, setUnitText] = useState<string | null>(null);
  const groups = useProductGroupOptions(groupText ?? '', groupText !== null);
  const units = useProductUnitOptions(unitText ?? '', unitText !== null);
  const scanActions = useScanActions();
  const request = useAppMutation(
    () =>
      scanActions.requestProduct(
        {
          name: f.name.trim(),
          unitId: f.unitId,
          gstRate: Number(f.gstRate),
          hsnCode: f.hsnCode.trim(),
          shortCode: f.shortCode.trim() || null,
          ...(groupIsNew ? { newGroup: f.newGroup.trim() } : { groupId: f.groupId }),
          purchaseRate: purchaseRateOf(f.purchaseRate),
          sellingPrice: rateOf(f.sellingPrice),
          source: { documentId: scanId, lineNo: line.line.lineNo },
        },
        actor.id,
      ),
    { quietError: true, success: (r) => `${r.requestNo} sent for approval: ${r.name}.`, onSuccess: onClose },
  );
  // A supplier bill asks for the purchase rate, an order for the selling price
  const rateWrong = kind === 'SUPPLIER_BILL' ? purchaseRateProblem(f.purchaseRate) : rateProblem(f.sellingPrice);
  // What the service checks first: a name of 3 or more letters, a unit, a GST rate, an HSN of 4, 6 or 8 digits, and a group
  const incomplete = f.name.trim().length < 3 || !!rateWrong || !f.unitId || f.gstRate === '' || !/^(\d{4}|\d{6}|\d{8})$/.test(f.hsnCode.trim()) || !(groupIsNew ? f.newGroup.trim() : f.groupId) || (f.shortCode.trim() !== '' && !/^[A-Za-z]{3}$/.test(f.shortCode.trim()));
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
            tooltip={rateWrong ?? (incomplete ? 'Name, unit, GST rate, HSN code (4, 6 or 8 digits) and group are needed' : undefined)}
            onClick={() => request.mutate()}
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
          <SearchedSelect id={`${ids}-unit`} value={f.unitId} onChange={(unitId) => setF({ ...f, unitId })} found={units} onSearch={setUnitText} name={s?.unitId === f.unitId ? s.primaryUom : undefined} />,
          s && !s.unitId && line.line.unit ? `The document says “${line.line.unit}”, which is not on the unit list: choose one.` : undefined,
          `${ids}-unit`,
        )}
        <div>
          {groupIsNew
            ? field('Group to be added', <input className="input" value={f.newGroup} maxLength={60} onChange={(e) => setF({ ...f, newGroup: e.target.value })} />, 'Not on the list yet: the product waits until it is added, or the approver chooses another.')
            : field(
                'Group',
                <SearchedSelect id={`${ids}-group`} value={f.groupId} onChange={(groupId) => setF({ ...f, groupId })} found={groups} onSearch={setGroupText} name={s?.groupId === f.groupId ? s.group : undefined} />,
                undefined,
                `${ids}-group`,
              )}
          <label className="mt-1 flex items-center gap-2 text-xs text-slate-700 [@media(pointer:coarse)]:min-h-[48px]">
            <input type="checkbox" className="h-4 w-4" checked={groupIsNew} onChange={(e) => setGroupIsNew(e.target.checked)} />
            The group is not on the list
          </label>
        </div>
        {field(
          'GST rate',
          <Select id={`${ids}-gst`} value={f.gstRate} onChange={(gstRate) => setF({ ...f, gstRate })} options={GST_OPTIONS} />,
          s ? `GST and HSN ${s.taxFrom}.` : undefined,
          `${ids}-gst`,
        )}
        {field('HSN code', <input className="input font-mono" inputMode="numeric" value={f.hsnCode} onChange={(e) => setF({ ...f, hsnCode: e.target.value })} placeholder="4, 6 or 8 digits" />)}
        {field('3-letter code (optional)', <input className="input font-mono uppercase" maxLength={3} value={f.shortCode} onChange={(e) => setF({ ...f, shortCode: e.target.value.toUpperCase() })} />, 'Must be unused.')}
        {kind === 'SUPPLIER_BILL'
          ? field('Purchase rate (₹)', <NumberInput min={0} step={PURCHASE_RATE_STEP} className="text-right" value={f.purchaseRate} onChange={(e) => setF({ ...f, purchaseRate: e.target.value })} />, rateWrong ?? undefined)
          : field('Selling price (₹, optional)', <NumberInput min={0} step={RATE_STEP} className="text-right" value={f.sellingPrice} onChange={(e) => setF({ ...f, sellingPrice: e.target.value })} />, rateWrong ?? 'The approver sets the cost and the Cash & Carry price.')}
        {request.error && (
          <div className="sm:col-span-2">
            <ErrorBox error={request.error} />
          </div>
        )}
      </div>
    </Modal>
  );
}
