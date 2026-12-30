// Screen D.3: Proof of Delivery & Recipient Sign-off (prd-requirements.md §4, frontend-ui-spec.md §4.7)
import { ArrowLeft, Banknote, Camera, CheckCircle2, MapPin, Phone, QrCode, RefreshCw, ScrollText } from 'lucide-react';
import { useEffect, useState, type ChangeEvent, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { SyncChip } from '../../components/Offline';
import { Photo } from '../../components/Photo';
import { PictureButton } from '../../components/preview';
import { Button, DateField, EmptyState, NumberInput, StatusBadge, cx } from '../../components/ui';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { useActor } from '../../hooks/useActor';
import { useOrder } from '../../hooks/useApi';
import { usePlace } from '../../hooks/usePlace';
import { round2 } from '../../lib/calc';
import { andList, formatINR, formatQty } from '../../lib/format';
import { hasNumber } from '../../lib/docNo';
import { invoiceNos, orderLabel, severalInvoices } from '../../domain/orderInvoices';
import { InvoiceNumbers } from '../documents/OrderInvoices';
import { bestGeo, type Place } from '../../lib/place';
import { processChequePhoto, processPodPhoto } from '../../lib/pod';
import { MobileSheet } from '../../layouts/Layouts';
import { queued, useOutboxFor, useQueuedAction } from '../../store/outbox';
import { toast } from '../../store/toast';
import { confirmFinal } from '../../store/confirm';
import { PlaceLine } from './PlaceLine';
import { DriverHeader, PaymentBadge, useActiveTrip } from './RunSheet';
import { deliveryReview } from './driverReviews';
import { PhoneReadProblem, PhoneSheetSkeleton, readProblem } from '../inventory/PhoneSkeletons';
import { businessToday } from '../../lib/time';
import { DocNo } from '../../components/DocNo';

/** Opens the hidden camera input: a real button, so Tab and Enter reach it as well as a tap (a label is not a Tab stop). */
function PickPhoto({ input, className, children }: { input: string; className: string; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={() => document.getElementById(input)?.click()}
      className={cx(className, 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 focus-visible:ring-offset-2')}
    >
      {children}
    </button>
  );
}

/** What is left before the proof can go, as one sentence: "Take the photo of the signed invoice and enter who received it to finish." */
function stillToDo(parts: (string | false)[]) {
  const s = andList(parts);
  return s ? `${s.charAt(0).toUpperCase()}${s.slice(1)} to finish.` : '';
}

function Step({ n, title, done, children }: { n: number; title: string; done: boolean; children: ReactNode }) {
  return (
    <section className="card p-4">
      <div className="mb-3 flex items-center gap-2.5">
        <span className={cx('flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold', done ? 'bg-emerald-500 text-white' : 'bg-slate-100 text-slate-600')}>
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
  // The stop comes from the run sheet this phone already holds (live, a driver cannot read the order service); the
  // order itself only when it is not on the open or the last closed trip
  const { trip, lastClosed, isLoading: tripsLoading, query: tripsQ } = useActiveTrip();
  const onSheet = trip?.orders.find((o) => o.id === id) ?? lastClosed?.orders.find((o) => o.id === id);
  const orderQ = useOrder(onSheet || tripsLoading ? undefined : id);
  const { data: fetched, isLoading: orderLoading } = orderQ;
  const order = onSheet ?? fetched;
  const isLoading = tripsLoading || orderLoading;
  // The run sheet first (a driver reads the stop from it), then the order itself: whichever did not arrive says so
  const tripsProblem = readProblem(tripsQ);
  const orderProblem = readProblem(orderQ);
  const readFailed = tripsProblem === 'offline' || tripsProblem === 'failed' ? { problem: tripsProblem, query: tripsQ } : orderProblem === 'offline' || orderProblem === 'failed' ? { problem: orderProblem, query: orderQ } : null;
  const actor = useActor();
  // The proof is POST /driver/orders/:id/deliver's (delivery:pod_upload). Taking cash or UPI, and taking a cheque, are
  // checked by the service on their own (delivery:cash_collect, delivery:cheque_photo_upload)
  const canDeliver = actor.can(DESK_ACCESS.deliverOrder);
  const canCash = actor.can(DESK_ACCESS.deliveryCash);
  const canCheque = actor.can(DESK_ACCESS.deliveryCheque);
  const navigate = useNavigate();
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [photo, setPhoto] = useState<string | null>(null);
  const [onPhoto, setOnPhoto] = useState<Place | null>(null);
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
  const [chqDate, setChqDate] = useState(() => businessToday());
  const [chqPhoto, setChqPhoto] = useState<string | null>(null);
  const [busyCheque, setBusyCheque] = useState(false);

  useEffect(() => {
    // Filled in only for a driver who may take the money; a cheque is entered by hand
    if (!order?.collectable || !canCash) return;
    if (order.paymentMode === 'UPI') setUpi(String(order.collectable));
    else setCash(String(order.collectable));
  }, [order?.collectable, order?.paymentMode, canCash]);

  // D: offline, the delivery (POD photo, payments, cheque photo) waits in the outbox and syncs later.
  const startQueued = useOutboxFor(order?.deliveryTripId ? `trip:${order.deliveryTripId}` : null, 'startTrip');
  const deliverQueued = useOutboxFor(id ? `order:${id}` : null, 'deliverOrder');
  const onTheRoad = !!order && (order.status === 'OUT_FOR_DELIVERY' || (order.status === 'ASSIGNED_TO_VEHICLE' && !!startQueued));
  const toDeliver = canDeliver && onTheRoad && !deliverQueued;
  const { place, finder } = usePlace(toDeliver);

  const deliver = useQueuedAction(() =>
    queued(
      'deliverOrder',
      [
        id!,
        {
        podPhotoUrl: photo ?? '',
        receiverName: receiver,
        notes,
        // No position from the phone: no geo is sent (it is optional), never a made-up one
        geo: bestGeo(onPhoto, finder.latest()),
        collection: [
          ...(canCash && Number(cash) > 0 ? [{ mode: 'CASH' as const, amount: Number(cash) }] : []),
          ...(canCash && Number(upi) > 0 ? [{ mode: 'UPI' as const, amount: Number(upi), reference: upiRef || undefined }] : []),
          ...(canCheque && Number(chq) > 0 ? [{ mode: 'CHEQUE' as const, amount: Number(chq), reference: chqNo.trim(), bankName: chqBank.trim(), chequeDate: chqDate, photoUrl: chqPhoto ?? '' }] : []),
        ],
        },
        actor.id,
      ],
      `Deliver ${order ? orderLabel(order) : ''} · ${order?.customer.name ?? ''}`,
      [`order:${id}`],
    ),
  );

  if (isLoading || !order) {
    const toSheet = (
      <Link to="/driver/run-sheet" className="inline-flex items-center gap-1 normal-case tracking-normal text-white/80 hover:text-white">
        <ArrowLeft className="h-3.5 w-3.5" /> Run sheet
      </Link>
    );
    return (
      <>
        <DriverHeader trip={null} title="Delivery" back={toSheet} />
        <MobileSheet>
          {isLoading ? (
            <PhoneSheetSkeleton lines={3} label="Loading the stop…" />
          ) : readFailed ? (
            <PhoneReadProblem problem={readFailed.problem} query={readFailed.query} what={readFailed.query === tripsQ ? 'your run sheet' : 'this stop'} />
          ) : (
            <EmptyState
              icon={MapPin}
              title="Stop not found"
              description="This stop is not on your run sheet any more: billing may have moved it to another trip. Go back to the run sheet to see your stops."
              actionLabel="Back to run sheet"
              onAction={() => navigate('/driver/run-sheet')}
            />
          )}
        </MobileSheet>
      </>
    );
  }

  const back = (
    <Link to="/driver/run-sheet" className="inline-flex items-center gap-1 normal-case tracking-normal text-white/80 hover:text-white">
      <ArrowLeft className="h-3.5 w-3.5" /> Run sheet · stop {order.tripStopPriority}
    </Link>
  );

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
            {order.podPhotoUrl && <Photo src={order.podPhotoUrl} alt="Proof of delivery" className="mt-3 h-56 w-full" />}
          </div>
        </MobileSheet>
      </>
    );
  }

  // Invoiced godown by godown: one stop, one delivery and one photo, with each invoice's paper signed
  const several = severalInvoices(order);
  const allChecked = order.items.every((l) => checked[l.id]);
  const due = order.collectable;
  const collected = round2((canCash ? (Number(cash) || 0) + (Number(upi) || 0) : 0) + (canCheque ? Number(chq) || 0 : 0));
  const chequeOn = canCheque && Number(chq) > 0;
  const chequeOk = !chequeOn || (/^\d{6}$/.test(chqNo.trim()) && chqBank.trim().length > 0 && !!chqDate && !!chqPhoto);
  const cashOk = due === 0 || Math.abs(collected - due) < 0.005;
  const ready = canDeliver && allChecked && !!photo && receiver.trim().length > 0 && cashOk && chequeOk;

  // The camera input is emptied as soon as its file is taken, so the same photo can be chosen again after a failure
  const takeFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    return file;
  };

  const captureCheque = async (file: File | undefined) => {
    if (!file) return;
    setBusyCheque(true);
    try {
      setChqPhoto(await processChequePhoto(file, chqNo.trim(), await finder.settle()));
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusyCheque(false);
    }
  };

  const capture = async (file: File | undefined) => {
    if (!file) return;
    setBusyPhoto(true);
    try {
      const here = await finder.settle();
      setPhoto(await processPodPhoto(file, several.length === 0 && hasNumber(order.invoiceNo) ? order.invoiceNo : order.orderNo, here));
      setOnPhoto(here);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusyPhoto(false);
    }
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
              {several.length > 0 ? <InvoiceNumbers invoices={several} className="text-sm font-semibold" /> : <span className="text-sm font-semibold"><DocNo no={order.invoiceNo} /></span>}
              <a href={`tel:${order.customer.phone}`} className="inline-flex min-h-[48px] items-center gap-1.5 rounded-xl bg-teal-50 px-3 text-sm font-semibold text-teal-700">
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
            <button type="button" className="mt-2 min-h-[48px] text-sm font-semibold text-teal-700" onClick={() => setChecked(Object.fromEntries(order.items.map((l) => [l.id, true])))}>
              Mark all delivered
            </button>
          </Step>

          {due > 0 && (
            <Step n={++n} title={`Collect ${formatINR(due)}`} done={cashOk}>
              {!canCash && !canCheque && (
                <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800">Your role does not take payments at delivery. Ask billing how this stop's {formatINR(due)} is collected.</p>
              )}
              {canCash && (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block">
                      <span className="label flex items-center gap-1">
                        <Banknote className="h-3.5 w-3.5" /> Cash
                      </span>
                      <NumberInput large inputMode="decimal" className="text-right text-lg font-semibold" value={cash} onChange={(e) => setCash(e.target.value)} placeholder="0" />
                    </label>
                    <label className="block">
                      <span className="label flex items-center gap-1">
                        <QrCode className="h-3.5 w-3.5" /> UPI
                      </span>
                      <NumberInput large inputMode="decimal" className="text-right text-lg font-semibold" value={upi} onChange={(e) => setUpi(e.target.value)} placeholder="0" />
                    </label>
                  </div>
                  {Number(upi) > 0 && <input className="input-lg mt-2" value={upiRef} onChange={(e) => setUpiRef(e.target.value)} placeholder="UPI reference (optional)" />}
                </>
              )}
              {canCheque && (
                <label className="mt-2 block">
                  <span className="label flex items-center gap-1">
                    <ScrollText className="h-3.5 w-3.5" /> Cheque
                  </span>
                  <NumberInput large inputMode="decimal" className="text-right text-lg font-semibold" value={chq} onChange={(e) => setChq(e.target.value)} placeholder="0" />
                </label>
              )}
              {chequeOn && (
                <div className="mt-2 space-y-2 rounded-xl bg-slate-50 p-3 ring-1 ring-inset ring-slate-200">
                  <div className="grid grid-cols-1 gap-2 min-[380px]:grid-cols-2">
                    <label className="block">
                      <span className="label">Cheque no.</span>
                      <input inputMode="numeric" maxLength={6} className={cx('input-lg font-mono', chqNo !== '' && !/^\d{6}$/.test(chqNo.trim()) && 'border-amber-400')} value={chqNo} onChange={(e) => setChqNo(e.target.value)} placeholder="6 digits" />
                    </label>
                    {/* The shared date field: the phone's own picker under a finger, reading 22 Nov 2026 */}
                    <div className="block">
                      <label htmlFor="stop-cheque-date" className="label">
                        Cheque date
                      </label>
                      <DateField id="stop-cheque-date" large value={chqDate} onChange={setChqDate} />
                    </div>
                  </div>
                  <label className="block">
                    <span className="label">Bank</span>
                    <input className="input-lg" value={chqBank} onChange={(e) => setChqBank(e.target.value)} placeholder="Federal Bank" />
                  </label>
                  {chqPhoto ? (
                    <div>
                      <PictureButton url={chqPhoto} alt="Cheque" fit="contain" className="h-56 w-full" />
                      <PickPhoto input="cheque-camera" className="mt-1 inline-flex min-h-[48px] cursor-pointer items-center gap-1 text-sm font-semibold text-teal-700">
                        <RefreshCw className="h-4 w-4" /> Retake cheque photo
                      </PickPhoto>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2">
                      <PickPhoto input="cheque-camera" className={cx('inline-flex min-h-[48px] cursor-pointer items-center gap-2 rounded-xl bg-teal-600 px-4 font-semibold text-white', busyCheque && 'opacity-60')}>
                        <Camera className="h-5 w-5" /> {busyCheque ? 'Processing…' : 'Photo of cheque'}
                      </PickPhoto>
                    </div>
                  )}
                  <input id="cheque-camera" type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => void captureCheque(takeFile(e))} />
                  <p className="text-xs text-slate-600">The photo is mandatory. Hand the cheque to the billing counter with the trip; it is not counted as cash.</p>
                </div>
              )}
              <div className={cx('mt-2 flex justify-between rounded-xl px-3 py-2 text-sm font-semibold', cashOk ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800')}>
                <span>{cashOk ? 'Matches amount due' : collected < due ? 'Still to collect' : 'Over by'}</span>
                <span className="tabular-nums">{cashOk ? formatINR(collected) : formatINR(Math.abs(round2(due - collected)))}</span>
              </div>
              <p className="mt-1.5 text-xs text-slate-600">A receipt is issued automatically for whatever you collect.</p>
            </Step>
          )}

          <Step n={++n} title={several.length > 0 ? `Photo of the ${several.length} signed & stamped invoices` : 'Photo of signed & stamped invoice'} done={!!photo}>
            {photo ? (
              <div>
                <PictureButton url={photo} alt="Proof of delivery" fit="contain" className="h-72 w-full" />
                <PickPhoto input="pod-camera" className="mt-2 inline-flex min-h-[48px] cursor-pointer items-center gap-1 text-sm font-semibold text-teal-700">
                  <RefreshCw className="h-4 w-4" /> Retake
                </PickPhoto>
              </div>
            ) : (
              <div className="rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 p-6 text-center">
                <span className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-2xl bg-white text-slate-600 shadow-card">
                  <Camera className="h-6 w-6" />
                </span>
                <p className="text-sm font-semibold text-slate-700">{several.length > 0 ? `Capture all ${several.length} signed & stamped invoices in one photo` : 'Capture signed & stamped invoice'}</p>
                <p className="mb-4 text-xs text-slate-600">Customer signature and rubber stamp must be clearly visible{several.length > 0 && ' on each'}</p>
                <PickPhoto
                  input="pod-camera"
                  className={cx('inline-flex min-h-[48px] cursor-pointer items-center gap-2 rounded-xl bg-teal-600 px-5 font-semibold text-white shadow-sm shadow-teal-600/30', busyPhoto && 'opacity-60')}
                >
                  <Camera className="h-5 w-5" /> {busyPhoto ? 'Processing…' : 'Take photo'}
                </PickPhoto>
              </div>
            )}
            <input id="pod-camera" type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => void capture(takeFile(e))} />
            {toDeliver && <PlaceLine place={place} onPhoto={photo ? onPhoto : null} onFind={finder.find} />}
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

          {canDeliver ? (
            <Button
              size="xl"
              variant="success"
              className="w-full"
              disabled={!ready}
              busy={deliver.isPending}
              busyLabel="Submitting proof…"
              onClick={async () => {
                if (!ready) return;
                // D2-50: the proof and the collection, reviewed first. It may be kept on the phone (offline): the review
                // needs no connection, and the outbox item's id stays the delivery's request key as before
                const collection = [
                  ...(canCash && Number(cash) > 0 ? [{ mode: 'CASH' as const, amount: Number(cash) }] : []),
                  ...(canCash && Number(upi) > 0 ? [{ mode: 'UPI' as const, amount: Number(upi) }] : []),
                  ...(canCheque && Number(chq) > 0 ? [{ mode: 'CHEQUE' as const, amount: Number(chq), reference: chqNo.trim() }] : []),
                ];
                const ok = await confirmFinal(deliveryReview({ invoiceNo: order.invoiceNo, invoices: order.invoices, orderNo: order.orderNo, customer: order.customer.name, due, items: order.items.length, receiver, collection }));
                if (!ok) return;
                deliver.mutate(undefined, {
                  // Kept on the phone: the outbox says it is saved and will sync; sent: the message below
                  onQueued: () => navigate('/driver/run-sheet'),
                  onSuccess: () => {
                    toast.success(`${invoiceNos(order) ? `${invoiceNos(order)} · ` : ''}${order.customer.name} delivered.`);
                    navigate('/driver/run-sheet');
                  },
                });
              }}
            >
              <CheckCircle2 className="h-5 w-5" /> Submit proof & mark delivered
            </Button>
          ) : (
            <p className="card p-4 text-center text-sm text-slate-600">View only: the driver submits the proof of delivery.</p>
          )}
          {canDeliver && !ready && (
            <p className="text-center text-xs text-slate-600">
              {stillToDo([
                !allChecked && 'tick every item',
                due > 0 && !cashOk && 'collect the amount due',
                !chequeOk && 'complete the cheque number, bank, date and photo',
                !photo && (several.length > 0 ? 'take the photo of the signed invoices' : 'take the photo of the signed invoice'),
                !receiver.trim() && 'enter who received it',
              ])}
            </p>
          )}
        </div>
      </MobileSheet>
    </>
  );
}
