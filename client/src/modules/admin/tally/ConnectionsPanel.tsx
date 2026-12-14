// Tally sync → Connections: the guided setup of the Tally PC (SetupPanel.tsx, 0.2.0 step 3-4: app, enrolment, pairing, first hello,
// checks), the connector's version and its history (ConnectorVersionPanel.tsx, part 5-8c), then this book's pairings with the
// connector's own words of a Tally that does not answer and whether it needs an update; resuming after Tally stopped twice, releasing after a backup was restored, disabling and the mode. Each needs a note.
// 14 Dec 2026 (live pairing): the active pairing first as its card, with Pause and Resume as on the Overview (./PauseButton.tsx); the
// disabled ones after it, folded under "Earlier pairings (N)", one short row each (ten simulated test pairings were ten full cards).
import { ChevronRight, Link2, Play, Power, RotateCcw } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import type { ApiTallyConnection } from '../../../api/tallyAdmin';
import { LoadFailed } from '../../../components/messages';
import { Badge, Button, DateField, Dialog, EmptyState, ErrorBox, ResultsRegion, SkeletonTable } from '../../../components/ui';
import { useAction } from '../../../hooks/useApi';
import { useAppMutation } from '../../../hooks/useAppMutation';
import { useKeysetPages } from '../../../hooks/useKeysetPages';
import { useTallyConnections } from '../../../hooks/useTally';
import { useTallyActions } from '../../../hooks/useTallyActions';
import { businessDateOf, businessToday, formatBusinessDate, formatInstant } from '../../../lib/time';
import { askNote } from '../../../store/noteDialog';
import { toast } from '../../../store/toast';
import { ConnectorVersionPanel } from './ConnectorVersionPanel';
import { CursorBar, Dot, pageOf, Panel, useCursorList } from './parts';
import { PauseButton, type QueueFigures } from './PauseButton';
import { refusal, SetupPanel, syncStartLine } from './SetupPanel';

/** A page of this book's pairings split: the active one (the service lists it first) and the disabled ones, newest first as listed. */
export function splitPairings<T extends Pick<ApiTallyConnection, 'status'>>(rows: readonly T[]): { active: T[]; earlier: T[] } {
  return { active: rows.filter((c) => c.status === 'ACTIVE'), earlier: rows.filter((c) => c.status !== 'ACTIVE') };
}

export function ConnectionsPanel({ queue, canRun = true }: { queue?: QueueFigures; canRun?: boolean }) {
  const pages = useKeysetPages('connections', 10);
  const list = useCursorList(pages, useTallyConnections(pageOf(pages)));
  const { active, earlier } = splitPairings(list.rows);
  // Past the first page the list holds earlier pairings only: open the fold there, so the page bar is in reach
  const [shown, setShown] = useState(pages.page > 1);
  const open = shown || pages.page > 1;
  const more = !!list.nextCursor || pages.page > 1;
  // The guided setup of the Tally PC first (0.2.0 step 3-4): the app, its enrolment, the pairing, the first hello and the checks
  return (
    <div className="space-y-4">
      <SetupPanel />
      {/* 0.2.0 part 5-8c: your connector, the latest, the required version, and the version history */}
      <ConnectorVersionPanel />
      <Panel title="Connections">
        <ResultsRegion aria-busy={list.isFetching || undefined}>
          {list.error && !list.data ? (
            <LoadFailed error={list.error} onRetry={list.refetch} what="the connections" />
          ) : list.isLoading ? (
            <SkeletonTable columns={3} rows={3} tableOnly label="Loading the connections…" />
          ) : list.rows.length === 0 ? (
            <EmptyState compact icon={Link2} title="Not paired with Tally" hint="Follow the setup above to pair this company with its company in Tally." />
          ) : (
            <div className="space-y-3">
              {active.length > 0 ? (
                <ul className="space-y-3" aria-label="The active pairing">
                  {active.map((c) => (
                    <ConnectionCard key={c.id} c={c} queue={queue} canRun={canRun} />
                  ))}
                </ul>
              ) : (
                pages.page === 1 && <EmptyState compact icon={Link2} title="Not paired with Tally now" hint="Every pairing below is disabled. Follow the setup above to pair this company again." />
              )}
              {earlier.length > 0 && (
                <section className="rounded-xl border border-slate-200">
                  <button
                    type="button"
                    className="flex min-h-[44px] w-full flex-wrap items-center gap-x-2 gap-y-0.5 rounded-xl [@media(pointer:coarse)]:min-h-[48px] px-3 py-2 text-left text-sm font-semibold text-slate-800 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                    aria-expanded={open}
                    onClick={() => setShown(!open)}
                  >
                    <ChevronRight className={`h-4 w-4 shrink-0 text-slate-500 transition-transform ${open ? 'rotate-90' : ''}`} aria-hidden />
                    Earlier pairings ({earlier.length}
                    {more ? ' on this page' : ''})<span className="font-normal text-slate-500">· disabled, kept for the record</span>
                  </button>
                  {open && (
                    <div className="border-t border-slate-100 px-3 pb-2">
                      <ul className="divide-y divide-slate-100">
                        {earlier.map((c) => (
                          <EarlierRow key={c.id} c={c} />
                        ))}
                      </ul>
                      <CursorBar pages={pages} rows={list.rows.length} nextCursor={list.nextCursor} noun="pairings" loading={list.isFetching} />
                    </div>
                  )}
                </section>
              )}
            </div>
          )}
          {/* The page bar sits in the fold with the earlier pairings; out here only while no row of this page is one */}
          {earlier.length === 0 && <CursorBar pages={pages} rows={list.rows.length} nextCursor={list.nextCursor} noun="pairings" loading={list.isFetching} />}
        </ResultsRegion>
      </Panel>
    </div>
  );
}

