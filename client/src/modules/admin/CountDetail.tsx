// A submitted stock count as the supervisor sees it: its lines a page at a time (the variances, those held back from stock with
// why, or every line), how far its approval is going into stock, and the ADJ- documents it posted.
import { useState } from 'react';
import { Badge, Button, Dialog, EmptyState, Pagination, Segmented, SkeletonTable, Table, TableScroll, TBody, TD, TH, THead, TR } from '../../components/ui';
import { LoadFailed } from '../../components/messages';
import type { CountSheetFilter } from '../../api/inventory';
import { COUNT_STATUS_LABEL, type CountLineView, type CountView } from '../../domain/stocktake';
import { batchLabel } from '../../domain/inventory';
import { usePageState } from '../../hooks/usePager';
import { useCountDetail } from '../../hooks/useSupervisorPages';
import { countOf, formatINR, formatQty } from '../../lib/format';
import { docNoText, hasNumber } from '../../lib/docNo';

type Show = 'VARIANCE' | 'HELD' | 'ALL';

/** "1,200 of 1,300 batches in stock, 3 held back", with a bar; it stopped when a person must resume it. */
export function CountProgress({ count }: { count: Pick<CountView, 'countNo' | 'progress' | 'varianceLines' | 'postedLines' | 'heldLines' | 'status'> }) {
  const p = count.progress ?? { toPost: count.varianceLines, posted: count.postedLines, held: count.heldLines, stopped: false };
  const done = p.posted + p.held;
  return (
    <div className="text-xs text-slate-700">
      <div
        role="progressbar"
        aria-label={`${count.countNo} going into stock`}
        aria-valuemin={0}
        aria-valuemax={p.toPost}
        aria-valuenow={done}
        className="h-2 w-full overflow-hidden rounded-full bg-slate-200"
      >
        <div className="h-full bg-emerald-600" style={{ width: `${p.toPost > 0 ? Math.min(100, (done / p.toPost) * 100) : 100}%` }} />
      </div>
      <p className="mt-1">
        {`${p.posted.toLocaleString('en-IN')} of ${countOf(p.toPost, 'batch', 'batches')} in stock`}
        {p.held > 0 ? `, ${p.held.toLocaleString('en-IN')} held back` : ''}
      </p>
      {p.stopped && <p className="mt-1 font-semibold text-rose-700">It stopped and waits for a person: open Settings, Jobs, and resume it.</p>}
    </div>
  );
}

/** The lines' table: the value column only for those who see cost, why only where something is held. */
export function CountLines({ lines, withValue, withReason = false }: { lines: readonly CountLineView[]; withValue: boolean; withReason?: boolean }) {
  return (
    <TableScroll label="Count lines">
      <Table density="compact" className="min-w-[480px] tabular-nums">
        <THead tint="alert">
          <TH>Item · batch</TH>
          <TH numeric>System</TH>
          <TH numeric>Counted</TH>
          <TH numeric>Variance</TH>
          {withValue && <TH numeric>Value</TH>}
          {withReason && <TH>Why it is held back</TH>}
        </THead>
        <TBody>
          {lines.map((l) => (
            <TR key={l.id} hover={false} className={l.variance ? 'font-semibold' : 'text-slate-500'}>
              <TD className="min-w-[12rem]">
                {l.itemName} <span className="text-xs font-normal text-slate-500">· {batchLabel(l)}</span>
              </TD>
              <TD numeric>{l.systemQty === null ? '—' : formatQty(l.systemQty, l.precision)}</TD>
              <TD numeric>{l.countedQty === null ? '—' : formatQty(l.countedQty, l.precision)}</TD>
              <TD numeric className={(l.variance ?? 0) < 0 ? 'text-rose-700' : (l.variance ?? 0) > 0 ? 'text-emerald-700' : undefined}>
                {l.variance ? `${l.variance > 0 ? '+' : ''}${formatQty(l.variance, l.precision)} ${l.uom}` : '—'}
              </TD>
              {withValue && <TD numeric>{l.variance ? formatINR(l.value) : ''}</TD>}
              {withReason && <TD className="min-w-[12rem] text-xs font-normal text-slate-700">{l.heldReason ?? ''}</TD>}
            </TR>
          ))}
        </TBody>
      </Table>
    </TableScroll>
  );
}

export function CountDetail({ countId, show: first = 'VARIANCE', onClose }: { countId: string | null; show?: Show; onClose: () => void }) {
  const [show, setShow] = useState<Show>(first);
  const [openedFor, setOpenedFor] = useState(countId);
  if (openedFor !== countId) {
    setOpenedFor(countId);
    setShow(first);
  }
  const pages = usePageState(`${countId}|${show}`, 50);
  const { data, error, isFetching, refetch } = useCountDetail(countId, { page: pages.page, limit: pages.pageSize, only: show === 'ALL' ? undefined : (show as CountSheetFilter) });
  const count = data && data.id === countId ? data : undefined;
  // The latest approval's documents first; an earlier approval's under them
  const docs = count?.adjustments ?? [];
  return (
    <Dialog
      open={!!countId}
      onClose={onClose}
      size="xl"
      title={count ? `${count.countNo} · ${count.name}` : 'Stock count'}
      subtitle={count ? `${count.scope} · counted by ${count.assigneeName} · ${COUNT_STATUS_LABEL[count.status]}` : undefined}
      footer={
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      }
    >
      {error && !count ? (
        <LoadFailed error={error} onRetry={refetch} what="the count" />
      ) : !count ? (
        <SkeletonTable columns={5} rows={6} tableOnly label="Loading the count…" />
      ) : (
        <div className="space-y-4">
          {(count.status === 'APPROVING' || count.heldLines > 0) && <CountProgress count={count} />}
          {docs.length > 0 && (
            <div className="text-sm">
              <p className="label">Posted by {countOf(docs.length, 'document')}</p>
              <ul className="flex flex-wrap gap-1.5">
                {docs.map((d) => (
                  <li key={d.docId}>
                    <Badge>
                      <span className={hasNumber(d.docNo) ? 'font-mono' : undefined}>{docNoText(d.docNo)}</span>
                      {d.lines ? ` · ${countOf(d.lines, 'batch', 'batches')}` : ''}
                    </Badge>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {count.decisionNote && (
            <p className="text-sm text-slate-600">
              “{count.decisionNote}” — {count.decidedByName}
            </p>
          )}
          <Segmented<Show>
            ariaLabel="Which lines"
            value={show}
            onChange={setShow}
            options={[
              { value: 'VARIANCE', label: `Variances · ${count.varianceLines.toLocaleString('en-IN')}` },
              { value: 'HELD', label: `Held back · ${count.heldLines.toLocaleString('en-IN')}` },
              { value: 'ALL', label: `Every batch · ${count.lineCount.toLocaleString('en-IN')}` },
            ]}
          />
          {count.lines.length === 0 ? (
            <EmptyState compact title={show === 'HELD' ? 'Nothing is held back' : show === 'VARIANCE' ? 'No variance' : 'No batches'} />
          ) : (
            <div className="relative" aria-busy={isFetching || undefined}>
              <CountLines lines={count.lines} withValue={count.varianceValue !== null} withReason={show === 'HELD'} />
              <Pagination page={pages.page} pageSize={pages.pageSize} total={count.total} more={count.capped} onPageChange={pages.setPage} onPageSizeChange={pages.setPageSize} pageSizeOptions={[25, 50, 100]} noun="batches" loading={isFetching} keyboard={false} />
            </div>
          )}
        </div>
      )}
    </Dialog>
  );
}
