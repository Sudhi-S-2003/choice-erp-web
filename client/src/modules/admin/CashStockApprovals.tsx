// A4: the supervisor's queue for credit notes above the limit and cash refunds, petty cash above the limit, and manual stock documents
// (adjustments, write-offs, releases), plus goods credited but not received. The MD reads it, and every stock document shows on their dashboard.
import { AlertTriangle, CheckCircle2, ClipboardCheck, ShieldAlert, XCircle } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Badge, Button, EmptyState, PageHeader, SectionTitle } from '../../components/ui';
import { DEMO_ACCESS } from '../../data/demoAccess';
import { useActor } from '../../hooks/useActor';
import { useAction, useCreditNotes, useOfficeCash, useStockDocs } from '../../hooks/useApi';
import { formatDateTime, formatINR, formatQty } from '../../lib/format';
import { api } from '../../services/api';
import { askNote } from '../../store/noteDialog';
import { toast } from '../../store/toast';
import { CreditNoteLines } from '../billing/CreditNotes';

function Decide({ what, onApprove, onReject, busy, approveHint, rejectHint }: { what: string; onApprove: (note: string) => void; onReject: (note: string) => void; busy: boolean; approveHint: string; rejectHint: string }) {
  return (
    <div className="mt-4 flex justify-end gap-2">
      <Button
        variant="danger"
        size="sm"
        disabled={busy}
        onClick={async () => {
          const note = await askNote({ title: `Reject ${what}?`, message: rejectHint, label: 'Why is it rejected?', confirmLabel: 'Reject', tone: 'danger' });
          if (note) onReject(note);
        }}
      >
        <XCircle className="h-4 w-4" /> Reject
      </Button>
      <Button
        variant="success"
        size="sm"
        disabled={busy}
        onClick={async () => {
          const note = await askNote({ title: `Approve ${what}?`, message: approveHint, label: 'Approval note', required: false, confirmLabel: 'Approve', tone: 'success' });
          if (note !== null) onApprove(note);
        }}
      >
        <CheckCircle2 className="h-4 w-4" /> Approve
      </Button>
    </div>
  );
}

