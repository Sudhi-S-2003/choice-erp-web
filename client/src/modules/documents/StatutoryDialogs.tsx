// One e-Invoice or e-Way Bill, opened from the statutory register (billing > e-Invoices & e-Way Bills) or from an order's
// statutory panel (StatutoryDocs.tsx): everything compliance-einvoice-service holds on it, its PDFs, and what may be done to
// it now (web 0.1.0, 26 Nov 2026):
// - e-Invoice: try registering again (compliance:einvoice_irn), cancel the IRN within 24 hours of the acknowledgement with an
//   IRP reason and a remark (compliance:einvoice_cancel; refused while its e-Way Bill is live, after the window, and once the
//   invoice is on the customer's bills).
// - e-Way Bill: the vehicle history, Part B to another vehicle, extend near expiry, cancel within 24 hours of generation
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
import { Badge, Button, MappedBadge, Menu, Modal, NumberInput, OFFLINE_PAUSED_TITLE, Select, TextArea, cx, type MenuItem, type StatusLook } from '../../components/ui';
import {
  EINVOICE_CANCEL_REASONS,
  EWB_CANCEL_REASONS,
  EWB_EXTEND_REASONS,
  EWB_MAX_DISTANCE_KM,
  EWB_VEHICLE_REASONS,
  REMARK_MAX,
  einvoiceCancelWindow,
  ewayBillIsLive,
  ewayCancelWindow,
  ewayExtendWindow,
  ewayVehicleState,
  reasonLabel,
  remarkProblem,
  statutoryWords,
  vehicleProblem,
  type ReasonOption,
} from '../../domain/statutory';
import { useActor } from '../../hooks/useActor';
import { LIVE, useAction } from '../../hooks/useApi';
import { invalidateLive } from '../../hooks/liveCache';
import { saveFile } from '../../lib/csv';
import { formatINR } from '../../lib/format';
import { formatBusinessDate, formatInstant } from '../../lib/time';
import { useWritesPaused } from '../../store/network';
import { toast } from '../../store/toast';
import { splitPhoneActions, type RankedAction } from '../billing/footerActions';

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
export const DOC_TYPE_LABEL: Record<string, string> = { INV: 'Tax invoice', CRN: 'Credit note' };

/** May the person call this route (its permissions, from auth/routes.generated.ts)? */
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

const safeName = (s: string) => s.replace(/[^A-Za-z0-9-]+/g, '-');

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
  confirmLabel: string;
  busyLabel: string;
  tone: 'danger' | 'primary';
  busy: boolean;
  onConfirm: (answer: ReasonAnswer) => void;
  onClose: () => void;
  /** Fields of its own above the reason (the vehicle number, the distance left), and whether they are complete. */
  children?: ReactNode;
  ready?: boolean;
}

/**
 * The reason, from the portal's own list, and a remark (required for a cancellation, 100 characters at most). The confirm
 * stays off until both are right; a destructive one starts focus on Cancel, so Enter alone never cancels a document.
 */
export function ReasonDialog({ open, ...props }: ReasonDialogProps) {
  // Mounted only while open: each opening starts empty, with no effect resetting what was typed last time
  return open ? <OpenReasonDialog {...props} /> : null;
}

