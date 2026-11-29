// Tally sync → Connections: this book's pairing with its Tally, with the agent's own words of a Tally that does not answer; resuming
// after Tally stopped twice, releasing after a backup was restored, disabling, the mode, and pairing anew. Each needs a note.
import { Link2, Play, Power, RotateCcw } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { ApiTallyConnection } from '../../../api/tallyAdmin';
import { DESK_ACCESS } from '../../../auth/deskAccess';
import { LoadFailed } from '../../../components/messages';
import { Badge, Button, DateField, Dialog, EmptyState, ErrorBox, ResultsRegion, Segmented, Select, SkeletonTable } from '../../../components/ui';
import { useActor } from '../../../hooks/useActor';
import { useAction } from '../../../hooks/useApi';
import { useAppMutation } from '../../../hooks/useAppMutation';
import { useExternalAppPage } from '../../../hooks/useExternalApps';
import { useKeysetPages } from '../../../hooks/useKeysetPages';
import { useTallyConnections } from '../../../hooks/useTally';
import { useTallyActions } from '../../../hooks/useTallyActions';
import { businessDateOf, businessToday, formatBusinessDate, formatInstant } from '../../../lib/time';
import { askNote } from '../../../store/noteDialog';
import { toast } from '../../../store/toast';
import { CursorBar, Dot, pageOf, Panel, useCursorList } from './parts';

/** The service's words where they name a field of the request. */
function refusal(e: Error): Error {
  const code = (e as { code?: string }).code;
  if (code === 'INVALID_CLIENT_ID') return new Error('The connector’s id starts with ext_ and has letters and digits only. It is on the External apps screen.');
  if (code === 'CLIENT_REQUIRED') return new Error('A real Tally needs the id of the connector on the Tally PC.');
  return e;
}

export function ConnectionsPanel() {
  const pages = useKeysetPages('connections', 10);
  const list = useCursorList(pages, useTallyConnections(pageOf(pages)));
  const [pairing, setPairing] = useState(false);
  const active = list.rows.some((c) => c.status === 'ACTIVE');
  return (
    <Panel
      title="Connections"
      action={
        list.data &&
        !active &&
        pages.page === 1 && (
          <Button size="sm" offline="pause" onClick={() => setPairing(true)}>
            <Link2 className="h-4 w-4" /> Pair with Tally
          </Button>
        )
      }
    >
      <ResultsRegion aria-busy={list.isFetching || undefined}>
        {list.error && !list.data ? (
          <LoadFailed error={list.error} onRetry={list.refetch} what="the connections" />
        ) : list.isLoading ? (
          <SkeletonTable columns={3} rows={3} tableOnly label="Loading the connections…" />
        ) : list.rows.length === 0 ? (
          <EmptyState compact icon={Link2} title="Not paired with Tally" hint="Pair this company with its company in Tally to begin." />
        ) : (
          <ul className="space-y-3">
            {list.rows.map((c) => (
              <ConnectionCard key={c.id} c={c} />
            ))}
          </ul>
        )}
        <CursorBar pages={pages} rows={list.rows.length} nextCursor={list.nextCursor} noun="connections" loading={list.isFetching} />
      </ResultsRegion>
      {pairing && <PairDialog onClose={() => setPairing(false)} />}
    </Panel>
  );
}

function ConnectionCard({ c }: { c: ApiTallyConnection }) {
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
      </div>
      {!off && (
        <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1">
          <Dot ok={c.tallyReachable} label={c.tallyReachable ? `Tally answers${c.tallyVersion ? ` (${c.tallyVersion})` : ''}` : 'Tally does not answer'} />
          <Dot ok={c.companyOpen} label={c.companyOpen ? 'Company open' : 'Company not open'} />
          {c.backup && <Dot ok={false} warn label="Backup running" />}
        </div>
      )}
      {/* While Tally does not answer, the connector says why here: an error window to look for, for example */}
      {!off && !c.tallyReachable && c.tallyVersion && <p className="mt-2 rounded-lg bg-slate-50 p-2 text-sm text-slate-700">The connector says: {c.tallyVersion}</p>}
      <dl className="mt-2 grid grid-cols-1 gap-x-6 gap-y-1 text-xs text-slate-600 sm:grid-cols-2">
        <Fact label="Connector">{c.agentProduct || c.agentVersion ? [c.agentProduct, c.agentVersion].filter(Boolean).join(' ') : 'None yet'}</Fact>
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
            onClick={() => void act('disable', { title: `Disable the connection to ${c.tallyCompanyName}?`, message: 'Nothing goes to Tally or is read from it until this company is paired again.', confirmLabel: 'Disable', tone: 'danger' }, 'Connection disabled.')}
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
    </Dialog>
  );
}

