// Rules & settings → External apps (release 0.1.0, P6b): the Tally connector of each Tally PC, as auth keeps it. A new app is shown its
// one-time code for the installer, once. Disabled, enabled, its sign-ins ended, a key retired (auth:external_client_manage).
import { Copy, KeyRound, Plus, Power, RotateCcw } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { EXTERNAL_APP_TYPES, type ApiExternalApp, type ApiExternalAppCreated } from '../../api/externalApps';
import { useSession } from '../../auth/session';
import { GuideLink } from '../../components/GuideLink';
import { FilteredEmpty } from '../../components/FilteredEmpty';
import { LoadFailed } from '../../components/messages';
import { SearchFilterBar } from '../../components/SearchFilterBar';
import { oneOf, useListFilters } from '../../hooks/useListFilters';
import { Badge, Button, Dialog, ErrorBox, Pagination, ResultsRegion, SectionTitle, SkeletonForm, SkeletonTable, Table, TableScroll, TBody, TD, TH, THead, TR, confirm, type Tone } from '../../components/ui';
import { useAction } from '../../hooks/useApi';
import { useAppMutation } from '../../hooks/useAppMutation';
import { useExternalApp, useExternalAppActions, useExternalAppPage } from '../../hooks/useExternalApps';
import { usePageState } from '../../hooks/usePager';
import { companyName } from '../../real/companies';
import { formatInstant } from '../../lib/time';
import { toast } from '../../store/toast';
import { SettingsShell } from './SettingsPage';

const STATUS: Record<string, { label: string; tone: Tone }> = { PENDING: { label: 'Waiting for its installer', tone: 'amber' }, ACTIVE: { label: 'Active', tone: 'emerald' }, DISABLED: { label: 'Disabled', tone: 'slate' } };
const StatusOf = ({ app }: { app: ApiExternalApp }) => <Badge tone={STATUS[app.status]?.tone ?? 'slate'}>{STATUS[app.status]?.label ?? app.status}</Badge>;

type Shown = 'ALL' | 'PENDING' | 'ACTIVE' | 'DISABLED';
const STATUSES = ['PENDING', 'ACTIVE', 'DISABLED'] as const satisfies readonly Shown[];

