// Document downloads. For an order or a transfer, one PDF of each kind drawn from the full record. For a trip, the
// statutory documents are the server's own PDFs, one file per stop (compliance-einvoice-service): a trip's stops carry no
// money, tax, place of supply or e-Invoice and e-Way Bill details, so nothing of theirs is drawn here. The trip's manifest
// is drawn from the trip.
import { Download, FileText, Loader2, QrCode, ScrollText, Truck } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { Button } from '../../components/ui';
import { useActor } from '../../hooks/useActor';
import { saveFile } from '../../lib/csv';
import { downloadPdf, pdfFileName } from '../../lib/pdf';
import type { TransferView } from '../../domain/transfers';
import type { OrderView, TripView } from '../../domain/views';
import { toast } from '../../store/toast';
import { InvoiceSheet } from '../billing/shared';
import { ChallanSheet, EInvoiceSheet, EwayBillSheet, ManifestSheet, ewayDocFromOrder, ewayDocFromTransfer } from './Sheets';
import { countOf } from '../../lib/format';

const loadLive = () => import('../../api/billingLive');
type Live = Awaited<ReturnType<typeof loadLive>>;

/** GST invoice copies for goods (Rule 48): original, duplicate, triplicate. */
export const COPY_LABELS = ['Original for recipient', 'Duplicate for transporter', 'Triplicate for supplier'];

/** Invoice sheets for full orders (GET /orders/:id): never for a trip's stops, which carry no lines' money. */
export const invoicePages = (orders: OrderView[], copies = 1) =>
  orders.filter((o) => o.invoiceNo).flatMap((o) => COPY_LABELS.slice(0, copies).map((label) => <InvoiceSheet key={`${o.id}-${label}`} order={o} copyLabel={label} />));

export const einvoicePages = (orders: OrderView[]) => orders.filter((o) => o.einvoice).map((o) => <EInvoiceSheet key={o.id} order={o} />);

/** A file from the server, or null when the stop has none of this kind. */
type StopFile = { blob: Blob; fileName: string | null } | null;

/** The three kinds of statutory PDF a trip's stops have on the server, and how to find each stop's. */
const TRIP_KINDS = {
  invoices: {
    one: 'tax invoice',
    missing: '',
    // GET /compliance/invoices/:id/pdf: the original, duplicate and triplicate in one file
    fetch: (live: Live, o: OrderView): Promise<StopFile> => live.downloadTaxInvoicePdf(o.id),
    fallback: (o: OrderView) => pdfFileName(o.invoiceNo ?? o.orderNo, 'Tax_Invoice'),
  },
  einvoices: {
    one: 'e-Invoice',
    missing: 'no buyer GSTIN, or not registered yet',
    fetch: async (live: Live, o: OrderView): Promise<StopFile> => {
      const e = await live.findOrderEInvoice(o.id);
      return e?.irn && e.signedQr ? live.downloadEInvoicePdf(e.id) : null;
    },
    fallback: (o: OrderView) => pdfFileName('EINV', o.invoiceNo ?? o.orderNo),
  },
  eway: {
    one: 'e-Way Bill',
    missing: 'under the value that needs one, or not generated yet',
    fetch: async (live: Live, o: OrderView): Promise<StopFile> => {
      const w = await live.findOrderEwayBill(o.id);
      return w?.ewbNo ? live.downloadEwayBillPdf(w.id) : null;
    },
    fallback: (o: OrderView) => pdfFileName('EWB', o.invoiceNo ?? o.orderNo),
  },
} as const;
type TripKind = keyof typeof TRIP_KINDS;

export function DownloadButton({
  label,
  build,
  fileName,
  icon,
  count,
  variant = 'secondary',
  size = 'sm',
}: {
  label: string;
  build: () => ReactNode[] | Promise<ReactNode[]>;
  fileName: string;
  icon?: ReactNode;
  /** Documents in the merged PDF; 0 disables the button. */
  count?: number;
  variant?: 'secondary' | 'primary' | 'dark' | 'success';
  size?: 'sm' | 'md' | 'lg';
}) {
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      await downloadPdf(await build(), fileName);
      toast.success(`Downloaded ${fileName}`);
    } catch (e) {
      toast.error(e instanceof Error ? `PDF failed: ${e.message}` : 'PDF failed');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button variant={variant} size={size} offline="ok" onClick={run} disabled={busy || count === 0} tooltip={count === 0 ? 'Nothing of this kind on this record' : `Download ${fileName}`}>
      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : (icon ?? <Download className="h-3.5 w-3.5" />)}
      {label}
      {count != null && <span className="rounded-full bg-black/5 px-1.5 text-[11px] tabular-nums">{count}</span>}
    </Button>
  );
}

const ic = 'h-3.5 w-3.5';

/**
 * A released trip's documents (Dispatch board, the manifest dialog): each stop's tax invoice (original, duplicate and
 * triplicate in one file), e-Invoice and e-Way Bill as the server makes them, one file per stop, and the manifest. Each
 * button shows only to those the routes let through.
 */
