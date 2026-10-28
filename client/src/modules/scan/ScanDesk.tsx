// F (point 13): Scan & identify, one screen for both desks — billing scans customer orders, purchase
// scans supplier bills. Upload a photo / PDF (or use the camera on a phone) or pick a built-in sample;
// the reader's "Reading…" step returns the fields, the scan is recorded, and the review screen opens.
// Nothing else is saved until someone confirms the review.
import { Camera, FileImage, FileScan, FileText, Loader2, ScanLine, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Badge, Button, EmptyState, PageHeader, Segmented, cx, type Tone } from '../../components/ui';
import { SCAN_SAMPLES, type ScanSample } from '../../data/scanSamples';
import { useActor } from '../../hooks/useActor';
import { useScans } from '../../hooks/useApi';
import { formatDateTime } from '../../lib/format';
import { prepareScanFile } from '../../lib/scanFile';
import { api } from '../../services/api';
import { documentReader } from '../../services/reader';
import { SCAN_STATUS_LABEL, type ScanRow } from '../../services/scan';
import { useWritesPaused } from '../../store/network';
import { toast } from '../../store/toast';
import type { ScanKind, ScanStatus } from '../../types';

export const SCAN_STATUS_TONE: Record<ScanStatus, Tone> = { READ: 'blue', NEEDS_REVIEW: 'amber', CONVERTED: 'emerald', DISCARDED: 'slate' };
export const ScanStatusBadge = ({ status }: { status: ScanStatus }) => (
  <Badge tone={SCAN_STATUS_TONE[status]} dot>
    {SCAN_STATUS_LABEL[status]}
  </Badge>
);

/** Reading is the simulated step in this build; every screen that shows a reading says so. */
export function SimulatedBanner({ className }: { className?: string }) {
  if (!documentReader.simulated) return null;
  return (
    <div className={cx('flex items-start gap-2 rounded-xl border border-violet-200 bg-violet-50 px-3 py-2 text-sm text-violet-900', className)}>
      <ScanLine className="mt-0.5 h-4 w-4 shrink-0" />
      <span>
        <b>Reading is simulated in this build.</b> The built-in samples return what is written on them; any other file gets a made-up reading from our own masters. Matching, review and
        everything saved after it are real.
      </span>
    </div>
  );
}

const DESK = {
  CUSTOMER_ORDER: {
    eyebrow: 'Sales desk',
    title: 'Scan a customer order',
    subtitle: 'A handwritten order, a WhatsApp screenshot or a typed list becomes a draft sales order once you confirm it. Stock, credit and price levels apply when you submit the draft as usual.',
    base: '/billing/scan',
  },
  SUPPLIER_BILL: {
    eyebrow: 'Purchase',
    title: 'Scan a supplier bill',
    subtitle: 'A supplier’s tax invoice is matched to its purchase order and inspected receiving notes and entered as a supplier bill once you confirm it: the 3-way check applies as for a typed bill.',
    base: '/purchase/scan',
  },
} as const;

const FILTERS: { value: ScanStatus | 'OPEN' | 'ALL'; label: string }[] = [
  { value: 'OPEN', label: 'To confirm' },
  { value: 'CONVERTED', label: 'Converted' },
  { value: 'DISCARDED', label: 'Discarded' },
  { value: 'ALL', label: 'All' },
];

