// A released trip's papers (Dispatch board, the manifest dialog): each stop's tax invoice (original, duplicate and triplicate
// in one file), e-Invoice and e-Way Bill, as compliance-einvoice-service makes them, and logistics' manifest. One button per
// kind opens every stop's pages in one preview, in stop order; "All documents" opens the manifest and then each stop's papers
// (26 Dec 2026). A switch shows one stop's own. Print prints what is shown; Download saves everything as one PDF, or one
// stop's original files, the ones the document check knows. Nothing is drawn here: the pages are the server's (0.2.0 D2-48), and each file is kept on this device
// for an offline reprint (lib/documentPdf.ts).
import { Files, FileText, QrCode, Truck, type LucideIcon } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { useSession } from '../../auth/session';
import { LoadFailed, Notice } from '../../components/messages';
import { fillsDialog, PdfPreview, SWITCH_ROW } from '../../components/preview';
import { SearchSelect } from '../../components/SearchSelect';
import { Button, cx, Modal, Segmented } from '../../components/ui';
import { useActor } from '../../hooks/useActor';
import { joinPdfs, loadDocumentPdf, saveBlob, type DocumentRef, type LoadedPdf } from '../../lib/documentPdf';
import { einvoiceDoc, ewayBillDoc, invoiceDoc, manifestDoc, withoutPaidCall } from '../../lib/documentRefs';
import { countOf } from '../../lib/format';
import { hasNumber, isInvoiced } from '../../lib/docNo';
import { invoiceGodown, rowOf, severalInvoices, type OrderInvoice } from '../../domain/orderInvoices';
import type { OrderView, TripView } from '../../domain/views';
import { whyNoEInvoice, whyNoEwayBill, type NoPaper } from './noPaper';
import { isNoPaper, readTripSet, type TripPaper, type TripSet } from './tripSet';

const loadLive = () => import('../../api/billingLive');

/** One invoice on the trip: a stop's only one (`invoice` null, found by its order), or one of several, each from its own godown. */
interface StopInvoice {
  o: OrderView;
  invoice: OrderInvoice | null;
  invoiceNo: string | null;
}

/** Every invoice of these stops, in stop order. */
export const invoicesOf = (orders: readonly OrderView[]): StopInvoice[] =>
  orders.flatMap((o): StopInvoice[] => {
    const several = severalInvoices(o);
    return several.length > 0 ? several.map((invoice) => ({ o, invoice, invoiceNo: invoice.invoiceNo })) : [{ o, invoice: null, invoiceNo: o.invoiceNo }];
  });

interface TripKind {
  title: string;
  one: string;
  icon: LucideIcon;
  find: (s: StopInvoice) => Promise<DocumentRef | NoPaper>;
}

/** The three kinds of statutory PDF a trip's invoices have on the server, and how to find each one's, or why it has none. */
export const INVOICES: TripKind = {
  title: 'Tax invoices',
  one: 'tax invoice',
  icon: FileText,
  find: async (s) => invoiceDoc(s.invoice?.docId ?? s.o.id, 'ALL'),
};
export const EINVOICES: TripKind = {
  title: 'e-Invoices',
  one: 'e-Invoice',
  icon: QrCode,
  find: async ({ o, invoice }) => {
    const rows = await (await loadLive()).findOrderEInvoiceRows(o.id);
    const e = invoice ? rowOf(invoice, rows) : rows[0];
    return e?.irn ? withoutPaidCall(einvoiceDoc(e.id)) : whyNoEInvoice(e);
  },
};
export const EWAY_BILLS: TripKind = {
  title: 'e-Way Bills',
  one: 'e-Way Bill',
  icon: Truck,
  find: async ({ o, invoice }) => {
    const rows = await (await loadLive()).findOrderEwayBills(o.id);
    const w = invoice ? rowOf(invoice, rows) : rows[0];
    return w?.ewbNo ? withoutPaidCall(ewayBillDoc(w.id)) : whyNoEwayBill(w);
  },
};

/** The switch's first choice: everything together */
const ALL = 'all';

/** What one button opens: its title, and the papers in the order they show and print. */
interface Opened {
  title: string;
  papers: TripPaper[];
}

/** Every invoice's papers of these kinds, invoice by invoice in stop order. */
export const papersFor = (invoices: StopInvoice[], kinds: TripKind[]): TripPaper[] =>
  invoices.flatMap((s) => {
    const godown = s.invoice && invoiceGodown(s.invoice);
    return kinds.map((k) => ({ group: s.invoice?.docId ?? s.o.id, label: s.invoiceNo ?? '', customer: godown ? `${s.o.customer.name} · ${godown}` : s.o.customer.name, one: k.one, find: () => k.find(s) }));
  });

/** What a set is counted in: stops, or invoices once a stop has more than one. */
type Unit = 'stop' | 'invoice';

