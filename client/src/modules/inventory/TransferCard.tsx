// One transfer, coming in, on its way out or finished. The card says where it goes, in what and how far it is; its goods and papers
// are read when it is opened (GET /inventory/transfers/:id, which a list row does not carry), so a page of cards is one request.
import { ArrowRight, ChevronDown, PackageCheck, Truck } from 'lucide-react';
import { useState } from 'react';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { DocumentButton } from '../../components/DocumentButton';
import { SyncChip } from '../../components/Offline';
import { TallyChip } from '../../components/TallyChip';
import { Badge, Button, cx } from '../../components/ui';
import { YardPicker } from '../../components/YardPicker';
import { batchLabel } from '../../domain/inventory';
import { transferEwayWords, type TransferView } from '../../domain/transfers';
import { useActor } from '../../hooks/useActor';
import { useYards } from '../../hooks/useApi';
import { useTransfer } from '../../hooks/useGodownPages';
import { challanChoices, ewayBillDoc } from '../../lib/documentRefs';
import { formatINR, formatQty, shortName } from '../../lib/format';
import { shortGodown } from '../../lib/godown';
import { formatInstant } from '../../lib/time';
import { confirmFinal } from '../../store/confirm';
import { queued, useOutbox, useQueuedAction } from '../../store/outbox';
import { toast } from '../../store/toast';
import { transferReceiveReview } from './finalReviewsStock';
import { PhoneReadProblem, readProblem } from './PhoneSkeletons';

const TONE = { emerald: 'text-emerald-800', amber: 'text-amber-800', rose: 'text-rose-700', slate: '' } as const;

/** `receives`: this godown takes it in. `startOpen`: its goods show at once (the only one to receive, the one just sent). */
export function TransferCard({ t, receives, startOpen = false }: { t: TransferView; receives: boolean; startOpen?: boolean }) {
  const [open, setOpen] = useState(startOpen);
  const arrived = t.status !== 'IN_TRANSIT';
  const pending = useOutbox((s) => s.items.some((i) => i.op === 'receiveTransfer' && i.refs.includes(`transfer:${t.id}`)));
  const toReceive = receives && !arrived && !pending;
  const eway = transferEwayWords(t.ewayBill, arrived);
  return (
    <li className={cx('card p-4', toReceive && 'tint-trip')}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-sm font-semibold text-slate-600">{t.challanNo}</span>
        <TallyChip kind="STOCK_TRANSFER" docId={t.id} />
        <SyncChip refKey={`transfer:${t.id}`} />
        <Badge className="ml-auto" tone={arrived ? 'emerald' : 'amber'}>
          {arrived ? 'Received' : 'On the road'}
        </Badge>
      </div>
      <p className="mt-1.5 flex flex-wrap items-center gap-x-2 text-base font-semibold text-slate-900">
        {shortGodown(t.from.name)} <ArrowRight className="h-4 w-4 text-slate-500" aria-label="to" /> {shortGodown(t.to.name)}
      </p>
      <p className="mt-1 flex items-center gap-1.5 text-sm text-slate-700">
        <Truck className="h-4 w-4 shrink-0 text-slate-500" aria-hidden /> {t.vehicle.regNumber}
      </p>
      <p className="mt-1 text-xs text-slate-600">
        Sent {formatInstant(t.createdAt)}{t.createdByUser && ` by ${shortName(t.createdByUser.fullName)}`}
      </p>
      {t.receivedAt && (
        <p className="text-xs text-slate-600">
          Received {formatInstant(t.receivedAt)}{t.receivedByUser && ` by ${shortName(t.receivedByUser.fullName)}`}
        </p>
      )}
      <p className={cx('text-xs text-slate-600', TONE[eway.tone])}>{eway.text}</p>
      {/* To receive, it is the work itself: a button. Else only a look inside */}
      {toReceive && !open ? (
        <Button size="lg" variant="success" className="mt-3 w-full sm:w-auto" onClick={() => setOpen(true)}>
          <PackageCheck className="h-5 w-5" /> Check and receive<span className="sr-only"> {t.challanNo}</span>
        </Button>
      ) : (
        <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="mt-1 inline-flex min-h-[48px] items-center gap-1 text-sm font-medium text-brand-700">
          <ChevronDown className={cx('h-4 w-4 transition-transform', open && 'rotate-180')} aria-hidden /> {open ? 'Hide' : 'Show'} goods and papers<span className="sr-only"> of {t.challanNo}</span>
        </button>
      )}
      {open && <Inside id={t.id} challanNo={t.challanNo} toReceive={toReceive} />}
    </li>
  );
}

