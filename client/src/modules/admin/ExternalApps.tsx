// Rules & settings → External apps (release 0.1.0, P6b): the Tally connector of each Tally PC, as auth keeps it. A new app is shown its
// one-time code for the installer, once. Its name and books changed (0.2.0 piece 9d), disabled, enabled, its sign-ins ended, a key
// retired (auth:external_client_manage).
import { KeyRound, Pencil, Plus, Power, RotateCcw } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import type { ApiExternalApp } from '../../api/externalApps';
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
import { appChange, keyAgeText, keysLine } from '../../domain/externalApps';
import { formatInstant } from '../../lib/time';
import { toast } from '../../store/toast';
import { NewApp } from './NewExternalApp';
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
          <GuideLink slug="tally-connector-setup">Set up the Tally connector, step by step</GuideLink>{' · '}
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
                      <TD numeric>
                        {a.activeKeys}
                        {/* The oldest active key's age (0.2.0 step 3-4): rotate-key replaces an old one */}
                        <KeysAge addedAt={a.activeKeysAddedAt} />
                      </TD>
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

/** The oldest active key's age, and with two keys a word that the older one is retired once rotate-key finished. */
function KeysAge({ addedAt }: { addedAt: readonly string[] | undefined }) {
  const line = keysLine(addedAt);
  if (!line.age) return null;
  return (
    <span className="block text-xs text-slate-600">
      {line.age}
      {line.retireOlder && <span className="block text-amber-800">retire the older one</span>}
    </span>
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
  const [editing, setEditing] = useState(false);
  if (editing && app) return <EditApp app={app} onClose={() => setEditing(false)} />;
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
                      {!k.retiredAt ? ` (${keyAgeText(k.createdAt)})` : ''}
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
            {app.keys.filter((k) => !k.retiredAt).length > 1 && (
              <p className="mt-1 rounded-lg bg-amber-50 p-2 text-xs text-amber-900">Two keys are active: after the connector’s rotate-key, retire the older key once the PC signs in with the new one (its key id is in the connector’s status).</p>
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
            <Button size="sm" variant="secondary" offline="pause" disabled={!!busy} onClick={() => setEditing(true)}>
              <Pencil className="h-4 w-4" /> Change name or books
            </Button>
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

/**
 * The app's name and books (0.2.0 piece 9d). Its keys stay as they are. A book added must be one you work in; a book taken away
 * ends its open sign-ins (they list the books), and the app signs in again by itself with the books as they are now.
 */
function EditApp({ app, onClose }: { app: ApiExternalApp; onClose: () => void }) {
  const mine = useSession((s) => s.me?.companies) ?? [];
  const [name, setName] = useState(app.name);
  const [books, setBooks] = useState<string[]>([...app.companies]);
  const apps = useExternalAppActions();
  const save = useAppMutation((body: { name?: string; companies?: string[] }) => apps.update(app.clientId, body), { quietError: true, success: (r) => `${r.name} is changed.`, onSuccess: onClose });
  const id = useId();
  const change = appChange(app, name, books);
  // Its own books, and the admin's: one the admin lacks can stay or go, never be added
  const offered = [...new Set([...app.companies, ...mine])];
  const ready = name.trim().length > 0 && books.length > 0 && !!change.body;
  const submit = async () => {
    if (!ready || !change.body || save.isPending) return;
    if (
      change.removed.length &&
      !(await confirm({
        title: `Take ${change.removed.map((c) => companyName(c)).join(' and ')} from ${app.name}?`,
        message: 'Its open sign-ins end now: it signs in again by itself, for the books it keeps. Nothing waiting in that book goes to Tally from it after this.',
        confirmLabel: 'Take it away',
        tone: 'warning',
      }))
    )
      return;
    save.mutate(change.body);
  };
  return (
    <Dialog
      open
      title={`Change ${app.name}`}
      subtitle="Its keys stay as they are."
      onClose={onClose}
      dirty={!!change.body}
      dismissible={!save.isPending}
      footer={
        <>
          <Button variant="secondary" offline="ok" disabled={save.isPending} onClick={onClose}>
            Cancel
          </Button>
          <Button offline="pause" disabled={!ready} tooltip={!change.body ? 'Nothing has changed.' : books.length === 0 ? 'Keep at least one book.' : undefined} busy={save.isPending} busyLabel="Saving…" onClick={() => void submit()}>
            Save changes
          </Button>
        </>
      }
    >
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <ErrorBox error={save.error} />
        <div>
          <label className="label" htmlFor={`${id}-name`}>
            Name
          </label>
          <input id={`${id}-name`} className="input" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} data-autofocus />
        </div>
        <fieldset>
          <legend className="label">Books it may work in</legend>
          {offered.map((c) => (
            <label key={c} className="flex min-h-[40px] items-center gap-2 text-sm">
              <input type="checkbox" checked={books.includes(c)} disabled={!mine.includes(c) && !books.includes(c)} onChange={(e) => setBooks((b) => (e.target.checked ? [...b, c] : b.filter((x) => x !== c)))} />
              {companyName(c)} ({c})
            </label>
          ))}
        </fieldset>
        {change.removed.length > 0 && <p className="text-xs text-amber-800">Taking a book away ends its open sign-ins; it signs in again by itself.</p>}
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}
