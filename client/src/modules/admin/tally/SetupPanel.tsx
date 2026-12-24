// Tally sync → Connections, the guided setup of a Tally PC (0.2.0 step 3-4, TALLY-CONNECTOR section 4): one flow in place of the
// scattered steps. 1 the external app (chosen, or made here with its one-time code), 2 its enrolment on the PC (the installer's
// command; watched until auth holds its key), 3 the pairing, 4 the connector's first hello (a pairing never heard is waited for here,
// never raised as lost), 5 the checks: this book's names against Tally's voucher types, ledgers and groups as last read, read again
// on request through the connector's fixed read templates (read only). GET /tally/setup, POST /tally/setup/check.
// 14 Dec 2026 (live pairing): the app chosen before a pairing is let go once paired, so a disabled pairing leaves a fresh start (no
// old app or enrol command); the pairing opens on Real Tally with this book's enrolled connector app when it has one (pairDefaults);
// and step 5 never calls a name missing from a read made before the current pairing (checkShown), and says when each list was read.
import { CheckCircle2, Circle, Clock, Link2, MinusCircle, Plus, RefreshCw } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { ApiExternalApp } from '../../../api/externalApps';
import type { ApiSetupCheck, ApiTallySetup, SetupStepKey } from '../../../api/tallyAdmin';
import { DESK_ACCESS } from '../../../auth/deskAccess';
import { useSession } from '../../../auth/session';
import { Disclosure } from '../../../components/Disclosure';
import { LoadFailed } from '../../../components/messages';
import { Badge, Button, DateField, Dialog, ErrorBox, Segmented, Select, SkeletonTable, Table, TableScroll, TBody, TD, TH, THead, TR, type Tone } from '../../../components/ui';
import { useActor } from '../../../hooks/useActor';
import { useAction } from '../../../hooks/useApi';
import { useAppMutation } from '../../../hooks/useAppMutation';
import { useExternalAppPage } from '../../../hooks/useExternalApps';
import { setupWaits, useTallySetup } from '../../../hooks/useTally';
import { useTallyActions } from '../../../hooks/useTallyActions';
import { businessToday, formatBusinessDate, formatInstant } from '../../../lib/time';
import { toast } from '../../../store/toast';
import { NewApp } from '../NewExternalApp';
import { Panel } from './parts';

/** The service's words where they name a field of the request. */
export function refusal(e: Error): Error {
  const code = (e as { code?: string }).code;
  if (code === 'INVALID_CLIENT_ID') return new Error('That is not a connector id. Copy it from the External apps screen.');
  if (code === 'CLIENT_REQUIRED') return new Error('A real Tally needs the id of the connector on the Tally PC.');
  // 0.2.0 step 3-4: a pairing names an app auth holds, of the Tally connector type, not disabled, allowed this book
  if (code === 'EXTERNAL_APP_NOT_FOUND') return new Error('No Tally connector app has that id. Choose one from External apps.');
  if (code === 'EXTERNAL_APP_DISABLED') return new Error('That app is disabled on External apps: enable it, or choose another.');
  if (code === 'EXTERNAL_APP_COMPANY_NOT_ALLOWED') return new Error('That app may not work in this book: add the book to it on External apps.');
  return e;
}

