// One e-Invoice or e-Way Bill, opened from the statutory register (billing > e-Invoices & e-Way Bills) or from an order's
// statutory panel (StatutoryDocs.tsx): everything compliance-einvoice-service holds on it, its PDFs, and what may be done to
// it now (web 0.1.0, 26 Nov 2026):
// - e-Invoice: try registering again (compliance:einvoice_irn), cancel the IRN within 24 hours of the acknowledgement with an
//   IRP reason and a remark (compliance:einvoice_cancel; refused while its e-Way Bill is live, after the window, and once the
//   invoice is on the customer's bills).
// - e-Way Bill: the vehicle history, Part B to another vehicle (with where the goods are now, which the portal requires), extend
//   near expiry, cancel within 24 hours of generation
//   (compliance:eway_bill_update), try generating again (compliance:eway_bill).
// Every action is checked by the service; the windows here only say early why a button is off. Cancelling cannot be undone,
// so it asks for the reason in its own dialog, with the consequence in words, before anything is sent.
import { useQuery, useQueryClient } from '@tanstack/react-query';
import QRCode from 'qrcode';
import { Ban, CalendarClock, Download, ExternalLink, FileText, MoreHorizontal, QrCode, RefreshCw, Truck } from 'lucide-react';
import { useCallback, useId, useState, type ComponentProps, type ReactNode } from 'react';
import type { ApiEInvoiceDetail, ApiEwayDetail, ApiEwayRow } from '../../api/compliance';
import { ROUTES, type RouteKey } from '../../auth/routes.generated';
import { useSession } from '../../auth/session';
import { LoadFailed } from '../../components/messages';
import { DocNo } from '../../components/DocNo';
import { HistoryPanel } from '../../components/HistoryPanel';
import { Badge, Button, MappedBadge, Menu, Modal, NumberInput, OFFLINE_PAUSED_TITLE, Select, TextArea, cx, type MenuItem, type StatusLook } from '../../components/ui';
import {
  EINVOICE_CANCEL_REASONS,
  EWB_CANCEL_REASONS,
  EWB_EXTEND_REASONS,
  EWB_MAX_DISTANCE_KM,
  EWB_PLACE_MAX,
  EWB_VEHICLE_REASONS,
  EWB_VEHICLE_REMARK_MAX,
  REMARK_MAX,
  einvoiceCancelWindow,
  ewayBillIsLive,
  ewayCancelWindow,
  ewayExtendWindow,
  ewayVehicleState,
  hasSampleTimes,
  placeProblem,
  reasonLabel,
  remarkProblem,
  statutoryWords,
  vehicleProblem,
  type ReasonOption,
} from '../../domain/statutory';
import { docIdOfRow } from '../../domain/orderInvoices';
import { confirmFinal, type FinalRequest } from '../../store/confirm';
import { useActor } from '../../hooks/useActor';
import { LIVE, useAction } from '../../hooks/useApi';
import { invalidateLive } from '../../hooks/liveCache';
import { saveFile } from '../../lib/csv';
import { formatINR } from '../../lib/format';
import { formatBusinessDate, formatInstant } from '../../lib/time';
import { GST_STATE_OPTIONS, stateName } from '../../lib/gstStates';
import { docNoText, hasNumber, namedDoc } from '../../lib/docNo';
import { useWritesPaused } from '../../store/network';
import { toast } from '../../store/toast';
import { useDocumentFile } from '../../components/DocumentButton';
import { einvoiceDoc, ewayBillDoc, invoiceDoc } from '../../lib/documentRefs';
import { splitPhoneActions, type RankedAction } from '../billing/footerActions';
import { notNeeded } from './noPaper';
import { TallyAlterNoteView } from '../../components/TallyRequestNote';
import { offersEInvoiceCancel, PROVEN_IN_T0, stopTallyWords } from '../../domain/tallyRequest';

const loadLive = () => import('../../api/billingLive');

export const EINVOICE_LOOK: Record<string, StatusLook> = {
  GENERATED: { label: 'Registered', tone: 'emerald' },
  PENDING_RETRY: { label: 'Waiting to register', tone: 'amber' },
  DEAD_LETTER: { label: 'Registration failed', tone: 'rose' },
  NOT_APPLICABLE: { label: 'Not needed (no buyer GSTIN)', tone: 'slate' },
  CANCELLED: { label: 'Cancelled', tone: 'slate' },
};
export const EWAY_LOOK: Record<string, StatusLook> = {
  ACTIVE: { label: 'Active', tone: 'emerald' },
  PART_A: { label: 'Part A only (no vehicle yet)', tone: 'amber' },
  PENDING_RETRY: { label: 'Waiting to generate', tone: 'amber' },
  DEAD_LETTER: { label: 'Generation failed', tone: 'rose' },
  EXPIRED: { label: 'Expired', tone: 'slate' },
  CANCELLED: { label: 'Cancelled', tone: 'slate' },
};
/** An e-Invoice that is not needed says its own reason, from the server's flags: no GSTIN, a bill of supply (D2-52), or from Tally. */
export const einvoiceLookOf = (row: Parameters<typeof notNeeded>[0]): Record<string, StatusLook> => ({
  ...EINVOICE_LOOK,
  NOT_APPLICABLE: { label: `Not needed (${notNeeded(row).short})`, tone: 'slate' },
});
export const DOC_TYPE_LABEL: Record<string, string> = { INV: 'Tax invoice', CRN: 'Credit note', CHL: 'Delivery challan' };
/**
 * A document's kind in words. An invoice is a Bill of Supply when compliance decided so (every line at 0% and no taxable
 * charge, D2-52 piece 9e): its own flag on the row, never worked out here from the rates.
 */
export const docTypeLabel = (row: { docType?: string | null; billOfSupply?: boolean | null }): string =>
  row.docType === 'INV' && row.billOfSupply ? 'Bill of Supply' : (DOC_TYPE_LABEL[row.docType ?? ''] ?? row.docType ?? 'invoice');

/** May the person call this route (its permissions, from auth/routes.generated.ts)? */
/** A Ship to or a godown in one line (0.2.0 D2-52): its name, address, place, pincode and GSTIN, those it has. */
export const placeLine = (p: { name: string; address?: string | null; city?: string | null; pincode?: string | null; gstin?: string | null }): string =>
  [p.name, p.address, [p.city, p.pincode].filter(Boolean).join(' '), p.gstin ? `GSTIN ${p.gstin}` : null].filter((x) => !!x && String(x).trim()).join(', ');