/**
 * What the set does not hold, a line for each reason: "2 stops have no e-Invoice: not needed, the customer has no GSTIN." One that is
 * due is named by its invoice, "CW-12 has no e-Invoice: …", and comes first.
 */
export function missingLines(none: TripSet['none'], unit: Unit): { text: string; due: boolean }[] {
  const reasons = new Map<string, { one: string; no: NoPaper; labels: string[] }>();
  for (const { paper, no } of none) {
    const key = `${paper.one}:${no.why}`;
    const reason = reasons.get(key) ?? { one: paper.one, no, labels: [] };
    reason.labels.push(paper.label);
    reasons.set(key, reason);
  }
  return [...reasons.values()]
    .sort((a, b) => Number(b.no.due) - Number(a.no.due))
    .map(({ one, no, labels }) => ({ due: no.due, text: `${no.due ? labels.join(', ') : countOf(labels.length, unit)} ${labels.length === 1 ? 'has' : 'have'} no ${one}: ${no.why}.` }));
}

/** Several files as one, each set joined once; null when they could not be (undefined while that is under way). */
function useJoined(files: LoadedPdf[] | undefined, title: string): Blob | null | undefined {
  const joins = useRef(new WeakMap<LoadedPdf[], Promise<Blob | null>>());
  const [joined, setJoined] = useState<{ files: LoadedPdf[]; blob: Blob | null }>();
  useEffect(() => {
    if (!files?.length) return;
    let open = true;
    let joining = joins.current.get(files);
    if (!joining) {
      joining = joinPdfs(files.map((f) => f.blob), title).catch(() => null);
      joins.current.set(files, joining);
    }
    void joining.then((blob) => open && setJoined({ files, blob }));
    return () => {
      open = false;
    };
  }, [files, title]);
  return joined && joined.files === files ? joined.blob : undefined;
}

/** More choices than this are picked from a list with a search box, not from a row of buttons. */
const SWITCH_MOST = 8;

function TripSetDialog({ title, papers, unit, waiting, read, onClose }: Opened & { unit: Unit; waiting: string; read: (paper: TripPaper) => Promise<LoadedPdf | NoPaper>; onClose: () => void }) {
  const [set, setSet] = useState<TripSet | null>(null);
  const [done, setDone] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [picked, setPicked] = useState(ALL);

  useEffect(() => {
    let open = true;
    setSet(null);
    setDone(0);
    void readTripSet(papers, {
      read,
      onPaper: (n) => {
        if (open) setDone(n);
        return open;
      },
    }).then((got) => open && setSet(got));
    return () => {
      open = false;
    };
  }, [papers, read, attempt]);

  const groups = set?.groups ?? [];
  const one = groups.find((g) => g.group === picked);
  const files = one?.files ?? set?.files ?? [];
  const shown = useJoined(one?.files ?? set?.files, title);
  const notes = [...new Set(files.flatMap((f) => (f.note ? [f.note] : [])))].join(' ');
  const lines = set ? [...missingLines(set.none, unit), ...(waiting ? [{ text: waiting, due: true }] : [])] : [];
  const words = lines.map((l) => <span key={l.text} className={cx('mt-1 block break-words first:mt-0', l.due && 'text-amber-800')}>{l.text}</span>);
  // Everything together is one file; one stop's are the originals, which the document check knows
  const together = shown ? { blob: shown, fileName: `${title.replace(/[^A-Za-z0-9-]+/g, '-')}.pdf` } : null;
  const save = () => (!one && together && files.length > 1 ? [together] : files).forEach((f) => saveBlob(f.blob, f.fileName));
  return (
    <Modal open onClose={onClose} size="xl" title={title} subtitle={one?.customer}>
      <div className="space-y-3">
        {set && set.failed.length > 0 && (
          <LoadFailed error={set.failed[0].error} onRetry={() => setAttempt((n) => n + 1)} what={set.failed.map(({ paper }) => `${paper.one} ${paper.label}`).join(', ')} />
        )}
        {words.length > 0 && (files.length > 0 ? <p className="text-xs text-slate-600">{words}</p> : <Notice tone="neutral">{words}</Notice>)}
        {groups.length > SWITCH_MOST ? (
          <SearchSelect
            ariaLabel="Show"
            className="sm:max-w-md"
            value={one?.group ?? ALL}
            options={[{ value: ALL, label: 'All' }, ...groups.map((g) => ({ value: g.group, label: g.label, hint: g.customer }))]}
            onChange={setPicked}
          />
        ) : (
          groups.length > 1 && (
            <Segmented ariaLabel="Show" value={one?.group ?? ALL} options={[{ value: ALL, label: 'All' }, ...groups.map((g) => ({ value: g.group, label: g.label }))]} onChange={setPicked} />
          )
        )}
        {(!set || files.length > 0) && (
          <PdfPreview
            file={together}
            title={one ? `${title}, ${one.label}` : title}
            height={fillsDialog(SWITCH_ROW + (words.length && words.length + 1))}
            waiting={set ? 'Putting the pages together…' : papers.length > 1 ? `Preparing the PDFs: ${done} of ${papers.length}…` : undefined}
            note={notes}
            cannotShow={shown === null && 'These files could not be put together here; use Download to open them.'}
            onDownload={save}
            downloadHint={files.length === 1 ? undefined : one ? `Saves the ${files.length} original files` : `Saves one PDF with everything. Choose ${unit === 'stop' ? 'a stop' : 'an invoice'} to save its original files.`}
            printLabel={!one && groups.length > 1 ? 'Print all' : undefined}
          />
        )}
      </div>
    </Modal>
  );
}

