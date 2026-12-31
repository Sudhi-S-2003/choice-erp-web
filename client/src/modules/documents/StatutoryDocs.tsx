// Stage 7: an invoiced order's statutory documents, from compliance-einvoice-service: the e-Invoice (IRN, acknowledgement
// and the signed QR) and the e-Way Bill, with the server's own PDFs and the e-Invoice JSON. Both documents are made when the
// trip is released (or a counter sale paid); here they are read, downloaded and, when a registration failed, tried again.
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FileJson, FileMinus2, FileText, QrCode, RefreshCw, Truck } from 'lucide-react';
import { useState } from 'react';
import type { ApiEInvoice, ApiEwayBill } from '../../api/compliance';
import { isApiError } from '../../api/errors';
import { allows } from '../../auth/can';
import { LoadFailed } from '../../components/messages';
import { ROUTES } from '../../auth/routes.generated';
import { Badge, MappedBadge, Button } from '../../components/ui';
import { pollWhile } from '../../hooks/readPolicy';
import { LIVE, useAction } from '../../hooks/useApi';
import { saveFile } from '../../lib/csv';
import { formatBusinessDate, formatInstant } from '../../lib/time';
import { useSession } from '../../auth/session';
import { toast } from '../../store/toast';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { DocumentButton } from '../../components/DocumentButton';
import { einvoiceDoc, ewayBillDoc, invoiceChoices } from '../../lib/documentRefs';
import { confirmFinal } from '../../store/confirm';
import { DocNo, NumberPendingChip } from '../../components/DocNo';
import { docIdOfRow, invoiceGodown, papersOf, type InvoicePapers, type OrderInvoice } from '../../domain/orderInvoices';
import { countOf } from '../../lib/format';
import { hasNumber, namedDoc, numberOr, printWaitsText } from '../../lib/docNo';
import { InvoiceHeading } from './OrderInvoices';
import { einvoiceLookOf, EWAY_LOOK, EInvoiceDialog, EwayBillDialog, ewayWaitsText, retryLabel, retryQueued, SignedQrImage, statutoryRetryReview } from './StatutoryDialogs';

const loadLive = () => import('../../api/billingLive');

// The statuses as the register and the document dialogs show them (StatutoryDialogs.tsx; a bill of supply's by einvoiceLookOf)
const EWAY_STATUS = EWAY_LOOK;

/** A kind of document read: the order's rows, none (no row for the order, or a 404), or the failure. */
interface Settled<T> {
  rows: T[];
  error: Error | null;
}
const NONE: Settled<never> = { rows: [], error: null };
const settle = <T,>(read: Promise<T[]>): Promise<Settled<T>> =>
  read.then(
    (rows) => ({ rows, error: null }),
    (error: unknown) => (isApiError(error) && error.status === 404 ? NONE : { rows: [], error: error instanceof Error ? error : new Error(String(error)) }),
  );

/** Either document opened in full: cancel within the window, Part B, extend, history (web 0.1.0). */
type OpenDoc = { kind: 'einvoice' | 'eway'; id: string };

interface InvoiceDocsProps extends InvoicePapers<ApiEInvoice, ApiEwayBill> {
  orderId: string;
  /** The number as the order was read; the documents may have a later one. */
  invoiceNo: string | null;
  /** One of an order's several invoices: it has a heading of its own. */
  several?: boolean;
  einvoiceError: Error | null;
  ewayError: Error | null;
  can: (key: keyof typeof ROUTES) => boolean;
  refetch: () => void;
  onRetried: () => void;
  onOpen: (doc: OpenDoc) => void;
  onCreditNote?: () => void;
}