/** A disabled pairing, one short row: the company in Tally, the mode, when it was paired and disabled, and its connector's id. */
function EarlierRow({ c }: { c: ApiTallyConnection }) {
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
      <span className="min-w-0 break-words font-medium text-slate-900">{c.tallyCompanyName}</span>
      <Badge tone={c.mode === 'REAL' ? 'emerald' : 'amber'}>{c.mode === 'REAL' ? 'Real Tally' : 'Simulated'}</Badge>
      <span className="text-xs text-slate-600">
        Paired {formatInstant(c.createdAt)}
        {c.disabledAt ? `, disabled ${formatInstant(c.disabledAt)}` : ', disabled'}
      </span>
      {c.clientId && (
        <span className="min-w-0 break-all font-mono text-xs text-slate-500" title="The connector’s id">
          {c.clientId}
        </span>
      )}
    </li>
  );
}

function ConnectionCard({ c, queue, canRun }: { c: ApiTallyConnection; queue?: QueueFigures; canRun: boolean }) {
  const tally = useTallyActions();
  const [modeOpen, setModeOpen] = useState(false);
  const run = useAction(({ what, note }: { what: 'resume' | 'release' | 'disable'; note: string }) =>
    what === 'resume' ? tally.resumeConnection(c.id, note) : what === 'release' ? tally.releaseConnection(c.id, note) : tally.disableConnection(c.id, note),
  );
  const busy = run.isPending ? run.variables?.what : undefined;
  const act = async (what: 'resume' | 'release' | 'disable', ask: { title: string; message: string; confirmLabel: string; tone?: 'warning' | 'danger' }, done: string) => {
    const note = await askNote({ ...ask, label: 'Your note' });
    if (note) run.mutate({ what, note }, { onSuccess: () => toast.success(done) });
  };
  const off = c.status !== 'ACTIVE';
  return (
    <li className="rounded-xl border border-slate-200 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold text-slate-900">{c.tallyCompanyName}</span>
        <Badge tone={c.mode === 'REAL' ? 'emerald' : 'amber'}>{c.mode === 'REAL' ? 'Real Tally' : 'Simulated'}</Badge>
        {off && <Badge>Disabled{c.disabledAt ? ` ${formatInstant(c.disabledAt)}` : ''}</Badge>}
        {c.breakerAt && <Badge tone="rose">Stopped</Badge>}
        {c.heldCode && <Badge tone="rose">Held after a restore</Badge>}
        {c.paused && !off && <Badge tone="amber">Paused</Badge>}
        {!off && c.connectorUpdate?.state === 'REQUIRED' && <Badge tone="rose">Update required</Badge>}
        {!off && c.connectorUpdate?.state === 'AVAILABLE' && <Badge tone="blue">Update available</Badge>}
      </div>
      {!off && (
        <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1">
          {/* The connector's words for a trouble when it names one (slow, say), else Tally's version (0.2.0 3-2) */}
          <Dot
            ok={c.tallyReachable && !c.tallyTrouble}
            warn={c.tallyReachable && !!c.tallyTrouble}
            label={c.tallyReachable ? `Tally answers${c.tallyTroubleText ? `: ${c.tallyTroubleText}` : c.tallyVersion ? ` (${c.tallyVersion})` : ''}` : 'Tally does not answer'}
          />
          <Dot ok={c.companyOpen} label={c.companyOpen ? 'Company open' : 'Company not open'} />
          {c.backup && <Dot ok={false} warn label="Backup running" />}
        </div>
      )}
      {/* While Tally does not answer, the connector says why here: an error window to look for, for example */}
      {!off && !c.tallyReachable && c.tallyTroubleText && <p className="mt-2 rounded-lg bg-slate-50 p-2 text-sm text-slate-700">The connector says: {c.tallyTroubleText}</p>}
      {/* The connector's version against this release's minimum and latest (0.2.0 step 3-4) */}
      {!off && c.connectorUpdate && c.connectorUpdate.state !== 'CURRENT' && <p className={`mt-2 rounded-lg p-2 text-sm ${c.connectorUpdate.state === 'REQUIRED' ? 'bg-rose-50 text-rose-800' : 'bg-slate-50 text-slate-700'}`}>{c.connectorUpdate.text}</p>}
      {/* A result Tally gave that the connector could not report: Tally may already hold it (0.2.0 3-2) */}
      {!off && c.resultNotReported && <p className="mt-2 rounded-lg bg-amber-50 p-2 text-sm text-amber-900">{c.resultNotReported.text}</p>}
      <dl className="mt-2 grid grid-cols-1 gap-x-6 gap-y-1 text-xs text-slate-600 sm:grid-cols-2">
        <Fact label="Connector">{c.connectorProduct || c.connectorVersion ? [c.connectorProduct, c.connectorVersion].filter(Boolean).join(' ') : 'None yet'}</Fact>
        <Fact label="Connector last heard">{c.lastHelloAt ? formatInstant(c.lastHelloAt) : 'Never'}</Fact>
        <Fact label="Tally’s counters read">{c.countersAt ? formatInstant(c.countersAt) : 'Not yet'}</Fact>
        <Fact label="Sync start">{c.syncStart ? formatBusinessDate(businessDateOf(c.syncStart)) : 'Not set'}</Fact>
        <Fact label="Connector’s id">{c.clientId ?? 'None'}</Fact>
        <Fact label="Paired">{formatInstant(c.createdAt)}</Fact>
      </dl>
      {c.breakerAt && (
        <p className="mt-2 rounded-lg bg-rose-50 p-2 text-sm text-rose-800">
          Stopped {formatInstant(c.breakerAt)}: {c.breakerReason ?? 'Tally stopped twice in half an hour.'} Nothing is sent or read until someone resumes it.
          {c.stops.length > 0 && ` Tally stopped: ${c.stops.map((s) => formatInstant(s)).join(', ')}.`}
        </p>
      )}
      {c.heldCode && (
        <p className="mt-2 rounded-lg bg-rose-50 p-2 text-sm text-rose-800">
          {c.heldReason ?? 'Tally went back: it looks restored from a backup.'}
          {c.heldAt ? ` (${formatInstant(c.heldAt)})` : ''} Nothing is sent until someone releases it.
        </p>
      )}
      {/* 0.2.0 piece 12: the company pairing guard and the one-connector rule, said to a person */}
      {c.guidRefused && (
        <p className="mt-2 rounded-lg bg-rose-50 p-2 text-sm text-rose-800">
          {c.guidRefused.text}
          {c.guidRefused.since ? ` (since ${formatInstant(c.guidRefused.since)})` : ''}
        </p>
      )}
      {!off && c.secondCopy?.at && (
        <p className="mt-2 rounded-lg bg-amber-50 p-2 text-sm text-amber-900">
          A second copy of the connector{c.secondCopy.machine ? ` on ${c.secondCopy.machine}` : ''} was refused {formatInstant(c.secondCopy.at)}: only the copy{c.connectorMachine ? ` on ${c.connectorMachine}` : ''} that was heard first gets work. Run one connector per Tally PC.
        </p>
      )}
      {c.restoreToCompare && <p className="mt-2 rounded-lg bg-amber-50 p-2 text-sm text-amber-900">What was sent before the restore is not compared with whole lists of Tally yet. It is released after that.</p>}
      {c.historyCheckSince && <p className="mt-2 rounded-lg bg-amber-50 p-2 text-sm text-amber-900">Tally stopped, restarted or fell silent ({formatInstant(c.historyCheckSince)}): what it holds is checked before anything is sent.</p>}
      {c.notShown && (
        <p className="mt-2 rounded-lg bg-amber-50 p-2 text-sm text-amber-900">
          {c.notShown.text}
          {c.notShown.again ? ` Looked at again ${formatInstant(c.notShown.again)}.` : ''}
        </p>
      )}
      {!off && (
        <div className="mt-3 flex flex-wrap gap-2">
          {/* The same Pause and Resume as the Overview's queue: one note dialog, one call, both places change at once */}
          {canRun && queue && <PauseButton paused={c.paused} queue={queue} />}
          {c.breakerAt && (
            <Button
              size="sm"
              offline="pause"
              busy={busy === 'resume'}
              busyLabel="Resuming…"
              onClick={() => void act('resume', { title: 'Resume sending and reading?', message: 'Look at Tally first: it stopped twice in half an hour. Every company of this Tally goes on, so it takes someone with access to each of them.', confirmLabel: 'Resume' }, 'Resumed: what Tally holds is checked before anything is sent.')}
            >
              <Play className="h-4 w-4" /> Resume
            </Button>
          )}
          {c.heldCode && (
            <Button
              size="sm"
              offline="pause"
              busy={busy === 'release'}
              busyLabel="Releasing…"
              onClick={() =>
                void act('release', { title: 'Release it?', message: 'Documents that went to Tally after the backup was made, and are no longer there, are sent again. Accounts must have finished with the restore first.', confirmLabel: 'Release', tone: 'warning' }, 'Released: documents go to Tally again.')
              }
            >
              <RotateCcw className="h-4 w-4" /> Release
            </Button>
          )}
          <Button size="sm" variant="secondary" offline="pause" onClick={() => setModeOpen(true)}>
            {c.mode === 'REAL' ? 'Go back to simulated' : 'Switch to the real Tally'}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            offline="pause"
            className="text-rose-700"
            busy={busy === 'disable'}
            busyLabel="Disabling…"
            onClick={() =>
              void act(
                'disable',
                { title: `Disable the connection to ${c.tallyCompanyName}?`, message: 'Nothing goes to Tally or is read from it until this company is paired again. The setup above starts afresh, and this pairing moves to Earlier pairings.', confirmLabel: 'Disable', tone: 'danger' },
                'Connection disabled. Pair again from the setup above when you are ready.',
              )
            }
          >
            <Power className="h-4 w-4" /> Disable
          </Button>
        </div>
      )}
      {modeOpen && <ModeDialog c={c} onClose={() => setModeOpen(false)} />}
    </li>
  );
}

