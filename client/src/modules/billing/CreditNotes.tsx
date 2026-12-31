// A4: credit notes. Billing raises one for goods returned, a price correction or a credit without reference (0.2.0 D2-52: a value
// and a reason only, no GST, no IRN); the note is issued at once
// up to the limit, above it (and for a cash refund) it waits for the supervisor. Goods go to the godown's phone queue for inspection;
// the customer's credit does not wait for that. Goods flagged as not received are acknowledged here.
// URL: /billing/credit-notes?note=<id> opens a note; /billing/credit-notes/new?order=<id> (an older link's &invoice=<no> is ignored) or ?customer=<id> starts one.
// `order` is the invoice's id: the order's, or the invoice's own docId when the order has an invoice for each godown.
// 27 Nov 2026: the status and the issue days live in the address (?status=, ?issuedFrom=&issuedTo=) and sit in the one filter
// bar (the status as chips, "All" first) with the count; opening and closing a note keeps them. The service takes no search.
import { useRequestKey } from '../../hooks/useRequestKey';
import { SearchFilterBar } from '../../components/SearchFilterBar';
import { FilteredEmpty } from '../../components/FilteredEmpty';
import { oneOf, range } from '../../hooks/useListFilters';
import { useServerList } from '../../hooks/useServerList';
import type { SortDirection } from '../../components/Table';
import { withParam } from '../../domain/listParams';
import { AlertTriangle, ArrowLeft, CheckCircle2, FileMinus2, FileText, Plus, ShieldAlert, Undo2 } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { SEARCH_DEBOUNCE_MS, useDebouncedValue } from '../../hooks/useDebounce';
import { useKeys } from '../../keyboard/useKeys';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Combobox, tokenMatch } from '../../components/Combobox';
import { Badge, Button, Modal, NumberInput, PageHeader, ResultsRegion, SectionTitle, Segmented, Select, Table, TBody, TD, TextArea, TH, THead, TR, cx, lookOf, type StatusLook, type Tone, Tooltip } from '../../components/ui';
import { TableScroll } from '../../components/TableScroll';
import { DESK_ACCESS, DESK_BY_NAME } from '../../auth/deskAccess';
import { useActor } from '../../hooks/useActor';
import { useAdminActions } from '../../hooks/useAdminActions';
import { useBillingActions } from '../../hooks/useBillingActions';
import { useAction, useCreditNote, useCreditNotePreview, useCreditableInvoices, useCustomer, useCustomerPicker, useInvoiceForCredit, useSettings } from '../../hooks/useApi';
import { LoadFailed, Notice } from '../../components/messages';
import { useCreditNoteCount, useCreditNotePage, type CreditNoteSort, type CreditNoteStatusFilter } from '../../hooks/usePagedLists';
import { PageLoadingIndicator, SkeletonTable } from '../../components/LoadingStates';
import { Pagination } from '../../components/Pagination';
import { countOf, countText, formatINR, formatQty } from '../../lib/format';
import { formatRate } from '../../lib/rate';
import { businessToday, formatInstant } from '../../lib/time';
import { isRangeSet } from '../../components/DateRangeField';
import { CREDIT_NOTE_KIND_LABEL, CREDIT_NOTE_REASONS, CREDIT_NOTE_REASON_LABEL, isWithReference, WITHOUT_REFERENCE_TEXT, withoutReferenceBody, type CreditNoteView, type InvoiceForCredit } from '../../domain/creditNotes';
import { invoiceOfOrder } from '../../domain/orderInvoices';
import type { CustomerView } from '../../domain/views';
import { askNote } from '../../store/noteDialog';
import { confirmFinal } from '../../store/confirm';
import { creditNoteReview, setOffReview } from './finalReviews';
import { toast } from '../../store/toast';
import type { CreditNoteKind, CreditNoteReason, CreditNoteStatus } from '../../types';
import { DocumentButton } from '../../components/DocumentButton';
import { DocumentCopies } from '../../components/DocumentPdfView';
import { AMONG_OTHERS } from '../../components/preview';
import { creditNoteChoices, officeCashVoucherDoc } from '../../lib/documentRefs';
import { TallyChip } from '../../components/TallyChip';
import { TALLY_STANDINGS, tallyFacet } from '../../components/tallyFilter';
import { CREDIT_NOTE_COLUMNS } from './columns';
import { TallyRequestBadge, TallyRequestNote } from '../../components/TallyRequestNote';
import { canWithdraw, mayRequestCancel, PROVEN_IN_T0, setOffOutcomeWords, tallyRequestRefusal } from '../../domain/tallyRequest';
import { useTallyRequestActions } from '../../hooks/useTallyRequestActions';
import { useTallyWithdraw } from '../../hooks/useTallyWithdraw';
import { DocNo, FromTallyBadge } from '../../components/DocNo';
import { docNoText, hasNumber, numberOr, printWaitsText } from '../../lib/docNo';

const REASON_OPTIONS = CREDIT_NOTE_REASONS.map((r) => ({ value: r, label: CREDIT_NOTE_REASON_LABEL[r] }));

const STATUS: Record<CreditNoteStatus, StatusLook> = {
  AWAITING_APPROVAL: { label: 'Awaiting approval', tone: 'amber' },
  ISSUED: { label: 'Issued', tone: 'emerald' },
  REJECTED: { label: 'Rejected', tone: 'rose' },
  // Issued, then reversed by the supervisor: it keeps its number, and its credit comes off the customer's account
  REVERSED: { label: 'Reversed', tone: 'slate' },
};
const GOODS: Record<CreditNoteView['goodsStage'], { label: string; tone: Tone } | null> = {
  NONE: null,
  NOT_YET: { label: 'Goods: after approval', tone: 'slate' },
  WITH_GODOWN: { label: 'Goods: with the godown', tone: 'blue' },
  BACK: { label: 'Goods: signed off', tone: 'emerald' },
  NOT_RECEIVED: { label: 'Goods: not all received', tone: 'rose' },
};

