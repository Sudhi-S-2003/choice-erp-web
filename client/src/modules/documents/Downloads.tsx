// One-click document downloads. Every button produces ONE merged PDF of its kind:
// for a trip, all its stops; for an order or a transfer, that document alone.
import { Download, FileStack, FileText, Loader2, QrCode, ScrollText, Truck } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Button, Segmented } from '../../components/ui';
import { downloadPdf, pdfFileName } from '../../lib/pdf';
import type { TransferView } from '../../services/transfers';
import type { OrderView, TripView } from '../../services/views';
import { toast } from '../../store/toast';
import { InvoiceSheet } from '../billing/shared';
import { ChallanSheet, EInvoiceSheet, EwayBillSheet, ManifestSheet, ewayDocFromOrder, ewayDocFromTransfer } from './Sheets';

/** GST invoice copies for goods (Rule 48): original, duplicate, triplicate. */
export const COPY_LABELS = ['Original for recipient', 'Duplicate for transporter', 'Triplicate for supplier'];

export const invoicePages = (orders: OrderView[], copies = 1) =>
  orders.filter((o) => o.invoiceNo).flatMap((o) => COPY_LABELS.slice(0, copies).map((label) => <InvoiceSheet key={`${o.id}-${label}`} order={o} copyLabel={label} />));

export const einvoicePages = (orders: OrderView[]) => orders.filter((o) => o.einvoice).map((o) => <EInvoiceSheet key={o.id} order={o} />);

export const ewayPages = (orders: OrderView[]) =>
  orders.flatMap((o) => {
    const doc = ewayDocFromOrder(o);
    return doc ? [<EwayBillSheet key={o.id} doc={doc} />] : [];
  });

/** Driver bundle: manifest, then for every stop its invoice copies, e-Invoice and e-Way Bill. */
export const tripBundlePages = (trip: TripView, copies: number) => [
  <ManifestSheet key="manifest" trip={trip} />,
  ...trip.orders.flatMap((o) => [...invoicePages([o], copies), ...einvoicePages([o]), ...ewayPages([o])]),
];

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
  build: () => ReactNode[];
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
      await downloadPdf(build(), fileName);
      toast.success(`Downloaded ${fileName}`);
    } catch (e) {
      toast.error(e instanceof Error ? `PDF failed: ${e.message}` : 'PDF failed');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button variant={variant} size={size} offline="ok" onClick={run} disabled={busy || count === 0} title={count === 0 ? 'Nothing of this kind on this record' : `Download ${fileName}`}>
      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : (icon ?? <Download className="h-3.5 w-3.5" />)}
      {label}
      {count != null && <span className="rounded-full bg-black/5 px-1.5 text-[11px] tabular-nums">{count}</span>}
    </Button>
  );
}

const ic = 'h-3.5 w-3.5';

/** Per-kind merged downloads for every stop on a trip (Dispatch board, after the vehicle is chosen). */
export function TripDocuments({ trip }: { trip: TripView }) {
  const [copies, setCopies] = useState('1');
  const n = Number(copies);
  const orders = trip.orders;
  const name = (kind: string) => pdfFileName(trip.tripNumber, kind);
  return (
    <div className="rounded-xl bg-slate-50 p-3 ring-1 ring-inset ring-slate-200 no-print">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs font-semibold text-slate-700">
          Trip documents <span className="font-normal text-slate-500">· one merged PDF per kind, all {orders.length} stop(s)</span>
        </div>
        <label className="flex items-center gap-2 text-[11px] text-slate-500">
          Invoice copies
          <Segmented value={copies} onChange={setCopies} options={[{ value: '1', label: '1' }, { value: '2', label: '2' }, { value: '3', label: '3' }]} />
        </label>
      </div>
      <div className="flex flex-wrap gap-2">
        <DownloadButton label="Tax invoices" icon={<FileText className={ic} />} count={orders.filter((o) => o.invoiceNo).length} fileName={name('tax-invoices')} build={() => invoicePages(orders, n)} />
        <DownloadButton label="e-Invoices" icon={<QrCode className={ic} />} count={orders.filter((o) => o.einvoice).length} fileName={name('e-invoices')} build={() => einvoicePages(orders)} />
        <DownloadButton label="e-Way Bills" icon={<Truck className={ic} />} count={orders.filter((o) => o.ewayBill).length} fileName={name('e-way-bills')} build={() => ewayPages(orders)} />
        <DownloadButton label="Manifest" icon={<ScrollText className={ic} />} fileName={name('manifest')} build={() => [<ManifestSheet key="m" trip={trip} />]} />
        <DownloadButton label="All documents" variant="dark" icon={<FileStack className={ic} />} fileName={name('all-documents')} build={() => tripBundlePages(trip, n)} />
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