export function useRouteCan() {
  const { allows } = useActor();
  // Stable while the session's permissions are (useActor memoises `allows`): safe in dependency lists
  return useCallback((route: RouteKey) => allows(ROUTES[route].anyOf), [allows]);
}

/** A file from the service saved under its own name (or the fallback), with the failure in a toast. */
export async function saveDownload(get: () => Promise<{ blob: Blob; fileName: string | null }>, fallback: string) {
  try {
    const r = await get();
    saveFile(r.fileName ?? fallback, r.blob);
  } catch (e) {
    toast.error(e as Error);
  }
}

// ---------------------------------------------------------------- pieces

/** A label and its value, in the dialogs' two-column facts. Nothing for an empty value. */
function Fact({ label, children, mono, wide }: { label: string; children: ReactNode; mono?: boolean; wide?: boolean }) {
  if (children === null || children === undefined || children === '' || children === false) return null;
  return (
    <div className={cx('min-w-0', wide && 'sm:col-span-2')}>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className={cx('mt-0.5 text-slate-900', mono ? 'break-all font-mono text-xs' : 'break-words')}>{children}</dd>
    </div>
  );
}

function Section({ title, children, tone }: { title: string; children: ReactNode; tone?: 'rose' | 'amber' }) {
  return (
    <section className={cx('rounded-xl border p-3', tone === 'rose' ? 'border-rose-200 bg-rose-50/60' : tone === 'amber' ? 'border-amber-200 bg-amber-50/60' : 'border-slate-200')} aria-label={title}>
      <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-600">{title}</h3>
      <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">{children}</dl>
    </section>
  );
}

/** Beside a closed window of a test document: its times are the test portal's, not today's. */
function SampleTimesNote() {
  return <p className="text-xs text-slate-600">This is a test document. The test portal gives every document the same old times, so its windows are over from the start. A real document counts from the time it is made.</p>;
}

/** Why an action is off, in words under the facts (never only a tooltip). */
function Why({ children }: { children: ReactNode }) {
  return <p className="text-xs text-slate-600">{children}</p>;
}

interface FooterAction extends RankedAction {
  label: string;
  icon: ReactNode;
  onSelect: () => void;
  variant?: ComponentProps<typeof Button>['variant'];
  busy?: boolean;
  busyLabel?: string;
  /** Paused offline (it writes). */
  writes?: boolean;
}

/** The dialog's buttons: every one from 640 px, the main two and a More menu below it (billing/footerActions.ts). */
function ActionFooter({ actions, onClose }: { actions: FooterAction[]; onClose: () => void }) {
  const paused = useWritesPaused();
  const phone = splitPhoneActions(actions);
  return (
    <>
      {phone.more.length > 0 && (
        <Menu
          label={
            <>
              <MoreHorizontal className="h-4 w-4" aria-hidden /> More
            </>
          }
          ariaLabel={`More actions: ${phone.more.map((a) => a.label).join(', ')}`}
          align="start"
          buttonClassName="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-white px-3.5 text-sm font-semibold text-slate-700 shadow-sm ring-1 ring-inset ring-slate-300 hover:bg-slate-50 hover:text-slate-900 sm:hidden [@media(pointer:coarse)]:h-12"
          items={phone.more.flatMap((a, i): MenuItem[] => {
            const off = a.writes && paused;
            const item: MenuItem = {
              key: a.key,
              label: a.busy ? (a.busyLabel ?? a.label) : a.label,
              text: a.label,
              icon: a.icon,
              tone: a.danger ? 'danger' : undefined,
              onSelect: a.onSelect,
              disabled: a.busy || off,
              reason: a.busy ? a.busyLabel : off ? OFFLINE_PAUSED_TITLE : undefined,
            };
            return a.danger && i > 0 && !phone.more[i - 1].danger ? [{ key: `${a.key}-line`, label: '', kind: 'separator' }, item] : [item];
          })}
        />
      )}
      {actions.map((a) => (
        <Button
          key={a.key}
          variant={a.variant ?? 'secondary'}
          offline={a.writes ? 'pause' : 'ok'}
          onClick={a.onSelect}
          busy={a.busy}
          busyLabel={a.busyLabel}
          className={phone.buttons.has(a.key) ? 'max-sm:flex-1' : 'hidden sm:inline-flex'}
        >
          {a.icon} {a.label}
        </Button>
      ))}
      <Button variant="ghost" offline="ok" onClick={onClose} className={cx(actions.length > 0 && 'hidden sm:inline-flex')}>
        Close
      </Button>
    </>
  );
}

// ---------------------------------------------------------------- the reason dialog (cancel, Part B, extend)

export interface ReasonAnswer {
  reasonCode: string;
  remark: string;
}

interface ReasonDialogProps {
  open: boolean;
  title: string;
  /** What will happen, in words (and that it cannot be undone, for a cancellation). */
  subtitle: ReactNode;
  reasons: readonly ReasonOption[];
  remarkRequired: boolean;
  /** What the portal keeps of the remark; 100 characters unless said. */
  remarkMax?: number;
  confirmLabel: string;
  busyLabel: string;
  tone: 'danger' | 'primary';
  busy: boolean;
  onConfirm: (answer: ReasonAnswer) => void;
  onClose: () => void;
  /** Fields of its own above the reason (the vehicle number, the distance left), and whether they are complete. */
  /** Fields of the action's own above the reason; as a function, told whether the confirm was tried (to say what is missing only then). */
  children?: ReactNode | ((tried: boolean) => ReactNode);
  ready?: boolean;
}

/**
 * The reason, from the portal's own list, and a remark (required for a cancellation, 100 characters at most, 50 for a vehicle). The confirm
 * stays off until both are right; a destructive one starts focus on Cancel, so Enter alone never cancels a document.
 */
export function ReasonDialog({ open, ...props }: ReasonDialogProps) {
  // Mounted only while open: each opening starts empty, with no effect resetting what was typed last time
  return open ? <OpenReasonDialog {...props} /> : null;
}

