// E: receiving inspection on the godown phone — the queue of receiving notes waiting for inspection.
// Everyone sees the queue; only the person a note is assigned to can inspect it. Below it, sent POs due
// today or overdue, so the godown knows what is coming before it arrives.
// 0.2.0 step 2a-2: two server lists by cursor, oldest arrival first: this person's notes (`assignedTo`, the server narrows)
// and the whole queue (theirs marked); each keeps its cursor and size in the address (?mine.cursor=, ?queue.cursor=). The
// expected deliveries are filtered and ordered on the server too; a card's pending lines are read when it is opened, and so are a
// note's lines (0.2.0 step 5-20a Q15: the queue's rows are headers).
import { ChevronDown, ChevronRight, PackageSearch, Truck } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Pagination } from '../../components/Pagination';
import { Badge, HeroStat, EmptyState, cx } from '../../components/ui';
import { useActor } from '../../hooks/useActor';
import { usePurchaseOrder, useReceivingNote } from '../../hooks/useApi';
import { useExpectedDeliveries, useInspectionQueuePage } from '../../hooks/usePagedLists';
import { useServerList } from '../../hooks/useServerList';
import { countOf, formatQty } from '../../lib/format';
import { businessToday, daysBetween, formatBusinessDate, formatInstant } from '../../lib/time';
import { shortGodown } from '../../lib/godown';
import { MobileHeader, MobileSheet } from '../../layouts/Layouts';
import type { GrnList } from '../../domain/answers';
import type { PoRowView } from '../../domain/purchase';
import { PhoneCardsSkeleton, PhoneReadProblem, readProblem } from './PhoneSkeletons';

const NO_NOTES: GrnList = [];
/** The queue's one order (the route serves createdAt with `assignedTo`): the oldest arrival first. */
const QUEUE_SORTS = ['createdAt'] as const;
const PHONE_SIZES = [10, 25, 50] as const;

export default function Inspections() {
  const actor = useActor();
  const mineList = useServerList({ filters: {}, sorts: QUEUE_SORTS, sort: { by: 'createdAt', order: 'asc' }, prefix: 'mine', pageSizes: PHONE_SIZES, defaultSize: 10 });
  const queueList = useServerList({ filters: {}, sorts: QUEUE_SORTS, sort: { by: 'createdAt', order: 'asc' }, prefix: 'queue', pageSizes: PHONE_SIZES, defaultSize: 10 });
  const mineQ = useInspectionQueuePage({ ...mineList.query, assignedTo: actor.id, enabled: !!actor.id });
  const queueQ = useInspectionQueuePage(queueList.query);
  const mine = mineQ.data?.rows ?? NO_NOTES;
  const queue = queueQ.data?.rows ?? NO_NOTES;
  const problem = readProblem(queueQ);
  const mineCount = mineList.count(mineQ.data).total;
  return (
    <>
      <MobileHeader subtitle="Godown · receiving" title="Inspect deliveries" right={<HeroStat label="for you" value={mineCount ?? '–'} />} />
      <MobileSheet wide>
        {problem === 'loading' ? (
          <PhoneCardsSkeleton cards={3} label="Loading deliveries to inspect…" />
        ) : problem === 'offline' || problem === 'failed' ? (
          <PhoneReadProblem problem={problem} query={queueQ} what="the deliveries to inspect" />
        ) : queue.length === 0 && !queueList.cursor ? (
          <EmptyState icon={<PackageSearch className="h-7 w-7" />} title="Nothing to inspect" hint="Deliveries appear here when purchase records goods arriving against a PO." />
        ) : (
          <>
            {(mine.length > 0 || !!mineList.cursor) && (
              <section aria-label="Yours to inspect" className="mb-5">
                <h2 className="mb-2 px-1 text-sm font-semibold text-slate-700">Yours to inspect</h2>
                <NoteCards notes={mine} me={actor.id} />
                {/* The page keys turn the whole queue below; this list turns by its own buttons */}
                <Pagination {...mineList.bar(mineQ.data, mineQ.isFetching)} noun="notes" keyboard={false} className="mt-2" />
              </section>
            )}
            <section aria-label="The whole queue">
              <h2 className="mb-2 px-1 text-sm font-semibold text-slate-700">The whole queue</h2>
              <NoteCards notes={queue} me={actor.id} />
              <Pagination {...queueList.bar(queueQ.data, queueQ.isFetching)} noun="notes" className="mt-2" />
            </section>
          </>
        )}
        <ExpectedDeliveries />
      </MobileSheet>
    </>
  );
}

/**
 * One page of notes as cards: this person's marked "Yours to inspect", anyone else's dimmed with who has it. A card's lines are
 * read from the note itself when "Show what arrived" is opened (GET /purchase/receiving/:id, 0.2.0 step 5-20a Q15): the queue's
 * rows are headers, never their lines.
 */
function NoteCards({ notes, me }: { notes: GrnList; me: string }) {
  return (
    <ul className="space-y-3">
      {notes.map((g) => (
        <NoteCard key={g.id} note={g} isMine={g.assignedTo === me} />
      ))}
    </ul>
  );
}

