// A5: Rules & settings → Tally sync. The supervisor runs it, the MD views it read-only; everyone else sees only the chip and how
// fresh Tally's side is. tally-sync-service keeps the queue and the connector on the Tally PC sends it; paired in SIMULATED mode
// nothing reaches a real Tally (the banner says so). Tabs, kept in the address (?tab=): overview, jobs (?list=), differences, night,
// numbers (gaps and opening bills), reading, names, connections. ?company= opens the page in that book (a house alert's link names it).
import { AlertTriangle, FlaskConical, SkipForward } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { TallyConsoleView } from '../../api/tallyViews';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { useSession } from '../../auth/session';
import { TallyFreshness } from '../../components/TallyFreshness';
import { Badge, Button, EmptyState, SkeletonMetricGrid, SkeletonTable, Stat } from '../../components/ui';
import { SectionNav } from '../../components/SectionNav';
import { useActor } from '../../hooks/useActor';
import { useAction, useTallyConsole, useTallySister } from '../../hooks/useApi';
import { useTallyActions } from '../../hooks/useTallyActions';
import { countText } from '../../lib/format';
import { formatInstant } from '../../lib/time';
import { companyName } from '../../real/companies';
import { confirmFinal } from '../../store/confirm';
import { toast } from '../../store/toast';
import { GuideLink } from '../../components/GuideLink';
import { ErrorRef } from '../../components/messages';
import { SettingsShell } from './SettingsPage';
import { ConnectionsPanel } from './tally/ConnectionsPanel';
import { DifferencesPanel } from './tally/DifferencesPanel';
import { JobsPanel } from './tally/JobsPanel';
import { NamesPanel } from './tally/NamesPanel';
import { NightPanel } from './tally/NightPanel';
import { NumbersPanel } from './tally/NumbersPanel';
import { Dot, JobDrawer, JobTable, Panel, PersonList, queueEmptyLine, STATE_ORDER, STATE_TONE } from './tally/parts';
import { age, PauseButton, tallyQueueReview } from './tally/PauseButton';
import { ReadingPanel } from './tally/ReadingPanel';
import { TALLY_TABS, tallyTabTo, type TallyTab } from './tally/tallyTabs';

/** The review before the queue sends (D2-50), kept in ./tally/PauseButton.tsx with the button that also uses it. */
export { tallyQueueReview };

/** The page's parts (./tally/tallyTabs.ts, which the screen search reads too); each part but the first is ?tab=<part>. */
type Tab = TallyTab;

/** ?company=: the book the link was made for. One the person holds is opened; another is said in words and nothing changes. */
function useLinkedBook(): string | null {
  const [params, setParams] = useSearchParams();
  const want = params.get('company');
  const me = useSession((s) => s.me);
  const active = useSession((s) => s.activeCompany);
  const setCompany = useSession((s) => s.setCompany);
  const mine = !!want && !!me?.companies.includes(want);
  useEffect(() => {
    if (!want || !mine) return;
    if (want !== active) {
      setCompany(want);
      toast.info(`Now working in ${companyName(want)} (${want}).`, { key: 'book' });
    }
    setParams(
      (p) => {
        p.delete('company');
        return p;
      },
      { replace: true },
    );
  }, [want, mine, active, setCompany, setParams]);
  return want && me && !mine ? want : null;
}

