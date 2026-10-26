// Screen D.3: Proof of Delivery & Recipient Sign-off (prd-requirements.md §4, frontend-ui-spec.md §4.7)
import { ArrowLeft, Banknote, Camera, CheckCircle2, FileImage, MapPin, Phone, QrCode, RefreshCw, ScrollText } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { SyncChip } from '../../components/Offline';
import { Button, StatusBadge, cx } from '../../components/ui';
import { useActor } from '../../hooks/useActor';
import { useOrder } from '../../hooks/useApi';
import { round2 } from '../../lib/calc';
import { formatINR, formatQty } from '../../lib/format';
import { getGeo, mockChequePhoto, mockReceiptPhoto, processChequePhoto, processPodPhoto } from '../../lib/pod';
import { MobileSheet } from '../../layouts/Layouts';
import { queued, useOutboxFor, useQueuedAction } from '../../store/outbox';
import { toast } from '../../store/toast';
import { DriverHeader, PaymentBadge } from './RunSheet';

function Step({ n, title, done, children }: { n: number; title: string; done: boolean; children: ReactNode }) {
  return (
    <section className="card p-4">
      <div className="mb-3 flex items-center gap-2.5">
        <span className={cx('flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold', done ? 'bg-emerald-500 text-white' : 'bg-slate-100 text-slate-500')}>
          {done ? <CheckCircle2 className="h-4 w-4" /> : n}
        </span>
        <span className="font-semibold text-slate-900">{title}</span>
      </div>
      {children}
    </section>
  );
}