const STEP_TITLE: Record<SetupStepKey, string> = {
  APP: 'The external app of this Tally PC',
  ENROL: 'Install and enrol the connector on the PC',
  PAIR: 'Pair this company with its company in Tally',
  HELLO: 'The connector’s first hello',
  CHECKS: 'This book’s names in Tally',
};
const CHECK_STATE: Record<ApiSetupCheck['state'], { label: string; tone: Tone }> = { OK: { label: 'Found', tone: 'emerald' }, MISSING: { label: 'Missing', tone: 'rose' }, NOT_READ: { label: 'Not read yet', tone: 'amber' } };
/** A check of the connection itself (the app, the company), not of a name in Tally's lists: its result is said in its own words. */
const ofConnection = (r: Pick<ApiSetupCheck, 'area'>) => r.area === 'APP' || r.area === 'COMPANY';
const CONNECTION_STATE: Record<ApiSetupCheck['state'], string> = { OK: 'OK', MISSING: 'Needs fixing', NOT_READ: 'Not known yet' };
const CONNECTION_CHECK: Record<string, string> = {
  'app.found': 'Connector app',
  'app.active': 'Connector enrolled',
  'app.company': 'App may use this book',
  'company.paired': 'Company paired',
  'company.mapping': 'Company name matches',
  'company.open': 'Company open in Tally',
};
const AREA: Record<ApiSetupCheck['area'], string> = { APP: 'App', COMPANY: 'Company', VOUCHER_TYPE: 'Voucher type', LEDGER: 'Ledger', GROUP: 'Group' };
const ORDER = { MISSING: 0, STALE: 1, NOT_READ: 1, OK: 2 } as const;

/** What a row checks: two rows can hold the same name (the company's name matching, and the company being open: 15 Dec 2026). */
export const checkTitle = (r: Pick<ApiSetupCheck, 'area' | 'key'>): string => CONNECTION_CHECK[r.key] ?? AREA[r.area];

/** A list read before the current pairing was made: its names say nothing sure of the Tally paired now. */
export function readBeforePairing(readAt: string | null | undefined, pairedAt: string | null | undefined): boolean {
  return !!readAt && !!pairedAt && Date.parse(readAt) < Date.parse(pairedAt);
}

/** A check as step 5 shows it. A name missing from a list read before this pairing is "not read since pairing", never "Missing". */
export function checkShown(r: ApiSetupCheck, s: Pick<ApiTallySetup, 'lists' | 'connection'>): { state: keyof typeof ORDER; label: string; tone: Tone } {
  if (ofConnection(r)) return { state: r.state, label: CONNECTION_STATE[r.state], tone: CHECK_STATE[r.state].tone };
  const list = r.area === 'VOUCHER_TYPE' ? s.lists.types : r.area === 'LEDGER' || r.area === 'GROUP' ? s.lists.masters : null;
  // No name at all (a voucher type not mapped, a way of paying with no bank) is the app's own gap, whatever Tally's list says
  if (r.state === 'MISSING' && r.name !== null && list && readBeforePairing(list.readAt, s.connection?.createdAt)) return { state: 'STALE', label: list.reading ? 'Being read again' : 'Not read since pairing', tone: 'amber' };
  return { state: r.state, ...CHECK_STATE[r.state] };
}

/** The connection's own checks that are not OK, named apart from the names: nothing is to be made in Tally for them. Null when all are OK. */
export function connectionLine(checks: readonly Pick<ApiSetupCheck, 'area' | 'key' | 'state'>[]): string | null {
  const open = checks.filter((r) => ofConnection(r) && r.state !== 'OK').map(checkTitle);
  return open.length === 0 ? null : `Check the connection first: ${open.join(', ')}.`;
}

/** Step 5's line: found, missing (from a read of this pairing only) and still to read (never read, or read before this pairing). */
export function checksLine(shown: readonly { state: keyof typeof ORDER }[]): string {
  const n = (k: keyof typeof ORDER) => shown.filter((x) => x.state === k).length;
  const [ok, missing, toRead] = [n('OK'), n('MISSING'), n('NOT_READ') + n('STALE')];
  if (missing === 0 && toRead === 0) return 'Every name this book sends is in Tally.';
  return `${ok} found, ${missing} missing, ${toRead} not read yet.${missing > 0 ? ' Make what is missing in Tally, or choose or change the name under Names.' : ''}`;
}