export default function TallySync() {
  const otherBook = useLinkedBook();
  const actor = useActor();
  const canRun = actor.can(DESK_ACCESS.tallyRun);
  const [params, setParams] = useSearchParams();
  const tabs = useMemo(() => TALLY_TABS.filter((t) => canRun || !t.run), [canRun]);
  const sections = useMemo(() => tabs.map((t) => ({ to: tallyTabTo(t.value), label: t.label })), [tabs]);
  const tab = tabs.find((t) => t.value === params.get('tab'))?.value ?? 'overview';
  const go = (to: Tab, more?: Record<string, string>) => setParams(to === 'overview' ? {} : { tab: to, ...more }, { replace: false });
  const { data, error, refetch, isFetching } = useTallyConsole(actor.id);
  const [openJob, setOpenJob] = useState<string | null>(null);

  if (error && !data)
    return (
      <SettingsShell wide subtitle="The Tally queue.">
        <EmptyState icon={<AlertTriangle className="h-5 w-5" />} title={actor.can(DESK_ACCESS.tallyView) ? 'The Tally sync could not be read' : 'Only the supervisor and the MD see the Tally sync.'} hint={<>{error.message}<ErrorRef error={error} /></>} />
      </SettingsShell>
    );
  if (!data)
    return (
      <SettingsShell wide subtitle="The Tally queue.">
        <div className="space-y-5">
          {/* 18 Dec 2026: the parts stay in view while the console is read, so the page does not jump when it arrives */}
          <SectionNav label="Tally sync" sections={sections} className="" level="secondary" />
          <SkeletonMetricGrid />
          <SkeletonTable columns={6} rows={8} widths={[1.4, 2, 1.2, 1, 1, 1.2]} tableOnly label="Opening the Tally sync…" />
        </div>
      </SettingsShell>
    );

  return (
    <SettingsShell
      wide
      subtitle={
        <>
          The queue from this company's documents to its Tally ({data.tallyCompany}).{' '}
          <GuideLink slug="tally-connector-setup">Set up the Tally connector, step by step</GuideLink>{' · '}
          <GuideLink slug="tally-external-apps">How the Tally connector signs in</GuideLink>
        </>
      }
    >
      <div className="space-y-5">
        {otherBook && (
          <p className="rounded-xl bg-amber-50 px-4 py-2.5 text-sm text-amber-900 ring-1 ring-inset ring-amber-200" role="note">
            This link is for {companyName(otherBook)} ({otherBook}), which you do not have access to. Below is {companyName(data.company)} ({data.company}).
          </p>
        )}
        {data.banner && (
          <div className="flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-sm font-semibold text-amber-900 ring-1 ring-inset ring-amber-200" role="note">
            <FlaskConical className="mt-0.5 h-4 w-4 shrink-0" /> {data.banner}
          </div>
        )}
        {/* 14 Dec 2026: a read again that failed (the console is not retried) left the old state on screen with no word of it */}
        {error && (
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-amber-50 px-4 py-2.5 text-sm text-amber-900 ring-1 ring-inset ring-amber-200" role="status">
            <span>The Tally sync could not be read again just now, so this may be out of date.</span>
            <Button size="sm" variant="ghost" offline="pause" busy={isFetching} busyLabel="Reading…" onClick={() => void refetch()}>
              Try again
            </Button>
          </p>
        )}
        {!canRun && <p className="text-sm text-slate-600">You are viewing this read-only. The supervisor runs the sync.</p>}
        {/* The seven parts as tabs under the settings' own (29 Nov 2026: a seven-button switch that wrapped on a tablet), each
            part in the address (?tab=), so refresh and Back keep it; a picker on a phone */}
        <SectionNav label="Tally sync" sections={sections} className="" level="secondary" />

        {tab === 'overview' && <Overview data={data} canRun={canRun} actorId={actor.id} onOpen={setOpenJob} go={go} />}
        {tab === 'jobs' && <JobsPanel data={data} canRun={canRun} onOpen={setOpenJob} />}
        {tab === 'differences' && <DifferencesPanel canRun={canRun} />}
        {tab === 'night' && <NightPanel canRun={canRun} onDifferences={() => go('differences')} />}
        {tab === 'numbers' && <NumbersPanel canRun={canRun} />}
        {tab === 'reading' && <ReadingPanel canRun={canRun} />}
        {tab === 'names' && <NamesPanel data={data} canRun={canRun} />}
        {tab === 'connections' && <ConnectionsPanel queue={data} canRun={canRun} />}
      </div>
      {openJob && <JobDrawer id={openJob} actorId={actor.id} canRun={canRun} onClose={() => setOpenJob(null)} />}
    </SettingsShell>
  );
}

