// A4: the supervisor's queue for credit notes above the limit and cash refunds, petty cash above the limit, and manual stock documents
// (adjustments, write-offs, releases), plus goods credited but not received. The MD reads it, and every stock document shows on their dashboard.
// The waiting notes and documents are asked of the server by status, a page at a time, so none hides behind the newest 100.
import { CheckCircle2, ClipboardCheck, ShieldAlert, XCircle } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { LoadFailed, Notice } from '../../components/messages';
import { Badge, Button, EmptyState, PageHeader, Pagination, SectionTitle } from '../../components/ui';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { useActor } from '../../hooks/useActor';
import { useAction, useOfficeCash } from '../../hooks/useApi';
import { useCreditNotePage } from '../../hooks/usePagedLists';
import { useStockDocPage } from '../../hooks/useSupervisorPages';
import { formatINR, formatQty, countText } from '../../lib/format';
import { formatInstant } from '../../lib/time';
import { useAdminActions } from '../../hooks/useAdminActions';
import type { FinalReview } from '../../store/confirm';
import { askNote } from '../../store/noteDialog';
import { creditNoteApprovalReview, pettyApprovalReview, stockDocApprovalReview } from '../inventory/finalReviewsStock';
import { toast } from '../../store/toast';
import { CreditNoteLinesOnDemand, NotReceivedLines } from '../billing/CreditNotes';
import { QUEUE_PAGE_SIZES, queueRead } from './queue';
import { useServerList } from '../../hooks/useServerList';
import { batchLabel } from '../../domain/inventory';
import { DocNo } from '../../components/DocNo';
import { docNoText, namedDoc, numberOr } from '../../lib/docNo';

/** A decision on its way: which card it is for, so only that card's button spins. */
interface Pending {
  isPending: boolean;
  variables?: { id: string };
}
const pendingFor = (m: Pending, id: string) => m.isPending && m.variables?.id === id;

/**
 * Approve / reject one card. `approving` / `rejecting`: this card's decision is on its way (its button spins);
 * `locked`: a decision of this kind is on its way for another card.
 */
function Decide({
  what,
  onApprove,
  onReject,
  approving,
  rejecting,
  locked,
  approveHint,
  rejectHint,
  review,
}: {
  what: string;
  onApprove: (note: string) => void;
  onReject: (note: string) => void;
  approving: boolean;
  rejecting: boolean;
  locked: boolean;
  approveHint: string;
  rejectHint: string;
  /** D2-50: what the approval posts to Tally, shown above the optional note (Enter in it moves to Cancel, never approves). */
  review: FinalReview;
}) {
  return (
    <div className="mt-4 flex justify-end gap-2">
      <Button
        variant="danger"
        size="sm"
        disabled={locked}
        busy={rejecting}
        busyLabel="Rejecting…"
        onClick={async () => {
          const note = await askNote({ title: `Reject ${what}?`, message: rejectHint, label: 'Why is it rejected?', confirmLabel: 'Reject', tone: 'danger' });
          if (note) onReject(note);
        }}
      >
        {/* Named with its document for a screen reader: a list of cards would be "Reject, Approve" again and again */}
        <XCircle className="h-4 w-4" /> Reject<span className="sr-only"> {what}</span>
      </Button>
      <Button
        variant="success"
        size="sm"
        disabled={locked}
        busy={approving}
        busyLabel="Approving…"
        onClick={async () => {
          const note = await askNote({ title: `Approve ${what}?`, message: approveHint, label: 'Approval note', required: false, confirmLabel: 'Approve', tone: 'success', review });
          if (note !== null) onApprove(note);
        }}
      >
        <CheckCircle2 className="h-4 w-4" /> Approve<span className="sr-only"> {what}</span>
      </Button>
    </div>
  );
}