/** When a list of Tally's was read, and whether a new read runs or stopped: "Ledgers and groups: read 11 Dec, 4:10 pm, before this pairing; a new read is running". */
export function listLine(what: string, l: ApiTallySetup['lists']['masters'], pairedAt: string | null | undefined): string {
  const read = l.readAt ? `read ${formatInstant(l.readAt)}${readBeforePairing(l.readAt, pairedAt) ? ', before this pairing' : ''}` : 'not read yet';
  if (l.parked) return `${what}: ${read}; the new read stopped${l.error ? ` (${l.error})` : ''}: resume it on the Pull tab`;
  return `${what}: ${read}${l.reading ? '; a new read is running' : ''}`;
}

/** The sync start said plainly, under its date field. */
export function syncStartLine(date: string, where = 'Tally'): string {
  if (!date) return 'Choose the date sync starts from.';
  return `Documents made on or after ${formatBusinessDate(date)} go to ${where}. Documents made before it are not sent.`;
}

type AppRow = Pick<ApiExternalApp, 'clientId' | 'type' | 'status' | 'companies' | 'activeKeys' | 'lastTokenAt' | 'createdAt'>;
/** A Tally connector app this book may use whose connector on the PC holds its key (enrolled), as the setup's step 2 judges it. */
const enrolledFor = (a: AppRow, book: string | null) => a.type === 'TALLY_CONNECTOR' && a.status === 'ACTIVE' && a.activeKeys > 0 && !!book && a.companies.includes(book);

/**
 * How the pairing opens: the app chosen on step 1 on Real Tally; else this book's enrolled Tally connector app (the one that signed in
 * last, then the newest) on Real Tally; else Simulated with no app (14 Dec 2026: it opened on either, by what was chosen earlier).
 */
export function pairDefaults(chosen: string | null | undefined, apps: readonly AppRow[] | undefined, book: string | null): { mode: 'SIMULATED' | 'REAL'; clientId: string | null } {
  if (chosen) return { mode: 'REAL', clientId: chosen };
  const newest = (a: AppRow) => a.lastTokenAt ?? a.createdAt;
  const app = (apps ?? []).filter((a) => enrolledFor(a, book)).sort((a, b) => newest(b).localeCompare(newest(a)))[0];
  return app ? { mode: 'REAL', clientId: app.clientId } : { mode: 'SIMULATED', clientId: null };
}

/** The step that waits for a person or the PC now: the first one neither done nor skipped. */
export function currentStep(s: Pick<ApiTallySetup, 'steps'>): SetupStepKey | null {
  return s.steps.find((x) => !x.done && !x.skipped)?.key ?? null;
}

/** Every step done or not needed, and nothing being watched: the steps fold to one line (18 Dec 2026). */
export function setupFinished(s: ApiTallySetup): boolean {
  return s.steps.length > 0 && currentStep(s) === null && !setupWaits(s);
}

export function SetupPanel() {
  // The app chosen (or just made) before a pairing: its enrolment is watched. Once paired, the pairing's own app is shown.
  const [chosen, setChosen] = useState<string | null>(null);
  const setup = useTallySetup(chosen);
  const s = setup.data;
  // Once paired, the service shows the pairing's own app: the choice made before it is let go here, so that when the pairing is
  // disabled the first two steps start afresh, not on that app and its enrol command (14 Dec 2026)
  if (s?.connection && chosen !== null) setChosen(null);
  const now = s ? currentStep(s) : null;
  return (
    <Panel title="Set up the Tally PC" action={s && setupWaits(s) ? <span className="text-xs text-slate-500">Looks again by itself while it waits</span> : undefined}>
      {setup.error && !s ? (
        <LoadFailed error={setup.error} onRetry={setup.refetch} what="the setup" />
      ) : !s ? (
        <SkeletonTable columns={2} rows={5} tableOnly label="Loading the setup…" />
      ) : (
        (() => {
          const steps = (
            <ol className="space-y-3">
              {s.steps.map((step, i) => (
                <Step key={step.key} n={i + 1} title={STEP_TITLE[step.key]} done={step.done} skipped={step.skipped} current={now === step.key}>
                  {step.key === 'APP' && <AppStep s={s} chosen={chosen} onChoose={setChosen} />}
                  {step.key === 'ENROL' && <EnrolStep s={s} />}
                  {step.key === 'PAIR' && <PairStep s={s} />}
                  {step.key === 'HELLO' && <HelloStep s={s} />}
                  {step.key === 'CHECKS' && <ChecksStep s={s} />}
                </Step>
              ))}
            </ol>
          );
          // 18 Dec 2026: with every step done, the five cards filled the first screen and the pairing's card (what is looked at
          // most) came far below; folded then, one line that says so, opened to read the checks again or see a step
          if (!setupFinished(s)) return steps;
          return (
            <Disclosure
              summary={
                <span className="flex items-center gap-2">
                  <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" aria-hidden />
                  <span>All {s.steps.length} steps are done. Show them</span>
                </span>
              }
              summaryClassName="text-sm font-semibold text-slate-700"
              panelClassName="pt-3"
            >
              {steps}
            </Disclosure>
          );
        })()
      )}
    </Panel>
  );
}

