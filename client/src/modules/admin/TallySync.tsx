// A5: Rules & settings → Tally sync. The supervisor runs it, the MD views it read-only; everyone else sees only the chip and how
// fresh Tally's side is. tally-sync-service keeps the queue and the agent on the Tally PC sends it; paired in SIMULATED mode
// nothing reaches a real Tally (the banner says so). Tabs, kept in the address (?tab=): overview, jobs (?list=), differences, night
// check, reading, names, connections. ?company= opens the page in that book (a house alert's link names it).
import { AlertTriangle, FlaskConical, Pause, Play, SkipForward } from 'lucide-react';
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
import { toast } from '../../store/toast';
import { GuideLink } from '../../components/GuideLink';
import { SettingsShell } from './SettingsPage';
import { ConnectionsPanel } from './tally/ConnectionsPanel';
import { DifferencesPanel } from './tally/DifferencesPanel';
import { JobsPanel } from './tally/JobsPanel';
import { NamesPanel } from './tally/NamesPanel';
import { NightPanel } from './tally/NightPanel';
import { Dot, JobDrawer, JobTable, Panel, PersonList, STATE_ORDER, STATE_TONE } from './tally/parts';
import { ReadingPanel } from './tally/ReadingPanel';

/** The page's address; each part but the first is ?tab=<part> on it. */
const BASE = '/admin/settings/tally';

type Tab = 'overview' | 'jobs' | 'differences' | 'night' | 'reading' | 'names' | 'connections';
const TABS: { value: Tab; label: string; run?: boolean }[] = [
  { value: 'overview', label: 'Overview' },
  { value: 'jobs', label: 'Jobs' },
  { value: 'differences', label: 'Differences' },
  { value: 'night', label: 'Night check' },
  { value: 'reading', label: 'Reading' },
  { value: 'names', label: 'Names' },
  { value: 'connections', label: 'Connections', run: true },
];

const age = (ms: number | null) => {
  if (ms == null) return '—';
  const s = Math.round(ms / 1000);
  if (s < 90) return `${s} s`;
  const m = Math.round(s / 60);
  return m < 90 ? `${m} min` : `${Math.round(m / 60)} h`;
};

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
  const tabs = useMemo(() => TABS.filter((t) => canRun || !t.run), [canRun]);
  const sections = useMemo(() => tabs.map((t) => ({ to: t.value === 'overview' ? BASE : `${BASE}?tab=${t.value}`, label: t.label })), [tabs]);
  const tab = tabs.find((t) => t.value === params.get('tab'))?.value ?? 'overview';
  const go = (to: Tab, more?: Record<string, string>) => setParams(to === 'overview' ? {} : { tab: to, ...more }, { replace: false });
  const { data, error } = useTallyConsole(actor.id);
  const [openJob, setOpenJob] = useState<string | null>(null);

  if (error && !data)
    return (
      <SettingsShell wide subtitle="The Tally queue.">
        <EmptyState icon={<AlertTriangle className="h-5 w-5" />} title={actor.can(DESK_ACCESS.tallyView) ? 'The Tally sync could not be read' : 'Only the supervisor and the MD see the Tally sync.'} hint={error.message} />
      </SettingsShell>
    );
  if (!data)
    return (
      <SettingsShell wide subtitle="The Tally queue.">
        <div className="space-y-5">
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
        {!canRun && <p className="text-sm text-slate-600">You are viewing this read-only. The supervisor runs the sync.</p>}
        {/* The seven parts as tabs under the settings' own (29 Nov 2026: a seven-button switch that wrapped on a tablet), each
            part in the address (?tab=), so refresh and Back keep it; a picker on a phone */}
        <SectionNav label="Tally sync" sections={sections} className="" level="secondary" />

        {tab === 'overview' && <Overview data={data} canRun={canRun} actorId={actor.id} onOpen={setOpenJob} go={go} />}
        {tab === 'jobs' && <JobsPanel data={data} canRun={canRun} onOpen={setOpenJob} />}
        {tab === 'differences' && <DifferencesPanel canRun={canRun} />}
        {tab === 'night' && <NightPanel canRun={canRun} onDifferences={() => go('differences')} />}
        {tab === 'reading' && <ReadingPanel canRun={canRun} />}
        {tab === 'names' && <NamesPanel data={data} canRun={canRun} />}
        {tab === 'connections' && <ConnectionsPanel />}
      </div>
      {openJob && <JobDrawer id={openJob} actorId={actor.id} canRun={canRun} onClose={() => setOpenJob(null)} />}
    </SettingsShell>
  );
}

function Overview({ data, canRun, actorId, onOpen, go }: { data: TallyConsoleView; canRun: boolean; actorId: string; onOpen: (id: string) => void; go: (to: Tab, more?: Record<string, string>) => void }) {
  const { data: sister } = useTallySister(actorId);
  const tally = useTallyActions();
  const pause = useAction((paused: boolean) => tally.pause(paused));
  const next = useAction(() => tally.sendNext());
  const h = data.health;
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
          <Dot ok={h.agent} label={h.agentLabel} />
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
            <p className="font-semibold">Voucher types whose numbers can change in Tally:</p>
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
              <Button
                size="sm"
                variant="secondary"
                offline="pause"
                busy={pause.isPending}
                busyLabel={h.paused ? 'Resuming…' : 'Pausing…'}
                onClick={() => pause.mutate(!h.paused, { onSuccess: () => toast.success(h.paused ? 'Tally sync resumed.' : 'Tally sync paused: nothing goes to Tally until you resume it.') })}
              >
                {h.paused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />} {h.paused ? 'Resume' : 'Pause'}
              </Button>
              <Button size="sm" offline="pause" busy={next.isPending} busyLabel="Sending…" onClick={() => next.mutate(undefined, { onSuccess: (r) => toast.info(r.text) })}>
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
          {STATE_ORDER.map((s) => (
            <Badge key={s.key} tone={data.counts[s.key] ? STATE_TONE[s.key] : 'slate'}>
              {s.label} {countText(data.counts[s.key], data.countsAtLeast.includes(s.key))}
            </Badge>
          ))}
          {openDiffs > 0 && (
            <button type="button" className="text-sm font-semibold text-amber-800 hover:underline" onClick={() => go('differences')}>
              Differences are open
            </button>
          )}
        </div>
        {/* No box of its own: the page is the one scroller */}
        <div className="mt-3">
          <JobTable rows={data.queue} onOpen={onOpen} empty="The queue is empty: every document that should be in Tally has been sent." />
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