function PairDialog({ onClose }: { onClose: () => void }) {
  const { can } = useActor();
  const mayApps = can(DESK_ACCESS.externalApps);
  const apps = useExternalAppPage({ page: 1, limit: 100 }, mayApps);
  const tally = useTallyActions();
  const [mode, setMode] = useState<'SIMULATED' | 'REAL'>('SIMULATED');
  const [client, setClient] = useState('');
  const [company, setCompany] = useState('');
  const [guid, setGuid] = useState('');
  const [start, setStart] = useState(businessToday());
  const save = useAppMutation(tally.createConnection, { quietError: true });
  const id = useId();
  const ready = !!start && (mode === 'SIMULATED' || !!client.trim());
  const submit = () =>
    ready &&
    save.mutate(
      { mode, clientId: client.trim() || null, tallyCompanyName: company.trim() || undefined, tallyCompanyGuid: guid.trim() || null, syncStart: start },
      { onSuccess: (c) => (toast.success(`Paired with ${c.tallyCompanyName}.`), onClose()) },
    );
  return (
    <Dialog
      open
      title="Pair with Tally"
      onClose={onClose}
      dirty={!!client || !!company || !!guid}
      dismissible={!save.isPending}
      footer={
        <>
          <Button variant="secondary" offline="ok" disabled={save.isPending} onClick={onClose}>
            Cancel
          </Button>
          <Button offline="pause" disabled={!ready} busy={save.isPending} busyLabel="Pairing…" onClick={submit}>
            Pair
          </Button>
        </>
      }
    >
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <ErrorBox error={save.error ? refusal(save.error) : null} />
        <Segmented<'SIMULATED' | 'REAL'>
          ariaLabel="Mode"
          value={mode}
          onChange={setMode}
          options={[
            { value: 'SIMULATED', label: 'Simulated' },
            { value: 'REAL', label: 'Real Tally' },
          ]}
        />
        <div>
          <label className="label" htmlFor={`${id}-client`}>
            Connector on the Tally PC {mode === 'SIMULATED' && <span className="font-normal text-slate-500">(not needed for simulated)</span>}
          </label>
          {mayApps ? (
            <Select id={`${id}-client`} value={client} onChange={setClient} options={[{ value: '', label: 'None' }, ...(apps.data?.rows ?? []).filter((a) => a.status !== 'DISABLED').map((a) => ({ value: a.clientId, label: `${a.name} (${a.companies.join(', ')})` }))]} />
          ) : (
            <input id={`${id}-client`} className="input" maxLength={100} placeholder="ext_" value={client} onChange={(e) => setClient(e.target.value)} />
          )}
          {mayApps && apps.data && apps.data.rows.length === 0 && (
            <p className="mt-1 text-xs text-slate-600">
              None yet: make one under <Link className="font-semibold text-brand-700 hover:underline" to="/admin/settings/external-apps">External apps</Link>.
            </p>
          )}
        </div>
        <div>
          <label className="label" htmlFor={`${id}-company`}>
            Company in Tally <span className="font-normal text-slate-500">(empty: as under Names)</span>
          </label>
          <input id={`${id}-company`} className="input" maxLength={200} value={company} onChange={(e) => setCompany(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor={`${id}-guid`}>
            Tally’s id of that company <span className="font-normal text-slate-500">(optional)</span>
          </label>
          <input id={`${id}-guid`} className="input font-mono" maxLength={100} value={guid} onChange={(e) => setGuid(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor={`${id}-start`}>
            Sync start
          </label>
          <DateField id={`${id}-start`} value={start} onChange={setStart} />
          <p className="mt-1 text-xs text-slate-600">Only documents made on or after this date go to Tally.</p>
        </div>
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}