function Step({ n, title, done, skipped, current, children }: { n: number; title: string; done: boolean; skipped: boolean; current: boolean; children: ReactNode }) {
  const Icon = done ? CheckCircle2 : skipped ? MinusCircle : current ? Clock : Circle;
  return (
    <li className={`rounded-xl border p-3 ${current ? 'border-brand-300 bg-brand-50/40' : 'border-slate-200'}`} aria-current={current ? 'step' : undefined}>
      <div className="flex items-center gap-2">
        <Icon className={`h-5 w-5 shrink-0 ${done ? 'text-emerald-600' : current ? 'text-brand-700' : 'text-slate-400'}`} aria-hidden />
        <span className="font-semibold text-slate-900">
          {n}. {title}
        </span>
        <span className="sr-only">{done ? '(done)' : skipped ? '(not needed)' : current ? '(next)' : '(later)'}</span>
        {skipped && <Badge>Not needed</Badge>}
      </div>
      {/* Indented under the title from 640 px; on a phone the step's text keeps the whole width */}
      <div className="mt-2 min-w-0 text-sm text-slate-700 sm:pl-7">{children}</div>
    </li>
  );
}

function AppStep({ s, chosen, onChoose }: { s: ApiTallySetup; chosen: string | null; onChoose: (id: string | null) => void }) {
  const { can } = useActor();
  const mayApps = can(DESK_ACCESS.externalApps);
  const apps = useExternalAppPage({ page: 1, limit: 100 }, mayApps && !s.connection);
  const [making, setMaking] = useState(false);
  const [typed, setTyped] = useState('');
  const id = useId();
  const a = s.app;
  if (s.connection && !s.connection.clientId) return <p>A simulated pairing needs no app. A real Tally is paired with the app of its PC.</p>;
  const facts = a && (
    <p className="mt-1">
      {!a.read
        ? 'The app could not be read from the sign-in service just now.'
        : !a.found
          ? 'No app has that id.'
          : a.type !== 'TALLY_CONNECTOR'
            ? 'That app is not a Tally connector.'
            : a.status === 'DISABLED'
              ? 'That app is disabled on External apps.'
              : !a.mayUseCompany
                ? 'That app may not work in this book: add the book to it on External apps.'
                : `Ready for this book (${a.companies?.join(', ') ?? ''}).`}
    </p>
  );
  if (s.connection)
    return (
      <>
        <p>
          Paired with the app <span className="break-all font-mono text-xs">{s.connection.clientId}</span>.
        </p>
        {facts}
      </>
    );
  const options = (apps.data?.rows ?? []).filter((x) => x.type === 'TALLY_CONNECTOR' && x.status !== 'DISABLED').map((x) => ({ value: x.clientId, label: `${x.name} (${x.companies.join(', ')})` }));
  return (
    <>
      <p>Each Tally PC has its own app on External apps: the connector signs in with it.</p>
      <div className="mt-2 flex flex-wrap items-end gap-2">
        {/* Full width on a phone (16rem did not fit beside the step's indent at 375 px), beside New app from 640 px */}
        <div className="w-full min-w-0 sm:w-auto sm:min-w-[16rem] sm:flex-1">
          <label className="label" htmlFor={id}>
            App
          </label>
          {mayApps ? (
            <Select id={id} value={chosen ?? ''} onChange={(v) => onChoose(v || null)} options={[{ value: '', label: 'Choose the app' }, ...options]} />
          ) : (
            <input id={id} className="input font-mono" maxLength={100} placeholder="The id from External apps" value={typed} onChange={(e) => setTyped(e.target.value)} onBlur={() => onChoose(typed.trim() || null)} />
          )}
        </div>
        {mayApps && (
          <Button size="sm" variant="secondary" offline="pause" onClick={() => setMaking(true)}>
            <Plus className="h-4 w-4" /> New app
          </Button>
        )}
      </div>
      {!mayApps && <p className="mt-1 text-xs text-slate-600">Someone who manages External apps makes the app and gives you its id.</p>}
      {facts}
      {making && <NewApp onMade={(clientId) => onChoose(clientId)} onClose={() => setMaking(false)} />}
    </>
  );
}