function OpenReasonDialog({ title, subtitle, reasons, remarkRequired, remarkMax = REMARK_MAX, confirmLabel, busyLabel, tone, busy, onConfirm, onClose, children, ready = true }: Omit<ReasonDialogProps, 'open'>) {
  const id = useId();
  const [reason, setReason] = useState('');
  const [remark, setRemark] = useState('');
  const [tried, setTried] = useState(false);
  const remarkWrong = remarkProblem(remark, remarkRequired, remarkMax);
  const remarkLong = remark.trim().length > remarkMax;
  const complete = !!reason && !remarkWrong && ready;
  const confirm = () => {
    setTried(true);
    if (complete) onConfirm({ reasonCode: reason, remark: remark.trim() });
  };
  const touch = 'min-h-[48px] sm:min-h-0';
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      role={tone === 'danger' ? 'alertdialog' : 'dialog'}
      title={title}
      subtitle={subtitle}
      dirty={!!reason || !!remark.trim()}
      dismissible={!busy}
      footer={
        <>
          <Button variant="secondary" className={touch} offline="ok" onClick={onClose} disabled={busy} data-autofocus={tone === 'danger' ? true : undefined}>
            Cancel
          </Button>
          <Button variant={tone} className={touch} offline="pause" busy={busy} busyLabel={busyLabel} onClick={confirm}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {typeof children === 'function' ? children(tried) : children}
        <div>
          <label htmlFor={`${id}-reason`} className="label">
            Reason
          </label>
          <Select id={`${id}-reason`} value={reason} onChange={setReason} options={reasons} placeholder="Choose the reason…" invalid={tried && !reason} describedBy={tried && !reason ? `${id}-reason-why` : undefined} />
          {tried && !reason && (
            <p id={`${id}-reason-why`} className="mt-1 text-xs text-rose-700">
              Choose the reason the portal will record.
            </p>
          )}
        </div>
        <div>
          <label htmlFor={`${id}-remark`} className="label">
            Remark{!remarkRequired && <span className="ml-1 normal-case tracking-normal text-slate-400">(optional)</span>}
          </label>
          <TextArea
            id={`${id}-remark`}
            minRows={2}
            maxLength={remarkMax + 20}
            large
            counter={false}
            className="sm:text-sm"
            value={remark}
            onChange={(e) => setRemark(e.target.value)}
            aria-invalid={(tried || remarkLong) && !!remarkWrong}
            aria-describedby={`${id}-remark-hint`}
          />
          <p id={`${id}-remark-hint`} className={cx('mt-1 text-xs', (tried || remarkLong) && remarkWrong ? 'text-rose-700' : 'text-slate-500')}>
            {(tried || remarkLong) && remarkWrong ? remarkWrong : `${remark.trim().length} of ${remarkMax} characters`}
          </p>
        </div>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------- e-Invoice

export function EInvoiceDialog({ id, onClose, onOpenEway, onOpenOrder }: { id: string | null; onClose: () => void; onOpenEway?: (id: string) => void; onOpenOrder?: (orderId: string) => void }) {
  const company = useSession((s) => s.activeCompany);
  const qc = useQueryClient();
  const can = useRouteCan();
  const { data: e, error, refetch, isLoading } = useQuery<ApiEInvoiceDetail, Error>({
    queryKey: [LIVE, company, 'einvoice', id],
    queryFn: async ({ signal }) => (await loadLive()).getEInvoice(id!, signal),
    enabled: !!company && !!id,
    staleTime: 15_000,
  });
  // Its e-Way Bill's state decides whether the IRN may be cancelled (a live one blocks it): read when the person may
  const ewayId = e?.ewayBillId ?? null;
  const { data: eway } = useQuery<ApiEwayDetail, Error>({
    queryKey: [LIVE, company, 'eway-bill', ewayId],
    queryFn: async ({ signal }) => (await loadLive()).getEwayBill(ewayId!, signal),
    enabled: !!company && !!ewayId && can('GET /compliance/eway-bills/:id'),
    staleTime: 15_000,
  });
  const done = () => void invalidateLive(qc, 'statutory');
  const retry = useAction(async (docId: string) => (await loadLive()).retryEInvoice(docId), statutoryWords);
  const cancel = useAction(async (a: { docId: string } & ReasonAnswer) => (await loadLive()).cancelEInvoice(a.docId, a), statutoryWords);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const files = useDocumentFile();

  const actions: FooterAction[] = [];
  let cancelWhy: string | null = null;
  if (e) {
    if ((e.status === 'PENDING_RETRY' || e.status === 'DEAD_LETTER') && can('POST /compliance/einvoices/:id/retry'))
      actions.push({
        key: 'retry',
        rank: 1,
        writes: true,
        variant: 'primary',
        label: retryLabel('einvoice', e.status),
        icon: <RefreshCw className="h-4 w-4" />,
        busy: retry.isPending,
        busyLabel: 'Queuing…',
        onSelect: () => void confirmFinal({ ...statutoryRetryReview('einvoice', e.docNo, e.errorText ?? e.lastError, e.status), send: () => retry.mutateAsync(e.id, { onSuccess: (r) => (toast.info(retryQueued('einvoice', docNoText(e.docNo), r.corrected)), done()) }) }),
      });
    if (e.irn && can('GET /compliance/einvoices/:id/pdf'))
      actions.push({
        key: 'pdf',
        rank: 2,
        label: 'e-Invoice PDF',
        icon: <QrCode className="h-4 w-4" />,
        busy: busy === 'pdf',
        busyLabel: 'Downloading…',
        onSelect: () => {
          setBusy('pdf');
          void files.save(einvoiceDoc(e.id)).finally(() => setBusy(null));
        },
      });
    if (e.orderId && e.docType === 'INV' && can('GET /compliance/invoices/:id/pdf'))
      actions.push({
        key: 'invoice',
        rank: 3,
        label: e.billOfSupply ? 'Bill of Supply PDF' : 'Tax invoice PDF',
        icon: <Download className="h-4 w-4" />,
        busy: busy === 'invoice',
        busyLabel: 'Downloading…',
        onSelect: () => {
          setBusy('invoice');
          void files.save(invoiceDoc(docIdOfRow(e, e.orderId!), 'ALL')).finally(() => setBusy(null));
        },
      });
    if (e.orderId && onOpenOrder && can('GET /orders/:id')) actions.push({ key: 'order', rank: 4, label: 'Open the order', icon: <FileText className="h-4 w-4" />, onSelect: () => onOpenOrder(e.orderId!) });
    // 0.2.0 piece 13a (T0): a credit note's IRN cancel stays hidden (the Credit Note voucher is not proven on the local Tally)
    if (can('POST /compliance/einvoices/:id/cancel') && e.status === 'GENERATED' && offersEInvoiceCancel(e.docType)) {
      const w = einvoiceCancelWindow({ ...e, ewayBillLive: ewayBillIsLive(eway?.status) });
      if (w.open) actions.push({ key: 'cancel', rank: 9, danger: true, writes: true, variant: 'danger', label: 'Cancel IRN', icon: <Ban className="h-4 w-4" />, onSelect: () => setAsking(true) });
      else cancelWhy = w.why;
    } else if (can('POST /compliance/einvoices/:id/cancel') && e.status === 'GENERATED' && e.docType === 'CRN') {
      cancelWhy = "a credit note's IRN cancel isn't offered here yet, because its change in Tally is not proven. Ask the accountant.";
    }
  }
  const closesAt = e && e.status === 'GENERATED' ? einvoiceCancelWindow(e).closesAt : undefined;

  return (
    <>
      <Modal
        open={!!id && !asking}
        onClose={onClose}
        size="lg"
        title={
          <span className="flex flex-wrap items-center gap-2">
            <span className="inline-flex flex-wrap items-center gap-1.5">e-Invoice {e ? <DocNo no={e.docNo} origin={e.origin} /> : null}</span>
            {e && <MappedBadge map={einvoiceLookOf(e)} value={e.status} />}
          </span>
        }
        subtitle={e ? `${docTypeLabel(e)} of ${formatBusinessDate(e.invoiceDate)}${e.buyerName ? ` to ${e.buyerName}` : ''}` : undefined}
        footer={e ? <ActionFooter actions={actions} onClose={onClose} /> : undefined}
      >
        {error && !e ? (
          <LoadFailed error={error} words={statutoryWords(error) ?? undefined} onRetry={refetch} what="the e-Invoice" />
        ) : isLoading || !e ? (
          <DialogSkeleton />
        ) : (
          <div className="space-y-3">
            {e.documentNotice && <Badge tone="amber">{e.documentNotice}</Badge>}
            <Section title="Invoice">
              <Fact label="Number">
                <DocNo no={e.docNo} />
              </Fact>
              <Fact label="Invoice date">{formatBusinessDate(e.invoiceDate)}</Fact>
              <Fact label="Buyer">{e.buyerName ?? '—'}</Fact>
              <Fact label="Buyer GSTIN" mono>
                {e.buyerGstin ?? 'Unregistered'}
              </Fact>
              {e.refDocNo && (
                <Fact label="Against invoice" mono>
                  {e.refDocNo}
                </Fact>
              )}
              <Fact label="Place of supply">{e.placeOfSupply ? `${e.placeOfSupply}${e.isInterState ? ' (inter-state)' : ''}` : null}</Fact>
              {/* 0.2.0 D2-52: the bill's Ship to (D8) and the godown the goods left from (D6), as issued */}
              {e.shipTo && (
                <Fact label="Ship to" wide>
                  {placeLine(e.shipTo)}
                </Fact>
              )}
              {e.dispatchFrom && (
                <Fact label="Dispatched from" wide>
                  {placeLine(e.dispatchFrom)}
                </Fact>
              )}
              <Fact label="Taxable value">{e.taxableValue != null ? formatINR(e.taxableValue) : null}</Fact>
              {/* Freight is a taxed line at 18% (SAC 9965, D2-52): inside the taxable value and the tax above */}
              {(e.freightValue ?? 0) > 0 && <Fact label="Of which freight (SAC 9965, 18%)">{formatINR(e.freightValue ?? 0)}</Fact>}
              <Fact label="Tax">{e.cgst != null || e.igst != null ? (e.igst ? `IGST ${formatINR(e.igst)}` : `CGST ${formatINR(e.cgst ?? 0)} · SGST ${formatINR(e.sgst ?? 0)}`) : null}</Fact>
              <Fact label="Invoice value">
                <span className="font-semibold">{formatINR(e.invoiceValue)}</span>
              </Fact>
            </Section>
            {e.status === 'GENERATED' || e.status === 'CANCELLED' ? (
              <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_auto]">
                <Section title="Registration">
                  <Fact label="IRN" mono wide>
                    {e.irn}
                  </Fact>
                  <Fact label="Ack no" mono>
                    {e.ackNo}
                  </Fact>
                  <Fact label="Acknowledged">{e.ackDate ? formatInstant(e.ackDate) : null}</Fact>
                  {closesAt && e.status === 'GENERATED' && <Fact label="Can be cancelled until">{formatInstant(closesAt)}</Fact>}
                </Section>
                {e.signedQr && e.status === 'GENERATED' && <SignedQrImage value={e.signedQr} />}
              </div>
            ) : e.status === 'NOT_APPLICABLE' ? (
              <p className="text-sm text-slate-600">
                {e.billOfSupply
                  ? 'A Bill of Supply: every line is nil-rated and nothing on it is taxed, so no IRN is due. The bill of supply is the document.'
                  : 'The buyer has no GSTIN, so no IRN is due: the tax invoice is the document.'}
              </p>
            ) : (
              <Section title="Registration attempts" tone={e.status === 'DEAD_LETTER' ? 'rose' : 'amber'}>
                <Fact label="Attempts">{String(e.attempts)}</Fact>
                <Fact label="Last attempt">{e.lastAttemptAt ? formatInstant(e.lastAttemptAt) : null}</Fact>
                <Fact label="Next attempt">{e.status === 'PENDING_RETRY' ? (e.nextAttemptAt ? formatInstant(e.nextAttemptAt) : 'Soon') : 'None: it waits for a person'}</Fact>
                <Fact label="Last answer" wide>
                  {e.errorText ?? e.lastError}
                </Fact>
              </Section>
            )}
            {e.status === 'CANCELLED' && (
              <Section title="Cancellation" tone="rose">
                <Fact label="Cancelled">{e.cancelledAt ? formatInstant(e.cancelledAt) : null}</Fact>
                <Fact label="Reason">{reasonLabel(EINVOICE_CANCEL_REASONS, e.cancelReasonCode)}</Fact>
                <Fact label="Remark" wide>
                  {e.cancelRemark}
                </Fact>
              </Section>
            )}
            {e.ewayBillId && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 p-3 text-sm">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <Truck className="h-4 w-4 text-slate-500" aria-hidden />
                  <span className="font-medium text-slate-900">e-Way Bill</span>
                  {e.ewbNo && <span className="font-mono text-xs">{e.ewbNo}</span>}
                  {eway && <MappedBadge map={EWAY_LOOK} value={eway.status} />}
                </div>
                {onOpenEway && can('GET /compliance/eway-bills/:id') && (
                  <Button size="sm" variant="ghost" offline="ok" onClick={() => onOpenEway(e.ewayBillId!)}>
                    <ExternalLink className="h-4 w-4" /> Open
                  </Button>
                )}
              </div>
            )}
            <TallyAlterNoteView doc={e} />
            {cancelWhy && <Why>Cancel IRN is off: {cancelWhy}</Why>}
            {cancelWhy && hasSampleTimes(e, e.ackDate) && <SampleTimesNote />}
            {/* 0.2.0 part 5-20b: its trail (compliance:einvoice_view); the rows carry no name, the panel names people by id */}
            <HistoryPanel of={{ kind: 'einvoice', id: e.id }} className="rounded-xl border border-slate-200 p-3" />
          </div>
        )}
      </Modal>
      <ReasonDialog
        open={asking && !!e}
        title={`Cancel the IRN of ${docNoText(e?.docNo)}?`}
        subtitle="The IRP cancels the IRN at once and this cannot be undone: the invoice number stays used, and a corrected invoice needs a new number."
        reasons={EINVOICE_CANCEL_REASONS}
        remarkRequired
        tone="danger"
        confirmLabel="Cancel the IRN"
        busyLabel="Cancelling…"
        busy={cancel.isPending}
        onClose={() => setAsking(false)}
        onConfirm={(a) =>
          cancel.mutate(
            { docId: e!.id, ...a },
            {
              onSuccess: (r) => {
                toast.success(`IRN of ${docNoText(e!.docNo)} cancelled.${stopTallyWords(r.tallyAlter)}`);
                setAsking(false);
                done();
              },
            },
          )
        }
      />
    </>
  );
}

