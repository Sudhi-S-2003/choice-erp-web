// E: receiving inspection on the godown phone — the queue of receiving notes waiting for inspection.
// Everyone sees the queue; only the person a note is assigned to can inspect it. Below it, sent POs due
// today or overdue, so the godown knows what is coming before it arrives.
import { ChevronRight, PackageSearch, Truck } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Badge, EmptyState, cx } from '../../components/ui';
import { useActor } from '../../hooks/useActor';
import { useInspectionQueue, usePurchaseOrders } from '../../hooks/useApi';
import { countOf, formatDate, formatDateTime, formatQty } from '../../lib/format';
import { shortGodown } from '../../lib/godown';
import { MobileHeader, MobileSheet } from '../../layouts/Layouts';
import { localDate } from '../../domain/orders';
import type { GrnList } from '../../domain/answers';
import { PhoneCardsSkeleton, PhoneReadProblem, readProblem } from './PhoneSkeletons';

const NO_NOTES: GrnList = [];

export default function Inspections() {
  const queueQ = useInspectionQueue();
  const queue = queueQ.data ?? NO_NOTES;
  const problem = readProblem(queueQ);
  const actor = useActor();
  const navigate = useNavigate();
  const mine = queue.filter((g) => g.assignedTo === actor.id);
  const others = queue.filter((g) => g.assignedTo !== actor.id);
  return (
    <>
      <MobileHeader
        subtitle="Godown · receiving"
        title="Inspect deliveries"
        right={
          <div className="rounded-2xl bg-white/15 px-3 py-2 text-right backdrop-blur">
            <div className="font-display text-2xl font-semibold leading-none">{queueQ.data ? mine.length : '–'}</div>
            <div className="text-[11px] uppercase tracking-wider text-white/70">for you</div>
          </div>
        }
      />
      <MobileSheet wide>
        {problem === 'loading' ? (
          <PhoneCardsSkeleton cards={3} label="Loading deliveries to inspect…" />
        ) : problem === 'offline' || problem === 'failed' ? (
          <PhoneReadProblem problem={problem} query={queueQ} what="the deliveries to inspect" />
        ) : queue.length === 0 ? (
          <EmptyState icon={<PackageSearch className="h-7 w-7" />} title="Nothing to inspect" hint="Deliveries appear here when purchase records goods arriving against a PO." />
        ) : (
          <ul className="space-y-3">
            {[...mine, ...others].map((g) => {
              const isMine = g.assignedTo === actor.id;
              return (
                <li key={g.id}>
                  <button
                    type="button"
                    onClick={() => navigate(`/inventory/receiving/${g.id}`)}
                    className={cx('card tint-trip flex min-h-[96px] w-full items-center gap-3 p-4 text-left transition active:scale-[0.99]', !isMine && '[&>*]:opacity-70')}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-sm font-bold">{g.grnNo}</span>
                        {isMine ? <Badge tone="amber">Yours to inspect</Badge> : <Badge>Assigned to {g.assignee?.fullName.split(' (')[0]}</Badge>}
                      </div>
                      <div className="mt-0.5 break-words font-semibold leading-snug text-slate-900">{g.supplier.name}</div>
                      <div className="text-xs text-slate-600">
                        {g.supplierDocNo} · {g.po.poNo} · {shortGodown(g.godown.name)} · arrived {formatDateTime(g.createdAt)}
                      </div>
                      <div className="mt-1 text-xs text-slate-600">{g.lines.map((l) => `${formatQty(l.deliveredQty, l.item.uomPrecision)} ${l.item.primaryUom} ${l.item.name}`).join(' · ')}</div>
                    </div>
                    <ChevronRight className="h-5 w-5 shrink-0 text-slate-600" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        <ExpectedDeliveries />
      </MobileSheet>
    </>
  );
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Sent / partly received POs due today or overdue, with what is still pending on each line. */
function ExpectedDeliveries() {
  const { data: open = [] } = usePurchaseOrders(['SENT', 'PARTLY_RECEIVED']);
  const today = localDate();
  const due = open.filter((p) => p.expectedDate <= today && p.pendingQty > 0).sort((a, b) => a.expectedDate.localeCompare(b.expectedDate));
  if (due.length === 0) return null;
  return (
    <section className="mt-5">
      <h2 className="mb-2 flex items-center gap-2 px-1 text-sm font-semibold text-slate-700">
        <Truck className="h-4 w-4" /> Expected deliveries · {due.length}
      </h2>
      <ul className="space-y-3">
        {due.map((p) => {
          const late = Math.round((Date.parse(today) - Date.parse(p.expectedDate)) / DAY_MS);
          return (
            <li key={p.id} className="card p-4">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-mono text-sm font-bold">{p.poNo}</span>
                {late > 0 ? <Badge tone="rose">{countOf(late, 'day')} late</Badge> : <Badge tone="blue">Due today</Badge>}
                {p.status === 'PARTLY_RECEIVED' && <Badge>Partly received</Badge>}
              </div>
              <div className="mt-0.5 font-semibold text-slate-900">{p.supplier.name}</div>
              <div className="text-xs text-slate-600">
                into {shortGodown(p.godown.name)} · expected {formatDate(p.expectedDate)}
              </div>
              <ul className="mt-2 space-y-0.5 text-sm text-slate-700">
                {p.lines
                  .filter((l) => l.progress.pending > 0)
                  .map((l) => (
                    <li key={l.id} className="flex justify-between gap-2">
                      <span className="min-w-0 break-words">{l.item.name}</span>
                      <span className="shrink-0 font-semibold tabular-nums">
                        {formatQty(l.progress.pending, l.item.uomPrecision)} {l.item.primaryUom}
                      </span>
                    </li>
                  ))}
              </ul>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