function EnrolStep({ s }: { s: ApiTallySetup }) {
  const a = s.app;
  if (s.connection && !s.connection.clientId) return null;
  if (!a?.found) return <p>Once the app is chosen, its installer runs on the Tally PC.</p>;
  if (a.enrolled)
    return (
      <p>
        The connector on the PC holds its key ({a.activeKeys} active{a.activeKeys === 1 ? '' : ', retire the older on External apps once rotate-key is done'}).
      </p>
    );
  return (
    <>
      <p>On the Tally PC, run the enrolment with the app’s id and its one-time code (shown once when the app was made):</p>
      <pre className="mt-2 overflow-x-auto rounded-lg bg-slate-50 p-2 text-xs ring-1 ring-inset ring-slate-200">
        {`docker compose run --rm connector enroll --client-id ${a.clientId} --code -\n# or, with Node on the PC:\nnode dist/src/main.js enroll --config config.json --client-id ${a.clientId} --code -`}
      </pre>
      <p className="mt-1 text-xs text-slate-600">
        Waiting for the PC: this step is done once the sign-in service holds the app’s key. A code that expired needs a new app.{' '}
        <Link className="font-semibold text-brand-700 hover:underline" to="/admin/settings/external-apps">
          External apps
        </Link>
      </p>
    </>
  );
}

function PairStep({ s }: { s: ApiTallySetup }) {
  const [open, setOpen] = useState(false);
  const c = s.connection;
  if (c)
    return (
      <p>
        Paired with <span className="font-semibold">{c.tallyCompanyName}</span> ({c.mode === 'REAL' ? 'real Tally' : 'simulated'}) {formatInstant(c.createdAt)}. Its card is below.
      </p>
    );
  const ready = !s.app || (s.app.found && s.app.mayUseCompany && s.app.status !== 'DISABLED');
  return (
    <>
      <p>Name this company’s company in Tally and the date sync starts from. Simulated needs no PC.</p>
      <Button className="mt-2" size="sm" offline="pause" disabled={!ready} onClick={() => setOpen(true)}>
        <Link2 className="h-4 w-4" /> Pair with Tally
      </Button>
      {open && <PairDialog clientId={s.app?.clientId ?? null} onClose={() => setOpen(false)} />}
    </>
  );
}