function Overview({ data, canRun, actorId, onOpen, go }: { data: TallyConsoleView; canRun: boolean; actorId: string; onOpen: (id: string) => void; go: (to: Tab, more?: Record<string, string>) => void }) {
  const { data: sister } = useTallySister(actorId);
  const tally = useTallyActions();
  const next = useAction(() => tally.sendNext());
  const h = data.health;
  // The console's first page of differences, open ones first (100 at most: "100+" from there)
  const openDiffs = data.differences.filter((d) => d.open).length;
  const More = ({ show, list }: { show: boolean; list: string }) =>
    show ? (
      <Button size="sm" variant="ghost" className="mt-2" onClick={() => go('jobs', { list })}>
        See them all
      </Button>
    ) : null;
  return (
    <>
      <Panel title="Health">
        <TallyFreshness whole className="mb-3" />
        <div className="flex flex-wrap gap-x-5 gap-y-2">
          <Badge tone="violet">{data.company}</Badge>
          <Dot ok={h.connector} label={h.connectorLabel} />
          <Dot ok={h.reachable} label="Tally reachable" />
          <Dot ok={h.companyOpen} label="Company open" />
          <Dot ok={!h.paused && !h.backup} warn label={h.backup ? 'Backup window' : h.paused ? 'Paused' : 'Running'} />
        </div>
        <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-600">
          {h.lastHelloAt && <span>Connector last seen: {formatInstant(h.lastHelloAt)}</span>}
          <span>Last send: {h.lastSendAt ? formatInstant(h.lastSendAt) : 'none yet'}</span>
          <span>Last read: {h.lastReadAt ? formatInstant(h.lastReadAt) : 'none yet'}</span>
        </div>
        {h.text && <p className="mt-2 text-sm text-rose-700">{h.text}</p>}
        {data.typeWarnings.length > 0 && (
          <div className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900" role="note">
            <p className="font-semibold">Voucher types to look at in Tally (their numbers can change, or they are not active):</p>
            <ul className="mt-1 list-disc pl-5">
              {data.typeWarnings.map((w) => (
                <li key={w.voucherType}>
                  {w.voucherType}: {w.why}
                </li>
              ))}
            </ul>
          </div>
        )}
        {sister && (
          <p className="mt-3 border-t border-slate-100 pt-2 text-sm text-slate-600">
            <Badge tone="violet">{sister.company}</Badge> {sister.reachable && sister.companyOpen ? 'Tally reachable' : 'Tally not reachable'}, {sister.pending} not yet in Tally, {sister.needsPerson} need a person. It moves only while that company is open in Tally.
          </p>
        )}
      </Panel>

      <Panel
        title="Queue"
        action={
          canRun && (
            <span className="flex flex-wrap gap-2">
              {/* Also on the active pairing's card under Connections (./tally/PauseButton.tsx) */}
              <PauseButton paused={h.paused} queue={data} />
              <Button size="sm" offline="pause" busy={next.isPending} busyLabel="Sending…" onClick={() => void confirmFinal({ ...tallyQueueReview('next', data), send: () => next.mutateAsync(undefined, { onSuccess: (r) => toast.info(r.text) }) })}>
                <SkipForward className="h-4 w-4" /> Send next
              </Button>
            </span>
          )
        }
      >
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label="Not yet in Tally" value={data.lanes.MASTER + data.lanes.VOUCHER} sub={`${data.lanes.MASTER} masters, ${data.lanes.VOUCHER} vouchers`} />
          <Stat label="Oldest waiting" value={age(data.oldestAgeMs)} />
          <Stat label="Average delay" value={age(data.averageDelayMs)} sub="save to In Tally" />
          <Stat label="In Tally" value={`${countText(data.inTally.sent, data.countsAtLeast.includes('SYNCED') || data.countsAtLeast.includes('VERIFIED'))} sent`} sub="synced and verified" />
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {/* 18 Dec 2026: only the states that hold jobs (eleven badges, most of them 0, wrapped to three rows on a tablet) */}
          {STATE_ORDER.filter((s) => data.counts[s.key] > 0).map((s) => (
            <Badge key={s.key} tone={STATE_TONE[s.key]}>
              {s.label} {countText(data.counts[s.key], data.countsAtLeast.includes(s.key))}
            </Badge>
          ))}
          {openDiffs > 0 && (
            <button type="button" className="text-sm font-semibold text-amber-800 hover:underline [@media(pointer:coarse)]:inline-flex [@media(pointer:coarse)]:min-h-[44px] [@media(pointer:coarse)]:items-center" onClick={() => go('differences')}>
              {openDiffs === 1 ? '1 difference is open' : `${countText(openDiffs, openDiffs >= 100)} differences are open`}
            </button>
          )}
        </div>
        {/* 0.2.0 step 4-5: the app's vouchers saved and waiting for Tally's number (each shows "Number pending from Tally") */}
        {data.numbersWaiting && data.numbersWaiting.count > 0 && (
          <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-amber-900">
            <span>
              {countText(data.numbersWaiting.count, data.numbersWaiting.atLeast)} waiting for Tally&apos;s number, the oldest for {age(data.numbersWaiting.oldestAgeMs)}.
            </span>
            <button type="button" className="font-semibold text-brand-700 hover:underline [@media(pointer:coarse)]:inline-flex [@media(pointer:coarse)]:min-h-[44px] [@media(pointer:coarse)]:items-center" onClick={() => go('jobs', { list: 'numbers-waiting' })}>
              See them
            </button>
          </p>
        )}
        {/* No box of its own: the page is the one scroller */}
        <div className="mt-3">
          <JobTable rows={data.queue} onOpen={onOpen} empty={queueEmptyLine(data.needsPerson.length)} />
          <More show={data.more.queue} list="queue" />
        </div>
      </Panel>

      {data.notChecked.length > 0 && (
        <Panel title="Not checked again after a stop">
          <p className="mb-2 text-sm text-slate-700">Tally confirmed these and stopped soon after. They could not be read again since, so whether Tally kept them is not known. Resume the reads, or look in Tally.</p>
          <JobTable rows={data.notChecked} onOpen={onOpen} empty="" />
          <More show={data.more.notChecked} list="not-checked" />
        </Panel>
      )}

      <Panel title={`Needs a person · ${countText(data.needsPerson.length, data.more.needsPerson)}`} id="needs-a-person">
        <PersonList rows={data.needsPerson} banks={data.banks} canRun={canRun} onOpen={onOpen} />
        <More show={data.more.needsPerson} list="needs-person" />
      </Panel>
    </>
  );
}