export default function ExternalApps() {
  // The status in the address (27 Nov 2026: in memory before), as chips in the shared bar
  const f = useListFilters({ status: oneOf(STATUSES, 'status') });
  const shown: Shown = f.values.status || 'ALL';
  const pages = usePageState(shown);
  const { data, isLoading, isFetching, error, refetch } = useExternalAppPage({ status: shown === 'ALL' ? undefined : shown, page: pages.page, limit: pages.pageSize });
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const rows = data?.rows ?? [];
  return (
    <SettingsShell
      wide
      subtitle={
        <>
          The programs outside the app that may work with it: the connector on each Tally PC.{' '}
          {/* Web 0.1.0: the seeded guide (support-service) */}
          <GuideLink slug="tally-external-apps">How the Tally connector signs in</GuideLink>
        </>
      }
    >
      <SearchFilterBar
        className="mb-3"
        chips={{
          id: 'status',
          label: 'Status',
          value: f.values.status,
          onChange: (v) => f.set('status', v as (typeof STATUSES)[number] | ''),
          options: [
            { value: 'PENDING', label: 'Waiting' },
            { value: 'ACTIVE', label: 'Active' },
            { value: 'DISABLED', label: 'Disabled' },
          ],
        }}
        count={data ? { total: data.total, capped: data.capped, noun: ['app', 'apps'] } : undefined}
        onClear={f.clear}
        keysName="External apps"
        actions={
          <Button offline="pause" onClick={() => setAdding(true)}>
            <Plus className="h-4 w-4" /> New external app
          </Button>
        }
      />
      <ResultsRegion aria-busy={isFetching || undefined}>
        {error && !data ? (
          <LoadFailed error={error} onRetry={refetch} what="the external apps" />
        ) : isLoading ? (
          <SkeletonTable columns={5} rows={4} tableOnly label="Loading the external apps…" />
        ) : rows.length === 0 ? (
          <FilteredEmpty filtered={shown !== 'ALL'} noun="external apps" onClear={f.clear} empty={{ icon: KeyRound, title: 'No external app', hint: 'Make one for the connector on the Tally PC.' }} />
        ) : (
          <div className="card overflow-hidden">
            <TableScroll label="External apps">
              <Table className="min-w-[46rem]">
                <THead>
                  <TH>App</TH>
                  <TH>Books</TH>
                  <TH>Status</TH>
                  <TH numeric>Keys</TH>
                  <TH>Last signed in</TH>
                  <TH width="7rem" />
                </THead>
                <TBody>
                  {rows.map((a) => (
                    <TR key={a.clientId}>
                      <TD>
                        <span className="font-medium text-slate-900">{a.name}</span>
                        <span className="block text-xs text-slate-600">{a.typeLabel}</span>
                      </TD>
                      <TD>{a.companies.join(', ')}</TD>
                      <TD>
                        <StatusOf app={a} />
                        {a.lockedUntil && <span className="block text-xs text-rose-700">Refused until {formatInstant(a.lockedUntil)}</span>}
                      </TD>
                      <TD numeric>{a.activeKeys}</TD>
                      <TD nowrap>{a.lastTokenAt ? formatInstant(a.lastTokenAt) : 'Never'}</TD>
                      <TD align="right">
                        <Button size="sm" variant="ghost" onClick={() => setOpen(a.clientId)}>
                          Open<span className="sr-only"> {a.name}</span>
                        </Button>
                      </TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </TableScroll>
            <Pagination page={pages.page} pageSize={pages.pageSize} total={data?.total ?? 0} more={data?.capped} onPageChange={pages.setPage} onPageSizeChange={pages.setPageSize} noun="apps" loading={isFetching} />
          </div>
        )}
      </ResultsRegion>
      {open && <AppDialog id={open} onClose={() => setOpen(null)} />}
      {adding && <NewApp onClose={() => setAdding(false)} />}
    </SettingsShell>
  );
}

function AppDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const { data: app, error, refetch } = useExternalApp(id);
  const apps = useExternalAppActions();
  const run = useAction(async (v: { what: 'disable' | 'enable' | 'signins' | 'key'; kid?: string }) => {
    if (v.what === 'disable') await apps.disable(id);
    else if (v.what === 'enable') await apps.enable(id);
    else if (v.what === 'signins') await apps.endSignIns(id);
    else await apps.retireKey(id, v.kid!);
  });
  const busy = run.isPending ? run.variables?.what : undefined;
  const act = async (v: { what: 'disable' | 'enable' | 'signins' | 'key'; kid?: string }, ask: { title: string; message: string; confirmLabel: string }, done: string) => {
    if (await confirm({ ...ask, tone: v.what === 'enable' ? 'primary' : 'warning' })) run.mutate(v, { onSuccess: () => toast.success(done) });
  };
  return (
    <Dialog open size="lg" title={app?.name ?? 'External app'} subtitle={app?.typeLabel} onClose={onClose} dismissible={!run.isPending}>
      {!app && (error ? <LoadFailed error={error} onRetry={refetch} what="this app" /> : <SkeletonForm fields={4} />)}
      {app && (
        <div className="space-y-4">
          <dl className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
            <Fact label="Status">
              <StatusOf app={app} />
            </Fact>
            <Fact label="Id">
              <span className="font-mono text-xs">{app.clientId}</span>
            </Fact>
            <Fact label="Books">{app.companies.map((c) => `${companyName(c)} (${c})`).join(', ')}</Fact>
            <Fact label="Made">{formatInstant(app.createdAt)}</Fact>
            <Fact label="Last signed in">{app.lastTokenAt ? `${formatInstant(app.lastTokenAt)}${app.lastIp ? ` from ${app.lastIp}` : ''}` : 'Never'}</Fact>
            {app.lockedUntil && <Fact label="Refused until">{formatInstant(app.lockedUntil)}</Fact>}
          </dl>
          <GuideLink slug="tally-external-apps">How the Tally connector signs in</GuideLink>
          <div>
            <SectionTitle>Keys</SectionTitle>
            {app.keys.length === 0 ? (
              <p className="text-sm text-slate-500">None yet: the installer brings the first one.</p>
            ) : (
              <ul className="divide-y divide-slate-100 text-sm">
                {app.keys.map((k) => (
                  <li key={k.kid} className="flex flex-wrap items-center gap-2 py-2">
                    <span className="break-all font-mono text-xs">{k.kid}</span>
                    <span className="text-xs text-slate-600">
                      added {formatInstant(k.createdAt)}
                      {k.retiredAt ? `, retired ${formatInstant(k.retiredAt)}` : ''}
                    </span>
                    {!k.retiredAt && (
                      <Button
                        size="sm"
                        variant="ghost"
                        offline="pause"
                        className="ml-auto text-rose-700"
                        busy={busy === 'key' && run.variables?.kid === k.kid}
                        busyLabel="Retiring…"
                        onClick={() => void act({ what: 'key', kid: k.kid }, { title: 'Retire this key?', message: 'The app can no longer sign in with it. With no other key it needs a new installation.', confirmLabel: 'Retire' }, 'Key retired.')}
                      >
                        Retire<span className="sr-only"> key {k.kid}</span>
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {app.status === 'DISABLED' ? (
              <Button size="sm" offline="pause" busy={busy === 'enable'} busyLabel="Enabling…" onClick={() => void act({ what: 'enable' }, { title: `Enable ${app.name}?`, message: 'It can sign in again with its keys.', confirmLabel: 'Enable' }, `${app.name} enabled.`)}>
                <RotateCcw className="h-4 w-4" /> Enable
              </Button>
            ) : (
              <Button
                size="sm"
                variant="secondary"
                offline="pause"
                className="text-rose-700"
                busy={busy === 'disable'}
                busyLabel="Disabling…"
                onClick={() => void act({ what: 'disable' }, { title: `Disable ${app.name}?`, message: 'It stops at once and cannot sign in until it is enabled again. Nothing goes to Tally from it meanwhile.', confirmLabel: 'Disable' }, `${app.name} disabled.`)}
              >
                <Power className="h-4 w-4" /> Disable
              </Button>
            )}
            <Button
              size="sm"
              variant="secondary"
              offline="pause"
              busy={busy === 'signins'}
              busyLabel="Ending…"
              onClick={() => void act({ what: 'signins' }, { title: 'End its open sign-ins?', message: 'What it holds now stops working; it signs in again with its key.', confirmLabel: 'End them' }, 'Its sign-ins are ended.')}
            >
              End its sign-ins
            </Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}

const Fact = ({ label, children }: { label: string; children: ReactNode }) => (
  <div>
    <dt className="text-xs font-semibold text-slate-500">{label}</dt>
    <dd className="mt-0.5 break-words text-slate-800">{children}</dd>
  </div>
);

function NewApp({ onClose }: { onClose: () => void }) {
  const mine = useSession((s) => s.me?.companies) ?? [];
  const active = useSession((s) => s.activeCompany);
  const [name, setName] = useState('');
  const [books, setBooks] = useState<string[]>(active ? [active] : []);
  const [made, setMade] = useState<ApiExternalAppCreated | null>(null);
  const apps = useExternalAppActions();
  const save = useAppMutation(apps.create, { quietError: true });
  const id = useId();
  const ready = name.trim().length > 0 && books.length > 0;
  const submit = () => ready && save.mutate({ type: EXTERNAL_APP_TYPES[0].value, name: name.trim(), companies: books }, { onSuccess: setMade });
  if (made)
    return (
      <Dialog
        open
        title={`${made.name}: the installer’s code`}
        onClose={async () => {
          if (await confirm({ title: 'Close without the code?', message: 'The code is shown this once only. Close when it is in the installer, or written down.', confirmLabel: 'Close' })) onClose();
        }}
        footer={<Button onClick={onClose}>I have the code</Button>}
      >
        <p className="text-sm text-slate-700">Type these two into the installer on the Tally PC before {formatInstant(made.enrollmentExpiresAt)}. The code works once and is never shown again.</p>
        <Copyable label="Id" value={made.clientId} />
        <Copyable label="Code" value={made.enrollmentCode} />
      </Dialog>
    );
  return (
    <Dialog
      open
      title="New external app"
      subtitle="The connector that will run on a Tally PC."
      onClose={onClose}
      dirty={!!name}
      dismissible={!save.isPending}
      footer={
        <>
          <Button variant="secondary" offline="ok" disabled={save.isPending} onClick={onClose}>
            Cancel
          </Button>
          <Button offline="pause" disabled={!ready} busy={save.isPending} busyLabel="Making…" onClick={submit}>
            Make it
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
        <ErrorBox error={save.error} />
        <div>
          <label className="label" htmlFor={`${id}-name`}>
            Name
          </label>
          <input id={`${id}-name`} className="input" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} placeholder="Tally PC, accounts" data-autofocus />
        </div>
        <fieldset>
          <legend className="label">Books it may work in</legend>
          {mine.map((c) => (
            <label key={c} className="flex min-h-[40px] items-center gap-2 text-sm">
              <input type="checkbox" checked={books.includes(c)} onChange={(e) => setBooks((b) => (e.target.checked ? [...b, c] : b.filter((x) => x !== c)))} />
              {companyName(c)} ({c})
            </label>
          ))}
        </fieldset>
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}

function Copyable({ label, value }: { label: string; value: string }) {
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2">
      <span className="w-12 text-xs font-semibold text-slate-500">{label}</span>
      <code className="break-all rounded-lg bg-slate-50 px-3 py-2 text-base font-semibold text-slate-900 ring-1 ring-inset ring-slate-200">{value}</code>
      <Button size="sm" variant="secondary" onClick={() => void navigator.clipboard?.writeText(value).then(() => toast.success(`${label} copied.`), () => toast.warning('It could not be copied: select it and copy it.'))}>
        <Copy className="h-4 w-4" /> Copy
      </Button>
    </div>
  );
}