export default function CashStockApprovals() {
  const actor = useActor();
  const navigate = useNavigate();
  // The supervisor decides; the MD reads. Goods not received are acknowledged by whoever approves credit notes.
  const decidesNotes = actor.can(DEMO_ACCESS.creditNoteDecide);
  const decidesDocs = actor.can(DEMO_ACCESS.stockDocDecide);
  const decidesPetty = actor.can(DEMO_ACCESS.pettyDecide);
  const { data: notes = [] } = useCreditNotes();
  const { data: cash } = useOfficeCash();
  const { data: docs = [] } = useStockDocs(actor.id, actor.role);
  const waitingNotes = notes.filter((n) => n.status === 'AWAITING_APPROVAL');
  const flags = notes.filter((n) => n.inspection && n.inspection.notReceivedQty > 0 && !n.inspection.flagAckAt);
  const waitingDocs = docs.filter((d) => d.status === 'AWAITING_APPROVAL');
  const petty = cash?.pettyWaiting ?? [];

  const approveNote = useAction(({ id, note }: { id: string; note: string }) => api.approveCreditNote(id, note, actor.id));
  const rejectNote = useAction(({ id, note }: { id: string; note: string }) => api.rejectCreditNote(id, note, actor.id));
  const approveDoc = useAction(({ id, note }: { id: string; note: string }) => api.approveStockDoc(id, note, actor.id));
  const rejectDoc = useAction(({ id, note }: { id: string; note: string }) => api.rejectStockDoc(id, note, actor.id));
  const approvePetty = useAction(({ id, note }: { id: string; note: string }) => api.approvePetty(id, note, actor.id));
  const rejectPetty = useAction(({ id, note }: { id: string; note: string }) => api.rejectPetty(id, note, actor.id));
  const ack = useAction(({ id, note }: { id: string; note: string }) => api.acknowledgeReturnFlag(id, note, actor.id));

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Supervisor" title="Cash & stock approvals" subtitle="Credit notes above the limit and cash refunds, petty cash above the limit, and every manual stock adjustment, write-off and release." />

      <section>
        <SectionTitle>Credit notes · {waitingNotes.length}</SectionTitle>
        {waitingNotes.length === 0 ? (
          <EmptyState icon={<ClipboardCheck className="h-7 w-7" />} title="No credit note is waiting" />
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {waitingNotes.map((n) => (
              <div key={n.id} className="card tint-cash p-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-medium text-slate-900">{n.customer.name}</div>
                    <div className="text-xs text-slate-500">
                      {n.kindLabel}
                      {n.invoiceNo ? ` against ${n.invoiceNo}` : ''} · raised by {n.createdByName} · {formatDateTime(n.createdAt)}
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
                  <CreditNoteLines note={n} />
                </div>
                {decidesNotes && (
                  <Decide
                    what="this credit note"
                    busy={approveNote.isPending || rejectNote.isPending}
                    approveHint={n.refundCash ? 'It takes its number and IRN, and the cash goes back from office cash.' : 'It takes its number and IRN, and the credit reaches the customer.'}
                    rejectHint="No number, no credit and no stock movement."
                    onApprove={(note) => approveNote.mutate({ id: n.id, note }, { onSuccess: (r) => toast.success(`${r.cnNo} issued.`) })}
                    onReject={(note) => rejectNote.mutate({ id: n.id, note }, { onSuccess: () => toast.warning('Credit note rejected.') })}
                  />
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {flags.length > 0 && (
        <section>
          <SectionTitle>Goods credited but not received · {flags.length}</SectionTitle>
          <div className="grid gap-4 lg:grid-cols-2">
            {flags.map((n) => (
              <div key={n.id} className="card tint-alert p-5">
                <button type="button" onClick={() => navigate(`/billing/credit-notes?note=${n.id}`)} className="font-mono text-sm font-semibold text-brand-700 hover:underline">
                  {n.cnNo}
                </button>
                <div className="font-medium text-slate-900">{n.customer.name}</div>
                <ul className="mt-2 space-y-1 text-sm text-rose-800">
                  {n.lines
                    .filter((l) => (l.notReceivedQty ?? 0) > 0)
                    .map((l) => (
                      <li key={l.id} className="flex gap-1.5">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {l.notReceivedQty} {l.item.primaryUom} {l.item.name} not received, signed off by {n.inspectedByName}
                      </li>
                    ))}
                </ul>
                {decidesNotes && (
                  <div className="mt-3 flex justify-end">
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={ack.isPending}
                      onClick={async () => {
                        const note = await askNote({ title: `Goods not received on ${n.cnNo}`, message: 'The credit stands. Note what was done about the goods.', label: 'What was done?', confirmLabel: 'Acknowledge', tone: 'warning' });
                        if (note) ack.mutate({ id: n.inspection!.id, note }, { onSuccess: () => toast.success('Acknowledged.') });
                      }}
                    >
                      <ShieldAlert className="h-4 w-4" /> Acknowledge
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      <section>
        <SectionTitle>Stock adjustments, write-offs & releases · {waitingDocs.length}</SectionTitle>
        {waitingDocs.length === 0 ? (
          <EmptyState icon={<ClipboardCheck className="h-7 w-7" />} title="No stock document is waiting" />
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {waitingDocs.map((d) => (
              <div key={d.id} className="card tint-alert p-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-mono text-sm font-semibold">{d.docNo}</div>
                    <div className="font-medium text-slate-900">{d.kindLabel}</div>
                    <div className="text-xs text-slate-500">
                      {d.godownName} · raised by {d.createdByName} · {formatDateTime(d.createdAt)}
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
                        {formatQty(l.qty, l.precision)} {l.uom} {l.itemName} · {l.batchNumber}
                        {d.kind !== 'ADJUSTMENT' && <span className="text-xs text-slate-500"> ({formatQty(l.quarantinedNow, l.precision)} quarantined)</span>}
                      </span>
                      {l.value != null && <span className="shrink-0 tabular-nums">{formatINR(l.value)}</span>}
                    </li>
                  ))}
                </ul>
                {decidesDocs && (
                  <Decide
                    what={d.docNo}
                    busy={approveDoc.isPending || rejectDoc.isPending}
                    approveHint="Stock moves now, and it shows on the MD dashboard."
                    rejectHint="Stock stays as it is."
                    onApprove={(note) => approveDoc.mutate({ id: d.id, note }, { onSuccess: (r) => toast.success(`${r.docNo} posted.`) })}
                    onReject={(note) => rejectDoc.mutate({ id: d.id, note }, { onSuccess: (r) => toast.warning(`${r.docNo} rejected; stock unchanged.`) })}
                  />
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <section>
        <SectionTitle>Petty cash above the limit · {petty.length}</SectionTitle>
        {petty.length === 0 ? (
          <EmptyState icon={<ClipboardCheck className="h-7 w-7" />} title="No petty cash voucher is waiting" />
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {petty.map((v) => (
              <div key={v.id} className="card tint-cash p-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-mono text-sm font-semibold">{v.voucherNo}</div>
                    <div className="font-medium text-slate-900">{v.head.name}</div>
                    <div className="text-xs text-slate-500">
                      Paid to {v.paidTo} · raised by {v.createdByName} · {formatDateTime(v.createdAt)}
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
                    what={v.voucherNo}
                    busy={approvePetty.isPending || rejectPetty.isPending}
                    approveHint="The cash is paid from office cash."
                    rejectHint="No cash is paid."
                    onApprove={(note) => approvePetty.mutate({ id: v.id, note }, { onSuccess: (r) => toast.success(`${r.voucherNo} paid.`) })}
                    onReject={(note) => rejectPetty.mutate({ id: v.id, note }, { onSuccess: (r) => toast.warning(`${r.voucherNo} rejected.`) })}
                  />
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