function OpenReasonDialog({ title, subtitle, reasons, remarkRequired, confirmLabel, busyLabel, tone, busy, onConfirm, onClose, children, ready = true }: Omit<ReasonDialogProps, 'open'>) {
  const id = useId();
  const [reason, setReason] = useState('');
  const [remark, setRemark] = useState('');
  const [tried, setTried] = useState(false);
  const remarkWrong = remarkProblem(remark, remarkRequired);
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
        {children}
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
            maxLength={REMARK_MAX + 20}
            large
            counter={false}
            className="sm:text-sm"
            value={remark}
            onChange={(e) => setRemark(e.target.value)}
            aria-invalid={(tried || remark.trim().length > REMARK_MAX) && !!remarkWrong}
            aria-describedby={`${id}-remark-hint`}
          />
          <p id={`${id}-remark-hint`} className={cx('mt-1 text-xs', (tried || remark.trim().length > REMARK_MAX) && remarkWrong ? 'text-rose-700' : 'text-slate-500')}>
            {(tried || remark.trim().length > REMARK_MAX) && remarkWrong ? remarkWrong : `${remark.trim().length} of ${REMARK_MAX} characters`}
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

  const actions: FooterAction[] = [];
  let cancelWhy: string | null = null;
  if (e) {
    const name = safeName(e.docNo);
    if ((e.status === 'PENDING_RETRY' || e.status === 'DEAD_LETTER') && can('POST /compliance/einvoices/:id/retry'))
      actions.push({
        key: 'retry',
        rank: 1,
        writes: true,
        variant: 'primary',
        label: 'Try registering again',
        icon: <RefreshCw className="h-4 w-4" />,
        busy: retry.isPending,
        busyLabel: 'Queuing…',
        onSelect: () => retry.mutate(e.id, { onSuccess: () => (toast.info(`e-Invoice for ${e.docNo} queued to register again.`), done()) }),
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
          void saveDownload(async () => (await loadLive()).downloadEInvoicePdf(e.id), `EINV-${name}.pdf`).finally(() => setBusy(null));
        },
      });
    if (e.orderId && e.docType === 'INV' && can('GET /compliance/invoices/:id/pdf'))
      actions.push({
        key: 'invoice',
        rank: 3,
        label: 'Tax invoice PDF',
        icon: <Download className="h-4 w-4" />,
        busy: busy === 'invoice',
        busyLabel: 'Downloading…',
        onSelect: () => {
          setBusy('invoice');
          void saveDownload(async () => (await loadLive()).downloadTaxInvoicePdf(e.orderId!), `${name}_Tax_Invoice.pdf`).finally(() => setBusy(null));
        },
      });
    if (e.orderId && onOpenOrder && can('GET /orders/:id')) actions.push({ key: 'order', rank: 4, label: 'Open the order', icon: <FileText className="h-4 w-4" />, onSelect: () => onOpenOrder(e.orderId!) });
    if (can('POST /compliance/einvoices/:id/cancel') && e.status === 'GENERATED') {
      const w = einvoiceCancelWindow({ ...e, ewayBillLive: ewayBillIsLive(eway?.status) });
      if (w.open) actions.push({ key: 'cancel', rank: 9, danger: true, writes: true, variant: 'danger', label: 'Cancel IRN', icon: <Ban className="h-4 w-4" />, onSelect: () => setAsking(true) });
      else cancelWhy = w.why;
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
            <span>e-Invoice {e ? <span className="font-mono">{e.docNo}</span> : null}</span>
            {e && <MappedBadge map={EINVOICE_LOOK} value={e.status} />}
          </span>
        }
        subtitle={e ? `${DOC_TYPE_LABEL[e.docType] ?? e.docType} of ${formatBusinessDate(e.invoiceDate)}${e.buyerName ? ` to ${e.buyerName}` : ''}` : undefined}
        footer={e ? <ActionFooter actions={actions} onClose={onClose} /> : undefined}
      >
        {error && !e ? (
          <LoadFailed error={new Error(statutoryWords(error) ?? error.message)} onRetry={refetch} what="the e-Invoice" />
        ) : isLoading || !e ? (
          <DialogSkeleton />
        ) : (
          <div className="space-y-3">
            {e.documentNotice && <Badge tone="amber">{e.documentNotice}</Badge>}
            <Section title="Invoice">
              <Fact label="Number" mono>
                {e.docNo}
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
              <Fact label="Taxable value">{e.taxableValue != null ? formatINR(e.taxableValue) : null}</Fact>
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
              <p className="text-sm text-slate-600">The buyer has no GSTIN, so no IRN is due: the tax invoice is the document.</p>
            ) : (
              <Section title="Registration attempts" tone={e.status === 'DEAD_LETTER' ? 'rose' : 'amber'}>
                <Fact label="Attempts">{String(e.attempts)}</Fact>
                <Fact label="Last attempt">{e.lastAttemptAt ? formatInstant(e.lastAttemptAt) : null}</Fact>
                <Fact label="Next attempt">{e.status === 'PENDING_RETRY' ? (e.nextAttemptAt ? formatInstant(e.nextAttemptAt) : 'Soon') : 'None: it waits for a person'}</Fact>
                <Fact label="Last answer" wide>
                  {e.lastError}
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
            {cancelWhy && <Why>Cancel IRN is off: {cancelWhy}</Why>}
          </div>
        )}
      </Modal>
      <ReasonDialog
        open={asking && !!e}
        title={`Cancel the IRN of ${e?.docNo ?? ''}?`}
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
              onSuccess: () => {
                toast.success(`IRN of ${e!.docNo} cancelled.`);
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
  const vehicle = useAction(async (a: { docId: string; vehicleNo: string } & ReasonAnswer) => (await loadLive()).updateEwayVehicle(a.docId, a), statutoryWords);
  const extend = useAction(async (a: { docId: string; remainingDistanceKm: number; vehicleNo?: string } & ReasonAnswer) => (await loadLive()).extendEwayBill(a.docId, a), statutoryWords);
  const cancel = useAction(async (a: { docId: string } & ReasonAnswer) => (await loadLive()).cancelEwayBill(a.docId, a), statutoryWords);
  const [ask, setAsk] = useState<EwayAsk>(null);
  const [busy, setBusy] = useState(false);
  const [vehicleNo, setVehicleNo] = useState('');
  const [distance, setDistance] = useState('');
  // The vehicle and distance are filled as a form opens (in the handler), never by an effect watching the bill
  const openForm = (what: Exclude<EwayAsk, null>) => {
    setVehicleNo(what === 'extend' ? (w?.partB?.vehicleNo ?? '') : '');
    setDistance('');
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
        label: 'Try generating again',
        icon: <RefreshCw className="h-4 w-4" />,
        busy: retry.isPending,
        busyLabel: 'Queuing…',
        onSelect: () => retry.mutate(w.id, { onSuccess: () => (toast.info(`e-Way Bill for ${w.docNo} queued to generate again.`), done()) }),
      });
    if (updates) {
      const v = ewayVehicleState(w);
      if (v.open) actions.push({ key: 'vehicle', rank: 2, writes: true, label: w.partB?.vehicleNo ? 'Change vehicle' : 'Add vehicle', icon: <Truck className="h-4 w-4" />, onSelect: () => openForm('vehicle') });
      else if (w.status !== 'CANCELLED') offWhy.push(`Change vehicle: ${v.why}`);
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
          void saveDownload(async () => (await loadLive()).downloadEwayBillPdf(w.id), `EWB-${w.ewbNo}.pdf`).finally(() => setBusy(false));
        },
      });
    if (w.orderId && onOpenOrder && can('GET /orders/:id')) actions.push({ key: 'order', rank: 5, label: 'Open the order', icon: <FileText className="h-4 w-4" />, onSelect: () => onOpenOrder(w.orderId!) });
    if (updates && (w.status === 'ACTIVE' || w.status === 'PART_A')) {
      const c = ewayCancelWindow(w);
      if (c.open) actions.push({ key: 'cancel', rank: 9, danger: true, writes: true, variant: 'danger', label: 'Cancel e-Way Bill', icon: <Ban className="h-4 w-4" />, onSelect: () => openForm('cancel') });
      else offWhy.push(`Cancel: ${c.why}`);
    }
  }
  const pending = w?.status === 'PENDING_RETRY' || w?.status === 'DEAD_LETTER';
  const distanceKm = Number(distance);
  const distanceOk = distance.trim() !== '' && Number.isFinite(distanceKm) && distanceKm >= 1 && distanceKm <= EWB_MAX_DISTANCE_KM && Math.round(distanceKm * 100) === distanceKm * 100;
  const vehicleWrong = vehicleProblem(vehicleNo);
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
        subtitle={w ? `For ${DOC_TYPE_LABEL[w.docType ?? ''] ?? 'invoice'} ${w.docNo} of ${formatBusinessDate(w.invoiceDate)}` : undefined}
        footer={w ? <ActionFooter actions={actions} onClose={onClose} /> : undefined}
      >
        {error && !w ? (
          <LoadFailed error={new Error(statutoryWords(error) ?? error.message)} onRetry={refetch} what="the e-Way Bill" />
        ) : isLoading || !w ? (
          <DialogSkeleton />
        ) : (
          <div className="space-y-3">
            {w.documentNotice && <Badge tone="amber">{w.documentNotice}</Badge>}
            <Section title="Validity">
              <Fact label="e-Way Bill no" mono>
                {w.ewbNo ?? 'Not generated yet'}
              </Fact>
              <Fact label="Generated">{w.generatedAt ? formatInstant(w.generatedAt) : null}</Fact>
              <Fact label="Validity">{validityText(w)}</Fact>
              <Fact label="Extensions">{w.extensionCount ? `${w.extensionCount}${w.lastExtendedAt ? `, last ${formatInstant(w.lastExtendedAt)}` : ''}${w.lastExtendReasonCode ? ` (${reasonLabel(EWB_EXTEND_REASONS, w.lastExtendReasonCode)})` : ''}` : null}</Fact>
            </Section>
            <Section title="Part A: the goods">
              <Fact label="Buyer">{w.partA?.buyerName ?? '—'}</Fact>
              <Fact label="Buyer GSTIN" mono>
                {w.partA?.buyerGstin ?? 'Unregistered'}
              </Fact>
              <Fact label="From pincode" mono>
                {w.partA?.fromPincode}
              </Fact>
              <Fact label="To pincode" mono>
                {w.partA?.toPincode}
              </Fact>
              <Fact label="Distance">{w.partA?.distanceKm != null ? `${w.partA.distanceKm.toLocaleString('en-IN')} km` : null}</Fact>
              <Fact label="Taxable value">{w.partA?.taxableValue != null ? formatINR(w.partA.taxableValue) : null}</Fact>
              <Fact label="Tax">{w.partA?.taxAmount != null ? formatINR(w.partA.taxAmount) : null}</Fact>
              <Fact label="Invoice value">{w.partA?.invoiceValue != null ? <span className="font-semibold">{formatINR(w.partA.invoiceValue)}</span> : null}</Fact>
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
                  {w.lastError}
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
            {offWhy.length > 0 && (
              <ul className="space-y-0.5">
                {offWhy.map((t) => (
                  <li key={t}>
                    <Why>{t}</Why>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </Modal>

      <ReasonDialog
        open={ask === 'vehicle' && !!w}
        title={`${w?.partB?.vehicleNo ? 'Change the vehicle' : 'Add the vehicle'} of ${w?.ewbNo ?? w?.docNo ?? ''}`}
        subtitle={pending ? 'The bill has no number yet: the vehicle changes here and goes with the generation.' : 'Part B is updated on the e-Way Bill portal at once; the new vehicle carries the goods from now.'}
        reasons={EWB_VEHICLE_REASONS}
        remarkRequired={false}
        tone="primary"
        confirmLabel="Save the vehicle"
        busyLabel="Saving…"
        busy={vehicle.isPending}
        ready={!vehicleWrong}
        onClose={() => setAsk(null)}
        onConfirm={(a) =>
          vehicle.mutate({ docId: w!.id, vehicleNo, ...a }, { onSuccess: (r) => (toast.success(`Vehicle ${r.partB?.vehicleNo ?? vehicleNo} on ${r.ewbNo ?? r.docNo}.`), setAsk(null), done()) })
        }
      >
        <VehicleField value={vehicleNo} onChange={setVehicleNo} problem={vehicleNo ? vehicleWrong : null} />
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
            { onSuccess: (r) => (toast.success(`${r.ewbNo ?? r.docNo} extended: ${validityText(r).toLowerCase()}.`), setAsk(null), done()) },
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
        onConfirm={(a) => cancel.mutate({ docId: w!.id, ...a }, { onSuccess: () => (toast.success(`e-Way Bill ${w!.ewbNo ?? ''} cancelled.`), setAsk(null), done()) })}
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