/** One invoice's e-Invoice and e-Way Bill: their states, what may be tried again, and the PDFs. */
function InvoiceDocs({ orderId, invoiceNo: given, invoice, e, w, several, einvoiceError, ewayError, can, refetch, onRetried, onOpen, onCreditNote }: InvoiceDocsProps) {
  const retryInvoice = useAction(async () => (await loadLive()).retryEInvoice(e!.id));
  const retryEway = useAction(async () => (await loadLive()).retryEwayBill(w!.id));
  const [busy, setBusy] = useState<string | null>(null);
  const saveJson = async () => {
    setBusy('json');
    try {
      const json = await (await loadLive()).getEInvoiceJson(saleId);
      saveFile(`einvoice-${safe}.json`, new Blob([JSON.stringify(json, null, 2)], { type: 'application/json' }));
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  // 0.2.0 step 4-5: the number as the document has it (Tally may have given it since the order was read), else the order's
  const invoiceNo = hasNumber(e?.docNo) ? e.docNo : hasNumber(w?.docNo) ? w.docNo : given;
  const godown = invoice && invoiceGodown(invoice);
  const docName = numberOr(invoiceNo, godown ? `the ${godown} invoice` : 'the invoice');
  // What its PDF and JSON are asked for by: the order's id for its first or only invoice, else the invoice's own
  const saleId = invoice?.docId ?? (e ? docIdOfRow(e, orderId) : orderId);
  const safe = (invoiceNo ?? saleId).replace(/[^A-Za-z0-9-]+/g, '-');

  return (
    <>
      {several && (invoice ? <InvoiceHeading invoice={invoice} invoiceNo={invoiceNo} /> : <h3 className="mb-2 text-sm font-semibold text-slate-900"><DocNo no={invoiceNo} /></h3>)}
      <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_auto]">
        <div className="min-w-0 space-y-3 text-sm">
          {e ? (
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-slate-900">e-Invoice</span>
                <MappedBadge map={einvoiceLookOf(e)} value={e.status} />
                {!hasNumber(e.docNo) && <NumberPendingChip short />}
                {can('GET /compliance/einvoices/:id') && (
                  <Button size="sm" variant="ghost" offline="ok" onClick={() => onOpen({ kind: 'einvoice', id: e.id })} aria-label={`e-Invoice of ${docName}: details and cancel`}>
                    Details
                  </Button>
                )}
              </div>
              {/* P9: the invoice's business date as the service stores it, never worked out from the moment */}
              <div className="text-xs text-slate-700">Invoice date {formatBusinessDate(e.invoiceDate)}</div>
              {e.irn && (
                <div className="text-xs text-slate-700">
                  IRN <span className="break-all font-mono">{e.irn}</span>
                </div>
              )}
              {e.ackNo && (
                <div className="text-xs text-slate-700">
                  Ack no <span className="font-mono">{e.ackNo}</span>
                  {e.ackDate && ` · ${formatInstant(e.ackDate)}`}
                </div>
              )}
              {e.lastError && (e.status === 'PENDING_RETRY' || e.status === 'DEAD_LETTER') && <div className="text-xs text-rose-700">Last attempt: {e.errorText ?? e.lastError}</div>}
              {e.status === 'PENDING_RETRY' && e.nextAttemptAt && <div className="text-xs text-slate-600">Next attempt {formatInstant(e.nextAttemptAt)}</div>}
              {(e.status === 'PENDING_RETRY' || e.status === 'DEAD_LETTER') && can('POST /compliance/einvoices/:id/retry') && (
                <Button size="sm" variant="secondary" offline="pause" busy={retryInvoice.isPending} busyLabel="Queuing…" onClick={() => void confirmFinal({ ...statutoryRetryReview('einvoice', invoiceNo, e.errorText ?? e.lastError, e.status), send: () => retryInvoice.mutateAsync(undefined, { onSuccess: (r) => (toast.info(retryQueued('einvoice', docName, r.corrected)), onRetried()) }) })}>
                  <RefreshCw className="h-4 w-4" /> {retryLabel('einvoice', e.status)}
                </Button>
              )}
            </div>
          ) : einvoiceError ? (
            <LoadFailed error={einvoiceError} onRetry={refetch} what="the e-Invoice" />
          ) : (
            can('GET /compliance/einvoices') && <p className="text-xs text-slate-600">No e-Invoice for this {invoice ? 'invoice' : 'order'}.</p>
          )}
          {w ? (
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-slate-900">e-Way Bill</span>
                <MappedBadge map={EWAY_STATUS} value={w.status} />
                {can('GET /compliance/eway-bills/:id') && (
                  <Button size="sm" variant="ghost" offline="ok" onClick={() => onOpen({ kind: 'eway', id: w.id })} aria-label={`e-Way Bill of ${docName}: details, vehicle, extend and cancel`}>
                    Details
                  </Button>
                )}
              </div>
              {w.ewbNo && (
                <div className="text-xs text-slate-700">
                  EWB no <span className="font-mono">{w.ewbNo}</span>
                  {w.validUpto && ` · valid until ${formatBusinessDate(w.validUpto)}`}
                </div>
              )}
              {w.partB?.vehicleNo && <div className="text-xs text-slate-700">Vehicle {w.partB.vehicleNo}</div>}
              {w.waitingFor && <div className="text-xs text-amber-800">{ewayWaitsText(w.waitingFor)}</div>}
              {w.lastError && (w.status === 'PENDING_RETRY' || w.status === 'DEAD_LETTER') && <div className="text-xs text-rose-700">Last attempt: {w.errorText ?? w.lastError}</div>}
              {(w.status === 'PENDING_RETRY' || w.status === 'DEAD_LETTER') && can('POST /compliance/eway-bills/:id/retry') && (
                <Button size="sm" variant="secondary" offline="pause" busy={retryEway.isPending} busyLabel="Queuing…" onClick={() => void confirmFinal({ ...statutoryRetryReview('eway', invoiceNo, w.errorText ?? w.lastError, w.status), send: () => retryEway.mutateAsync(undefined, { onSuccess: (r) => (toast.info(retryQueued('eway', docName, r.corrected)), onRetried()) }) })}>
                  <RefreshCw className="h-4 w-4" /> {retryLabel('eway', w.status)}
                </Button>
              )}
            </div>
          ) : ewayError ? (
            <LoadFailed error={ewayError} onRetry={refetch} what="the e-Way Bill" />
          ) : (
            can('GET /compliance/eway-bills') && <p className="text-xs text-slate-600">No e-Way Bill for this {invoice ? 'invoice' : 'order'} (counter sale, or under the value that needs one).</p>
          )}
          <div className="flex flex-wrap gap-2 pt-1">
            {/* The server's PDFs (0.2.0 D2-48), each opened in the viewer with Download and Print; the invoice by copy */}
            <DocumentButton label={e?.billOfSupply ? 'Bill of Supply PDF' : 'Tax invoice PDF'} title={namedDoc(e?.billOfSupply ? 'Bill of Supply' : 'Tax invoice', invoiceNo)} doc={invoiceChoices(saleId)} access={DESK_ACCESS.taxInvoicePdf} icon={<FileText className="h-4 w-4" aria-hidden />} waitsFor={printWaitsText({ no: invoiceNo })} />
            {e?.irn && e.signedQr && <DocumentButton label="e-Invoice PDF" title={namedDoc('e-Invoice', invoiceNo)} doc={einvoiceDoc(e.id)} access={DESK_ACCESS.einvoicePdf} icon={<QrCode className="h-4 w-4" aria-hidden />} />}
            {w?.ewbNo && <DocumentButton label="e-Way Bill PDF" title={`e-Way Bill ${w.ewbNo}`} doc={ewayBillDoc(w.id)} access={DESK_ACCESS.ewayPdf} icon={<Truck className="h-4 w-4" aria-hidden />} />}
            {e && e.docType === 'INV' && e.status !== 'NOT_APPLICABLE' && hasNumber(e.docNo) && can('GET /compliance/orders/:orderId/einvoice.json') && (
              <Button size="sm" variant="ghost" offline="pause" disabled={busy !== null} busy={busy === 'json'} busyLabel="Downloading…" onClick={() => void saveJson()}>
                <FileJson className="h-4 w-4" /> e-Invoice JSON
              </Button>
            )}
            {onCreditNote && (
              <Button size="sm" variant="ghost" offline="ok" onClick={onCreditNote} aria-label={`Credit note against ${docName}`}>
                <FileMinus2 className="h-4 w-4" /> Credit note
              </Button>
            )}
          </div>
        </div>
        {e?.signedQr && e.status === 'GENERATED' && <SignedQrImage value={e.signedQr} />}
      </div>
    </>
  );
}

/**
 * An invoiced order's e-Invoice and e-Way Bill. An order invoiced godown by godown (`invoices`) shows each invoice under its godown,
 * number and value, with its own papers; `onCreditNote` puts a credit note against one of them (with one invoice, order detail has
 * the button).
 */
export function StatutoryDocs({ orderId, invoiceNo: given, invoices, onCreditNote }: { orderId: string; invoiceNo: string | null; invoices?: readonly OrderInvoice[]; onCreditNote?: (docId: string) => void }) {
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
      const [einvoices, eways] = await Promise.all([
        can('GET /compliance/einvoices') ? settle(api.findOrderEInvoices(orderId, signal)) : Promise.resolve(NONE),
        can('GET /compliance/eway-bills') ? settle(api.findOrderEwayBills(orderId, signal)) : Promise.resolve(NONE),
      ]);
      return { einvoices: einvoices.rows, eways: eways.rows, einvoiceError: einvoices.error, ewayError: eways.error };
    },
    enabled: live && (can('GET /compliance/einvoices') || can('GET /compliance/eway-bills')),
    staleTime: 30_000,
    refetchInterval: pollWhile<{ einvoices: { status: string }[]; eways: { status: string }[] }>({ ms: 15_000, while: (d) => [...d.einvoices, ...d.eways].some((x) => x.status === 'PENDING_RETRY') }),
  });
  const refresh = () => void qc.invalidateQueries({ queryKey: [LIVE, company, 'statutory-docs', orderId] });
  const [openDoc, setOpenDoc] = useState<OpenDoc | null>(null);

  if (!live) return null;
  const papers = papersOf({ invoices }, data?.einvoices ?? [], data?.eways ?? []);
  const notice = papers.map((p) => p.e?.documentNotice ?? p.w?.documentNotice).find(Boolean) ?? null;
  const shared = { orderId, einvoiceError: data?.einvoiceError ?? null, ewayError: data?.ewayError ?? null, can, refetch, onRetried: refresh, onOpen: setOpenDoc };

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
      ) : papers.length === 1 ? (
        <InvoiceDocs {...shared} {...papers[0]} invoiceNo={given} />
      ) : (
        <>
          <p className="mb-2 text-xs text-slate-700">{countOf(papers.length, 'invoice')} on this order, one for each godown the goods leave from. Each has its own number, e-Invoice and e-Way Bill.</p>
          <ul className="space-y-3">
            {papers.map((p) => (
              <li key={p.invoice?.docId ?? p.e?.id} className="rounded-xl border border-slate-200 p-3">
                <InvoiceDocs {...shared} {...p} several invoiceNo={p.invoice?.invoiceNo ?? null} onCreditNote={onCreditNote && p.invoice ? () => onCreditNote(p.invoice!.docId) : undefined} />
              </li>
            ))}
          </ul>
        </>
      )}
      <EInvoiceDialog id={openDoc?.kind === 'einvoice' ? openDoc.id : null} onClose={() => setOpenDoc(null)} onOpenEway={(id) => setOpenDoc({ kind: 'eway', id })} />
      <EwayBillDialog id={openDoc?.kind === 'eway' ? openDoc.id : null} onClose={() => setOpenDoc(null)} />
    </section>
  );
}
