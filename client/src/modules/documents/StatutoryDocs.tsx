// Stage 7: an invoiced order's statutory documents, from compliance-einvoice-service: the e-Invoice (IRN, acknowledgement
// and the signed QR) and the e-Way Bill, with the server's own PDFs and the e-Invoice JSON. Both documents are made when the
// trip is released (or a counter sale paid); here they are read, downloaded and, when a registration failed, tried again.
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, FileJson, QrCode, RefreshCw, Truck } from 'lucide-react';
import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import type { ApiEInvoice, ApiEwayBill } from '../../api/compliance';
import { isApiError } from '../../api/errors';
import { allows } from '../../auth/can';
import { LoadFailed } from '../../components/messages';
import { ROUTES } from '../../auth/routes.generated';
import { Badge, MappedBadge, Button, type Tone } from '../../components/ui';
import { LIVE, useAction } from '../../hooks/useApi';
import { saveFile } from '../../lib/csv';
import { formatDate, formatDateTime } from '../../lib/format';
import { useSession } from '../../auth/session';
import { toast } from '../../store/toast';

const loadLive = () => import('../../api/billingLive');

const EINVOICE_STATUS: Record<ApiEInvoice['status'], { label: string; tone: Tone }> = {
  GENERATED: { label: 'Registered', tone: 'emerald' },
  PENDING_RETRY: { label: 'Waiting to register', tone: 'amber' },
  DEAD_LETTER: { label: 'Registration failed', tone: 'rose' },
  NOT_APPLICABLE: { label: 'Not needed (no buyer GSTIN)', tone: 'slate' },
  CANCELLED: { label: 'Cancelled', tone: 'slate' },
};
const EWAY_STATUS: Record<ApiEwayBill['status'], { label: string; tone: Tone }> = {
  ACTIVE: { label: 'Active', tone: 'emerald' },
  PART_A: { label: 'Part A only (no vehicle yet)', tone: 'amber' },
  PENDING_RETRY: { label: 'Waiting to generate', tone: 'amber' },
  DEAD_LETTER: { label: 'Generation failed', tone: 'rose' },
  EXPIRED: { label: 'Expired', tone: 'slate' },
  CANCELLED: { label: 'Cancelled', tone: 'slate' },
};

/** The signed QR as a picture (the same string the IRP signed; a sandbox stand-in on staging). */
function SignedQr({ value }: { value: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void QRCode.toDataURL(value, { errorCorrectionLevel: 'M', margin: 1, width: 176 }).then((url) => live && setSrc(url));
    return () => {
      live = false;
    };
  }, [value]);
  return src ? <img src={src} alt="Signed e-Invoice QR code" className="h-36 w-36 rounded-lg border border-slate-200 bg-white p-1" /> : <div className="h-36 w-36 rounded-lg bg-slate-100" aria-hidden="true" />;
}

/** A document read: its row, none (no row for the order, or a 404), or the failure. */
interface Settled<T> {
  value: T | null;
  error: Error | null;
}
const NONE: Settled<never> = { value: null, error: null };
const settle = <T,>(read: Promise<T | null>): Promise<Settled<T>> =>
  read.then(
    (value) => ({ value, error: null }),
    (error: unknown) => (isApiError(error) && error.status === 404 ? NONE : { value: null, error: error instanceof Error ? error : new Error(String(error)) }),
  );

