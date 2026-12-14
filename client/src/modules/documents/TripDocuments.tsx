// A released trip's statutory documents (Dispatch board, the manifest dialog): each stop's tax invoice (original, duplicate
// and triplicate in one file), e-Invoice and e-Way Bill, as compliance-einvoice-service makes them, one file per stop. The
// trip's stops carry no money, tax or e-Invoice details, so nothing is drawn here: the files are the server's (0.2.0 D2-48),
// and each is kept on this device for an offline reprint (lib/documentPdf.ts). The manifest is its own PDF, shown in the
// manifest dialog.
import { FileText, QrCode, Truck } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { useSession } from '../../auth/session';
import { Button } from '../../components/ui';
import { useActor } from '../../hooks/useActor';
import { loadDocumentPdf, saveBlob, type DocumentRef } from '../../lib/documentPdf';
import { einvoiceDoc, ewayBillDoc, invoiceDoc } from '../../lib/documentRefs';
import { countOf } from '../../lib/format';
import { hasNumber, isInvoiced } from '../../lib/docNo';
import type { OrderView, TripView } from '../../domain/views';
import { toast } from '../../store/toast';

const loadLive = () => import('../../api/billingLive');
type Live = Awaited<ReturnType<typeof loadLive>>;

/** The three kinds of statutory PDF a trip's stops have on the server, and how to find each stop's (null: it has none). */
const TRIP_KINDS = {
  invoices: {
    one: 'tax invoice',
    missing: '',
    find: async (_live: Live, o: OrderView): Promise<DocumentRef | null> => invoiceDoc(o.id, 'ALL'),
  },
  einvoices: {
    one: 'e-Invoice',
    missing: 'no buyer GSTIN, or not registered yet',
    find: async (live: Live, o: OrderView): Promise<DocumentRef | null> => {
      const e = await live.findOrderEInvoice(o.id);
      return e?.irn && e.signedQr ? einvoiceDoc(e.id) : null;
    },
  },
  eway: {
    one: 'e-Way Bill',
    missing: 'under the value that needs one, or not generated yet',
    find: async (live: Live, o: OrderView): Promise<DocumentRef | null> => {
      const w = await live.findOrderEwayBill(o.id);
      return w?.ewbNo ? ewayBillDoc(w.id) : null;
    },
  },
} as const;
type TripKind = keyof typeof TRIP_KINDS;

const ic = 'h-3.5 w-3.5';

/** Each button shows only to those the routes let through (the find and the PDF). */
export function TripDocuments({ trip }: { trip: TripView }) {
  const actor = useActor();
  const userId = useSession((s) => s.me?.id ?? '');
  const [busy, setBusy] = useState<TripKind | null>(null);
  // 0.2.0 step 4-5: a stop whose invoice number is still pending from Tally has no document to save yet (409 NUMBER_PENDING)
  const invoiced = trip.orders.filter((o) => hasNumber(o.invoiceNo));
  const waiting = trip.orders.filter((o) => isInvoiced(o) && !hasNumber(o.invoiceNo)).length;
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
        const doc = await k.find(live, o);
        if (!doc) {
          none += 1;
          continue;
        }
        const file = await loadDocumentPdf(doc, userId);
        saveBlob(file.blob, file.fileName);
        saved += 1;
      }
      const rest = `${none > 0 ? ` ${countOf(none, 'stop')} ${none === 1 ? 'has' : 'have'} none (${k.missing}).` : ''}${waiting > 0 ? ` ${countOf(waiting, 'stop')} ${waiting === 1 ? 'waits' : 'wait'} for the invoice number from Tally.` : ''}`;
      if (saved > 0) toast.success(`Saved ${countOf(saved, k.one)} for ${trip.tripNumber}, one file per stop.${rest}`);
      else toast.info(`No ${k.one} on ${trip.tripNumber} yet.${rest}`);
    } catch (e) {
      toast.error(e, saved > 0 ? { prefix: `Saved ${countOf(saved, k.one)}, then stopped` } : undefined);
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
  if (invoiced.length === 0 || !(shows.invoices || shows.einvoices || shows.eway)) return null;
  return (
    <div className="rounded-xl bg-slate-50 p-3 ring-1 ring-inset ring-slate-200">
      <div className="mb-2 text-xs font-semibold text-slate-700">
        Trip documents{' '}
        <span className="font-normal text-slate-500">· the server's PDFs, one file per stop, for {invoiced.length === 1 ? 'its one invoiced stop' : countOf(invoiced.length, 'invoiced stop')}{waiting > 0 && `; ${countOf(waiting, 'stop')} ${waiting === 1 ? 'waits' : 'wait'} for the number from Tally`}</span>
      </div>
      <div className="flex flex-wrap gap-2">
        {serverButton('invoices', 'Tax invoices', <FileText className={ic} />)}
        {serverButton('einvoices', 'e-Invoices', <QrCode className={ic} />)}
        {serverButton('eway', 'e-Way Bills', <Truck className={ic} />)}
      </div>
    </div>
  );
}