function DialogSkeleton() {
  return (
    <div role="status" aria-busy="true" className="space-y-3">
      <span className="sr-only">Reading the document…</span>
      {[0, 1].map((k) => (
        <div key={k} aria-hidden className="space-y-2 rounded-xl border border-slate-200 p-3">
          {['40%', '70%', '55%'].map((w) => (
            <span key={w} className="block h-3 animate-pulse rounded bg-slate-200/80 motion-reduce:animate-none" style={{ width: w }} />
          ))}
        </div>
      ))}
    </div>
  );
}

/** The signed QR as a picture (the same string the IRP signed; a sandbox stand-in on staging). */
export function SignedQrImage({ value }: { value: string }) {
  // Drawn through the query layer (kept per QR string, never redrawn), not in an effect
  const { data: src } = useQuery({ queryKey: ['signed-qr', value], queryFn: () => QRCode.toDataURL(value, { errorCorrectionLevel: 'M', margin: 1, width: 176 }), staleTime: Infinity });
  return src ? <img src={src} alt="Signed e-Invoice QR code" className="h-36 w-36 self-start rounded-lg border border-slate-200 bg-white p-1" /> : <div className="h-36 w-36 rounded-lg bg-slate-100" aria-hidden="true" />;
}

// ---------------------------------------------------------------- e-Way Bill