/** Each button shows only to those the routes let through (the find and the PDF). */
export function TripDocuments({ trip }: { trip: TripView }) {
  const actor = useActor();
  const userId = useSession((s) => s.me?.id ?? '');
  // The papers already read while this window is open: "Tax invoices" after "All documents" opens at once
  const papersRead = useRef(new Map<string, Promise<LoadedPdf | NoPaper>>());
  const read = useCallback(
    (paper: TripPaper) => {
      const key = `${paper.one}:${paper.group}`;
      const known = papersRead.current.get(key);
      if (known) return known;
      const reading = paper.find().then(async (doc) => (isNoPaper(doc) ? doc : loadDocumentPdf(doc, userId)));
      papersRead.current.set(key, reading);
      // None yet, or failed: asked for again the next time
      const forget = () => papersRead.current.delete(key);
      reading.then((got) => isNoPaper(got) && forget(), forget);
      return reading;
    },
    [userId],
  );
  const [opened, setOpened] = useState<Opened | null>(null);
  // 0.2.0 step 4-5: a stop whose invoice number is still pending from Tally has no document to show yet (409 NUMBER_PENDING)
  const invoices = invoicesOf(trip.orders);
  const unit: Unit = invoices.some((s) => s.invoice) ? 'invoice' : 'stop';
  const invoiced = invoices.filter((s) => hasNumber(s.invoiceNo));
  const waiting = invoices.filter((s) => isInvoiced(s.o) && !hasNumber(s.invoiceNo)).length;
  const waits = waiting > 0 ? `${countOf(waiting, unit)} ${waiting === 1 ? 'waits' : 'wait'} for the ${unit === 'stop' ? 'invoice number' : 'number'} from Tally` : '';
  const kinds = [
    ...(actor.can(DESK_ACCESS.taxInvoicePdf) ? [INVOICES] : []),
    ...(actor.can(DESK_ACCESS.einvoiceView) && actor.can(DESK_ACCESS.einvoicePdf) ? [EINVOICES] : []),
    ...(actor.can(DESK_ACCESS.ewayView) && actor.can(DESK_ACCESS.ewayPdf) ? [EWAY_BILLS] : []),
  ];
  if (invoiced.length === 0 || kinds.length === 0) return null;
  const manifest: TripPaper[] = actor.can(DESK_ACCESS.tripManifestPdf) ? [{ group: 'manifest', label: 'Manifest', one: 'manifest', find: async () => manifestDoc(trip.id) }] : [];
  const button = (title: string, hint: string, Icon: LucideIcon, papers: () => TripPaper[]) => (
    <Button
      key={title}
      variant="secondary"
      size="sm"
      offline="pause"
      aria-haspopup="dialog"
      tooltip={hint}
      onClick={() => setOpened({ title: `${title}, ${trip.tripNumber}`, papers: papers() })}
    >
      <Icon className="h-3.5 w-3.5" /> {title}
    </Button>
  );
  return (
    <div className="rounded-xl bg-slate-50 p-3 ring-1 ring-inset ring-slate-200">
      <div className="mb-2 text-xs font-semibold text-slate-700">
        Trip documents{' '}
        <span className="font-normal text-slate-500">
          · to see, print or download, for {unit === 'invoice' ? countOf(invoiced.length, 'invoice') : invoiced.length === 1 ? 'its one invoiced stop' : countOf(invoiced.length, 'invoiced stop')}
          {waits && `; ${waits}`}
        </span>
      </div>
      <div className="flex flex-wrap gap-2">
        {kinds.length + manifest.length > 1 &&
          button('All documents', manifest.length > 0 ? "The manifest, then each stop's documents, in one preview" : "Each stop's documents in one preview", Files, () => [...manifest, ...papersFor(invoiced, kinds)])}
        {kinds.map((k) => button(k.title, `Each stop's ${k.one} in one preview`, k.icon, () => papersFor(invoiced, [k])))}
      </div>
      {opened && <TripSetDialog {...opened} unit={unit} read={read} waiting={waits && `${waits}.`} onClose={() => setOpened(null)} />}
    </div>
  );
}
