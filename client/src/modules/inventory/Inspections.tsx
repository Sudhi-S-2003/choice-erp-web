// E: receiving inspection on the godown phone — the queue of receiving notes waiting for inspection.
// Three lists, one at a time and each by cursor (0.5.0): this person's notes (`assignedTo`, the server narrows), the whole queue, and
// the sent purchase orders due today or overdue in the open godown, so it knows what is coming. Everyone sees the queue; only the
// person a note is assigned to can inspect it. A card's lines are read when it is opened (the lists' rows are headers).
import { ChevronDown, ChevronRight, PackageSearch, Truck } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { PageLoadingIndicator } from '../../components/LoadingStates';
import { Badge, EmptyState, cx } from '../../components/ui';
import { useActor } from '../../hooks/useActor';
import { useMyInspectionsCount, usePurchaseOrder, useReceivingNote } from '../../hooks/useApi';
import { useExpectedDeliveries, useInspectionQueuePage } from '../../hooks/usePagedLists';
import { oneOf } from '../../hooks/useListFilters';
import { useOpenGodown } from '../../hooks/useOpenGodown';
import { useLeaveEmptyPage, useServerList } from '../../hooks/useServerList';
import { countOf, formatQty, shortName } from '../../lib/format';
import { businessToday, daysBetween, formatBusinessDate, formatInstant } from '../../lib/time';
import type { GrnList } from '../../domain/answers';
import type { PoRowView } from '../../domain/purchase';
import { CARDS, Facts, GodownPage, ListTabs, PageBar } from './GodownPage';
import { PhoneCardsSkeleton, PhoneReadProblem, readProblem } from './PhoneSkeletons';

const NO_NOTES: GrnList = [];
const SHOW = ['mine', 'all', 'coming'] as const;
type Show = (typeof SHOW)[number];
const HELP: Record<Show, string> = {
  mine: 'Deliveries given to you to check, the oldest first.',
  all: 'Every delivery waiting here. Only the person named on a card can check it.',
  coming: 'Purchase orders due today or late for this godown.',
};
/** The queue's one order (the route serves createdAt with `assignedTo`): the oldest arrival first. */
const QUEUE_SORTS = ['createdAt'] as const;
const PHONE_SIZES = [10, 25, 50] as const;

export default function Inspections() {
  const actor = useActor();
  const forMe = useMyInspectionsCount(actor.id).data;
  const f = useServerList({ filters: { show: oneOf(SHOW) }, sorts: QUEUE_SORTS, sort: { by: 'createdAt', order: 'asc' }, pageSizes: PHONE_SIZES, defaultSize: 10 });
  // Nothing of their own: the page opens on the whole queue
  const show: Show = f.values.show || (forMe === 0 ? 'all' : 'mine');
  return (
    <GodownPage title="Inspect deliveries">
      <ListTabs<Show>
        label="Deliveries shown"
        value={show}
        onChange={(v) => f.set('show', v)}
        tabs={[
          { value: 'mine', label: 'For you', count: forMe ? forMe.toLocaleString('en-IN') : null },
          { value: 'all', label: 'Everyone' },
          { value: 'coming', label: 'On the way' },
        ]}
        help={HELP[show]}
      />
      {show === 'coming' ? <ExpectedDeliveries list={f} /> : <Notes list={f} mine={show === 'mine'} />}
    </GodownPage>
  );
}

type List = ReturnType<typeof useServerList<{ show: ReturnType<typeof oneOf<(typeof SHOW)[number]>> }, 'createdAt'>>;