type EwayAsk = 'vehicle' | 'extend' | 'cancel' | null;

/** Validity in words: until when, or what it lacks. */
export function validityText(w: Pick<ApiEwayRow, 'status' | 'validUpto'>): string {
  if (w.validUpto) return `${w.status === 'EXPIRED' ? 'Expired' : 'Valid until'} ${formatInstant(w.validUpto)}`;
  if (w.status === 'PART_A') return 'No validity until a vehicle is on Part B';
  return '—';
}

export function EwayBillDialog({ id, onClose, onOpenOrder }: { id: string | null; onClose: () => void; onOpenOrder?: (orderId: string) => void }) {
  const company = useSession((s) => s.activeCompany);
  const qc = useQueryClient();
  const can = useRouteCan();
  const { data: w, error, refetch, isLoading } = useQuery<ApiEwayDetail, Error>({
    queryKey: [LIVE, company, 'eway-bill', id],
    queryFn: async ({ signal }) => (await loadLive()).getEwayBill(id!, signal),
    enabled: !!company && !!id,
    staleTime: 15_000,
  });
  const done = () => void invalidateLive(qc, 'statutory');
  const retry = useAction(async (docId: string) => (await loadLive()).retryEwayBill(docId), statutoryWords);
  const vehicle = useAction(async (a: { docId: string; vehicleNo: string; from?: { place: string; stateCode: string } } & ReasonAnswer) => (await loadLive()).updateEwayVehicle(a.docId, a), statutoryWords);
  const extend = useAction(async (a: { docId: string; remainingDistanceKm: number; vehicleNo?: string } & ReasonAnswer) => (await loadLive()).extendEwayBill(a.docId, a), statutoryWords);
  const cancel = useAction(async (a: { docId: string } & ReasonAnswer) => (await loadLive()).cancelEwayBill(a.docId, a), statutoryWords);
  const [ask, setAsk] = useState<EwayAsk>(null);
  const [busy, setBusy] = useState(false);
  const files = useDocumentFile();
  const [vehicleNo, setVehicleNo] = useState('');
  const [distance, setDistance] = useState('');
  const [place, setPlace] = useState('');
  const [stateCode, setStateCode] = useState('');
  // The vehicle, place and distance are filled as a form opens (in the handler), never by an effect watching the bill
  const openForm = (what: Exclude<EwayAsk, null>) => {
    setVehicleNo(what === 'extend' ? (w?.partB?.vehicleNo ?? '') : '');
    setDistance('');
    setPlace(w?.dispatchPlace?.place ?? '');
    setStateCode(w?.dispatchPlace?.stateCode ?? '');
    setAsk(what);
  };

  const actions: FooterAction[] = [];
  const offWhy: string[] = [];
  const updates = can('PUT /compliance/eway-bills/:id/vehicle');
  if (w) {
    if ((w.status === 'PENDING_RETRY' || w.status === 'DEAD_LETTER') && can('POST /compliance/eway-bills/:id/retry'))
      actions.push({
        key: 'retry',
        rank: 1,
        writes: true,
        variant: 'primary',
        label: retryLabel('eway', w.status),
        icon: <RefreshCw className="h-4 w-4" />,
        busy: retry.isPending,
        busyLabel: 'Queuing…',
        onSelect: () => void confirmFinal({ ...statutoryRetryReview('eway', w.docNo, w.errorText ?? w.lastError, w.status), send: () => retry.mutateAsync(w.id, { onSuccess: (r) => (toast.info(retryQueued('eway', docNoText(w.docNo), r.corrected)), done()) }) }),
      });
    if (updates) {
      const v = ewayVehicleState(w);
      if (v.open && PROVEN_IN_T0.ewayBillVehicle) actions.push({ key: 'vehicle', rank: 2, writes: true, label: w.partB?.vehicleNo ? 'Change vehicle' : 'Add vehicle', icon: <Truck className="h-4 w-4" />, onSelect: () => openForm('vehicle') });
      else if (!v.open && w.status !== 'CANCELLED') offWhy.push(`Change vehicle: ${v.why}`);
      const x = ewayExtendWindow(w);
      if (x.open) actions.push({ key: 'extend', rank: 3, writes: true, label: 'Extend', icon: <CalendarClock className="h-4 w-4" />, onSelect: () => openForm('extend') });
      else if (w.status === 'ACTIVE' || w.status === 'EXPIRED') offWhy.push(`Extend: ${x.why}`);
    }
    if (w.ewbNo && can('GET /compliance/eway-bills/:id/pdf'))
      actions.push({
        key: 'pdf',
        rank: 4,
        label: 'e-Way Bill PDF',
        icon: <Download className="h-4 w-4" />,
        busy,
        busyLabel: 'Downloading…',
        onSelect: () => {
          setBusy(true);
          void files.save(ewayBillDoc(w.id)).finally(() => setBusy(false));
        },
      });
    if (w.orderId && onOpenOrder && can('GET /orders/:id')) actions.push({ key: 'order', rank: 5, label: 'Open the order', icon: <FileText className="h-4 w-4" />, onSelect: () => onOpenOrder(w.orderId!) });
    if (updates && PROVEN_IN_T0.ewayBillCancel && (w.status === 'ACTIVE' || w.status === 'PART_A')) {
      const c = ewayCancelWindow(w);
      if (c.open) actions.push({ key: 'cancel', rank: 9, danger: true, writes: true, variant: 'danger', label: 'Cancel e-Way Bill', icon: <Ban className="h-4 w-4" />, onSelect: () => openForm('cancel') });
      else offWhy.push(`Cancel: ${c.why}`);
    } else if (updates && PROVEN_IN_T0.ewayBillCancel && w.status === 'EXPIRED') offWhy.push('Cancel: an expired e-Way Bill cannot be cancelled.');
  }
  const pending = w?.status === 'PENDING_RETRY' || w?.status === 'DEAD_LETTER';
  const distanceKm = Number(distance);
  const distanceOk = distance.trim() !== '' && Number.isFinite(distanceKm) && distanceKm >= 1 && distanceKm <= EWB_MAX_DISTANCE_KM && Math.round(distanceKm * 100) === distanceKm * 100;
  const vehicleWrong = vehicleProblem(vehicleNo, !pending);
  // Asked only of a change the portal hears of, and only when the service takes the place (its answer then says where the goods left from)
  const asksPlace = !pending && w?.dispatchPlace !== undefined;
  const placeWrong = asksPlace ? placeProblem(place) : null;
  const stateWrong = asksPlace && !stateCode ? 'Choose the state the goods are in now.' : null;
  const history = w ? [...(w.vehicleHistory ?? [])].reverse() : [];

  return (
    <>
      <Modal
        open={!!id && !ask}
        onClose={onClose}
        size="lg"
        title={
          <span className="flex flex-wrap items-center gap-2">
            <span>e-Way Bill {w?.ewbNo ? <span className="font-mono">{w.ewbNo}</span> : null}</span>
            {w && <MappedBadge map={EWAY_LOOK} value={w.status} />}
          </span>
        }
        subtitle={w ? `For ${w.docTypeLabel ?? docTypeLabel(w)} ${docNoText(w.docNo)} of ${formatBusinessDate(w.invoiceDate)}${w.kind === 'TRANSFER' ? ' (godown transfer, for own use)' : ''}` : undefined}
        footer={w ? <ActionFooter actions={actions} onClose={onClose} /> : undefined}
      >
        {error && !w ? (
          <LoadFailed error={error} words={statutoryWords(error) ?? undefined} onRetry={refetch} what="the e-Way Bill" />
        ) : isLoading || !w ? (
          <DialogSkeleton />
        ) : (
          <div className="space-y-3">
            {w.documentNotice && <Badge tone="amber">{w.documentNotice}</Badge>}
            {w.waitingFor && <Badge tone="amber">{ewayWaitsText(w.waitingFor)}</Badge>}
            <Section title="Validity">
              <Fact label="e-Way Bill no" mono>
                {w.ewbNo ?? 'Not generated yet'}
              </Fact>
              <Fact label="Generated">{w.generatedAt ? formatInstant(w.generatedAt) : null}</Fact>
              <Fact label="Validity">{validityText(w)}</Fact>
              <Fact label="Extensions">{w.extensionCount ? `${w.extensionCount}${w.lastExtendedAt ? `, last ${formatInstant(w.lastExtendedAt)}` : ''}${w.lastExtendReasonCode ? ` (${reasonLabel(EWB_EXTEND_REASONS, w.lastExtendReasonCode)})` : ''}` : null}</Fact>
            </Section>
            {/* Beside the dates that decide it, so a bill with no buttons says why without scrolling */}
            {offWhy.length > 0 && (
              <ul className="space-y-0.5">
                {offWhy.map((t) => (
                  <li key={t}>
                    <Why>{t}</Why>
                  </li>
                ))}
              </ul>
            )}
            {offWhy.length > 0 && hasSampleTimes(w, w.generatedAt) && <SampleTimesNote />}
            <Section title="Part A: the goods">
              <Fact label="Document">{w.docTypeLabel ?? docTypeLabel(w)}</Fact>
              <Fact label={w.kind === 'TRANSFER' ? 'Recipient (own godown)' : 'Buyer'}>{w.partA?.buyerName ?? '—'}</Fact>
              <Fact label={w.kind === 'TRANSFER' ? 'GSTIN (the same registration)' : 'Buyer GSTIN'} mono>
                {w.partA?.buyerGstin ?? 'Unregistered'}
              </Fact>
              {/* 0.2.0 D2-52: from the dispatching godown (D6) to the Ship to (D8), or a transfer's receiving godown (D5) */}
              <Fact label="Dispatch from pincode" mono>
                {w.partA?.fromPincode}
              </Fact>
              <Fact label={w.kind === 'TRANSFER' ? 'Receiving godown pincode' : 'Deliver to pincode'} mono>
                {w.partA?.toPincode}
              </Fact>
              <Fact label="Distance">{w.partA?.distanceKm != null ? `${w.partA.distanceKm.toLocaleString('en-IN')} km` : 'Not known: the portal works it out from the pincodes'}</Fact>
              <Fact label={w.kind === 'TRANSFER' ? 'Value (at cost)' : 'Taxable value'}>{w.partA?.taxableValue != null ? formatINR(w.partA.taxableValue) : null}</Fact>
              <Fact label="Tax">{w.kind === 'TRANSFER' ? 'None: a transfer within one registration' : w.partA?.taxAmount != null ? formatINR(w.partA.taxAmount) : null}</Fact>
              <Fact label={w.kind === 'TRANSFER' ? 'Value of goods' : 'Invoice value'}>{w.partA?.invoiceValue != null ? <span className="font-semibold">{formatINR(w.partA.invoiceValue)}</span> : null}</Fact>
            </Section>
            <Section title="Part B: the vehicle">
              <Fact label="Vehicle" mono>
                {w.partB?.vehicleNo ?? 'None yet'}
              </Fact>
              <Fact label="Updated on the portal">{w.partB?.updatedAt ? formatInstant(w.partB.updatedAt) : null}</Fact>
            </Section>
            {history.length > 0 && (
              <section className="rounded-xl border border-slate-200 p-3" aria-label="Vehicle history">
                <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-600">Vehicle history, newest first</h3>
                <ol className="space-y-2 text-sm">
                  {history.map((h, i) => (
                    <li key={`${h.at ?? ''}-${i}`} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 border-b border-slate-100 pb-2 last:border-0 last:pb-0">
                      <span className="min-w-0 break-words">
                        <span className="font-mono">{h.previousVehicleNo ?? 'none'}</span> to <span className="font-mono font-semibold">{h.vehicleNo ?? '—'}</span>
                        {h.reasonCode && <span className="text-slate-600"> · {reasonLabel(EWB_VEHICLE_REASONS, h.reasonCode)}</span>}
                        {h.fromPlace && (
                          <span className="text-slate-600">
                            {' '}
                            · at {h.fromPlace}
                            {h.fromStateCode ? `, ${stateName(h.fromStateCode)}` : ''}
                          </span>
                        )}
                        {h.remark && <span className="block text-xs text-slate-600">{h.remark}</span>}
                      </span>
                      <span className="whitespace-nowrap text-xs text-slate-500">{h.at ? formatInstant(h.at) : ''}</span>
                    </li>
                  ))}
                </ol>
              </section>
            )}
            {pending && (
              <Section title="Generation attempts" tone={w.status === 'DEAD_LETTER' ? 'rose' : 'amber'}>
                <Fact label="Attempts">{String(w.attempts)}</Fact>
                <Fact label="Last attempt">{w.lastAttemptAt ? formatInstant(w.lastAttemptAt) : null}</Fact>
                <Fact label="Next attempt">{w.status === 'PENDING_RETRY' ? (w.nextAttemptAt ? formatInstant(w.nextAttemptAt) : 'Soon') : 'None: it waits for a person'}</Fact>
                <Fact label="Last answer" wide>
                  {w.errorText ?? w.lastError}
                </Fact>
              </Section>
            )}
            {w.status === 'CANCELLED' && (
              <Section title="Cancellation" tone="rose">
                <Fact label="Cancelled">{w.cancelledAt ? formatInstant(w.cancelledAt) : null}</Fact>
                <Fact label="Reason">{reasonLabel(EWB_CANCEL_REASONS, w.cancelReasonCode)}</Fact>
                <Fact label="Remark" wide>
                  {w.cancelRemark}
                </Fact>
              </Section>
            )}
            <TallyAlterNoteView doc={w} />
            {/* 0.2.0 part 5-20b: its trail (compliance:eway_bill_view); the rows carry no name, the panel names people by id */}
            <HistoryPanel of={{ kind: 'ewayBill', id: w.id }} className="rounded-xl border border-slate-200 p-3" />
          </div>
        )}
      </Modal>

      <ReasonDialog
        open={ask === 'vehicle' && !!w}
        title={`${w?.partB?.vehicleNo ? 'Change the vehicle' : 'Add the vehicle'} of ${w?.ewbNo ?? docNoText(w?.docNo)}`}
        subtitle={pending ? 'The bill has no number yet: the vehicle changes here and goes with the generation.' : 'Part B is updated on the e-Way Bill portal at once; the new vehicle carries the goods from now.'}
        reasons={EWB_VEHICLE_REASONS}
        remarkRequired={false}
        remarkMax={EWB_VEHICLE_REMARK_MAX}
        tone="primary"
        confirmLabel="Save the vehicle"
        busyLabel="Saving…"
        busy={vehicle.isPending}
        ready={!vehicleWrong && !placeWrong && !stateWrong}
        onClose={() => setAsk(null)}
        onConfirm={(a) =>
          vehicle.mutate({ docId: w!.id, vehicleNo, ...(asksPlace ? { from: { place, stateCode } } : {}), ...a }, { onSuccess: (r) => (toast.success(`Vehicle ${r.partB?.vehicleNo ?? vehicleNo} on ${r.ewbNo ?? docNoText(r.docNo)}.${stopTallyWords(r.tallyAlter)}`), setAsk(null), done()) })
        }
      >
        {(tried) => (
          <>
            <VehicleField value={vehicleNo} onChange={setVehicleNo} problem={vehicleNo || tried ? vehicleWrong : null} />
            {asksPlace && (
              <PlaceFields place={place} onPlace={setPlace} stateCode={stateCode} onState={setStateCode} placeWrong={place || tried ? placeWrong : null} stateWrong={tried ? stateWrong : null} />
            )}
          </>
        )}
      </ReasonDialog>

      <ReasonDialog
        open={ask === 'extend' && !!w}
        title={`Extend ${w?.ewbNo ?? ''}`}
        subtitle="The portal gives one more day for every 200 km still to go. Extending is open from 8 hours before expiry to 8 hours after."
        reasons={EWB_EXTEND_REASONS}
        remarkRequired={false}
        tone="primary"
        confirmLabel="Extend"
        busyLabel="Extending…"
        busy={extend.isPending}
        ready={distanceOk && (!vehicleNo.trim() || !vehicleWrong)}
        onClose={() => setAsk(null)}
        onConfirm={(a) =>
          extend.mutate(
            { docId: w!.id, remainingDistanceKm: distanceKm, vehicleNo: vehicleNo.trim() && vehicleNo.trim() !== w!.partB?.vehicleNo ? vehicleNo : undefined, ...a },
            { onSuccess: (r) => (toast.success(`${r.ewbNo ?? docNoText(r.docNo)} extended: ${validityText(r).toLowerCase()}.`), setAsk(null), done()) },
          )
        }
      >
        <DistanceField value={distance} onChange={setDistance} wrong={distance.trim() !== '' && !distanceOk} />
        <VehicleField value={vehicleNo} onChange={setVehicleNo} problem={vehicleNo.trim() ? vehicleWrong : null} hint="The vehicle carrying the goods now; change it if they moved." />
      </ReasonDialog>

      <ReasonDialog
        open={ask === 'cancel' && !!w}
        title={`Cancel e-Way Bill ${w?.ewbNo ?? ''}?`}
        subtitle="The portal cancels it at once and this cannot be undone. Goods must not move on a cancelled e-Way Bill; the invoice's IRN can be cancelled after this."
        reasons={EWB_CANCEL_REASONS}
        remarkRequired
        tone="danger"
        confirmLabel="Cancel the e-Way Bill"
        busyLabel="Cancelling…"
        busy={cancel.isPending}
        onClose={() => setAsk(null)}
        onConfirm={(a) => cancel.mutate({ docId: w!.id, ...a }, { onSuccess: (r) => (toast.success(`e-Way Bill ${w!.ewbNo ?? ''} cancelled.${stopTallyWords(r.tallyAlter)}`), setAsk(null), done()) })}
      />
    </>
  );
}