/** How many goods-not-received notes the register's panel lists (the supervisor's approvals page through them all). */
const FLAGS_SHOWN = 10;
/** The statuses a link may name; none is All. */
const NOTE_STATUSES = ['AWAITING_APPROVAL', 'ISSUED', 'REJECTED', 'REVERSED'] as const satisfies readonly CreditNoteStatusFilter[];
const NO_CUSTOMERS: CustomerView[] = [];
/** The register's header sorts: the time made, and the total on the whole list (a status or issue days keep the time order). */
const CREDIT_NOTE_SORTS = ['createdAt', 'total'] as const satisfies readonly CreditNoteSort[];

export const CreditNoteStatusBadge = ({ status }: { status: CreditNoteStatus }) => {
  const { label, tone } = lookOf(STATUS, status);
  return <Badge tone={tone}>{label}</Badge>;
};

/** What the note credits and where the credit went, shared with the supervisor's approvals. */
export function CreditNoteLines({ note: n }: { note: CreditNoteView }) {
  // A note without reference (0.2.0 D2-52) has no lines: the value alone, with no GST
  if (!isWithReference(n.kind)) {
    return (
      <div className="space-y-1 text-sm">
        <p className="text-xs font-semibold text-sky-900">{WITHOUT_REFERENCE_TEXT}</p>
        <div className="flex justify-between gap-2">
          <span className="min-w-0 text-slate-700">Credit to the customer's balance: {n.reasonLabel}</span>
          <span className="shrink-0 tabular-nums">{formatINR(n.total)}</span>
        </div>
      </div>
    );
  }
  return (
    <ul className="space-y-0.5 text-sm">
      {n.lines.map((l) => (
        <li key={l.id} className="flex justify-between gap-2">
          <span className="min-w-0 text-slate-700">
            {l.qty != null ? `${formatQty(l.qty, l.item.uomPrecision)} ${l.item.primaryUom} ` : ''}
            {l.item.name}
            {l.rate != null ? ` @ ${formatRate(l.rate)}` : ' (value only)'}
            {l.gstRate ? <span className="text-xs text-slate-400"> · GST {l.gstRate}%</span> : null}
          </span>
          <span className="shrink-0 tabular-nums">{formatINR(l.lineTotal)}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * A list row's lines, read on demand (0.2.0 A8: a row of the list carries `lineCount`, not the lines): a button opens them, then
 * GET /receivables/credit-notes/:id reads the one note. A note without reference has no lines and shows at once.
 */
export function CreditNoteLinesOnDemand({ note: n }: { note: CreditNoteView }) {
  const [open, setOpen] = useState(false);
  const { data: one, error, isLoading, refetch } = useCreditNote(open && isWithReference(n.kind) ? n.id : undefined);
  if (!isWithReference(n.kind)) return <CreditNoteLines note={n} />;
  if (!open)
    return (
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)} aria-label={`Show the lines of ${n.cnNo ?? `the ${n.kindLabel.toLowerCase()} note`}`}>
        Show {countOf(n.lineCount, 'line')}
      </Button>
    );
  if (error && !one) return <LoadFailed error={error} onRetry={refetch} what="the note's lines" />;
  if (isLoading || !one) return <p role="status" className="text-sm text-slate-500">Loading the lines…</p>;
  return <CreditNoteLines note={one} />;
}

/** What the godown signed off as not received on a flagged note, read with the one note (a list row carries no lines, A8). */
export function NotReceivedLines({ note: n }: { note: CreditNoteView }) {
  const { data: one, error, isLoading, refetch } = useCreditNote(n.id);
  if (error && !one) return <LoadFailed error={error} onRetry={refetch} what="the lines not received" />;
  if (isLoading || !one)
    return (
      <p role="status" className="mt-2 text-sm text-rose-800">
        {n.inspection?.notReceivedQty ?? 0} not received, signed off by {n.inspectedByName}
      </p>
    );
  return (
    <ul className="mt-2 space-y-1 text-sm text-rose-800">
      {one.lines
        .filter((l) => (l.notReceivedQty ?? 0) > 0)
        .map((l) => (
          <li key={l.id} className="flex gap-1.5">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {l.notReceivedQty} {l.item.primaryUom} {l.item.name} not received, signed off by {n.inspectedByName}
          </li>
        ))}
    </ul>
  );
}

function CreditNoteModal({ note: n, onClose }: { note: CreditNoteView | null; onClose: () => void }) {
  const actor = useActor();
  const billing = useBillingActions();
  // POST /inventory/returns/:id/acknowledge (customer:return_flag_ack): the id is the return inspection's, not the note's
  const admin = useAdminActions();
  const setOffKey = useRequestKey('so');
  const setOff = useAction(({ id }: { id: string }) => setOffKey.run({ id }, (key) => billing.setOffCredit(id, {}, actor.id, key)), tallyRequestRefusal);
  const ack = useAction(({ id, note }: { id: string; note: string }) => admin.acknowledgeReturnFlag(id, note, actor.id));
  const tally = useTallyRequestActions();
  const withdraw = useTallyWithdraw(tally.withdrawCreditNote);
  // 0.2.0 piece 13a: no new set-off while a change or cancel waits for Tally, or once its cancel is final (F-c)
  const canSetOff = PROVEN_IN_T0.creditNoteSetOff && actor.can(DESK_ACCESS.creditNoteSetOff) && (!n || mayRequestCancel(n));
  const canAck = actor.can(DESK_ACCESS.returnFlagAck);
  if (!n) return null;
  const i = n.inspection;
  return (
    <Modal
      open
      onClose={onClose}
      // Opened by raising the note (its form has left the screen): back on the note's row in the list
      returnFocus={() => document.querySelector<HTMLElement>(`tr[data-note-id="${n.id}"]`)}
      size="lg"
      title={<span className="flex flex-wrap items-center gap-2"><CreditNoteNo note={n} /><FromTallyBadge origin={n.origin} /><TallyChip kind="CREDIT_NOTE" docId={n.id} /></span>}
      footer={
        <>
          {n.onAccount > 0 && canSetOff && (
            <Tooltip content={n.customerHasOpenBills ? null : 'This customer has no open bills to set it against'} focusable={!n.customerHasOpenBills}>
              <Button variant="secondary" disabled={!n.customerHasOpenBills} busy={setOff.isPending} busyLabel="Setting off…" onClick={() =>
                  void confirmFinal({
                    ...setOffReview({ cnNo: n.cnNo, customer: n.customer.name, onAccount: n.onAccount }),
                    send: () => setOff.mutateAsync({ id: n.id }, { onSuccess: (r) => toast.success(setOffOutcomeWords(r.cnNo ?? n.cnNo ?? null, r, formatINR(r.onAccount))) }),
                  })
                }
              >
                Set {formatINR(n.onAccount)} against bills
              </Button>
            </Tooltip>
          )}
          {/* The cash paid back is an office cash voucher of its own (receivables' PDF, the refund kind keyed by the note) */}
          {n.status !== 'AWAITING_APPROVAL' && n.status !== 'REJECTED' && n.refundCash && <DocumentButton label="Refund voucher" title={`Cash refund on ${numberOr(n.cnNo, 'the credit note')}`} doc={officeCashVoucherDoc('refund', n.id)} access={DESK_ACCESS.officeCashVoucherPdf} waitsFor={printWaitsText({ no: n.cnNo })} size="md" icon={<FileText className="h-4 w-4" aria-hidden />} />}
        </>
      }
    >
      <div className="space-y-4">
        {/* 0.2.0 piece 13a: a set-off (a change) or a reverse (a cancel) waiting for Tally, a refusal, or the cancel Tally confirmed.
            Withdraw is behind the permission of the action that waits. */}
        <TallyRequestNote
          doc={n}
          undone={n.status === 'REVERSED'}
          noun="credit note"
          withdrawing={withdraw.busyId === n.id}
          onWithdraw={
            actor.can(n.tallyRequest === 'ALTER' ? DESK_ACCESS.creditNoteSetOff : DESK_ACCESS.creditNoteReverse) && canWithdraw(n, withdraw.wasSent(n.id))
              ? () => void withdraw.ask({ id: n.id, noun: 'credit note', number: n.cnNo ?? n.kindLabel, action: n.tallyRequest === 'ALTER' ? 'ALTER' : 'CANCEL' })
              : undefined
          }
        />
        {n.onAccount > 0 && !n.customerHasOpenBills &&<p className="text-xs text-slate-500">{formatINR(n.onAccount)} stays on the customer's account: they have no open bills to set it against yet.</p>}
        <div className="flex flex-wrap items-center gap-2">
          <CreditNoteStatusBadge status={n.status} />
          {GOODS[n.goodsStage] && <Badge tone={GOODS[n.goodsStage]!.tone}>{GOODS[n.goodsStage]!.label}</Badge>}
          {n.approvalReasons.map((r) => (
            <Badge key={r} tone="amber">
              {r}
            </Badge>
          ))}
          {n.decisionNote && <span className="text-xs text-slate-500">{n.decidedByName}: “{n.decisionNote}”</span>}
        </div>
        {i && i.status === 'INSPECTED' && (
          <section className="rounded-xl bg-slate-50 p-3 text-sm">
            <div className="mb-1 font-semibold">Godown sign-off by {n.inspectedByName} at {formatInstant(i.inspectedAt!)}</div>
            <ul className="space-y-0.5 text-xs text-slate-600">
              {n.lines
                .filter((l) => l.qty != null)
                .map((l) => (
                  <li key={l.id}>
                    {l.item.name}: {l.goodQty ?? 0} good, {l.damagedQty ?? 0} damaged, {l.notReceivedQty ?? 0} not received
                  </li>
                ))}
            </ul>
            {i.notReceivedQty > 0 &&
              (i.flagAckAt ? (
                <p className="mt-2 text-xs text-slate-600">
                  Not received acknowledged: “{i.flagAckNote}”
                </p>
              ) : (
                canAck &&
                i.id && (
                  <Button
                    size="sm"
                    variant="secondary"
                    className="mt-2"
                    offline="pause"
                    busy={ack.isPending}
                    busyLabel="Saving…"
                    onClick={async () => {
                      const note = await askNote({ title: `Goods not received on ${numberOr(n.cnNo, 'the credit note')}`, message: 'The credit stands. Note what you did about the goods.', label: 'What was done?', confirmLabel: 'Acknowledge', tone: 'warning' });
                      if (note) ack.mutate({ id: i.id, note }, { onSuccess: () => toast.success(`${numberOr(n.cnNo, 'Credit note')}: goods not received acknowledged.`) });
                    }}
                  >
                    <ShieldAlert className="h-4 w-4" /> Acknowledge goods not received
                  </Button>
                )
              ))}
          </section>
        )}
        {/* An issued note is compliance's one PDF (0.2.0 D2-48), both copies or one (the original for the recipient, the duplicate for the supplier); one not issued yet has no document, only its lines */}
        {/* 0.2.0 step 4-5: an issued note waits for its number from Tally before it is printed (409 NUMBER_PENDING) */}
        {isIssuedNote(n) && !hasNumber(n.cnNo) && actor.can(DESK_ACCESS.taxInvoicePdf) && <Notice tone="neutral">{printWaitsText({ no: n.cnNo, origin: n.origin })}</Notice>}
        {hasNumber(n.cnNo) && actor.can(DESK_ACCESS.taxInvoicePdf) ? <DocumentCopies choices={creditNoteChoices(n.id)} title={`Credit note ${n.cnNo}`} height={AMONG_OTHERS} /> : <CreditNoteLines note={n} />}
      </div>
    </Modal>
  );
}


/** Whether a note is issued (approved, or needing no approval): its number is then Tally's to give, and may still be pending. */
const isIssuedNote = (n: Pick<CreditNoteView, 'status'>) => n.status === 'ISSUED' || n.status === 'REVERSED';

/** A note's number: the number; "Not issued" before approval; the amber chip while an issued note waits for Tally's number. */
function CreditNoteNo({ note: n, short }: { note: Pick<CreditNoteView, 'id' | 'cnNo' | 'status' | 'origin' | 'kindLabel'>; short?: boolean }) {
  if (hasNumber(n.cnNo) || isIssuedNote(n)) return <DocNo no={n.cnNo} origin={n.origin} tally={{ kind: 'CREDIT_NOTE', docId: n.id }} short={short} />;
  return <span>{short ? 'Not issued' : `${n.kindLabel}, not issued`}</span>;
}

export default function CreditNotes() {
  // The register pages on the server, one status at a time; the chips count with one-row reads of the same route. Since
  // the 19 Nov 2026 update (B14) the credited figure is the server's summary of the issued notes, and the "credited but not
  // received" panel is the server's flag=OPEN list. An older service gives neither: the figure is left out and the panel
  // says it comes with the update, rather than showing the newest 100 notes' sums.
  const actor = useActor();
  const navigate = useNavigate();
  // The credit note key on this screen starts a new note (for whoever raises them), as in Tally
  useKeys('Credit notes', [
    {
      id: 'creditNote',
      run: () => {
        if (!actor.canByName(DESK_BY_NAME.creditNoteRaise)) return false;
        navigate('/billing/credit-notes/new');
      },
    },
  ]);
  const [params, setParams] = useSearchParams();
  // 0.2.0 step 2a-2: the register pages by cursor (useServerList: the cursor, sort and size in the address with the filters), sorted
  // on the server: by the time made, or by total on the whole list (receivables CREDIT_NOTE_SORT_COLUMNS: a status or issue days
  // keep the time order; inside issue days the service lists by the issue date)
  const list = useServerList({
    filters: { status: oneOf(NOTE_STATUSES), issued: range('issuedFrom', 'issuedTo'), tally: oneOf(TALLY_STANDINGS) },
    sorts: CREDIT_NOTE_SORTS,
    sort: { by: 'createdAt', order: 'desc' },
  });
  const filter: 'ALL' | CreditNoteStatus = list.values.status || 'ALL';
  const setFilter = (v: 'ALL' | CreditNoteStatus) => list.set('status', v === 'ALL' ? '' : (v as CreditNoteStatusFilter));
  // Issued between (business days): the service then lists by issue date
  const issued = list.values.issued;
  const status = filter === 'ALL' ? null : (filter as CreditNoteStatusFilter);
  const tally = list.values.tally;
  const paged = useCreditNotePage({ ...list.query, status, tally: tally || undefined, issuedFrom: issued.from || undefined, issuedTo: issued.to || undefined });
  const dated = isRangeSet(issued);
  // The total sort goes with the whole list only; with a filter the Date header turns the time order
  const filtered = !!status || dated || !!tally;
  const dateSort: SortDirection = filtered || list.sort.by === 'createdAt' ? list.sort.order : 'none';
  const pagedFailed = !paged.data && paged.error ? paged.error : null;
  const counted = list.count(paged.data);
  // The chips' counts: the menu badge's one-row reads (one cached answer each)
  const allCount = useCreditNoteCount({}).data?.total;
  const awaitingCount = useCreditNoteCount({ status: 'AWAITING_APPROVAL' }).data?.total;
  // The issued notes' first page of one row: their count and what they come to (the 19 Nov 2026 update's summary); null from an older service
  const issuedPage = useCreditNotePage({ limit: 1, sortBy: 'createdAt', sortOrder: 'desc', status: 'ISSUED' }).data;
  const issuedCount = issuedPage?.total ?? undefined;
  const credited = issuedPage?.summary ?? null;
  const shown = paged.data?.rows ?? [];
  const refreshing = paged.isFetching && !paged.isLoading;
  const noteId = params.get('note');
  // The note opened (from a row, a link from the ledger or a scan) is read on its own: a row of the list carries no lines (A8)
  const { data: single } = useCreditNote(noteId || undefined);
  const open = noteId ? (single ?? null) : null;
  // Goods credited but neither received nor acknowledged (flag=OPEN), the newest FLAGS_SHOWN with the server's count
  const flagged = useCreditNotePage({ limit: FLAGS_SHOWN, sortBy: 'createdAt', sortOrder: 'desc', flag: 'OPEN' }).data;
  const flags = flagged?.rows ?? [];
  const flagsTotal = flagged?.total ?? 0;
  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Sales desk"
        title="Credit notes"
        subtitle="Goods returned and price corrections against an invoice (with GST), and credits without reference (the balance only, no GST). The credit goes on the customer's account straight away; returned stock moves only when the godown signs off."
        actions={
          actor.canByName(DESK_BY_NAME.creditNoteRaise) && (
            <Button onClick={() => navigate('/billing/credit-notes/new')}>
              <Plus className="h-4 w-4" /> New credit note
            </Button>
          )
        }
      />
      {flagged?.unsupported && <Notice>Goods credited but not received will list here once the receivables service is updated.</Notice>}
      {flagsTotal > 0 && (
        <section className="card tint-alert p-4">
          <SectionTitle>
            Goods credited but not received · {countText(flagsTotal, flagged?.capped)}
            {flagsTotal > flags.length && <span className="ml-1 text-xs font-normal text-slate-500">the newest {flags.length} shown; the supervisor's approvals list them all</span>}
          </SectionTitle>
          <ul className="space-y-1 text-sm">
            {flags.map((n) => (
              <li key={n.id} className="flex flex-wrap items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" />
                <button type="button" className="font-mono font-semibold text-brand-700 hover:underline" onClick={() => setParams((p) => withParam(p, 'note', n.id))}>
                  {docNoText(n.cnNo)}
                </button>
                <span className="text-slate-600">
                  {n.customer.name}: {n.inspection!.notReceivedQty} not received at {n.inspectedByName ? `${n.inspectedByName}'s sign-off` : 'sign-off'}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <SearchFilterBar
        onClear={list.clear}
        dates={[{ id: 'issued', label: 'Issued', placeholder: 'Any issue date', value: issued, onChange: (r) => list.set('issued', r), max: businessToday() }]}
        filters={[tallyFacet(tally, (t) => list.set('tally', t))]}
        chips={{
          id: 'status',
          label: 'Status',
          value: filter,
          allValue: 'ALL',
          allCount: allCount ?? null,
          onChange: (v) => setFilter(v as 'ALL' | CreditNoteStatus),
          // Rejected and Reversed have no count of their own: always shown
          options: [
            { value: 'AWAITING_APPROVAL', label: 'Awaiting', count: awaitingCount ?? null },
            { value: 'ISSUED', label: 'Issued', count: issuedCount ?? null },
            { value: 'REJECTED', label: 'Rejected' },
            { value: 'REVERSED', label: 'Reversed' },
          ],
        }}
        count={{ total: paged.isLoading ? null : counted.total, capped: counted.capped, noun: ['credit note', 'credit notes'] }}
        actions={
          credited && (
            <span className="text-sm text-slate-500">
              Credited so far {formatINR(credited.total)} on {countOf(credited.count, 'issued note')}
            </span>
          )
        }
        keysName="Credit notes"
      />
      {/* The results keep their place under the status filter, whatever it brings */}
      <ResultsRegion aria-busy={refreshing || undefined}>
      {pagedFailed ? (
        <LoadFailed error={pagedFailed} onRetry={paged.refetch} what="the credit notes" />
      ) : paged.isLoading ? (
        <SkeletonTable columns={8} rows={8} widths={[1.4, 1.3, 2, 1.6, 1.4, 1, 1, 1.4]} label="Loading credit notes…" />
      ) : shown.length === 0 ? (
        <FilteredEmpty
          filtered={dated || !!tally}
          noun="credit notes"
          onClear={list.clear}
          hint="Choose other filters, or clear the filters to see every note."
          empty={{
            icon: FileMinus2,
            title: filter === 'ALL' ? 'No credit notes yet' : 'No credit notes with this status',
            description: filter === 'ALL' ? 'Open an invoice in Orders, or start one with New credit note.' : 'Pick another status above to see the rest.',
            ...(filter !== 'ALL' ? { actionLabel: 'Show all credit notes', onAction: () => setFilter('ALL') } : {}),
          }}
        />
      ) : (
        <div className="relative">
        <PageLoadingIndicator active={refreshing} />
        <TableScroll label="Credit notes" stickyFirst floatingHeader className="card">
          {/* The columns keep their widths whatever the status filter or the page brings; the customer takes the rest */}
          <Table className={cx(CREDIT_NOTE_COLUMNS.min, 'tabular-nums')} flexMin={CREDIT_NOTE_COLUMNS.flexMin}>
            <THead tint="cash">
              <TH width={CREDIT_NOTE_COLUMNS.widths.note}>Credit note</TH>
              <TH width={CREDIT_NOTE_COLUMNS.widths.date} sort={dateSort} onSort={() => list.onSort('createdAt')}>
                Date
              </TH>
              <TH>Customer</TH>
              <TH width={CREDIT_NOTE_COLUMNS.widths.kind}>Kind · against</TH>
              <TH width={CREDIT_NOTE_COLUMNS.widths.reason}>Reason</TH>
              <TH numeric width={CREDIT_NOTE_COLUMNS.widths.total} sort={filtered ? undefined : list.sortOf('total')} onSort={filtered ? undefined : () => list.onSort('total')}>
                Total
              </TH>
              <TH numeric width={CREDIT_NOTE_COLUMNS.widths.onAccount}>
                On account
              </TH>
              <TH width={CREDIT_NOTE_COLUMNS.widths.status}>Status</TH>
            </THead>
            <TBody>
              {shown.map((n) => (
                <TR key={n.id} data-note-id={n.id} onOpen={() => setParams((p) => withParam(p, 'note', n.id))}>
                  <TD nowrap className="font-mono text-xs font-semibold">
                    <CreditNoteNo note={n} short />
                    <div>
                      <TallyChip kind="CREDIT_NOTE" docId={n.id} />
                      <TallyRequestBadge doc={n} undone={n.status === 'REVERSED'} />
                    </div>
                  </TD>
                  <TD nowrap className="text-xs text-slate-500">
                    {formatInstant(n.issuedAt ?? n.createdAt)}
                  </TD>
                  <TD className="break-words">{n.customer.name}</TD>
                  <TD className="text-xs">
                    {n.kindLabel}
                    {n.invoiceNo && <span className="ml-1 whitespace-nowrap font-mono text-slate-500">{n.invoiceNo}</span>}
                  </TD>
                  <TD className="text-xs text-slate-600">{n.reasonLabel}</TD>
                  <TD numeric className="font-semibold">
                    {formatINR(n.total)}
                  </TD>
                  <TD numeric>{n.onAccount > 0 ? formatINR(n.onAccount) : n.cashRefunded > 0 ? <span className="text-xs text-slate-500">cash refund</span> : ''}</TD>
                  <TD>
                    <div className="flex flex-wrap gap-1">
                      <CreditNoteStatusBadge status={n.status} />
                      {GOODS[n.goodsStage] && <Badge tone={GOODS[n.goodsStage]!.tone}>{GOODS[n.goodsStage]!.label}</Badge>}
                    </div>
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </TableScroll>
        <Pagination {...list.bar(paged.data, refreshing)} noun="credit notes" />
        </div>
      )}
      </ResultsRegion>
      <CreditNoteModal note={open} onClose={() => setParams((p) => withParam(p, 'note', ''))} />
    </div>
  );
}

/** A positive number, or null when the box is empty or not a number. */
const num = (s: string) => {
  const n = Number(s);
  return s.trim() !== '' && Number.isFinite(n) && n > 0 ? n : null;
};

export function NewCreditNote() {
  const actor = useActor();
  const billing = useBillingActions();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { data: settings } = useSettings();
  const [kind, setKind] = useState<CreditNoteKind>(params.get('customer') ? 'ON_ACCOUNT' : 'GOODS_RETURN');
  const [orderId, setOrderId] = useState<string | null>(params.get('order'));
  // The invoice picked from the list (a row, no lines); the invoice itself is read by its id (A8): the order's, or its own docId
  // when the order has an invoice for each godown, so two rows of one order are two choices
  const [picked, setPicked] = useState<InvoiceForCredit | null>(null);
  const [search, setSearch] = useState('');
  const searched = useDebouncedValue(search, SEARCH_DEBOUNCE_MS);
  const [active, setActive] = useState(0);
  const listId = useId();
  const linesRef = useRef<HTMLElement>(null);
  const [customerId, setCustomerId] = useState<string | null>(params.get('customer'));
  const [entered, setEntered] = useState<Record<string, string>>({});
  // A note without reference (0.2.0 D2-52): the amount alone, with no GST
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState<CreditNoteReason | ''>('');
  const [note, setNote] = useState('');
  const [refund, setRefund] = useState(false);
  const { data: invoices = [] } = useCreditableInvoices(searched);
  const { data: loaded } = useInvoiceForCredit(kind === 'ON_ACCOUNT' ? null : orderId);
  // The row picked from the list stands in while the invoice and its lines load (A8: a list row carries no lines), so the
  // list does not flash back
  const invoice = loaded ?? (picked && picked.id === orderId && kind !== 'ON_ACCOUNT' ? picked : undefined);
  // Customers searched on the server as they are typed; the chosen one is kept (read by id when the page opens on one)
  const [customerText, setCustomerText] = useState('');
  const customerSearch = useCustomerPicker(useDebouncedValue(customerText, SEARCH_DEBOUNCE_MS), kind === 'ON_ACCOUNT');
  const [pickedCustomer, setPickedCustomer] = useState<CustomerView | null>(null);
  const { data: customerById } = useCustomer(customerId && pickedCustomer?.id !== customerId ? customerId : null);
  const customer = (pickedCustomer?.id === customerId ? pickedCustomer : null) ?? customerById ?? null;
  // Raising a credit note is billing's own duty, held by name (the service refuses the supervisor's wildcard)
  const canRaise = actor.canByName(DESK_BY_NAME.creditNoteRaise);

  useEffect(() => setEntered({}), [orderId, kind]);
  // A new search starts at the top of the list
  useEffect(() => setActive(0), [searched]);
  // An invoice chosen (by Enter, a click or the link that opened this): the first line to fill takes focus, as Tally moves
  // on to the next field
  const invoiceId = loaded?.id;
  useEffect(() => {
    if (invoiceId) linesRef.current?.querySelector<HTMLElement>('input:not([disabled])')?.focus();
  }, [invoiceId, kind]);
  const pick = (o: InvoiceForCredit) => {
    setPicked(o);
    setOrderId(o.id);
  };
  useEffect(() => {
    if (!invoice?.isCashSale || kind === 'ON_ACCOUNT') setRefund(false);
  }, [invoice, kind]);

  const input = useMemo(() => {
    if (!reason) return null;
    // Without reference: a value and a reason only, never a line (goods and GST name their invoice)
    if (!isWithReference(kind)) return withoutReferenceBody({ customerId, amount: num(amount), reason, note });
    const base = { kind, reason, note, refundCash: refund };
    if (!loaded) return null;
    const lines = loaded.lines.flatMap((l) => {
      const v = num(entered[l.id] ?? '');
      if (v == null) return [];
      return [kind === 'GOODS_RETURN' ? { orderItemId: l.id, qty: v } : { orderItemId: l.id, value: v }];
    });
    return lines.length ? { ...base, orderId: loaded.id, lines } : null;
  }, [kind, reason, note, refund, amount, customerId, loaded, entered]);

  const { data: preview, error: previewError } = useCreditNotePreview(input);
  const raiseKey = useRequestKey('cn');
  const raise = useAction(() => raiseKey.run(input, (key) => billing.raiseCreditNote(input, actor.id, key)));
  const previewOk = !!input && !previewError && !!preview;
  const canSubmit = previewOk && !raise.isPending && (reason !== 'OTHER' || !!note.trim());

  // D2-50: the form checked (the preview answered), then the review; only its Confirm raises the note, with the form's
  // kept key, so a retry after a lost reply answers the note already made
  const submit = () => {
    if (!canSubmit || !input || !preview) return;
    void confirmFinal({
      ...creditNoteReview({
        kind: `Credit note, ${CREDIT_NOTE_KIND_LABEL[kind].toLowerCase()}`,
        customer: invoice?.customer.name ?? customer?.name,
        invoiceNo: kind === 'ON_ACCOUNT' ? null : invoice?.invoiceNo,
        total: preview.grandTotal,
        lineCount: 'lines' in input ? input.lines.length : 0,
        waits: preview.approvalReasons.length > 0,
        refund,
        withoutReference: !isWithReference(kind),
      }),
      send: () =>
        raise.mutateAsync(undefined, {
          onSuccess: (n) => {
            if (n.status === 'ISSUED') toast.success(`${numberOr(n.cnNo, 'Credit note')} issued for ${formatINR(n.total)}.${n.lines.some((l) => l.qty != null) ? ' The godown checks the goods next.' : ''}`);
            else toast.warning(`${formatINR(n.total)} credit note is waiting for the supervisor.`);
            navigate(`/billing/credit-notes?note=${n.id}`);
          },
        }),
    });
  };

  return (
    <div className="max-w-5xl space-y-5">
      <PageHeader
        eyebrow="Sales desk"
        title="New credit note"
        subtitle={
          <Link to="/billing/credit-notes" className="inline-flex items-center gap-1 text-brand-700 hover:text-brand-800">
            <ArrowLeft className="h-3.5 w-3.5" /> Credit notes
          </Link>
        }
      />
      <section className="card space-y-4 p-5">
        <Segmented<CreditNoteKind>
          value={kind}
          onChange={setKind}
          options={[
            { value: 'GOODS_RETURN', label: CREDIT_NOTE_KIND_LABEL.GOODS_RETURN },
            { value: 'PRICE_CORRECTION', label: CREDIT_NOTE_KIND_LABEL.PRICE_CORRECTION },
            { value: 'ON_ACCOUNT', label: CREDIT_NOTE_KIND_LABEL.ON_ACCOUNT },
          ]}
        />
        <p className="text-sm text-slate-500">
          {kind === 'GOODS_RETURN' && 'Choose the invoice lines that came back. Rate and GST come from the invoice, and the godown inspects the goods before stock moves.'}
          {kind === 'PRICE_CORRECTION' && 'Value only: enter the taxable value to credit on each invoice line. No stock moves.'}
          {kind === 'ON_ACCOUNT' && 'No invoice: a value and a reason only. It reduces the customer’s balance and can later be set against bills. No GST, no e-Invoice and not in GSTR-1. Goods returned, or a credit with GST, must name their invoice.'}
        </p>

        {kind === 'ON_ACCOUNT' ? (
          <div>
            <span className="label">Customer</span>
            <Combobox<CustomerView>
              options={customerSearch.data?.rows ?? NO_CUSTOMERS}
              value={customer}
              getKey={(c) => c.id}
              getLabel={(c) => c.name}
              filter={(c, q) => tokenMatch(q, c.name, c.code, c.phone, c.gstin)}
              onQueryChange={setCustomerText}
              source={customerSearch}
              onSelect={(c) => {
                setPickedCustomer(c);
                setCustomerId(c.id);
              }}
              placeholder="Search customer name, code, phone or GSTIN…"
              renderOption={(c) => (
                <div className="flex justify-between gap-2">
                  <span className="font-medium">{c.name}</span>
                  <span className="font-mono text-xs text-slate-400">{c.code}</span>
                </div>
              )}
            />
          </div>
        ) : invoice ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2 text-sm">
            <span>
              <b><DocNo no={invoice.invoiceNo} tally={{ kind: 'SALES', docId: invoice.id }} short /></b> · {invoice.customer.name} · {formatINR(invoice.grandTotal)}
              {invoiceOfOrder(invoice) && <span className="block text-xs text-slate-600">{invoiceOfOrder(invoice)}: this credit note is against this invoice only.</span>}
              <span className="ml-1 text-xs text-slate-500">{invoice.openOnBill > 0 ? `${formatINR(invoice.openOnBill)} open on the bill` : 'nothing open on the bill: the credit goes on account'}</span>
            </span>
            <button
              type="button"
              className="min-h-[44px] rounded-lg px-2 text-xs font-semibold text-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
              onClick={() => {
                setOrderId(null);
              }}
            >
              Change invoice
            </button>
          </div>
        ) : (
          <div>
            <label className="label" htmlFor={`${listId}-search`}>
              Invoice
            </label>
            {/* A combobox, as the Go To list: type to narrow, Up and Down to move, Enter to choose. Focus stays in the field. */}
            <input
              id={`${listId}-search`}
              className="input"
              role="combobox"
              aria-expanded="true"
              aria-controls={`${listId}-list`}
              aria-autocomplete="list"
              aria-activedescendant={invoices[active] ? `${listId}-${active}` : undefined}
              autoFocus
              autoComplete="off"
              spellCheck={false}
              placeholder="Search invoice number or customer…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                const move = (to: number) => {
                  setActive(to);
                  document.getElementById(`${listId}-${to}`)?.scrollIntoView({ block: 'nearest' });
                };
                if (e.key === 'ArrowDown') move(Math.min(active + 1, invoices.length - 1));
                else if (e.key === 'ArrowUp') move(Math.max(active - 1, 0));
                // Not while the list still shows the search before the last keystroke: Enter would choose from it
                else if (e.key === 'Enter') {
                  if (search === searched && invoices[active]) pick(invoices[active]);
                } else return;
                e.preventDefault();
              }}
            />
            {/* The always-open list of this combobox (up to 50 invoices), so it keeps a short scroll of its own as
                SearchSelect's list does: the reason and the total below stay in reach rather than 50 rows down */}
            <ul id={`${listId}-list`} role="listbox" aria-label="Invoices to credit" className="mt-2 max-h-72 divide-y divide-slate-100 overflow-y-auto overscroll-contain rounded-xl ring-1 ring-slate-200">
              {invoices.length === 0 && (
                <li role="presentation" className="px-3 py-3 text-sm text-slate-400">
                  No delivered invoice or counter sale matches.
                </li>
              )}
              {invoices.map((o, i) => (
                <li
                  key={o.id}
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={i === active}
                  onMouseEnter={() => setActive(i)}
                  onMouseDown={(e) => e.preventDefault()} // focus stays in the search field
                  onClick={() => pick(o)}
                  className={cx('flex min-h-[44px] cursor-pointer flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm', i === active ? 'bg-brand-50 text-brand-900' : 'hover:bg-brand-50/40')}
                >
                  <span>
                    <b><DocNo no={o.invoiceNo} tally={{ kind: 'SALES', docId: o.id }} short /></b> · {o.customer.name}
                    {invoiceOfOrder(o) && <span className="block text-xs text-slate-600">{invoiceOfOrder(o)}</span>}
                  </span>
                  <span className="text-xs tabular-nums text-slate-500">
                    {formatInstant(o.invoicedAt)} · {formatINR(o.grandTotal)}
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-1 text-xs text-slate-500">Up and Down move through the list, Enter chooses.</p>
          </div>
        )}
      </section>

      {invoice?.customer.sisterCompany && kind !== 'ON_ACCOUNT' && (
        <p className="rounded-xl bg-sky-50 px-3 py-2 text-sm text-sky-900 ring-1 ring-inset ring-sky-200">
          A sale to the sister company: this is an ordinary credit note in this company's book. Nothing changes in the sister's book automatically; it books its own side there.
        </p>
      )}

      {kind !== 'ON_ACCOUNT' && invoice && !loaded && (
        <p role="status" className="text-sm text-slate-500">
          Loading the invoice's lines…
        </p>
      )}
      {kind !== 'ON_ACCOUNT' && loaded && (
        <section ref={linesRef} className="card p-5">
          <SectionTitle>{kind === 'GOODS_RETURN' ? 'Quantity returned' : 'Value to credit (before GST)'}</SectionTitle>
          {/* The invoice's lines with a box to fill on each: compact rows, scrolling sideways in a narrow window */}
          <TableScroll label={kind === 'GOODS_RETURN' ? 'Quantity returned' : 'Value to credit'}>
            <Table density="compact" className="min-w-[640px] tabular-nums">
              <THead>
                <TH>Item</TH>
                <TH numeric>Invoiced</TH>
                <TH numeric>Rate</TH>
                <TH numeric>GST</TH>
                <TH numeric>{kind === 'GOODS_RETURN' ? 'Left to return' : 'Value left'}</TH>
                <TH numeric className="w-32">
                  {kind === 'GOODS_RETURN' ? 'Returned' : '₹ taxable'}
                </TH>
              </THead>
              <TBody>
                {loaded.lines.map((l) => {
                  const left = kind === 'GOODS_RETURN' ? l.qtyLeft : l.valueLeft;
                  return (
                    <TR key={l.id} hover={false}>
                      <TD className="min-w-[12rem]">{l.name}</TD>
                      <TD numeric>
                        {formatQty(l.qty, l.precision)} {l.uom}
                      </TD>
                      <TD numeric>{formatRate(l.rate)}</TD>
                      <TD numeric>{l.gstRate}%</TD>
                      <TD numeric>{kind === 'GOODS_RETURN' ? `${formatQty(l.qtyLeft, l.precision)} ${l.uom}` : formatINR(l.valueLeft)}</TD>
                      <TD>
                        <NumberInput
                          min={0}
                          step={kind === 'GOODS_RETURN' ? 10 ** -l.precision : 0.01}
                          disabled={left <= 0}
                          aria-label={`${l.name}: ${kind === 'GOODS_RETURN' ? 'quantity returned' : 'value to credit'}`}
                          className={cx('text-right', Number(entered[l.id] ?? 0) > left && 'border-rose-400')}
                          value={entered[l.id] ?? ''}
                          onChange={(e) => setEntered((x) => ({ ...x, [l.id]: e.target.value }))}
                        />
                      </TD>
                    </TR>
                  );
                })}
              </TBody>
            </Table>
          </TableScroll>
          {loaded.discountAmount > 0 && <p className="mt-2 text-xs text-slate-500">This invoice has a {formatINR(loaded.discountAmount)} discount after tax: a return gives back only its share of it.</p>}
        </section>
      )}

      {kind === 'ON_ACCOUNT' && (
        <section className="card space-y-3 p-5">
          <SectionTitle>Amount</SectionTitle>
          <p className="-mt-1 rounded-xl bg-sky-50 px-3 py-2 text-sm text-sky-900 ring-1 ring-inset ring-sky-200">{WITHOUT_REFERENCE_TEXT}. No e-Invoice and no GSTR-1 row; Tally gets it as a financial note.</p>
          <label className="block max-w-xs">
            <span className="label">Amount to credit ₹ (no GST)</span>
            <NumberInput min={0} step={0.01} className="text-right" value={amount} onChange={(e) => setAmount(e.target.value)} aria-describedby={`${listId}-amount-help`} />
            <span id={`${listId}-amount-help`} className="mt-1 block text-xs text-slate-500">
              The customer's balance goes down by exactly this amount.
            </span>
          </label>
        </section>
      )}

      <section className="card grid gap-5 p-5 lg:grid-cols-2">
        <div className="space-y-3">
          {/* A <div> with label-for, not a wrapping <label>: a click in the open list would reach the label and reopen it */}
          <div>
            <label htmlFor={`${listId}-reason`} className="label">
              Reason *
            </label>
            <Select id={`${listId}-reason`} value={reason} placeholder="Choose a reason…" onChange={(v) => setReason(v as CreditNoteReason)} options={REASON_OPTIONS} />
          </div>
          <label className="block">
            <span className="label">Note {reason === 'OTHER' && <span className="text-rose-600">* required</span>}</span>
            <TextArea minRows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. 2 cartons came back with the driver" />
          </label>
          {invoice?.isCashSale && kind !== 'ON_ACCOUNT' && (
            <label className="flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-inset ring-amber-200">
              <input type="checkbox" className="mt-1" checked={refund} onChange={(e) => setRefund(e.target.checked)} />
              <span>
                Pay the credit back in cash from office cash (up to {formatINR(invoice.refundable)} on this cash sale). The supervisor always approves a refund. Otherwise the credit stays on the customer's account.
              </span>
            </label>
          )}
        </div>
        <div className="space-y-3">
          {previewError && input ? (
            <p className="flex gap-2 rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-800 ring-1 ring-inset ring-rose-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {(previewError as Error).message}
            </p>
          ) : preview && input ? (
            <>
              <dl className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-0.5 text-sm tabular-nums">
                <dt className="text-slate-600">{isWithReference(kind) ? 'Taxable value' : 'Amount (no GST)'}</dt>
                <dd className="text-right">{formatINR(preview.subtotal)}</dd>
                {!isWithReference(kind) ? null : preview.isInterState ? (
                  <>
                    <dt className="text-slate-600">IGST</dt>
                    <dd className="text-right">{formatINR(preview.igstAmount)}</dd>
                  </>
                ) : (
                  <>
                    <dt className="text-slate-600">CGST + SGST</dt>
                    <dd className="text-right">{formatINR(preview.cgstAmount + preview.sgstAmount)}</dd>
                  </>
                )}
                {preview.discountAmount > 0 && (
                  <>
                    <dt className="text-slate-600">Less discount (after tax)</dt>
                    <dd className="text-right">−{formatINR(preview.discountAmount)}</dd>
                  </>
                )}
                <dt className="text-slate-600">Rounded off</dt>
                <dd className="text-right">{formatINR(preview.roundOff)}</dd>
                <dt className="border-t border-slate-200 pt-1 font-semibold">Credit note total</dt>
                <dd className="border-t border-slate-200 pt-1 text-right font-display text-lg font-semibold">{formatINR(preview.grandTotal)}</dd>
              </dl>
              {preview.approvalReasons.length ? (
                <p className="flex gap-2 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900 ring-1 ring-inset ring-amber-200">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" /> Waits for the supervisor: {preview.approvalReasons.join('; ')}.
                </p>
              ) : (
                <p className="flex gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-xs text-emerald-900 ring-1 ring-inset ring-emerald-200">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /> Within your {formatINR(settings?.creditNoteLimit ?? 0)} limit: it is issued at once.
                </p>
              )}
            </>
          ) : (
            <p className="rounded-xl bg-slate-50 px-3 py-2 text-sm text-slate-500">Enter the lines and a reason to see the total.</p>
          )}
          {canRaise ? (
            <Button className="w-full" disabled={!canSubmit} busy={raise.isPending} busyLabel="Raising the credit note…" onClick={submit}>
              <Undo2 className="h-4 w-4" /> {preview?.approvalReasons.length ? 'Send to the supervisor' : 'Issue credit note'}
            </Button>
          ) : (
            <Notice>Raising a credit note is the billing desk's own duty: only people who hold it themselves can issue one. You can see the total here.</Notice>
          )}
        </div>
      </section>
    </div>
  );
}