function NoteCard({ note: g, isMine }: { note: GrnList[number]; isMine: boolean }) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  return (
    <li className={cx('card tint-trip p-4', !isMine && '[&>*]:opacity-70')}>
      <button type="button" onClick={() => navigate(`/inventory/receiving/${g.id}`)} className="flex min-h-[64px] w-full items-center gap-3 text-left transition active:scale-[0.99]">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-mono text-sm font-bold">{g.grnNo}</span>
            {isMine ? <Badge tone="amber">Yours to inspect</Badge> : <Badge>Assigned to {g.assignee?.fullName.split(' (')[0]}</Badge>}
          </div>
          <div className="mt-0.5 break-words font-semibold leading-snug text-slate-900">{g.supplier.name}</div>
          <div className="text-xs text-slate-600">
            {g.supplierDocNo} · {g.po.poNo} · {shortGodown(g.godown.name)} · arrived {formatInstant(g.createdAt)}
          </div>
        </div>
        <ChevronRight className="h-5 w-5 shrink-0 text-slate-600" />
      </button>
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="mt-1 inline-flex min-h-[48px] items-center gap-1 text-sm font-medium text-brand-700">
        <ChevronDown className={cx('h-4 w-4 transition-transform', open && 'rotate-180')} aria-hidden="true" />
        {open ? 'Hide' : 'Show'} what arrived
      </button>
      {open && <ArrivedLines grnId={g.id} />}
    </li>
  );
}

/** One note's lines as delivered, read when its card is opened (the queue's rows carry no lines). */
function ArrivedLines({ grnId }: { grnId: string }) {
  const { data: grn, isLoading, error } = useReceivingNote(grnId);
  if (isLoading) return <p className="mt-1 text-sm text-slate-600">Reading the lines…</p>;
  if (error || !grn) return <p className="mt-1 text-sm text-rose-700">The lines could not be read. Try again in a moment.</p>;
  return (
    <ul className="mt-1 space-y-0.5 text-sm text-slate-700">
      {grn.lines.map((l) => (
        <li key={l.id} className="flex justify-between gap-2">
          <span className="min-w-0 break-words">{l.item.name}</span>
          <span className="shrink-0 font-semibold tabular-nums">
            {formatQty(l.deliveredQty, l.item.uomPrecision)} {l.item.primaryUom}
          </span>
        </li>
      ))}
    </ul>
  );
}

const EXPECTED_SHOWN = 20;

/** Sent / partly received POs due today or overdue (the server filters and orders them, soonest first); a card's pending lines on a tap. */
function ExpectedDeliveries() {
  const today = businessToday();
  const { data } = useExpectedDeliveries(today, EXPECTED_SHOWN);
  const due = data?.rows ?? [];
  if (due.length === 0) return null;
  const total = data?.total ?? due.length;
  return (
    <section className="mt-5">
      <h2 className="mb-2 flex flex-wrap items-center gap-2 px-1 text-sm font-semibold text-slate-700">
        <Truck className="h-4 w-4" /> Expected deliveries · {total.toLocaleString('en-IN')}
        {data?.capped ? '+' : ''}
        {total > due.length && <span className="text-xs font-normal text-slate-600">(the {due.length} expected soonest shown)</span>}
      </h2>
      <ul className="space-y-3">
        {due.map((p) => (
          <ExpectedCard key={p.id} po={p} today={today} />
        ))}
      </ul>
    </section>
  );
}

function ExpectedCard({ po: p, today }: { po: PoRowView; today: string }) {
  const [open, setOpen] = useState(false);
  const late = daysBetween(p.expectedDate, today);
  return (
    <li className="card p-4">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="font-mono text-sm font-bold">{p.poNo}</span>
        {late > 0 ? <Badge tone="rose">{countOf(late, 'day')} late</Badge> : <Badge tone="blue">Due today</Badge>}
        {p.status === 'PARTLY_RECEIVED' && <Badge>Partly received</Badge>}
      </div>
      <div className="mt-0.5 font-semibold text-slate-900">{p.supplier.name}</div>
      <div className="text-xs text-slate-600">
        into {shortGodown(p.godown.name)} · expected {formatBusinessDate(p.expectedDate)}
      </div>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="mt-2 inline-flex min-h-[44px] items-center gap-1 text-sm font-medium text-brand-700"
      >
        <ChevronDown className={cx('h-4 w-4 transition-transform', open && 'rotate-180')} aria-hidden="true" />
        {open ? 'Hide' : 'Show'} what is pending · {countOf(p.lineCount, 'line')}
      </button>
      {open && <PendingLines poId={p.id} />}
    </li>
  );
}

/** One PO's lines still to come, read when its card is opened (the list rows carry no lines). */
function PendingLines({ poId }: { poId: string }) {
  const { data: po, isLoading, error } = usePurchaseOrder(poId);
  if (isLoading) return <p className="mt-1 text-sm text-slate-600">Reading the lines…</p>;
  if (error || !po) return <p className="mt-1 text-sm text-rose-700">The lines could not be read. Try again in a moment.</p>;
  return (
    <ul className="mt-1 space-y-0.5 text-sm text-slate-700">
      {po.lines.map(
        (l) =>
          l.progress.pending > 0 && (
            <li key={l.id} className="flex justify-between gap-2">
              <span className="min-w-0 break-words">{l.item.name}</span>
              <span className="shrink-0 font-semibold tabular-nums">
                {formatQty(l.progress.pending, l.item.uomPrecision)} {l.item.primaryUom}
              </span>
            </li>
          ),
      )}
    </ul>
  );
}