export function TripDocuments({ trip }: { trip: TripView }) {
  const actor = useActor();
  const [busy, setBusy] = useState<TripKind | null>(null);
  const invoiced = trip.orders.filter((o) => o.invoiceNo);
  const shows: Record<TripKind, boolean> = {
    invoices: actor.can(DESK_ACCESS.taxInvoicePdf),
    einvoices: actor.can(DESK_ACCESS.einvoiceView) && actor.can(DESK_ACCESS.einvoicePdf),
    eway: actor.can(DESK_ACCESS.ewayView) && actor.can(DESK_ACCESS.ewayPdf),
  };
  const save = async (kind: TripKind) => {
    const k = TRIP_KINDS[kind];
    setBusy(kind);
    let saved = 0;
    let none = 0;
    try {
      const live = await loadLive();
      for (const o of invoiced) {
        const file = await k.fetch(live, o);
        if (!file) {
          none += 1;
          continue;
        }
        saveFile(file.fileName ?? k.fallback(o), file.blob);
        saved += 1;
      }
      const rest = none > 0 ? ` ${countOf(none, 'stop')} ${none === 1 ? 'has' : 'have'} none (${k.missing}).` : '';
      if (saved > 0) toast.success(`Saved ${countOf(saved, k.one)} for ${trip.tripNumber}, one file per stop.${rest}`);
      else toast.info(`No ${k.one} on ${trip.tripNumber} yet.${rest}`);
    } catch (e) {
      toast.error(`${saved > 0 ? `Saved ${countOf(saved, k.one)}, then stopped: ` : ''}${e instanceof Error ? e.message : 'the download failed'}`);
    } finally {
      setBusy(null);
    }
  };
  const serverButton = (kind: TripKind, label: string, icon: ReactNode) =>
    shows[kind] && (
      <Button
        key={kind}
        variant="secondary"
        size="sm"
        offline="pause"
        disabled={busy !== null}
        busy={busy === kind}
        busyLabel="Downloading…"
        tooltip={`Download each stop's ${TRIP_KINDS[kind].one} from the server`}
        onClick={() => void save(kind)}
      >
        {icon} {label}
      </Button>
    );
  return (
    <div className="rounded-xl bg-slate-50 p-3 ring-1 ring-inset ring-slate-200 no-print">
      <div className="mb-2 text-xs font-semibold text-slate-700">
        Trip documents{' '}
        <span className="font-normal text-slate-500">
          · the server's PDFs, one file per stop, for {invoiced.length === 1 ? 'its one invoiced stop' : `${countOf(invoiced.length, 'invoiced stop')}`}
        </span>
      </div>
      <div className="flex flex-wrap gap-2">
        {invoiced.length > 0 && serverButton('invoices', 'Tax invoices', <FileText className={ic} />)}
        {invoiced.length > 0 && serverButton('einvoices', 'e-Invoices', <QrCode className={ic} />)}
        {invoiced.length > 0 && serverButton('eway', 'e-Way Bills', <Truck className={ic} />)}
        <DownloadButton label="Manifest" icon={<ScrollText className={ic} />} fileName={pdfFileName(trip.tripNumber, 'manifest')} build={() => [<ManifestSheet key="m" trip={trip} />]} />
      </div>
    </div>
  );
}

/** Invoice / e-Invoice / e-Way Bill for one order (invoice modal, order detail). */
export function OrderDocuments({ order }: { order: OrderView }) {
  if (!order.invoiceNo) return null;
  const base = order.invoiceNo;
  const ewb = ewayDocFromOrder(order);
  return (
    <>
      <DownloadButton label="Invoice PDF" icon={<FileText className={ic} />} fileName={pdfFileName(base, 'invoice')} build={() => invoicePages([order], 1)} />
      {order.einvoice && <DownloadButton label="e-Invoice" icon={<QrCode className={ic} />} fileName={pdfFileName(base, 'e-invoice')} build={() => einvoicePages([order])} />}
      {ewb && <DownloadButton label="e-Way Bill" icon={<Truck className={ic} />} fileName={pdfFileName(base, 'e-way-bill')} build={() => [<EwayBillSheet key="e" doc={ewb} />]} />}
    </>
  );
}

/** Delivery challan and its e-Way Bill for a godown-to-godown transfer. */
export function TransferDocuments({ transfer, size = 'sm' }: { transfer: TransferView; size?: 'sm' | 'lg' }) {
  const ewb = ewayDocFromTransfer(transfer);
  return (
    <div className="flex flex-wrap gap-2">
      <DownloadButton size={size} label="Delivery challan" icon={<FileText className={ic} />} fileName={pdfFileName(transfer.challanNo, 'challan')} build={() => [<ChallanSheet key="c" transfer={transfer} />]} />
      {ewb && <DownloadButton size={size} label="e-Way Bill" icon={<Truck className={ic} />} fileName={pdfFileName(transfer.challanNo, 'e-way-bill')} build={() => [<EwayBillSheet key="e" doc={ewb} />]} />}
    </div>
  );
}