/** What is on the vehicle, its papers, and, in the godown it came to, where the vehicle is parked and the receipt. */
function Inside({ id, challanNo, toReceive }: { id: string; challanNo: string; toReceive: boolean }) {
  const detail = useTransfer(id);
  const problem = readProblem(detail);
  if (problem === 'offline' || problem === 'failed') return <PhoneReadProblem problem={problem} query={detail} what={`the goods and papers of ${challanNo}`} />;
  if (!detail.data) return <p className="text-sm text-slate-600">Reading the goods…</p>;
  const { transfer: t, valued } = detail.data;
  const ewb = t.ewayBill;
  return (
    <div className="space-y-3">
      <ul className="divide-y divide-slate-100 border-y border-slate-100 text-sm">
        {t.lines.map((l) => (
          <li key={`${l.itemId}|${l.batchId}`} className="flex justify-between gap-3 py-2">
            <span className="min-w-0">
              <span className="block break-words font-medium text-slate-900">{l.item.name}</span>
              {l.batch && <span className="block break-words text-xs text-slate-600">Batch {batchLabel(l.batch)}</span>}
            </span>
            <span className="shrink-0 font-semibold tabular-nums">
              {formatQty(l.qty, l.item.uomPrecision)} {l.item.primaryUom}
            </span>
          </li>
        ))}
        {/* The challan's value only when the answer carried it (inventory:transfer or the cost view): never a ₹0.00 */}
        {valued && (
          <li className="flex justify-between gap-3 py-2 text-slate-600">
            <span>Value on the challan</span>
            <span className="font-semibold tabular-nums">{formatINR(t.totalValue)}</span>
          </li>
        )}
      </ul>
      {t.takenFromYard && (
        <p className="text-xs text-slate-600">
          Vehicle taken from {t.takenFromYard}
          {t.parkedAtYard && `, parked at ${t.parkedAtYard}`}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {/* The challan is inventory's one PDF (0.2.0 D2-48); the transfer's e-Way Bill is compliance's (0.2.0 D2-52, D5) */}
        <DocumentButton size="lg" label="Delivery challan" title={`Delivery challan ${challanNo}`} doc={challanChoices(id)} access={DESK_ACCESS.transferChallanPdf} />
        {ewb?.ewayBillId && transferEwayWords(ewb).ready && (
          <DocumentButton size="lg" label="e-Way Bill" title={`e-Way Bill ${ewb.ewbNo ?? ''}`} doc={ewayBillDoc(ewb.ewayBillId)} access={DESK_ACCESS.ewayPdf} icon={<Truck className="h-4 w-4" aria-hidden />} />
        )}
      </div>
      {toReceive && <Receive t={t} />}
    </div>
  );
}

function Receive({ t }: { t: TransferView }) {
  const actor = useActor();
  const { data: yards = [] } = useYards();
  const [yardId, setYardId] = useState('');
  const yard = yards.find((y) => y.id === yardId)?.name ?? '';
  // D: the receiving godown says where the vehicle is parked; offline, the receipt waits in the outbox.
  const receive = useQueuedAction(() => queued('receiveTransfer', [t.id, yardId, actor.id], `Receive ${t.challanNo} at ${shortGodown(t.to.name)}, vehicle parked at ${yard}`, [`transfer:${t.id}`]));
  // D2-50: the yard first (the button is off without it), then the review
  const confirm = async () => {
    if (!yardId) return;
    const review = transferReceiveReview(
      { challanNo: t.challanNo, from: shortGodown(t.from.name), to: shortGodown(t.to.name), yard },
      t.lines.map((l) => ({ name: l.item.name, precision: l.item.uomPrecision, uom: l.item.primaryUom, batch: l.batch ? batchLabel(l.batch) : '', qty: l.qty })),
    );
    if (!(await confirmFinal(review))) return;
    receive.mutate(undefined, { onSuccess: (r) => toast.success(`${r.challanNo} received at ${t.to.name}; stock added. Vehicle parked at ${r.parkedAtYard}.`) });
  };
  return (
    <>
      <div>
        <span className="label">Vehicle parked at (yard)</span>
        <YardPicker label="Vehicle parked at (yard)" value={yardId} onChange={setYardId} />
      </div>
      <Button variant="success" size="xl" className="w-full" disabled={!yardId} busy={receive.isPending} busyLabel="Confirming…" onClick={() => void confirm()}>
        <PackageCheck className="h-5 w-5" /> Confirm received at {shortGodown(t.to.name)}
      </Button>
    </>
  );
}