export default function ScanDesk({ kind }: { kind: ScanKind }) {
  const desk = DESK[kind];
  const actor = useActor();
  const navigate = useNavigate();
  const paused = useWritesPaused();
  const { data: scans = [] } = useScans(kind);
  const [filter, setFilter] = useState<(typeof FILTERS)[number]['value']>('OPEN');
  const [reading, setReading] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const samples = SCAN_SAMPLES.filter((s) => s.kind === kind);
  const shown = scans.filter((s) => (filter === 'ALL' ? true : filter === 'OPEN' ? s.status === 'READ' || s.status === 'NEEDS_REVIEW' : s.status === filter));
  const open = scans.filter((s) => s.status === 'READ' || s.status === 'NEEDS_REVIEW').length;
  const canScan = actor.holds(kind === 'CUSTOMER_ORDER' ? 'BILLING' : 'PURCHASE') || actor.holds('ADMIN');

  async function scan(input: { file: File | null; sample: ScanSample | null }) {
    const name = input.sample?.fileName ?? input.file!.name;
    setReading(name);
    try {
      const prepared = input.sample ? { url: input.sample.url, mimeType: 'image/png' as const } : await prepareScanFile(input.file!);
      const extraction = await documentReader.read({ kind, file: input.file, sampleId: input.sample?.id ?? null, fileName: name, size: input.file?.size ?? 0 });
      const row = await api.registerScan({ file: { name, mimeType: prepared.mimeType, url: prepared.url, sampleId: input.sample?.id ?? null }, extraction }, actor.id);
      toast.info(`${row.scanNo} read: ${row.lines} line(s). Check it and confirm.`);
      navigate(`${desk.base}/${row.id}`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setReading(null);
    }
  }

  const onFile = (f: File | undefined) => {
    if (f) void scan({ file: f, sample: null });
    if (fileRef.current) fileRef.current.value = '';
    if (cameraRef.current) cameraRef.current.value = '';
  };

  return (
    <div className="space-y-5">
      <PageHeader eyebrow={desk.eyebrow} title={desk.title} subtitle={desk.subtitle} />
      <SimulatedBanner />

      {canScan && (
        <section className="card p-5">
          <div className="grid gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
            <div className="flex flex-col gap-2">
              <span className="label">Your document</span>
              <Button size="lg" disabled={!!reading || paused} onClick={() => fileRef.current?.click()}>
                <Upload className="h-5 w-5" /> Upload photo or PDF
              </Button>
              <Button size="lg" variant="secondary" offline="pause" disabled={!!reading} onClick={() => cameraRef.current?.click()} className="sm:hidden">
                <Camera className="h-5 w-5" /> Take a photo
              </Button>
              <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,application/pdf" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
              <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
              <p className="text-xs text-slate-500">JPEG, PNG or WebP photos (downscaled to keep), or a PDF up to 1.5 MB.</p>
            </div>
            <div>
              <span className="label">Or try a sample document</span>
              <div className="grid gap-3 sm:grid-cols-2">
                {samples.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    disabled={!!reading || paused}
                    onClick={() => void scan({ file: null, sample: s })}
                    className="group flex min-h-[48px] items-center gap-3 rounded-xl border border-slate-200 bg-white p-2.5 text-left transition hover:border-brand-300 hover:bg-brand-50/40 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <img src={s.url} alt="" className="h-16 w-14 shrink-0 rounded-md border border-slate-200 object-cover object-top" />
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold text-slate-900 group-hover:text-brand-700">{s.title}</span>
                      <span className="mt-0.5 block text-xs text-slate-500">{s.hint}</span>
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>
          {reading && (
            <div className="mt-4 flex items-center gap-3 rounded-xl bg-brand-50 px-4 py-3 text-sm text-brand-800" role="status">
              <Loader2 className="h-5 w-5 animate-spin" />
              <span>
                <b>Reading…</b> {reading}
                {documentReader.simulated && <span className="text-brand-700/80"> (simulated reading)</span>}
              </span>
            </div>
          )}
        </section>
      )}

      <section>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-title-sm font-semibold text-slate-900">
            Scanned documents{open > 0 && <span className="ml-2 text-sm font-normal text-slate-500">{open} to confirm</span>}
          </h2>
          <Segmented value={filter} onChange={setFilter} options={FILTERS} />
        </div>
        {shown.length === 0 ? (
          <EmptyState icon={<FileScan className="h-7 w-7" />} title={filter === 'OPEN' ? 'Nothing waiting to be confirmed' : 'No scanned documents here'} hint="Upload a document or try a sample above." />
        ) : (
          <ScanTable rows={shown} base={desk.base} />
        )}
      </section>
    </div>
  );
}

function ScanTable({ rows, base }: { rows: ScanRow[]; base: string }) {
  const navigate = useNavigate();
  return (
    <div className="card overflow-x-auto">
      <table className="w-full min-w-[860px] text-sm">
        <thead className="table-head tint-order">
          <tr>
            <th className="px-4 py-3">Scan</th>
            <th className="px-3 py-3">From</th>
            <th className="px-3 py-3">Status</th>
            <th className="px-3 py-3">Created</th>
            <th className="px-3 py-3">Scanned</th>
            <th className="px-3 py-3">Confirmed</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} onClick={() => navigate(`${base}/${r.id}`)} className="cursor-pointer border-t border-slate-100 hover:bg-brand-50/40">
              <td className="px-4 py-3">
                <div className="font-mono text-xs font-semibold text-slate-900">{r.scanNo}</div>
                <div className="flex items-center gap-1 text-xs text-slate-500">
                  {r.fileName.endsWith('.pdf') ? <FileText className="h-3.5 w-3.5" /> : <FileImage className="h-3.5 w-3.5" />}
                  <span className="max-w-[200px] truncate">{r.fileName}</span>
                  {r.sample && <Badge tone="violet">sample</Badge>}
                </div>
              </td>
              <td className="px-3 py-3">
                <div className="font-medium text-slate-900">{r.partyName ?? '—'}</div>
                <div className="text-xs text-slate-500">
                  {r.lines} line(s){r.docNo ? ` · ${r.docNo}` : ''}
                </div>
              </td>
              <td className="px-3 py-3">
                <ScanStatusBadge status={r.status} />
                {r.discardReason && <div className="mt-0.5 max-w-[200px] truncate text-xs text-slate-500">{r.discardReason}</div>}
              </td>
              <td className="px-3 py-3" onClick={(e) => e.stopPropagation()}>
                {r.created ? (
                  <Link to={r.created.kind === 'ORDER' ? `/billing/orders?open=${r.created.id}` : `/purchase/bills?bill=${r.created.id}`} className="font-mono text-xs font-semibold text-brand-700 hover:underline">
                    {r.created.no}
                  </Link>
                ) : (
                  <span className="text-slate-300">—</span>
                )}
              </td>
              <td className="px-3 py-3 text-xs text-slate-600">
                {r.scannedBy}
                <div className="text-slate-400">{formatDateTime(r.scannedAt)}</div>
              </td>
              <td className="px-3 py-3 text-xs text-slate-600">
                {r.confirmedBy ?? r.discardedBy ?? '—'}
                {r.confirmedAt && <div className="text-slate-400">{formatDateTime(r.confirmedAt)}</div>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