function HelloStep({ s }: { s: ApiTallySetup }) {
  const k = s.connector;
  if (!s.connection) return <p>After the pairing, start the connector on the PC: it says hello within a minute.</p>;
  if (!k.heard)
    return (
      <p>
        Waiting for the connector{k.waitingSince ? ` since ${formatInstant(k.waitingSince)}` : ''}. Start it on the Tally PC (it runs with the run command, or as the container). A
        pairing never heard is waited for here, not raised as lost.
      </p>
    );
  return (
    <>
      <p>
        Heard {k.lastHelloAt ? formatInstant(k.lastHelloAt) : ''}
        {k.version ? `, version ${k.version}` : ''}.{' '}
        {k.update?.state === 'REQUIRED' && <Badge tone="rose">Update required</Badge>}
        {k.update?.state === 'AVAILABLE' && <Badge tone="blue">Update available</Badge>}
      </p>
      {k.update && k.update.state !== 'CURRENT' && <p className="mt-1">{k.update.text}</p>}
    </>
  );
}

function ChecksStep({ s }: { s: ApiTallySetup }) {
  const tally = useTallyActions();
  const check = useAction(() => tally.checkSetup());
  const rows = s.checks.map((r) => ({ r, shown: checkShown(r, s) })).sort((a, b) => ORDER[a.shown.state] - ORDER[b.shown.state]);
  const connection = s.connection ? connectionLine(s.checks) : null;
  const { masters, types } = s.lists;
  const pairedAt = s.connection?.createdAt;
  const stale = rows.some((x) => x.shown.state === 'STALE');
  const reading = masters.reading || types.reading;
  return (
    <>
      {connection && <p className="font-medium text-slate-900">{connection}</p>}
      <p>{checksLine(rows.filter((x) => !ofConnection(x.r)).map((x) => x.shown))}</p>
      <p className="mt-1 text-xs text-slate-600">
        {listLine('Voucher types', types, pairedAt)}. {listLine('Ledgers and groups', masters, pairedAt)}.
      </p>
      {stale && (
        <p className="mt-1 text-xs text-amber-800">
          {reading ? 'Names read before this pairing are not called missing: the new read checks them.' : 'Names read before this pairing are not called missing. Read Tally’s lists again to check them against the Tally paired now.'}
        </p>
      )}
      {!s.ownersRead && <p className="mt-1 text-xs text-amber-800">The settings’ ledgers and the banks could not be read just now: they are left out until they can be.</p>}
      {s.connection && (
        <Button
          className="mt-2"
          size="sm"
          variant="secondary"
          offline="pause"
          busy={check.isPending}
          busyLabel="Asking…"
          onClick={() =>
            check.mutate(undefined, {
              onSuccess: (r) => toast.success(r.asked.types || r.asked.masters ? 'Asked: the connector reads Tally’s lists (read only), the checks follow.' : 'Already asked: the connector is reading them.'),
            })
          }
        >
          <RefreshCw className="h-4 w-4" /> Read Tally’s lists again
        </Button>
      )}
      {rows.length > 0 && (
        <TableScroll label="The setup checks" className="mt-2">
          <Table className="min-w-[36rem]">
            <THead>
              <TH>What is checked</TH>
              <TH>Name</TH>
              <TH>Result</TH>
            </THead>
            <TBody>
              {rows.map(({ r, shown }) => (
                <TR key={`${r.area}:${r.key}`}>
                  <TD>{checkTitle(r)}</TD>
                  <TD>
                    {r.name && <span className="block font-medium text-slate-900">{r.name}</span>}
                    {/* The service's words say "missing"; for a read before this pairing that is not known, so they are left out. A name found needs no words */}
                    {shown.state !== 'STALE' && (shown.state !== 'OK' || ofConnection(r)) && <span className="block text-xs text-slate-600">{r.text}</span>}
                  </TD>
                  <TD>
                    <Badge tone={shown.tone}>{shown.label}</Badge>
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </TableScroll>
      )}
    </>
  );
}

/** The shape of Tally's own id of a company, as tally-sync checks it. A company's name typed there would stop everything. */
export const TALLY_COMPANY_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/**
 * The pairing (the guided setup's third step): on Real Tally with the app chosen on the first step, else with this book's enrolled
 * Tally connector app, else on Simulated (pairDefaults). What the person picks wins; until then it follows the apps as they load.
 */
export function PairDialog({ onClose, clientId }: { onClose: () => void; clientId?: string | null }) {
  const { can } = useActor();
  const book = useSession((s) => s.activeCompany);
  const mayApps = can(DESK_ACCESS.externalApps);
  const apps = useExternalAppPage({ page: 1, limit: 100 }, mayApps);
  const tally = useTallyActions();
  const auto = pairDefaults(clientId, apps.data?.rows, book);
  const [pickedMode, setMode] = useState<'SIMULATED' | 'REAL' | null>(null);
  const [pickedClient, setClient] = useState<string | null>(null);
  const mode = pickedMode ?? auto.mode;
  const client = pickedClient ?? auto.clientId ?? '';
  const [company, setCompany] = useState('');
  const [guid, setGuid] = useState('');
  const [start, setStart] = useState(businessToday());
  const save = useAppMutation(tally.createConnection, { quietError: true });
  const id = useId();
  const guidWrong = !!guid.trim() && !TALLY_COMPANY_ID.test(guid.trim());
  const ready = !!start && !guidWrong && (mode === 'SIMULATED' || !!client.trim());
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
      dirty={pickedClient !== null || !!company || !!guid}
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
        <p className="text-xs text-slate-600">
          {mode === 'REAL' ? 'The connector on the Tally PC writes into this Tally company.' : 'Nothing reaches a real Tally: use it to try the flow. You can switch to the real Tally later.'}
          {mode === 'REAL' && auto.clientId && client === auto.clientId && !clientId ? ' This book’s enrolled connector app is chosen.' : ''}
        </p>
        <div>
          <label className="label" htmlFor={`${id}-client`}>
            Connector on the Tally PC {mode === 'SIMULATED' && <span className="font-normal text-slate-500">(not needed for simulated)</span>}
          </label>
          {mayApps ? (
            <Select
              id={`${id}-client`}
              value={client}
              onChange={setClient}
              options={[
                { value: '', label: 'None' },
                ...(apps.data?.rows ?? [])
                  .filter((a) => a.type === 'TALLY_CONNECTOR' && a.status !== 'DISABLED')
                  .map((a) => ({ value: a.clientId, label: `${a.name} (${a.companies.join(', ')})${enrolledFor(a, book) ? ', enrolled' : a.activeKeys > 0 ? '' : ', not enrolled yet'}` })),
              ]}
            />
          ) : (
            <input id={`${id}-client`} className="input" maxLength={100} placeholder="The id from External apps" value={client} onChange={(e) => setClient(e.target.value)} />
          )}
          {mayApps && apps.data && apps.data.rows.length === 0 && (
            <p className="mt-1 text-xs text-slate-600">
              None yet: make one on the setup’s first step, or under{' '}
              <Link className="font-semibold text-brand-700 hover:underline" to="/admin/settings/external-apps">
                External apps
              </Link>
              .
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
            Tally’s id of that company <span className="font-normal text-slate-500">(leave empty)</span>
          </label>
          <input id={`${id}-guid`} className="input font-mono" maxLength={100} value={guid} aria-invalid={guidWrong || undefined} aria-describedby={`${id}-guid-hint`} onChange={(e) => setGuid(e.target.value)} />
          <p id={`${id}-guid-hint`} className={`mt-1 text-xs ${guidWrong ? 'text-rose-700' : 'text-slate-600'}`}>
            {guidWrong
              ? 'This is not an id of Tally’s, which looks like fdf6aa3e-1111-2222-3333-0d4092966cd1. The company’s name goes in the box above. Leave this one empty.'
              : 'The connector learns it from Tally by itself. Fill it only when you were asked to.'}
          </p>
        </div>
        <div>
          <label className="label" htmlFor={`${id}-start`}>
            Sync start
          </label>
          <DateField id={`${id}-start`} value={start} onChange={setStart} />
          <p className="mt-1 text-xs text-slate-600">{syncStartLine(start, mode === 'REAL' ? 'Tally' : 'the simulated Tally')}</p>
        </div>
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}