function VehicleField({ value, onChange, problem, hint }: { value: string; onChange: (v: string) => void; problem: string | null; hint?: string }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="label">
        Vehicle number
      </label>
      <input
        id={id}
        data-autofocus
        className="input font-mono uppercase"
        value={value}
        maxLength={24}
        autoComplete="off"
        spellCheck={false}
        placeholder="KL 07 AB 1234"
        onChange={(e) => onChange(e.target.value.toUpperCase())}
        aria-invalid={!!problem}
        aria-describedby={`${id}-hint`}
      />
      <p id={`${id}-hint`} className={cx('mt-1 text-xs', problem ? 'text-rose-700' : 'text-slate-500')}>
        {problem ?? hint ?? 'As on the registration certificate; spaces and hyphens are fine.'}
      </p>
    </div>
  );
}

/** Where the goods are as the vehicle changes: the portal records it with Part B. Filled with where they left from. */
function PlaceFields({ place, onPlace, stateCode, onState, placeWrong, stateWrong }: { place: string; onPlace: (v: string) => void; stateCode: string; onState: (v: string) => void; placeWrong: string | null; stateWrong: string | null }) {
  const id = useId();
  const problem = placeWrong ?? stateWrong;
  return (
    <fieldset>
      <legend className="label">Where the goods are now</legend>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor={`${id}-place`} className="sr-only">
            Town or place
          </label>
          <input
            id={`${id}-place`}
            className="input"
            value={place}
            maxLength={EWB_PLACE_MAX + 10}
            autoComplete="off"
            placeholder="Town or place"
            onChange={(e) => onPlace(e.target.value)}
            aria-invalid={!!placeWrong}
            aria-describedby={`${id}-hint`}
          />
        </div>
        <div>
          <label htmlFor={`${id}-state`} className="sr-only">
            State
          </label>
          <Select id={`${id}-state`} value={stateCode} onChange={onState} options={GST_STATE_OPTIONS} placeholder="Choose the state" invalid={!!stateWrong} describedBy={`${id}-hint`} />
        </div>
      </div>
      <p id={`${id}-hint`} className={cx('mt-1 text-xs', problem ? 'text-rose-700' : 'text-slate-500')}>
        {problem ?? 'The godown they left from is filled in. If the truck is on the road, give the town it is at and its state.'}
      </p>
    </fieldset>
  );
}