const Fact = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex gap-2">
    <dt className="shrink-0 font-semibold">{label}:</dt>
    <dd className="min-w-0 break-words">{children}</dd>
  </div>
);

function ModeDialog({ c, onClose }: { c: ApiTallyConnection; onClose: () => void }) {
  const tally = useTallyActions();
  const to = c.mode === 'REAL' ? 'SIMULATED' : 'REAL';
  const [start, setStart] = useState(businessToday());
  const save = useAppMutation((v: { start: string }) => tally.setConnectionMode(c.id, to, v.start), { quietError: true });
  const id = useId();
  return (
    <Dialog
      open
      title={to === 'REAL' ? 'Switch to the real Tally?' : 'Go back to simulated?'}
      subtitle={to === 'REAL' ? 'Documents made from the sync start on go to the real Tally. What was sent in the simulation is not sent again by itself.' : 'Nothing reaches the real Tally any more.'}
      onClose={onClose}
      dismissible={!save.isPending}
      footer={
        <>
          <Button variant="secondary" offline="ok" disabled={save.isPending} onClick={onClose}>
            Cancel
          </Button>
          <Button offline="pause" disabled={!start} busy={save.isPending} busyLabel="Switching…" onClick={() => save.mutate({ start }, { onSuccess: () => (toast.success(to === 'REAL' ? 'This company now goes to the real Tally.' : 'This company is simulated again.'), onClose()) })}>
            {to === 'REAL' ? 'Switch' : 'Go back'}
          </Button>
        </>
      }
    >
      <ErrorBox error={save.error ? refusal(save.error) : null} />
      <label className="label" htmlFor={id}>
        New sync start, today or later
      </label>
      <DateField id={id} value={start} onChange={setStart} />
      <p className="mt-1 text-xs text-slate-600">{syncStartLine(start, to === 'REAL' ? 'the real Tally' : 'the simulated Tally')}</p>
    </Dialog>
  );
}
