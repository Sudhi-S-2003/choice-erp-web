// Godown-to-godown (G2G) stock transfers under a delivery challan. Business rule (14 Oct): challans are used only for these
// transfers; the move also gets an e-Way Bill like every vehicle movement. Dispatch takes stock out of the sending godown; the
// receiving godown confirms receipt to land it there as the same batch.
// 0.5.0: what is to receive comes first. One list at a time (to receive, on the way out, finished), by cursor, in the address.
import { useState } from 'react';
import { ArrowRightLeft, PackageCheck, Truck } from 'lucide-react';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { DateRangeField } from '../../components/DateRangeField';
import { FilteredEmpty } from '../../components/FilteredEmpty';
import { PageLoadingIndicator } from '../../components/LoadingStates';
import { SyncChip } from '../../components/Offline';
import { ANY_IN_TALLY, TALLY_OPTIONS, TALLY_STANDINGS, type TallyStanding } from '../../components/tallyFilter';
import { Select } from '../../components/ui';
import { useActor } from '../../hooks/useActor';
import { useGodowns } from '../../hooks/useApi';
import { oneOf, range } from '../../hooks/useListFilters';
import { useOpenGodown } from '../../hooks/useOpenGodown';
import { useTransferCount, useTransferPage } from '../../hooks/usePagedLists';
import { useLeaveEmptyPage, useServerList } from '../../hooks/useServerList';
import { shortGodown } from '../../lib/godown';
import { businessToday } from '../../lib/time';
import { useOutbox } from '../../store/outbox';
import { GodownPage, ListTabs, PageBar, WorkPane } from './GodownPage';
import { PhoneCardsSkeleton, PhoneReadProblem, readProblem } from './PhoneSkeletons';
import { TransferCard } from './TransferCard';
import { TransferForm } from './TransferForm';

const SHOW = ['sent', 'finished'] as const;
type Show = '' | (typeof SHOW)[number];

export default function Transfers() {
  // Dispatching and receiving are inventory:transfer's: anyone else who opens the desk sees the transfers read-only
  const canMove = useActor().can(DESK_ACCESS.transferWork);
  const { data: godowns = [], isSuccess: godownsRead } = useGodowns();
  const { open, godown } = useOpenGodown();
  const others = godowns.filter((g) => g.active !== false && g.id !== open);
  const incoming = useTransferCount('IN').data;
  const outgoing = useTransferCount('OUT').data;
  const waiting = useOutbox((s) => s.items).filter((i) => i.op === 'createTransfer');
  const [formOpen, setFormOpen] = useState(false);
  // The transfer just dispatched: its card is open, with the challan to print for the driver
  const [sentId, setSentId] = useState<string | null>(null);

  const f = useServerList({
    filters: { show: oneOf(SHOW), sent: range('sentFrom', 'sentTo'), tally: oneOf(TALLY_STANDINGS) },
    sorts: ['createdAt'] as const,
    sort: { by: 'createdAt', order: 'desc' },
    defaultSize: 10,
  });
  const show: Show = f.values.show;
  const finished = show === 'finished';
  const { sent, tally } = f.values;
  const narrowed = finished && f.active > 1;
  const listQ = useTransferPage({
    ...f.query,
    ...(finished ? { status: 'RECEIVED', tally: tally || undefined, from: sent.from, to: sent.to } : { status: 'IN_TRANSIT', way: show === 'sent' ? 'OUT' : 'IN' }),
  });
  const rows = listQ.data?.rows ?? [];
  const problem = readProblem(listQ);
  useLeaveEmptyPage(!!listQ.data && !listQ.isPlaceholderData && rows.length === 0, f.page, f.back);
  const here = godown ? shortGodown(godown.name) : 'this godown';
  const figure = (n: number | undefined) => (n ? n.toLocaleString('en-IN') : null);

  const empty = {
    '': { icon: PackageCheck, title: 'Nothing to receive', description: `Stock sent to ${here} shows here until you confirm it arrived.` },
    sent: { icon: Truck, title: 'Nothing on the way out', description: `A transfer sent from ${here} shows here until the other godown confirms it.` },
    finished: { icon: ArrowRightLeft, title: 'No transfer is finished yet', description: 'Every transfer received, in or out, shows here.' },
  }[show];

  const list = (
    <section aria-label="Transfers">
      <ListTabs<Show>
        label="Transfers shown"
        value={show}
        onChange={(v) => f.set('show', v)}
        tabs={[
          { value: '', label: 'To receive', count: figure(incoming) },
          { value: 'sent', label: 'On the way out', count: figure(outgoing) },
          { value: 'finished', label: 'Finished' },
        ]}
      />
        {finished && (
          <div className="mb-3 grid gap-2 sm:grid-cols-2">
            <DateRangeField label="Sent" placeholder="Sent any day" value={sent} onChange={(r) => f.set('sent', r)} max={businessToday()} large />
            <Select large ariaLabel="Tally status" value={tally} onChange={(t) => f.set('tally', t as TallyStanding | '')} options={[{ value: '', label: ANY_IN_TALLY }, ...TALLY_OPTIONS]} />
          </div>
        )}
      {waiting.map((i) => (
        <div key={i.id} className="card mb-3 flex flex-wrap items-center justify-between gap-2 p-4 text-sm">
          <span className="min-w-0">{i.label}</span>
          <SyncChip refKey="transfer:new" />
        </div>
      ))}
      {problem === 'loading' ? (
        <PhoneCardsSkeleton cards={3} label="Loading transfers…" />
      ) : problem === 'offline' || problem === 'failed' ? (
        <PhoneReadProblem problem={problem} query={listQ} what="the transfers" />
      ) : rows.length === 0 ? (
        <div className="card">
          <FilteredEmpty compact filtered={narrowed} noun="finished transfers" onClear={f.clear} empty={empty} />
        </div>
      ) : (
        <div className="relative">
          <PageLoadingIndicator active={listQ.isFetching && !listQ.isLoading} />
          <ul className="grid grid-cols-[minmax(0,1fr)] items-start gap-3">
            {rows.map((t) => (
              <TransferCard key={t.id} t={t} receives={canMove && t.to.id === open} startOpen={t.id === sentId || (show === '' && rows.length === 1)} />
            ))}
          </ul>
          <PageBar {...f.bar(listQ.data, listQ.isFetching)} noun="transfers" />
        </div>
      )}
    </section>
  );

  return (
    <GodownPage title="Godown transfers">
      <WorkPane
        form={
          canMove && godown && godownsRead ? (
            others.length > 0 ? (
              <TransferForm
                from={godown}
                others={others}
                onSent={(t) => {
                  setSentId(t?.id ?? null);
                  setFormOpen(false);
                  f.set('show', 'sent');
                }}
              />
            ) : (
              <p className="card p-4 text-sm text-slate-600">This company has one godown in use, so there is nowhere to send stock to.</p>
            )
          ) : null
        }
        list={list}
        collapsed={{ open: formOpen, onToggle: () => setFormOpen((o) => !o), label: 'New transfer' }}
      />
    </GodownPage>
  );
}
