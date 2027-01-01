// F (point 13): Scan & identify, one screen for both desks: billing scans customer orders, purchase scans supplier bills.
// Upload a photo or PDF (or use the camera on a phone). document-scan-service reads it by itself within seconds and the
// review screen waits for the reading; nothing else is saved until someone confirms the review.
import { AlertTriangle, Camera, ChevronRight, FileImage, FileScan, FileText, Loader2, Upload } from 'lucide-react';
import { memo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { ScanRowView, ScanState } from '../../api/scanViews';
import { Badge, Button, EmptyState, PageHeader, PageLoadingIndicator, Pagination, ResultsRegion, SkeletonTable, Table, TableScroll, TBody, TD, TH, THead, TR, cx, type Tone } from '../../components/ui';
import { VirtualList, blockSpacer, tableSpacer } from '../../components/VirtualList';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { useActor } from '../../hooks/useActor';
import { useOpenScanCount, useScans, type ScanFilter } from '../../hooks/useApi';
import { useServerList } from '../../hooks/useServerList';
import { useScanActions } from '../../hooks/useScanActions';
import { countOf, listCount } from '../../lib/format';
import { businessToday, formatInstant } from '../../lib/time';
import { isRangeSet } from '../../components/DateRangeField';
import { SearchFilterBar } from '../../components/SearchFilterBar';
import { ErrorRef } from '../../components/messages';
import { oneOf, range } from '../../hooks/useListFilters';
import { SCAN_DESK, SCAN_STATUS_LABEL } from '../../domain/scan';
import { useWritesPaused } from '../../store/network';
import { toast } from '../../store/toast';
import type { ScanKind } from '../../types';
import { ScanTips } from './ScanTips';

export const SCAN_STATE_LABEL: Record<ScanState, string> = { ...SCAN_STATUS_LABEL, READING: 'Being read', UNREADABLE: 'Could not be read' };
export const SCAN_STATUS_TONE: Record<ScanState, Tone> = { READ: 'blue', NEEDS_REVIEW: 'amber', CONVERTED: 'emerald', DISCARDED: 'slate', READING: 'violet', UNREADABLE: 'rose' };
export const ScanStatusBadge = ({ status }: { status: ScanState }) => (
  <Badge tone={SCAN_STATUS_TONE[status]} dot>
    {SCAN_STATE_LABEL[status]}
  </Badge>
);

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

const FILTERS: { value: ScanFilter; label: string }[] = [
  { value: 'OPEN', label: 'To confirm' },
  { value: 'CONVERTED', label: 'Converted' },
  { value: 'DISCARDED', label: 'Discarded' },
  { value: 'ALL', label: 'All' },
];
/** Beside the default "To confirm" (the address leaves it out). */
const SHOWN = ['CONVERTED', 'DISCARDED', 'ALL'] as const satisfies readonly ScanFilter[];
/** One order, the service's (ListDocumentsQueryDto): no sort is sent. */
const SCAN_SORTS = ['createdAt'] as const;

export default function ScanDesk({ kind }: { kind: ScanKind }) {
  const desk = DESK[kind];
  const actor = useActor();
  const navigate = useNavigate();
  const paused = useWritesPaused();
  const scanActions = useScanActions();
  // Which scans and the two dates in the address (27 Nov 2026: in memory before), in the shared bar
  // 0.2.0 step 2a-2: paged by cursor (useServerList: the cursor and size in the address, a filter change starts again), in the
  // service's own order (newest first; by the document's date when only that date is asked)
  const f = useServerList({ filters: { show: oneOf(SHOWN, 'show'), docDate: range('docFrom', 'docTo'), scanned: range() }, sorts: SCAN_SORTS, sort: { by: 'createdAt', order: 'desc' } });
  const filter: ScanFilter = f.values.show || 'OPEN';
  // The list polls while a row is being read
  // The document's own date (a supplier bill's bill date) and the day it was scanned, both sent to the server
  const { docDate, scanned } = f.values;
  const dated = isRangeSet(docDate) || isRangeSet(scanned);
  const { data, isLoading, isFetching, error } = useScans(kind, filter, { cursor: f.query.cursor, limit: f.query.limit }, { invoiceFrom: docDate.from, invoiceTo: docDate.to, from: scanned.from, to: scanned.to });
  const refreshing = isFetching && !isLoading && !(data?.rows ?? []).some((r) => r.status === 'READING');
  const { data: open = 0 } = useOpenScanCount(kind);
  const [reading, setReading] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const rows = data?.rows ?? [];
  // Uploading needs the upload route (POST /documents) and the kind's own permission, which the service checks per kind
  // (business.constants.ts UPLOAD_PERMISSIONS: a customer order order:create, a supplier bill purchase:bill_match_3way)
  const canScan = actor.can(DESK_ACCESS.scanUpload) && actor.can(SCAN_DESK[kind]);

  async function scanFile(file: File) {
    setReading(file.name);
    try {
      const r = await scanActions.upload(kind, file, actor.id);
      if (r.duplicate) toast.info(`This file was scanned before, as ${r.scanNo}: opening it.`);
      else if (r.lines != null) toast.info(`${r.scanNo} read: ${countOf(r.lines, 'line')}. Check it and confirm.`);
      else toast.info(`${r.scanNo} uploaded: it is being read now.`);
      navigate(`${desk.base}/${r.id}`);
    } catch (e) {
      toast.error(e, { prefix: 'Not uploaded' });
    } finally {
      setReading(null);
    }
  }

  const onFile = (f: File | undefined) => {
    if (f) void scanFile(f);
    if (fileRef.current) fileRef.current.value = '';
    if (cameraRef.current) cameraRef.current.value = '';
  };
  const choose = (v: ScanFilter) => f.set('show', v === 'OPEN' ? '' : (v as (typeof SHOWN)[number]));

  return (
    <div className="space-y-5">
      <PageHeader eyebrow={desk.eyebrow} title={desk.title} subtitle={desk.subtitle} />

      {canScan && (
        <section className="card p-5">
          <div className="grid gap-4">
            <div className="flex flex-col gap-2">
              <span className="label">Your document</span>
              <Button size="lg" disabled={paused} busy={!!reading} busyLabel="Uploading…" onClick={() => fileRef.current?.click()}>
                <Upload className="h-5 w-5" /> Upload photo or PDF
              </Button>
              <Button size="lg" variant="secondary" offline="pause" disabled={!!reading} onClick={() => cameraRef.current?.click()} className="sm:hidden">
                <Camera className="h-5 w-5" /> Take a photo
              </Button>
              <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,application/pdf" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
              <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
              <p className="text-xs text-slate-600">JPEG, PNG or WebP photos, or a PDF with text in it, up to 15 MB.</p>
            </div>
          </div>
          <ScanTips kind={kind} className="mt-3" />
          {reading && (
            <div className="mt-4 flex items-center gap-3 rounded-xl bg-brand-50 px-4 py-3 text-sm text-brand-800" role="status">
              <Loader2 className="h-5 w-5 animate-spin" />
              <span>
                <b>Uploading…</b> {reading}
              </span>
            </div>
          )}
        </section>
      )}

      <section>
        <h2 className="mb-3 text-title-sm font-semibold text-slate-900">
          Scanned documents{open > 0 && <span className="ml-2 text-sm font-normal text-slate-600">{listCount(open)} to confirm</span>}
        </h2>
        {/* One bar (27 Nov 2026): which scans as chips ("To confirm" first) with the two dates, the count under it */}
        <SearchFilterBar
          className="mb-3"
          dates={[
            { id: 'doc', label: kind === 'SUPPLIER_BILL' ? 'Bill date' : 'Order date', value: docDate, onChange: (r) => f.set('docDate', r), max: businessToday() },
            { id: 'scanned', label: 'Scanned', placeholder: 'Any scan date', value: scanned, onChange: (r) => f.set('scanned', r), max: businessToday() },
          ]}
          chips={{
            id: 'show',
            label: 'Which scans',
            // "All" first; the list opens on "To confirm" (left out of the address), which is not a filter
            value: filter,
            allValue: 'ALL',
            defaultValue: 'OPEN',
            onChange: (v) => choose(v as ScanFilter),
            options: FILTERS.filter((o) => o.value !== 'ALL'),
          }}
          count={data ? { ...f.count(data), noun: ['scan', 'scans'] } : undefined}
          onClear={f.clear}
          keysName="Scanned documents"
        />
        {/* The list keeps its place while the filter changes: a shorter answer never pulls the page up */}
        <ResultsRegion aria-busy={refreshing || undefined}>
          {error ? (
            <p className="card flex items-center gap-2 p-4 text-sm text-rose-700" role="alert">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span className="min-w-0">
                {error.message}
                <ErrorRef error={error} />
              </span>
            </p>
          ) : isLoading ? (
            <SkeletonTable columns={7} rows={6} widths={[1.6, 2, 1.2, 1, 1, 1.2, 1]} label="Loading the scanned documents…" />
          ) : rows.length === 0 ? (
            <EmptyState
              icon={FileScan}
              title={dated ? 'No scanned documents in these dates' : filter === 'OPEN' ? 'Nothing waiting to be confirmed' : 'No scanned documents here'}
              description={dated ? 'Choose other dates, or clear them to see every scan.' : canScan ? 'Upload a photo or PDF above; it is read in a few seconds and waits here to be checked.' : 'Documents scanned by the desk appear here.'}
              {...(dated
                ? { actionLabel: 'Clear filters', onAction: f.clear }
                : filter !== 'ALL'
                  ? { actionLabel: 'Show all scans', onAction: () => choose('ALL') }
                  : {})}
            />
          ) : (
            // A page turn brings the list's top back into view (the page bar); the page scrolls, not a box
            <div className="relative">
              <PageLoadingIndicator active={refreshing} />
              <ScanRows rows={rows} base={desk.base} />
              <Pagination {...f.bar(data, refreshing)} noun="scans" />
            </div>
          )}
        </ResultsRegion>
      </section>
    </div>
  );
}

const fileIcon = (r: ScanRowView) => (r.mimeType === 'application/pdf' || r.fileName.toLowerCase().endsWith('.pdf') ? <FileText className="mt-px h-3.5 w-3.5 shrink-0" /> : <FileImage className="mt-px h-3.5 w-3.5 shrink-0" />);
const createdLink = (r: ScanRowView) => (r.created ? (r.created.kind === 'ORDER' ? `/billing/orders?open=${r.created.id}` : `/purchase/bills?bill=${r.created.id}`) : null);
const createdLabel = (r: ScanRowView) => r.created?.no ?? (r.created?.kind === 'ORDER' ? 'Draft order' : 'Supplier bill');
const fromLine = (r: ScanRowView) => [r.lines != null && `${countOf(r.lines, 'line')}`, r.docNo].filter(Boolean).join(' · ');

/** Kept as it is while the list is asked again every few seconds (a scan being read) and nothing in it changed. */
const ScanRows = memo(function ScanRows({ rows, base }: { rows: ScanRowView[]; base: string }) {
  const navigate = useNavigate();
  // The boxes the rows sit in: no height of their own, so the page scrolls and the rows in view follow the window
  const cardBox = useRef<HTMLDivElement>(null);
  const tableBox = useRef<HTMLDivElement>(null);
  return (
    <>
      <div ref={cardBox} className="md:hidden">
        <ul aria-label="Scanned documents">
          <VirtualList rows={rows} scrollRef={cardBox} estimate={128} getKey={(r) => r.id} spacer={blockSpacer}>
            {(r, measure) => (
              <li {...measure} className="pb-2">
                <button type="button" onClick={() => navigate(`${base}/${r.id}`)} className="card block min-h-[48px] w-full cursor-pointer p-4 text-left hover:bg-brand-50/40">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="whitespace-nowrap font-mono text-xs font-semibold text-slate-900">{r.scanNo}</div>
                      <div className={cx('font-medium text-slate-900', r.partyName ? 'break-words' : '[overflow-wrap:anywhere]')}>{r.partyName ?? r.fileName}</div>
                    </div>
                    <ScanStatusBadge status={r.status} />
                  </div>
                  {/* The file name too when the party heads the card: the whole of it, broken anywhere (no spaces in a file name) */}
                  {r.partyName && <div className="mt-1 text-xs text-slate-600 [overflow-wrap:anywhere]">{r.fileName}</div>}
                  {fromLine(r) && <div className="mt-1 break-words text-xs text-slate-600">{fromLine(r)}</div>}
                  {(r.discardReason || r.readError) && <div className="mt-1 break-words text-xs text-slate-600">{r.discardReason ?? r.readError}</div>}
                  {createdLink(r) && <div className="mt-1 text-xs text-slate-600">Created <span className="whitespace-nowrap font-mono font-semibold text-slate-800">{createdLabel(r)}</span></div>}
                  <div className="mt-1 text-xs text-slate-500">
                    {r.scannedBy ? `${r.scannedBy}, ` : ''}
                    {formatInstant(r.scannedAt)}
                  </div>
                </button>
              </li>
            )}
          </VirtualList>
        </ul>
      </div>
      {/* Every column at every width: a narrow window scrolls the table sideways (with the cue) instead of hiding Scanned and Confirmed */}
      {/* The header floats under the top bar on a long list; the widths keep every column in its place whatever the
          filter brings (Scan and From share the rest) */}
      <TableScroll label="Scanned documents" stickyFirst className="card hidden md:block" scrollRef={tableBox}>
        <Table className="min-w-[1000px]">
          <THead>
            <TH>Scan</TH>
            <TH>From</TH>
            <TH width="10.5rem">Status</TH>
            <TH width="8.5rem">Created</TH>
            <TH width="9.5rem">Scanned</TH>
            <TH width="9.5rem">Confirmed</TH>
            <TH width="3rem">
              <span className="sr-only">Open</span>
            </TH>
          </THead>
          <TBody>
            <VirtualList rows={rows} scrollRef={tableBox} estimate={66} getKey={(r) => r.id} spacer={tableSpacer(7)}>
              {(r, measure) => {
                const link = createdLink(r);
                return (
                  <TR {...measure} onOpen={() => navigate(`${base}/${r.id}`)} className="align-top">
                    <TD>
                      <div className="whitespace-nowrap font-mono text-xs font-semibold text-slate-900">{r.scanNo}</div>
                      <div className="flex flex-wrap items-start gap-1 text-xs text-slate-600">
                        {fileIcon(r)}
                        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{r.fileName}</span>
                        {r.sample && <Badge tone="violet">sample</Badge>}
                      </div>
                    </TD>
                    <TD>
                      <div className="break-words font-medium text-slate-900">{r.partyName ?? '—'}</div>
                      {fromLine(r) && <div className="break-words text-xs text-slate-600">{fromLine(r)}</div>}
                    </TD>
                    <TD>
                      <ScanStatusBadge status={r.status} />
                      {(r.discardReason || r.readError) && <div className="mt-0.5 break-words text-xs text-slate-600">{r.discardReason ?? r.readError}</div>}
                    </TD>
                    <TD nowrap onClick={(e) => e.stopPropagation()}>
                      {link ? (
                        <Link to={link} className="font-mono text-xs font-semibold text-brand-700 hover:underline">
                          {createdLabel(r)}
                        </Link>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </TD>
                    <TD className="text-xs text-slate-600">
                      <div className="break-words">{r.scannedBy}</div>
                      <div className="whitespace-nowrap text-slate-500">{formatInstant(r.scannedAt)}</div>
                    </TD>
                    <TD className="text-xs text-slate-600">
                      <div className="break-words">{r.confirmedBy ?? r.discardedBy ?? '—'}</div>
                      {r.confirmedAt && <div className="whitespace-nowrap text-slate-500">{formatInstant(r.confirmedAt)}</div>}
                    </TD>
                    <TD data-arrow className="text-slate-600">
                      <ChevronRight className="h-4 w-4" aria-hidden="true" />
                    </TD>
                  </TR>
                );
              }}
            </VirtualList>
          </TBody>
        </Table>
      </TableScroll>
    </>
  );
});