export default function StopDelivery() {
  const { id } = useParams();
  const { data: order, isLoading } = useOrder(id);
  const actor = useActor();
  const navigate = useNavigate();
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [photo, setPhoto] = useState<string | null>(null);
  const [geo, setGeo] = useState<string | null>(null);
  const [busyPhoto, setBusyPhoto] = useState(false);
  const [receiver, setReceiver] = useState('');
  const [notes, setNotes] = useState('');
  const [cash, setCash] = useState('');
  const [upi, setUpi] = useState('');
  const [upiRef, setUpiRef] = useState('');
  // C1: cheque collection — number, bank, date and a mandatory photo of the cheque.
  const [chq, setChq] = useState('');
  const [chqNo, setChqNo] = useState('');
  const [chqBank, setChqBank] = useState('');
  const [chqDate, setChqDate] = useState(() => new Date().toLocaleDateString('en-CA'));
  const [chqPhoto, setChqPhoto] = useState<string | null>(null);
  const [busyCheque, setBusyCheque] = useState(false);

  useEffect(() => {
    if (!order?.collectable) return;
    if (order.paymentMode === 'UPI') setUpi(String(order.collectable));
    else setCash(String(order.collectable));
  }, [order?.collectable, order?.paymentMode]);

  // D: offline, the delivery (POD photo, payments, cheque photo) waits in the outbox and syncs later.
  const startQueued = useOutboxFor(order?.deliveryTripId ? `trip:${order.deliveryTripId}` : null, 'startTrip');
  const deliverQueued = useOutboxFor(id ? `order:${id}` : null, 'deliverOrder');
  const deliver = useQueuedAction(() =>
    queued(
      'deliverOrder',
      [
        id!,
        {
        podPhotoUrl: photo ?? '',
        receiverName: receiver,
        notes,
        geo: geo ?? undefined,
        collection: [
          ...(Number(cash) > 0 ? [{ mode: 'CASH' as const, amount: Number(cash) }] : []),
          ...(Number(upi) > 0 ? [{ mode: 'UPI' as const, amount: Number(upi), reference: upiRef || undefined }] : []),
          ...(Number(chq) > 0 ? [{ mode: 'CHEQUE' as const, amount: Number(chq), reference: chqNo.trim(), bankName: chqBank.trim(), chequeDate: chqDate, photoUrl: chqPhoto ?? '' }] : []),
        ],
        },
        actor.id,
      ],
      `Deliver ${order?.invoiceNo ?? ''} · ${order?.customer.name ?? ''}`,
      [`order:${id}`],
    ),
  );

  if (isLoading) return null;
  if (!order) return <p className="p-4 text-slate-500">Stop not found.</p>;

  const back = (
    <Link to="/driver/run-sheet" className="inline-flex items-center gap-1 normal-case tracking-normal text-white/80 hover:text-white">
      <ArrowLeft className="h-3.5 w-3.5" /> Run sheet · stop {order.tripStopPriority}
    </Link>
  );

  const onTheRoad = order.status === 'OUT_FOR_DELIVERY' || (order.status === 'ASSIGNED_TO_VEHICLE' && !!startQueued);
  if (!onTheRoad || deliverQueued) {
    return (
      <>
        <DriverHeader trip={null} title={order.customer.name} back={back} />
        <MobileSheet>
          <div className="card p-4 text-center">
            {deliverQueued ? (
              <div className="space-y-1">
                <SyncChip refKey={`order:${order.id}`} op="deliverOrder" />
                <p className="text-sm text-slate-600">Delivery saved on this phone with its photo and payment. It syncs when you're back online.</p>
              </div>
            ) : (
              <StatusBadge status={order.status} />
            )}
            {order.podPhotoUrl && <img src={order.podPhotoUrl} alt="Proof of delivery" className="mt-3 w-full rounded-xl" />}
          </div>
        </MobileSheet>
      </>
    );
  }

  const allChecked = order.items.every((l) => checked[l.id]);
  const due = order.collectable;
  const collected = round2((Number(cash) || 0) + (Number(upi) || 0) + (Number(chq) || 0));
  const chequeOn = Number(chq) > 0;
  const chequeOk = !chequeOn || (/^\d{6}$/.test(chqNo.trim()) && chqBank.trim().length > 0 && !!chqDate && !!chqPhoto);
  const cashOk = due === 0 || Math.abs(collected - due) < 0.005;
  const ready = allChecked && !!photo && receiver.trim().length > 0 && cashOk && chequeOk;

  const captureCheque = async (file: File | undefined) => {
    if (!file) return;
    setBusyCheque(true);
    try {
      setChqPhoto(await processChequePhoto(file, chqNo.trim(), await getGeo()));
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusyCheque(false);
    }
  };

  const sampleCheque = async () => {
    setBusyCheque(true);
    const g = await getGeo(1500);
    setChqPhoto(mockChequePhoto({ number: chqNo.trim() || '000000', bank: chqBank, date: chqDate, amount: formatINR(Number(chq) || 0), payee: order.company.name, drawer: order.customer.name, geo: g }));
    setBusyCheque(false);
  };

  const capture = async (file: File | undefined) => {
    if (!file) return;
    setBusyPhoto(true);
    try {
      const g = await getGeo();
      setGeo(g);
      setPhoto(await processPodPhoto(file, order.invoiceNo, g));
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusyPhoto(false);
    }
  };

  const applySampleReceipt = async () => {
    setBusyPhoto(true);
    const g = await getGeo(1500);
    setGeo(g);
    setPhoto(mockReceiptPhoto({ invoiceNo: order.invoiceNo, customer: order.customer.name, total: formatINR(order.grandTotal), receiver, geo: g }));
    setBusyPhoto(false);
  };

  let n = 0;
  return (
    <>
      <DriverHeader trip={null} title={order.customer.name} back={back} />
      <MobileSheet>
        <div className="space-y-3 pb-6">
          <section className="card p-4">
            <div className="flex items-start gap-1 text-sm text-slate-600">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-teal-600" /> {order.customer.address}
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-sm font-semibold">{order.invoiceNo}</span>
              <a href={`tel:${order.customer.phone}`} className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-teal-50 px-3 text-sm font-semibold text-teal-700">
                <Phone className="h-4 w-4" /> {order.customer.phone}
              </a>
            </div>
            <div className="mt-2">
              <PaymentBadge order={order} />
            </div>
          </section>

          <Step n={++n} title="Check off delivered items" done={allChecked}>
            <ul className="space-y-2">
              {order.items.map((l) => (
                <li key={l.id}>
                  <label className={cx('flex min-h-[56px] cursor-pointer items-center gap-3 rounded-xl border px-3 transition-colors', checked[l.id] ? 'border-emerald-300 bg-emerald-50' : 'border-slate-200')}>
                    <input type="checkbox" className="h-6 w-6 rounded-md text-emerald-600" checked={!!checked[l.id]} onChange={(e) => setChecked((s) => ({ ...s, [l.id]: e.target.checked }))} />
                    <span className="flex-1 text-sm">
                      <b className="tabular-nums">
                        {formatQty(l.requestedQty, l.item.uomPrecision)} {l.item.primaryUom}
                      </b>{' '}
                      {l.item.name}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
            <button type="button" className="mt-2 min-h-[40px] text-sm font-semibold text-teal-700" onClick={() => setChecked(Object.fromEntries(order.items.map((l) => [l.id, true])))}>
              Mark all delivered
            </button>
          </Step>

          {due > 0 && (
            <Step n={++n} title={`Collect ${formatINR(due)}`} done={cashOk}>
              <div className="grid grid-cols-2 gap-2">
                <label className="block">
                  <span className="label flex items-center gap-1">
                    <Banknote className="h-3.5 w-3.5" /> Cash
                  </span>
                  <input type="number" inputMode="decimal" className="input-lg text-right text-lg font-semibold" value={cash} onChange={(e) => setCash(e.target.value)} placeholder="0" />
                </label>
                <label className="block">
                  <span className="label flex items-center gap-1">
                    <QrCode className="h-3.5 w-3.5" /> UPI
                  </span>
                  <input type="number" inputMode="decimal" className="input-lg text-right text-lg font-semibold" value={upi} onChange={(e) => setUpi(e.target.value)} placeholder="0" />
                </label>
              </div>
              {Number(upi) > 0 && <input className="input-lg mt-2" value={upiRef} onChange={(e) => setUpiRef(e.target.value)} placeholder="UPI reference (optional)" />}
              <label className="mt-2 block">
                <span className="label flex items-center gap-1">
                  <ScrollText className="h-3.5 w-3.5" /> Cheque
                </span>
                <input type="number" inputMode="decimal" className="input-lg text-right text-lg font-semibold" value={chq} onChange={(e) => setChq(e.target.value)} placeholder="0" />
              </label>
              {chequeOn && (
                <div className="mt-2 space-y-2 rounded-xl bg-slate-50 p-3 ring-1 ring-inset ring-slate-200">
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block">
                      <span className="label">Cheque no.</span>
                      <input inputMode="numeric" maxLength={6} className={cx('input-lg font-mono', chqNo !== '' && !/^\d{6}$/.test(chqNo.trim()) && 'border-amber-400')} value={chqNo} onChange={(e) => setChqNo(e.target.value)} placeholder="6 digits" />
                    </label>
                    <label className="block">
                      <span className="label">Cheque date</span>
                      <input type="date" className="input-lg" value={chqDate} onChange={(e) => setChqDate(e.target.value)} />
                    </label>
                  </div>
                  <label className="block">
                    <span className="label">Bank</span>
                    <input className="input-lg" value={chqBank} onChange={(e) => setChqBank(e.target.value)} placeholder="Federal Bank" />
                  </label>
                  {chqPhoto ? (
                    <div>
                      <img src={chqPhoto} alt="Cheque" className="w-full rounded-xl border border-slate-200" />
                      <label htmlFor="cheque-camera" className="mt-1 inline-flex min-h-[44px] cursor-pointer items-center gap-1 text-sm font-semibold text-teal-700">
                        <RefreshCw className="h-4 w-4" /> Retake cheque photo
                      </label>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2">
                      <label htmlFor="cheque-camera" className={cx('inline-flex min-h-[48px] cursor-pointer items-center gap-2 rounded-xl bg-teal-600 px-4 font-semibold text-white', busyCheque && 'opacity-60')}>
                        <Camera className="h-5 w-5" /> {busyCheque ? 'Processing…' : 'Photo of cheque'}
                      </label>
                      <button type="button" onClick={sampleCheque} disabled={busyCheque} className="min-h-[44px] text-sm font-semibold text-slate-600 underline">
                        No camera? Sample cheque
                      </button>
                    </div>
                  )}
                  <input id="cheque-camera" type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => captureCheque(e.target.files?.[0])} />
                  <p className="text-xs text-slate-500">The photo is mandatory. Hand the cheque to the billing counter with the trip; it is not counted as cash.</p>
                </div>
              )}
              <div className={cx('mt-2 flex justify-between rounded-xl px-3 py-2 text-sm font-semibold', cashOk ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800')}>
                <span>{cashOk ? 'Matches amount due' : collected < due ? 'Still to collect' : 'Over by'}</span>
                <span className="tabular-nums">{cashOk ? formatINR(collected) : formatINR(Math.abs(round2(due - collected)))}</span>
              </div>
              <p className="mt-1.5 text-xs text-slate-500">A receipt is issued automatically for whatever you collect.</p>
            </Step>
          )}

          <Step n={++n} title="Photo of signed & stamped invoice" done={!!photo}>
            {photo ? (
              <div>
                <img src={photo} alt="Proof of delivery preview" className="w-full rounded-xl border border-slate-200" />
                <label htmlFor="pod-camera" className="mt-2 inline-flex min-h-[44px] cursor-pointer items-center gap-1 text-sm font-semibold text-teal-700">
                  <RefreshCw className="h-4 w-4" /> Retake
                </label>
              </div>
            ) : (
              <div className="rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 p-6 text-center">
                <span className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-2xl bg-white text-slate-400 shadow-card">
                  <Camera className="h-6 w-6" />
                </span>
                <p className="text-sm font-semibold text-slate-700">Capture signed & stamped invoice</p>
                <p className="mb-4 text-xs text-slate-500">Customer signature and rubber stamp must be clearly visible</p>
                <label
                  htmlFor="pod-camera"
                  className={cx('inline-flex min-h-[48px] cursor-pointer items-center gap-2 rounded-xl bg-teal-600 px-5 font-semibold text-white shadow-sm shadow-teal-600/30', busyPhoto && 'opacity-60')}
                >
                  <Camera className="h-5 w-5" /> {busyPhoto ? 'Processing…' : 'Take photo'}
                </label>
                <div className="mt-3">
                  <button type="button" onClick={applySampleReceipt} disabled={busyPhoto} className="inline-flex min-h-[44px] items-center gap-1 text-sm font-semibold text-slate-600 underline">
                    <FileImage className="h-4 w-4" /> No camera? Use sample receipt
                  </button>
                </div>
              </div>
            )}
            <input id="pod-camera" type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => capture(e.target.files?.[0])} />
          </Step>

          <Step n={++n} title="Recipient" done={receiver.trim().length > 0}>
            <label className="block">
              <span className="label">Received by</span>
              <input className="input-lg" value={receiver} onChange={(e) => setReceiver(e.target.value)} placeholder="Chef Rajesh (Kitchen In-Charge)" />
            </label>
            <label className="mt-3 block">
              <span className="label">Notes (optional)</span>
              <input className="input-lg" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Delivered to store manager. Signed & stamped." />
            </label>
          </Step>

          <Button
            size="xl"
            variant="success"
            className="w-full"
            disabled={!ready || deliver.isPending}
            onClick={() =>
              deliver.mutate(undefined, {
                onQueued: () => navigate('/driver/run-sheet'),
                onSuccess: (r) => {
                  toast.success(`${order.customer.name} delivered.${r.receiptNo ? ` Receipt ${r.receiptNo} issued.` : ''}`);
                  navigate('/driver/run-sheet');
                },
              })
            }
          >
            <CheckCircle2 className="h-5 w-5" /> Submit proof & mark delivered
          </Button>
          {!ready && (
            <p className="text-center text-xs text-slate-500">
              {[
                !allChecked && 'tick every item',
                due > 0 && !cashOk && 'collect the amount due',
                !chequeOk && 'complete the cheque number, bank, date and photo',
                !photo && 'capture the POD photo',
                !receiver.trim() && 'enter who received it',
              ]
                .filter(Boolean)
                .join(', ')}{' '}
              to finish.
            </p>
          )}
        </div>
      </MobileSheet>
    </>
  );
}