function DistanceField({ value, onChange, wrong }: { value: string; onChange: (v: string) => void; wrong: boolean }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="label">
        Distance still to go (km)
      </label>
      <NumberInput id={id} data-autofocus step="0.01" min={1} max={EWB_MAX_DISTANCE_KM} value={value} onChange={(e) => onChange(e.target.value)} aria-invalid={wrong} aria-describedby={`${id}-hint`} className="input" />
      <p id={`${id}-hint`} className={cx('mt-1 text-xs', wrong ? 'text-rose-700' : 'text-slate-500')}>
        From 1 to {EWB_MAX_DISTANCE_KM.toLocaleString('en-IN')} km, at most two decimals.
      </p>
    </div>
  );
}

/** What an e-Way Bill waits for before it is generated (0.2.0 step 4-1, the server's waitingFor), in words. */
export function ewayWaitsText(waitingFor: 'NUMBER' | 'IRN'): string {
  return waitingFor === 'NUMBER' ? 'Waits for the invoice number from Tally, then is generated.' : 'Waits for the invoice IRN from the portal, then is generated.';
}

/**
 * The review before a failed e-Invoice or e-Way Bill is tried again (D2-50; also StatutoryDocs.tsx). It goes to the
 * government portal, not to Tally, and a registered IRN or e-Way Bill is only undone by cancelling it within 24 hours.
 */