export default function CashStockApprovals() {
  const admin = useAdminActions();
  const actor = useActor();
  const navigate = useNavigate();
  // The supervisor decides; the MD reads. Goods not received are acknowledged by whoever approves credit notes and also
  // holds the acknowledge route's own permission (POST /inventory/returns/:id/acknowledge).
  const decidesNotes = actor.can(DESK_ACCESS.creditNoteDecide);
  const acksFlags = decidesNotes && actor.can(DESK_ACCESS.returnFlagAck);
  const decidesDocs = actor.can(DESK_ACCESS.stockDocDecide);
  const decidesPetty = actor.can(DESK_ACCESS.pettyDecide);
  const noteList = useServerList({ filters: {}, sorts: ['createdAt'] as const, sort: { by: 'createdAt', order: 'desc' }, prefix: 'notes', pageSizes: QUEUE_PAGE_SIZES, defaultSize: QUEUE_PAGE_SIZES[0] });
  // The stock documents page by cursor with their own keys in the address (?docs.cursor=, ?docs.size=), newest first
  const docList = useServerList({ filters: {}, sorts: ['createdAt'] as const, sort: { by: 'createdAt', order: 'desc' }, prefix: 'docs', pageSizes: QUEUE_PAGE_SIZES, defaultSize: QUEUE_PAGE_SIZES[0] });
  const flagList = useServerList({ filters: {}, sorts: ['createdAt'] as const, sort: { by: 'createdAt', order: 'desc' }, prefix: 'flags', pageSizes: QUEUE_PAGE_SIZES, defaultSize: QUEUE_PAGE_SIZES[0] });
  const notesQuery = useCreditNotePage({ ...noteList.query, status: 'AWAITING_APPROVAL' });
  const docsQuery = useStockDocPage({ ...docList.query, status: 'AWAITING_APPROVAL', actorId: actor.id });
  // A1: goods credited but neither received nor acknowledged, filtered and paged on the server (flag=OPEN)
  const flagQuery = useCreditNotePage({ ...flagList.query, flag: 'OPEN' });
  const cashQuery = useOfficeCash();
  const cash = cashQuery.data;
  const waitingNotes = notesQuery.data?.rows ?? [];
  const notesCount = noteList.count(notesQuery.data);
  const flags = flagQuery.data?.rows ?? [];
  const flagsCount = flagList.count(flagQuery.data);
  // Shown while a flag waits, or on a later page of them (a cursor page counts nothing)
  const flagsShown = flags.length > 0 || !!flagList.cursor;
  // An older receivables service does not know the flag filter yet
  const flagsUnsupported = flagQuery.data?.unsupported === true;
  const waitingDocs = docsQuery.data?.rows ?? [];
  const docsCount = docList.count(docsQuery.data);
  const petty = cash?.pettyWaiting ?? [];

  const approveNote = useAction(({ id, note }: { id: string; note: string }) => admin.approveCreditNote(id, note, actor.id));
  const rejectNote = useAction(({ id, note }: { id: string; note: string }) => admin.rejectCreditNote(id, note, actor.id));
  const approveDoc = useAction(({ id, note }: { id: string; note: string }) => admin.approveStockDoc(id, note, actor.id));
  const rejectDoc = useAction(({ id, note }: { id: string; note: string }) => admin.rejectStockDoc(id, note, actor.id));
  const approvePetty = useAction(({ id, note }: { id: string; note: string }) => admin.approvePetty(id, note, actor.id));
  const rejectPetty = useAction(({ id, note }: { id: string; note: string }) => admin.rejectPetty(id, note, actor.id));
  const ack = useAction(({ id, note }: { id: string; note: string }) => admin.acknowledgeReturnFlag(id, note, actor.id));

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Supervisor" title="Cash & stock approvals" subtitle="Credit notes above the limit and cash refunds, petty cash above the limit, and every manual stock adjustment, write-off and release." />

      <section>
        <SectionTitle>Credit notes{notesCount.total !== null ? ` · ${countText(notesCount.total, notesCount.capped)}` : ''}</SectionTitle>
        {queueRead(notesQuery, 'the credit notes waiting') ??
          (waitingNotes.length === 0 && !noteList.cursor ? (
            <EmptyState icon={<ClipboardCheck className="h-7 w-7" />} title="No credit note is waiting" />
          ) : (
            <div className="space-y-3">
              <div className="grid gap-4 lg:grid-cols-2">
                {waitingNotes.map((n) => (
                  <div key={n.id} className="card tint-cash p-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="font-medium text-slate-900">{n.customer.name}</div>
                        <div className="text-xs text-slate-500">
                          {n.kindLabel}
                          {n.invoiceNo ? ` against ${n.invoiceNo}` : ''} · raised by {n.createdByName} · {formatInstant(n.createdAt)}
                        </div>
                        <div className="text-xs text-slate-600">
                          {n.reasonLabel}
                          {n.note ? `: ${n.note}` : ''}
                        </div>
                      </div>
                      <div className="shrink-0 text-right">
                        <div className="font-display text-xl font-bold tabular-nums">{formatINR(n.total)}</div>
                        {n.approvalReasons.map((r) => (
                          <div key={r} className="text-xs text-amber-700">
                            {r}
                          </div>
                        ))}
                      </div>
                    </div>
                    <div className="mt-3">
                      <CreditNoteLinesOnDemand note={n} />
                    </div>
                    {decidesNotes && (
                      <Decide
                        what="this credit note"
                        approving={pendingFor(approveNote, n.id)}
                        rejecting={pendingFor(rejectNote, n.id)}
                        locked={approveNote.isPending || rejectNote.isPending}
                        approveHint={`It takes its number${n.customer.gstin ? ' and IRN' : ''}, and ${n.refundCash ? 'the cash goes back from office cash' : 'the credit reaches the customer'}.`}
                        rejectHint="No number, no credit and no stock movement."
                        review={creditNoteApprovalReview({ customer: n.customer.name, kindLabel: n.kindLabel, invoiceNo: n.invoiceNo, total: n.total, refundCash: Boolean(n.refundCash) })}
                        onApprove={(note) => approveNote.mutate({ id: n.id, note }, { onSuccess: (r) => toast.success(r.cnNo ? `Credit note ${r.cnNo} issued to ${n.customer.name}.` : `Credit note for ${n.customer.name} approved; its number comes from Tally.`) })}
                        onReject={(note) => rejectNote.mutate({ id: n.id, note }, { onSuccess: () => toast.warning(`Credit note for ${n.customer.name} rejected; no credit given.`) })}
                      />
                    )}
                  </div>
                ))}
              </div>
              <Pagination {...noteList.bar(notesQuery.data, notesQuery.isFetching)} noun="credit notes" keyboard={false} />
            </div>
          ))}
      </section>

      {flagQuery.error && !flagQuery.data && (
        <section>
          <SectionTitle>Goods credited but not received</SectionTitle>
          <LoadFailed error={flagQuery.error} onRetry={flagQuery.refetch} what="the goods credited but not received" />
        </section>
      )}
      {flagsUnsupported && (
        <section>
          <SectionTitle>Goods credited but not received</SectionTitle>
          <Notice>This list comes with the next update of the receivables service. Until then open such a note from the credit notes register.</Notice>
        </section>
      )}
      {flagsShown && (
        <section>
          <SectionTitle>Goods credited but not received{flagsCount.total !== null ? ` · ${countText(flagsCount.total, flagsCount.capped)}` : ''}</SectionTitle>
          <div className="space-y-3">
          <div className="grid gap-4 lg:grid-cols-2">
            {flags.map((n) => (
              <div key={n.id} className="card tint-alert p-5">
                <button type="button" onClick={() => navigate(`/billing/credit-notes?note=${n.id}`)} className="font-mono text-sm font-semibold text-brand-700 hover:underline">
                  {docNoText(n.cnNo)}
                </button>
                <div className="font-medium text-slate-900">{n.customer.name}</div>
                <NotReceivedLines note={n} />
                {acksFlags && n.inspection && (
                  <div className="mt-3 flex justify-end">
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={ack.isPending && !pendingFor(ack, n.inspection!.id)}
                      busy={pendingFor(ack, n.inspection!.id)}
                      busyLabel="Saving…"
                      onClick={async () => {
                        const note = await askNote({ title: `Goods not received on ${numberOr(n.cnNo, 'the credit note')}`, message: 'The credit stands. Note what was done about the goods.', label: 'What was done?', confirmLabel: 'Acknowledge', tone: 'warning' });
                        if (note) ack.mutate({ id: n.inspection!.id, note }, { onSuccess: () => toast.success(`${numberOr(n.cnNo, 'Credit note')}: goods not received acknowledged.`) });
                      }}
                    >
                      <ShieldAlert className="h-4 w-4" /> Acknowledge
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
          <Pagination {...flagList.bar(flagQuery.data, flagQuery.isFetching)} noun="credit notes" keyboard={false} />
          </div>
        </section>
      )}

      <section>
        <SectionTitle>Stock adjustments, write-offs & releases{docsCount.total !== null ? ` · ${countText(docsCount.total, docsCount.capped)}` : ''}</SectionTitle>
        {queueRead(docsQuery, 'the stock documents waiting') ??
          (waitingDocs.length === 0 && !docList.cursor ? (
            <EmptyState icon={<ClipboardCheck className="h-7 w-7" />} title="No stock document is waiting" />
          ) : (
            <div className="space-y-3">
              <div className="grid gap-4 lg:grid-cols-2">
                {waitingDocs.map((d) => (
                  <div key={d.id} className="card tint-alert p-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold"><DocNo no={d.docNo} origin={d.origin} /></div>
                        <div className="font-medium text-slate-900">{d.kindLabel}</div>
                        <div className="text-xs text-slate-500">
                          {d.godownName} · raised by {d.createdByName} · {formatInstant(d.createdAt)}
                        </div>
                        <div className="text-xs text-slate-600">
                          {d.reasonLabel}
                          {d.note ? `: ${d.note}` : ''}
                        </div>
                      </div>
                      {d.totalValue != null && (
                        <div className="shrink-0 text-right">
                          <div className="font-display text-xl font-bold tabular-nums">{formatINR(d.totalValue)}</div>
                          <div className="text-xs text-slate-500">at cost</div>
                        </div>
                      )}
                    </div>
                    <ul className="mt-3 space-y-0.5 text-sm">
                      {d.lines.map((l) => (
                        <li key={l.id} className="flex justify-between gap-2">
                          <span className="min-w-0 text-slate-700">
                            {d.kind === 'ADJUSTMENT' && l.qty > 0 ? '+' : ''}
                            {formatQty(l.qty, l.precision)} {l.uom} {l.itemName} · {batchLabel(l)}
                            {d.kind !== 'ADJUSTMENT' && <span className="text-xs text-slate-500"> ({formatQty(l.quarantinedNow, l.precision)} quarantined)</span>}
                          </span>
                          {l.value != null && <span className="shrink-0 tabular-nums">{formatINR(l.value)}</span>}
                        </li>
                      ))}
                    </ul>
                    {decidesDocs && (
                      <Decide
                        what={d.docNo ?? d.kindLabel}
                        approving={pendingFor(approveDoc, d.id)}
                        rejecting={pendingFor(rejectDoc, d.id)}
                        locked={approveDoc.isPending || rejectDoc.isPending}
                        approveHint="Stock moves now, and it shows on the MD dashboard."
                        rejectHint="Stock stays as it is."
                        review={stockDocApprovalReview({ ...d, lines: d.lines.map((l) => ({ itemName: l.itemName, batch: batchLabel(l), qty: l.qty, precision: l.precision, uom: l.uom, adjustment: d.kind === 'ADJUSTMENT' })) })}
                        onApprove={(note) => approveDoc.mutate({ id: d.id, note }, { onSuccess: (r) => toast.success(`${namedDoc(d.kindLabel, r.docNo ?? d.docNo)} posted.`) })}
                        onReject={(note) => rejectDoc.mutate({ id: d.id, note }, { onSuccess: (r) => toast.warning(`${namedDoc(d.kindLabel, r.docNo ?? d.docNo)} rejected; stock unchanged.`) })}
                      />
                    )}
                  </div>
                ))}
              </div>
              <Pagination {...docList.bar(docsQuery.data, docsQuery.isFetching)} noun="stock documents" keyboard={false} />
            </div>
          ))}
      </section>

      <section>
        <SectionTitle>Petty cash above the limit{cash ? ` · ${petty.length}` : ''}</SectionTitle>
        {queueRead(cashQuery, 'the petty cash waiting') ??
          (petty.length === 0 ? (
            <EmptyState icon={<ClipboardCheck className="h-7 w-7" />} title="No petty cash voucher is waiting" />
          ) : (
            <div className="grid gap-4 lg:grid-cols-2">
              {petty.map((v) => (
                <div key={v.id} className="card tint-cash p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold"><DocNo no={v.voucherNo} origin={v.origin} /></div>
                      <div className="font-medium text-slate-900">{v.head.name}</div>
                      <div className="text-xs text-slate-500">
                        Paid to {v.paidTo} · raised by {v.createdByName} · {formatInstant(v.createdAt)}
                      </div>
                      {v.note && <div className="text-xs text-slate-600">{v.note}</div>}
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="font-display text-xl font-bold tabular-nums">{formatINR(v.amount)}</div>
                      <Badge tone="amber">Office cash {formatINR(cash?.balance ?? 0)}</Badge>
                    </div>
                  </div>
                  {decidesPetty && (
                    <Decide
                      what={v.voucherNo ?? 'Petty cash voucher'}
                      approving={pendingFor(approvePetty, v.id)}
                      rejecting={pendingFor(rejectPetty, v.id)}
                      locked={approvePetty.isPending || rejectPetty.isPending}
                      approveHint="The cash is paid from office cash."
                      rejectHint="No cash is paid."
                      review={pettyApprovalReview({ voucherNo: v.voucherNo, head: v.head.name, paidTo: v.paidTo, amount: v.amount })}
                      onApprove={(note) => approvePetty.mutate({ id: v.id, note }, { onSuccess: (r) => toast.success(`${namedDoc('Petty cash', r.voucherNo ?? v.voucherNo)} paid.`) })}
                      onReject={(note) => rejectPetty.mutate({ id: v.id, note }, { onSuccess: (r) => toast.warning(`${namedDoc('Petty cash', r.voucherNo ?? v.voucherNo)} rejected.`) })}
                    />
                  )}
                </div>
              ))}
            </div>
          ))}
      </section>
    </div>
  );
}