export function StatutoryDocs({ orderId, invoiceNo }: { orderId: string; invoiceNo: string }) {
  const company = useSession((s) => s.activeCompany);
  const held = useSession((s) => s.permissions);
  const qc = useQueryClient();
  const can = (key: keyof typeof ROUTES) => !!held && allows(held, ROUTES[key].anyOf);
  const live = !!company;
  const { data, isLoading, refetch, error: queryError } = useQuery({
    queryKey: [LIVE, company, 'statutory-docs', orderId],
    queryFn: async ({ signal }) => {
      const api = await loadLive();
      // Each read on its own permission: someone may see one document and not the other. "None for this order" (no row,
      // or a 404) is an answer; any other failure is kept and shown as one, never as "no e-Invoice for this order"
      const [einvoice, eway] = await Promise.all([
        can('GET /compliance/einvoices') ? settle(api.findOrderEInvoice(orderId, signal)) : Promise.resolve(NONE),
        can('GET /compliance/eway-bills') ? settle(api.findOrderEwayBill(orderId, signal)) : Promise.resolve(NONE),
      ]);
      return { einvoice: einvoice.value, eway: eway.value, einvoiceError: einvoice.error, ewayError: eway.error };
    },
    enabled: live && (can('GET /compliance/einvoices') || can('GET /compliance/eway-bills')),
    staleTime: 30_000,
    refetchInterval: (q) => (q.state.data?.einvoice?.status === 'PENDING_RETRY' || q.state.data?.eway?.status === 'PENDING_RETRY' ? 15_000 : false),
  });
  const refresh = () => void qc.invalidateQueries({ queryKey: [LIVE, company, 'statutory-docs', orderId] });
  const retryInvoice = useAction(async () => (await loadLive()).retryEInvoice(data!.einvoice!.id));
  const retryEway = useAction(async () => (await loadLive()).retryEwayBill(data!.eway!.id));
  const [busy, setBusy] = useState<string | null>(null);

  if (!live) return null;
  const safe = invoiceNo.replace(/[^A-Za-z0-9-]+/g, '-');
  const save = async (what: string, get: () => Promise<{ blob: Blob; fileName: string | null }>, fallback: string) => {
    setBusy(what);
    try {
      const r = await get();
      saveFile(r.fileName ?? fallback, r.blob);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const saveJson = async () => {
    setBusy('json');
    try {
      const json = await (await loadLive()).getEInvoiceJson(orderId);
      saveFile(`einvoice-${safe}.json`, new Blob([JSON.stringify(json, null, 2)], { type: 'application/json' }));
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const e = data?.einvoice ?? null;
  const w = data?.eway ?? null;
  const notice = e?.documentNotice ?? w?.documentNotice ?? null;

  return (
    <section className="rounded-xl border border-slate-200 p-3" aria-label="Statutory documents">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-600">e-Invoice and e-Way Bill</span>
        {notice && <Badge tone="amber">{notice}</Badge>}
      </div>
      {isLoading ? (
        <div role="status" aria-busy="true" className="grid gap-4 md:grid-cols-[minmax(0,1fr)_auto]">
          <span className="sr-only">Reading the documents…</span>
          <div aria-hidden className="space-y-2">
            {['60%', '45%', '70%', '35%'].map((w) => (
              <span key={w} className="block h-3 animate-pulse rounded bg-slate-200/80 motion-reduce:animate-none" style={{ width: w }} />
            ))}
          </div>
          <span aria-hidden className="block h-28 w-28 animate-pulse rounded-lg bg-slate-200/80 motion-reduce:animate-none" />
        </div>
      ) : queryError && !data ? (
        <LoadFailed error={queryError} onRetry={refetch} what="the e-Invoice and e-Way Bill" />
      ) : (
        <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_auto]">
          <div className="min-w-0 space-y-3 text-sm">
            {e ? (
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-slate-900">e-Invoice</span>
                  <MappedBadge map={EINVOICE_STATUS} value={e.status} />
                </div>
                {e.irn && (
                  <div className="text-xs text-slate-700">
                    IRN <span className="break-all font-mono">{e.irn}</span>
                  </div>
                )}
                {e.ackNo && (
                  <div className="text-xs text-slate-700">
                    Ack no <span className="font-mono">{e.ackNo}</span>
                    {e.ackDate && ` · ${formatDateTime(e.ackDate)}`}
                  </div>
                )}
                {e.lastError && (e.status === 'PENDING_RETRY' || e.status === 'DEAD_LETTER') && <div className="text-xs text-rose-700">Last attempt: {e.lastError}</div>}
                {e.status === 'PENDING_RETRY' && e.nextAttemptAt && <div className="text-xs text-slate-600">Next attempt {formatDateTime(e.nextAttemptAt)}</div>}
                {(e.status === 'PENDING_RETRY' || e.status === 'DEAD_LETTER') && can('POST /compliance/einvoices/:id/retry') && (
                  <Button size="sm" variant="secondary" offline="pause" busy={retryInvoice.isPending} busyLabel="Queuing…" onClick={() => retryInvoice.mutate(undefined, { onSuccess: () => (toast.info(`e-Invoice for ${invoiceNo} queued to register again.`), refresh()) })}>
                    <RefreshCw className="h-4 w-4" /> Try registering again
                  </Button>
                )}
              </div>
            ) : data?.einvoiceError ? (
              <LoadFailed error={data.einvoiceError} onRetry={refetch} what="the e-Invoice" />
            ) : (
              can('GET /compliance/einvoices') && <p className="text-xs text-slate-600">No e-Invoice for this order.</p>
            )}
            {w ? (
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-slate-900">e-Way Bill</span>
                  <MappedBadge map={EWAY_STATUS} value={w.status} />
                </div>
                {w.ewbNo && (
                  <div className="text-xs text-slate-700">
                    EWB no <span className="font-mono">{w.ewbNo}</span>
                    {w.validUpto && ` · valid until ${formatDate(w.validUpto)}`}
                  </div>
                )}
                {w.partB?.vehicleNo && <div className="text-xs text-slate-700">Vehicle {w.partB.vehicleNo}</div>}
                {w.lastError && (w.status === 'PENDING_RETRY' || w.status === 'DEAD_LETTER') && <div className="text-xs text-rose-700">Last attempt: {w.lastError}</div>}
                {(w.status === 'PENDING_RETRY' || w.status === 'DEAD_LETTER') && can('POST /compliance/eway-bills/:id/retry') && (
                  <Button size="sm" variant="secondary" offline="pause" busy={retryEway.isPending} busyLabel="Queuing…" onClick={() => retryEway.mutate(undefined, { onSuccess: () => (toast.info(`e-Way Bill for ${invoiceNo} queued to generate again.`), refresh()) })}>
                    <RefreshCw className="h-4 w-4" /> Try generating again
                  </Button>
                )}
              </div>
            ) : data?.ewayError ? (
              <LoadFailed error={data.ewayError} onRetry={refetch} what="the e-Way Bill" />
            ) : (
              can('GET /compliance/eway-bills') && <p className="text-xs text-slate-600">No e-Way Bill for this order (counter sale, or under the value that needs one).</p>
            )}
            <div className="flex flex-wrap gap-2 pt-1">
              {can('GET /compliance/invoices/:id/pdf') && (
                <Button size="sm" variant="secondary" offline="pause" disabled={busy !== null} busy={busy === 'invoice'} busyLabel="Downloading…" onClick={() => void save('invoice', async () => (await loadLive()).downloadTaxInvoicePdf(orderId), `${safe}_Tax_Invoice.pdf`)}>
                  <Download className="h-4 w-4" /> Tax invoice PDF
                </Button>
              )}
              {e?.irn && e.signedQr && can('GET /compliance/einvoices/:id/pdf') && (
                <Button size="sm" variant="secondary" offline="pause" disabled={busy !== null} busy={busy === 'einvoice'} busyLabel="Downloading…" onClick={() => void save('einvoice', async () => (await loadLive()).downloadEInvoicePdf(e.id), `EINV-${safe}.pdf`)}>
                  <QrCode className="h-4 w-4" /> e-Invoice PDF
                </Button>
              )}
              {w?.ewbNo && can('GET /compliance/eway-bills/:id/pdf') && (
                <Button size="sm" variant="secondary" offline="pause" disabled={busy !== null} busy={busy === 'eway'} busyLabel="Downloading…" onClick={() => void save('eway', async () => (await loadLive()).downloadEwayBillPdf(w.id), `EWB-${w.ewbNo}.pdf`)}>
                  <Truck className="h-4 w-4" /> e-Way Bill PDF
                </Button>
              )}
              {e && e.docType === 'INV' && e.status !== 'NOT_APPLICABLE' && can('GET /compliance/orders/:orderId/einvoice.json') && (
                <Button size="sm" variant="ghost" offline="pause" disabled={busy !== null} busy={busy === 'json'} busyLabel="Downloading…" onClick={() => void saveJson()}>
                  <FileJson className="h-4 w-4" /> e-Invoice JSON
                </Button>
              )}
            </div>
          </div>
          {e?.signedQr && e.status === 'GENERATED' && <SignedQr value={e.signedQr} />}
        </div>
      )}
    </section>
  );
}