export function statutoryRetryReview(kind: 'einvoice' | 'eway', docNo: string | null | undefined, lastError: string | null | undefined, status?: string): FinalRequest {
  const einvoice = kind === 'einvoice';
  const doc = hasNumber(docNo) ? docNo : namedDoc('the invoice', null);
  return {
    title: einvoice ? `Register the e-Invoice for ${doc} again?` : `Generate the e-Way Bill for ${doc} again?`,
    document: `${einvoice ? 'e-Invoice' : 'e-Way Bill'} for ${doc}`,
    figures: [
      { label: 'Does', value: einvoice ? 'Registers the invoice with the IRP' : 'Generates the e-Way Bill on the portal' },
      ...(lastError ? [{ label: 'Last attempt', value: lastError }] : []),
      // A refused one takes the details as they are now (0.3.0 D3-11); its number, date and amounts never change
      ...(status === 'DEAD_LETTER' ? [{ label: 'Uses', value: 'The customer, item and godown details as they are now: correct them first' }] : []),
    ],
    tally: false,
    confirmLabel: retryLabel(kind, status),
  };
}

export const retryLabel = (kind: 'einvoice' | 'eway', status?: string): string =>
  status === 'DEAD_LETTER' ? 'Correct and try again' : kind === 'einvoice' ? 'Try registering again' : 'Try generating again';

/** What the retry did, for the toast: the details corrected, or that a refused document went with nothing different. */
export function retryQueued(kind: 'einvoice' | 'eway', doc: string, corrected: string[] | null | undefined): string {
  const queued = `${kind === 'einvoice' ? 'e-Invoice' : 'e-Way Bill'} for ${doc} queued again`;
  if (!corrected) return `${queued}.`;
  return corrected.length ? `${queued}, with ${corrected.join(', ')} corrected.` : `${queued}. No detail was different, so it may be refused again.`;
}