/** The notes waiting for inspection, the oldest arrival first: this person's, or everyone's. */
function Notes({ list, mine }: { list: List; mine: boolean }) {
  const actor = useActor();
  const notesQ = useInspectionQueuePage({ ...list.query, assignedTo: mine ? actor.id : undefined, enabled: !mine || !!actor.id });
  const notes = notesQ.data?.rows ?? NO_NOTES;
  useLeaveEmptyPage(!!notesQ.data && !notesQ.isPlaceholderData && notes.length === 0, list.page, list.back);
  const problem = readProblem(notesQ);
  if (problem === 'loading') return <PhoneCardsSkeleton cards={3} label="Loading deliveries to inspect…" />;
  if (problem === 'offline' || problem === 'failed') return <PhoneReadProblem problem={problem} query={notesQ} what="the deliveries to inspect" />;
  if (notes.length === 0)
    return (
      <EmptyState
        icon={<PackageSearch className="h-7 w-7" />}
        title={mine ? 'Nothing for you to inspect' : 'Nothing to inspect'}
        hint={mine ? 'A delivery shows here when purchase gives it to you. "Everyone" has the whole queue.' : 'Deliveries show here when purchase records goods arriving.'}
      />
    );
  return (
    <div className="relative">
      <PageLoadingIndicator active={notesQ.isFetching && !notesQ.isLoading} />
      <ul className={CARDS}>
        {notes.map((g) => (
          <NoteCard key={g.id} note={g} isMine={g.assignedTo === actor.id} />
        ))}
      </ul>
      <PageBar {...list.bar(notesQ.data, notesQ.isFetching)} pageSizeOptions={PHONE_SIZES} noun="deliveries" />
    </div>
  );
}

function NoteCard({ note: g, isMine }: { note: GrnList[number]; isMine: boolean }) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  return (
    <li className={cx('card px-4 pb-1 pt-4', isMine && 'tint-trip')}>
      <button type="button" onClick={() => navigate(`/inventory/receiving/${g.id}`)} className="flex min-h-[64px] w-full items-center gap-3 text-left transition active:scale-[0.99]">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-mono text-sm font-bold">{g.grnNo}</span>
            {isMine ? <Badge tone="amber">For you</Badge> : <Badge>{g.assignee ? `With ${shortName(g.assignee.fullName)}` : 'With someone else'}</Badge>}
          </div>
          <div className="mt-0.5 break-words font-semibold leading-snug text-slate-900">{g.supplier.name}</div>
          <Facts className="mt-0.5" of={[g.supplierDocNo && `Bill ${g.supplierDocNo}`, g.po.poNo, `Arrived ${formatInstant(g.createdAt)}`]} />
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

/** Sent or partly received orders for the open godown, due today or overdue, the soonest first. */
function ExpectedDeliveries({ list }: { list: List }) {
  const today = businessToday();
  const { open } = useOpenGodown();
  const dueQ = useExpectedDeliveries({ cursor: list.query.cursor, limit: list.query.limit, today, godownId: open });
  const due = dueQ.data?.rows ?? [];
  useLeaveEmptyPage(!!dueQ.data && !dueQ.isPlaceholderData && due.length === 0, list.page, list.back);
  const problem = readProblem(dueQ);
  if (problem === 'loading') return <PhoneCardsSkeleton cards={3} label="Loading what is on the way…" />;
  if (problem === 'offline' || problem === 'failed') return <PhoneReadProblem problem={problem} query={dueQ} what="what is on the way" />;
  if (due.length === 0) return <EmptyState icon={<Truck className="h-7 w-7" />} title="Nothing due today" hint="A purchase order sent to a supplier shows here on the day it should arrive." />;
  return (
    <div className="relative">
      <PageLoadingIndicator active={dueQ.isFetching && !dueQ.isLoading} />
      <ul className={CARDS}>
        {due.map((p) => (
          <ExpectedCard key={p.id} po={p} today={today} />
        ))}
      </ul>
      <PageBar {...list.bar(dueQ.data, dueQ.isFetching)} pageSizeOptions={PHONE_SIZES} noun="orders" />
    </div>
  );
}

function ExpectedCard({ po: p, today }: { po: PoRowView; today: string }) {
  const [open, setOpen] = useState(false);
  const late = daysBetween(p.expectedDate, today);
  return (
    <li className="card px-4 pb-1 pt-4">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="font-mono text-sm font-bold">{p.poNo}</span>
        {late > 0 ? <Badge tone="rose">{countOf(late, 'day')} late</Badge> : <Badge tone="blue">Due today</Badge>}
        {p.status === 'PARTLY_RECEIVED' && <Badge>Partly received</Badge>}
      </div>
      <div className="mt-0.5 font-semibold text-slate-900">{p.supplier.name}</div>
      <Facts className="mt-0.5" of={[`Expected ${formatBusinessDate(p.expectedDate)}`]} />
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="mt-1 inline-flex min-h-[48px] items-center gap-1 text-sm font-medium text-brand-700"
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
