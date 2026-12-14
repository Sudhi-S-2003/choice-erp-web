// Supervisor > E-mail > Copies (0.2.0 step 5-12; choice-doc plans/0.2.0/NOTIFICATIONS.md section 2), email:settings_manage
// only: CC and BCC per message type of the book, as data. A message type is a template key (invoice.copy, statement.monthly,
// a custom one) or system.alert, the system alerts' list e-mail. At most 5 addresses in CC and 5 in BCC, each checked as any
// recipient and each once; a 6th is refused (400 TOO_MANY_COPIES). Security e-mails never get copies, whatever is set: the
// service refuses them in code. Each e-mail freezes the copies it was made with, so a change here moves only later e-mails;
// a resend goes to the main recipient only. Every change is audited and told to every holder of the permission. The list pages
// on the server by cursor (GET /email/copies); change is PUT with the version shown, remove is DELETE ?version= (nothing
// references a row: each e-mail keeps its own copies).
import { Copy, Pencil, Plus, Save, Trash2 } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { COPIES_MAX_EACH, emailRefusal, SYSTEM_ALERT_TYPE, type ApiCopies } from '../../api/email';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { LoadFailed } from '../../components/messages';
import { Button, Dialog, EmptyState, ErrorBox, PageHeader, PageLoadingIndicator, Pagination, ResultsRegion, SkeletonTable, Table, TableScroll, TBody, TD, TH, THead, TR } from '../../components/ui';
import { useActor } from '../../hooks/useActor';
import { useAppMutation } from '../../hooks/useAppMutation';
import { useEmailCopies } from '../../hooks/useEmail';
import { useEmailActions } from '../../hooks/useEmailActions';
import { useServerList } from '../../hooks/useServerList';
import { formatInstant } from '../../lib/time';
import { confirmDelete } from '../../store/confirm';
import { toast } from '../../store/toast';
import { EmailAreaNav, NoAccess } from './shared';

const BY_TYPE = ['messageType'] as const;
const ADDRESS = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** A template key as the service takes it (TEMPLATE_KEY): lower case, a dot between parts. */
const TYPE_KEY = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/;

/** A message type in words: the system alerts' list is named, a template by its key. */
export const copiesTypeLabel = (messageType: string) => (messageType === SYSTEM_ALERT_TYPE ? 'System alerts (the alert list e-mail)' : messageType);

/** The copies form as typed. */
export interface CopiesForm {
  messageType: string;
  cc: string[];
  bcc: string[];
}

/**
 * What the form still has wrong (empty: it can be saved), as the service checks it: a type that is not a security one, at most
 * 5 each, whole addresses, each once across both lists. The service also checks the type exists and the allow-list.
 */
export function copiesProblems(f: CopiesForm, isNew: boolean): Partial<Record<keyof CopiesForm, string>> {
  const out: Partial<Record<keyof CopiesForm, string>> = {};
  const type = f.messageType.trim().toLowerCase();
  if (isNew) {
    if (!type) out.messageType = 'Write the e-mail: a template key such as invoice.copy, or system.alert.';
    else if (type.startsWith('security.')) out.messageType = 'Security e-mails (sign-in and reset codes, account notices) never get copies.';
    else if (!TYPE_KEY.test(type) || type.length > 80) out.messageType = 'A template key as on the Templates tab, such as invoice.copy, or system.alert.';
  }
  const seen = new Set<string>();
  for (const field of ['cc', 'bcc'] as const) {
    const list = f[field].map((a) => a.trim().toLowerCase()).filter(Boolean);
    const name = field.toUpperCase();
    if (list.length > COPIES_MAX_EACH) {
      out[field] = `${name} takes at most ${COPIES_MAX_EACH} addresses.`;
      continue;
    }
    const bad = list.findIndex((a) => !ADDRESS.test(a) || a.length > 254);
    if (bad >= 0) {
      out[field] = `${name} address ${bad + 1} is not a whole e-mail address.`;
      continue;
    }
    const again = list.findIndex((a) => seen.has(a) || list.indexOf(a) !== list.lastIndexOf(a));
    if (again >= 0) out[field] = `${name} address ${again + 1} is already in the copies: each address once.`;
    list.forEach((a) => seen.add(a));
  }
  return out;
}

export default function EmailCopies() {
  const actor = useActor();
  const may = actor.can(DESK_ACCESS.emailCopies);
  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Supervisor"
        title="E-mail copies"
        subtitle="Who also gets an e-mail, by kind of e-mail: up to 5 addresses in CC and 5 in BCC. Security e-mails never get copies."
      />
      <EmailAreaNav />
      {!may ? <NoAccess what="the e-mail copies" /> : <CopiesList />}
    </div>
  );
}

function CopiesList() {
  const email = useEmailActions();
  const f = useServerList({ filters: {}, sorts: BY_TYPE, sort: { by: 'messageType', order: 'asc' } });
  const { data, isLoading, isFetching, error, refetch } = useEmailCopies({ cursor: f.query.cursor, limit: f.query.limit });
  const refreshing = isFetching && !isLoading;
  const [editing, setEditing] = useState<ApiCopies | 'new' | null>(null);
  const remove = useAppMutation((row: ApiCopies) => email.deleteCopies(row.id, row.version), {
    success: 'Copies removed. E-mails already queued keep theirs.',
    failure: 'The copies were not removed',
  });
  const onRemove = async (row: ApiCopies) => {
    const ok = await confirmDelete({ what: 'copies of', name: copiesTypeLabel(row.messageType), referenced: false, effect: 'Later e-mails of this kind go to the main recipient only. E-mails already queued keep their copies.' });
    if (ok) remove.mutate(row);
  };

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-3xl text-sm text-slate-700">
          Each e-mail keeps the copies it was made with, shown on the e-mail in the outbox; a change here moves only later e-mails. A copy never goes to the main recipient again, and an
          address that bounced is left out. Everyone who manages the e-mail settings is told of every change.
        </p>
        <Button onClick={() => setEditing('new')}>
          <Plus className="h-4 w-4" aria-hidden="true" /> Add copies
        </Button>
      </div>
      <ResultsRegion aria-busy={refreshing || undefined}>
        {error && !data ? (
          <LoadFailed error={error} onRetry={refetch} what="the e-mail copies" />
        ) : !data ? (
          <SkeletonTable columns={4} rows={4} widths={[1.6, 2, 2, 1.2]} label="Loading the e-mail copies…" />
        ) : data.rows.length === 0 ? (
          <EmptyState icon={Copy} title="No e-mail has copies" description="Add copies to send, say, every invoice to the accounts mailbox as well." actionLabel="Add copies" onAction={() => setEditing('new')} />
        ) : (
          <div className="relative">
            <PageLoadingIndicator active={refreshing} />
            <TableScroll label="E-mail copies" stickyFirst floatingHeader className="card">
              <Table className="min-w-[820px]">
                <THead>
                  <TH>E-mail</TH>
                  <TH>CC</TH>
                  <TH>BCC</TH>
                  <TH width="14rem">Last changed</TH>
                  <TH width="12rem">
                    <span className="sr-only">Change or remove</span>
                  </TH>
                </THead>
                <TBody>
                  {data.rows.map((row) => (
                    <TR key={row.id} className="align-top" hover={false}>
                      <TD className="font-medium text-slate-900">{copiesTypeLabel(row.messageType)}</TD>
                      <TD className="break-all text-sm text-slate-700">{row.cc.length ? row.cc.join(', ') : <span className="text-slate-500">None</span>}</TD>
                      <TD className="break-all text-sm text-slate-700">{row.bcc.length ? row.bcc.join(', ') : <span className="text-slate-500">None</span>}</TD>
                      <TD className="text-xs text-slate-600">
                        <div className="whitespace-nowrap">{formatInstant(row.updatedAt)}</div>
                        <div>{row.updatedByName}</div>
                      </TD>
                      <TD>
                        <span className="flex gap-1">
                          <Button size="sm" variant="secondary" onClick={() => setEditing(row)}>
                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" /> Change<span className="sr-only"> the copies of {copiesTypeLabel(row.messageType)}</span>
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            className="px-2 text-rose-700 hover:bg-rose-50"
                            busy={remove.isPending && remove.variables?.id === row.id}
                            busyLabel="Removing…"
                            tooltip={`Remove the copies of ${copiesTypeLabel(row.messageType)}`}
                            aria-label={`Remove the copies of ${copiesTypeLabel(row.messageType)}`}
                            onClick={() => void onRemove(row)}
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </Button>
                        </span>
                      </TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </TableScroll>
            <Pagination {...f.bar(data, refreshing)} noun="e-mails" />
          </div>
        )}
      </ResultsRegion>
      {editing && <CopiesDialog row={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </>
  );
}

/** Add or change one e-mail's copies: the type (new only), CC and BCC, up to 5 each. */
export function CopiesDialog({ row, onClose }: { row: ApiCopies | null; onClose: () => void }) {
  const ids = useId();
  const email = useEmailActions();
  const start: CopiesForm = { messageType: row?.messageType ?? '', cc: row?.cc.length ? [...row.cc] : [''], bcc: row?.bcc.length ? [...row.bcc] : [''] };
  const [f, setF] = useState<CopiesForm>(start);
  const [tried, setTried] = useState(false);
  const problems = copiesProblems(f, !row);
  const show = (k: keyof CopiesForm) => (tried ? problems[k] : undefined);
  const dirty = JSON.stringify(f) !== JSON.stringify(start);
  const save = useAppMutation(() => (row ? email.updateCopies(row.id, row.version, f.cc, f.bcc) : email.createCopies(f.messageType.trim().toLowerCase(), f.cc, f.bcc)), {
    success: row ? 'Copies changed. Everyone who manages the e-mail settings has been told.' : 'Copies added. Everyone who manages the e-mail settings has been told.',
    quietError: true,
    onSuccess: onClose,
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (Object.keys(problems).length || save.isPending) return;
    if (row && !dirty) {
      toast.info('Nothing has changed.');
      return;
    }
    save.mutate();
  };
  const list = (field: 'cc' | 'bcc') => {
    const values = f[field];
    const set = (next: string[]) => setF({ ...f, [field]: next });
    const name = field.toUpperCase();
    return (
      <fieldset className="space-y-2">
        <legend className="label">
          {name} <span className="font-normal text-slate-600">({field === 'cc' ? 'seen by the main recipient' : 'hidden from everyone else'}; up to {COPIES_MAX_EACH})</span>
        </legend>
        {values.map((v, i) => (
          <div key={i} className="flex items-center gap-1">
            <input
              className="input"
              type="email"
              value={v}
              maxLength={254}
              aria-label={`${name} address ${i + 1}`}
              aria-invalid={!!show(field) || undefined}
              placeholder="accounts@example.com"
              onChange={(e) => set(values.map((x, j) => (j === i ? e.target.value : x)))}
            />
            <Button size="sm" variant="ghost" className="px-2 text-rose-700 hover:bg-rose-50" aria-label={`Remove ${name} address ${i + 1}`} tooltip={`Remove ${name} address ${i + 1}`} onClick={() => set(values.filter((_, j) => j !== i))}>
              <Trash2 className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        ))}
        {values.length < COPIES_MAX_EACH && (
          <Button size="sm" variant="secondary" onClick={() => set([...values, ''])}>
            <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add a {name} address
          </Button>
        )}
        {show(field) && <p className="text-xs text-rose-700">{show(field)}</p>}
      </fieldset>
    );
  };
  const refusal = save.error ? (emailRefusal(save.error) ?? save.error.message) : null;

  return (
    <Dialog
      open
      size="md"
      title={row ? `Copies of ${copiesTypeLabel(row.messageType)}` : 'Add copies'}
      dirty={dirty}
      dismissible={!save.isPending}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={save.isPending}>
            Cancel
          </Button>
          <Button type="submit" form={`${ids}-form`} busy={save.isPending} busyLabel="Saving…">
            <Save className="h-4 w-4" aria-hidden="true" /> {row ? 'Save copies' : 'Add copies'}
          </Button>
        </>
      }
    >
      <form id={`${ids}-form`} noValidate onSubmit={submit} className="space-y-4">
        {!row && (
          <div>
            <label htmlFor={`${ids}-type`} className="label">
              E-mail
            </label>
            <input
              id={`${ids}-type`}
              className="input font-mono"
              value={f.messageType}
              maxLength={80}
              placeholder="invoice.copy"
              aria-invalid={!!show('messageType') || undefined}
              aria-describedby={`${ids}-type-hint`}
              onChange={(e) => setF({ ...f, messageType: e.target.value })}
              data-autofocus=""
            />
            <p id={`${ids}-type-hint`} className="mt-1 text-xs text-slate-600">
              The template key as on the Templates tab (invoice.copy, statement.monthly), or {SYSTEM_ALERT_TYPE} for the system alerts&rsquo; list e-mail.
            </p>
            {show('messageType') && <p className="mt-1 text-xs text-rose-700">{show('messageType')}</p>}
          </div>
        )}
        {list('cc')}
        {list('bcc')}
        {refusal && <ErrorBox error={save.error}>{refusal}</ErrorBox>}
        {tried && Object.keys(problems).length > 0 && <p className="text-xs text-rose-700">Not saved: fix the fields marked above.</p>}
      </form>
    </Dialog>
  );
}
