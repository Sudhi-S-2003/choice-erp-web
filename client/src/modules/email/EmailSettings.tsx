// Supervisor > E-mail > Settings (P8 phase 3; choice-doc plans/EMAIL-TEMPLATE-ENGINE.md sections 10.1, 10.2 and 12),
// email:settings_manage only: the sender's name and address (on a domain the mail server sends for), the reply-to (one of
// the company's own mailboxes, or none), the link allow-list (the hosts template links may point to, besides the app's
// own), the reminder rules, and the pause switch. Every change is audited and told to every holder of the permission, old
// and new values alike, in the app and by e-mail. GET and PUT /email/settings, POST /email/settings/pause and /resume.
import { Pause, Play, Plus, Save, Trash2 } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { emailRefusal, type ApiEmailSettings, type EmailSettingsBody } from '../../api/email';
import { toSenderView } from '../../api/emailViews';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { LoadFailed } from '../../components/messages';
import { Button, ButtonKey, ErrorBox, NumberInput, PageHeader, SkeletonForm, cx } from '../../components/ui';
import { useActor } from '../../hooks/useActor';
import { useAction } from '../../hooks/useApi';
import { useAppMutation } from '../../hooks/useAppMutation';
import { useEmailSettings } from '../../hooks/useEmail';
import { useEmailActions } from '../../hooks/useEmailActions';
import { useUnsavedGuard } from '../../hooks/useUnsavedGuard';
import { keyHint } from '../../keyboard/keys';
import { useKeys } from '../../keyboard/useKeys';
import { formatInstant } from '../../lib/time';
import { askNote } from '../../store/noteDialog';
import { toast } from '../../store/toast';
import { DeliveryBanner, EmailAreaNav, NoAccess } from './shared';

/** The settings as the form holds them: every field as typed. */
export interface SettingsForm {
  senderName: string;
  senderAddress: string;
  replyTo: string;
  linkHosts: string[];
  creditWarnPct: string;
  overdueDays: string[];
}

export const settingsFormOf = (s: ApiEmailSettings): SettingsForm => ({
  senderName: s.senderName,
  senderAddress: s.senderAddress,
  replyTo: s.replyTo,
  linkHosts: [...s.linkHosts],
  creditWarnPct: String(s.creditWarnPct),
  overdueDays: [0, 1, 2].map((i) => (s.overdueDays[i] != null ? String(s.overdueDays[i]) : '')),
});

const ADDRESS = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** A host name for the allow-list: lower case, dots between labels, no scheme, port, path or wildcard (EmailSettingsDto). */
export const LINK_HOST = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const domainOf = (address: string) => address.slice(address.lastIndexOf('@') + 1).trim().toLowerCase();

/** What the form still has wrong, by field (empty: it can be saved). The service checks the same and more. */
export function settingsProblems(f: SettingsForm, s: Pick<ApiEmailSettings, 'allowedSenderDomains' | 'allowedReplyToDomains'>): Partial<Record<keyof SettingsForm, string>> {
  const out: Partial<Record<keyof SettingsForm, string>> = {};
  if (!f.senderName.trim()) out.senderName = 'Write the sender name.';
  const sender = f.senderAddress.trim().toLowerCase();
  if (!ADDRESS.test(sender)) out.senderAddress = 'Write the address mail goes out from.';
  else if (s.allowedSenderDomains.length && !s.allowedSenderDomains.includes(domainOf(sender))) out.senderAddress = `The sender must be on ${s.allowedSenderDomains.join(' or ')}: the mail server sends for those only.`;
  const reply = f.replyTo.trim().toLowerCase();
  if (reply && !ADDRESS.test(reply)) out.replyTo = 'Write a whole address, or leave it empty for none.';
  else if (reply && s.allowedReplyToDomains.length && !s.allowedReplyToDomains.includes(domainOf(reply))) out.replyTo = `The reply-to must be one of the company's own mailboxes, on ${s.allowedReplyToDomains.join(' or ')}.`;
  const bad = f.linkHosts.map((h) => h.trim().toLowerCase()).find((h) => h && !LINK_HOST.test(h));
  if (bad) out.linkHosts = `${bad} is not a host name: write it as www.example.com, with no https:// or path.`;
  else if (f.linkHosts.filter((h) => h.trim()).length > 20) out.linkHosts = 'At most 20 hosts.';
  const pct = Number(f.creditWarnPct);
  if (!/^\d+$/.test(f.creditWarnPct.trim()) || pct < 1 || pct > 100) out.creditWarnPct = 'A whole number from 1 to 100.';
  const days = f.overdueDays.filter((d) => d.trim());
  if (!days.length) out.overdueDays = 'At least one reminder day.';
  else if (days.some((d) => !/^\d+$/.test(d.trim()) || Number(d) < 1 || Number(d) > 365)) out.overdueDays = 'Each day is a whole number from 1 to 365.';
  else if (days.map(Number).some((d, i, all) => i > 0 && d <= all[i - 1])) out.overdueDays = 'The days must go up: for example 7, 15, 30.';
  return out;
}

/** The body PUT /email/settings takes, from a form with no problems. */
export const settingsBodyOf = (f: SettingsForm): EmailSettingsBody => ({
  senderName: f.senderName,
  senderAddress: f.senderAddress,
  replyTo: f.replyTo,
  linkHosts: f.linkHosts,
  creditWarnPct: Number(f.creditWarnPct),
  overdueDays: f.overdueDays.filter((d) => d.trim()).map(Number),
});

/** A setting: its name (a label tied to the field), what it does, and the field. */
function Row({ title, hint, htmlFor, problem, children }: { title: string; hint?: ReactNode; htmlFor?: string; problem?: string; children: ReactNode }) {
  return (
    <div className="grid gap-3 p-5 sm:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] sm:items-start">
      <span>
        {htmlFor ? (
          <label htmlFor={htmlFor} className="block text-sm font-semibold text-slate-900">
            {title}
          </label>
        ) : (
          <span className="block text-sm font-semibold text-slate-900">{title}</span>
        )}
        {hint && <span className="mt-0.5 block text-xs text-slate-600">{hint}</span>}
      </span>
      <span className="min-w-0">
        {children}
        {problem && <span className="mt-1 block text-xs text-rose-700">{problem}</span>}
      </span>
    </div>
  );
}

export default function EmailSettings() {
  const actor = useActor();
  const may = actor.can(DESK_ACCESS.emailSettings);
  const { data, error, refetch } = useEmailSettings(may);
  return (
    <div className="space-y-5">
      <PageHeader eyebrow="Supervisor" title="E-mail settings" subtitle="Who e-mail comes from, where replies go, which links e-mails may carry, when reminders go out, and the switch that pauses sending." />
      <EmailAreaNav />
      {!may ? (
        <NoAccess what="the e-mail settings" />
      ) : !data ? (
        error ? <LoadFailed error={error} onRetry={refetch} what="the e-mail settings" /> : <SkeletonForm fields={7} className="max-w-3xl" />
      ) : (
        <SettingsPanel s={data} />
      )}
    </div>
  );
}

function SettingsPanel({ s }: { s: ApiEmailSettings }) {
  const email = useEmailActions();
  const [f, setF] = useState<SettingsForm>(() => settingsFormOf(s));
  const [base, setBase] = useState<SettingsForm>(() => settingsFormOf(s));
  const dirty = JSON.stringify(f) !== JSON.stringify(base);
  useUnsavedGuard(dirty, 'your changes to the e-mail settings');
  // Saved elsewhere (another tab, another supervisor): taken when nothing here is unsaved
  useEffect(() => {
    const saved = settingsFormOf(s);
    if (!dirty && JSON.stringify(saved) !== JSON.stringify(base)) {
      setF(saved);
      setBase(saved);
    }
  }, [s]); // eslint-disable-line react-hooks/exhaustive-deps
  const [tried, setTried] = useState(false);
  const problems = settingsProblems(f, s);
  const show = (k: keyof SettingsForm) => (tried ? problems[k] : undefined);
  const valid = Object.keys(problems).length === 0;
  const save = useAppMutation(() => email.updateSettings(settingsBodyOf(f)), {
    success: 'E-mail settings saved. Everyone who manages them has been told of the change.',
    quietError: true,
    onSuccess: (r) => {
      const saved = settingsFormOf(r);
      setF(saved);
      setBase(saved);
      setTried(false);
    },
  });
  const submit = () => {
    setTried(true);
    if (!dirty || !valid || save.isPending) return false;
    save.mutate();
  };
  useKeys('E-mail settings', [{ id: 'save', run: () => submit() }]);
  const pause = useAction((reason: string) => email.pause(reason));
  const resume = useAction(() => email.resume());
  const onPause = async () => {
    const reason = await askNote({
      title: 'Pause sending for this book?',
      message: 'E-mails are still made and kept queued; none goes out until sending is resumed. Everyone who manages the settings is told.',
      label: 'Why (recorded)',
      placeholder: 'Wrong prices went out in a notice',
      confirmLabel: 'Pause sending',
      tone: 'danger',
    });
    if (reason === null) return;
    if (reason.trim().length < 3) {
      toast.error('Not paused: write why in at least 3 characters.');
      return;
    }
    pause.mutate(reason.trim().slice(0, 300), { onSuccess: () => toast.info('Sending is paused. E-mails wait in the outbox.') });
  };
  const sender = toSenderView(s.sender);
  const hosts = f.linkHosts;
  const setHosts = (next: string[]) => setF({ ...f, linkHosts: next });

  return (
    <div className="max-w-3xl space-y-5">
      <DeliveryBanner sender={sender} paused={s.sendingPaused} />
      <section className={cx('card flex flex-wrap items-center gap-3 p-5', s.sendingPaused && 'ring-2 ring-amber-300')} aria-label="Sending">
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold text-slate-900">{s.sendingPaused ? 'Sending is paused' : 'Sending is on'}</div>
          <div className="mt-0.5 break-words text-xs text-slate-600">
            {s.sendingPaused
              ? `Since ${s.pausedAt ? formatInstant(s.pausedAt) : 'a while'}${s.pausedReason ? `: ${s.pausedReason}` : ''}. E-mails are made and kept queued.`
              : 'E-mails go out as they are made. Pause stops them all for this book, keeping each one queued.'}
            {s.sendingPausedGlobally && ' The mail server is also paused for every book by its own setting: nothing goes out until that is lifted too.'}
          </div>
        </div>
        {s.sendingPaused ? (
          <Button variant="success" offline="pause" busy={resume.isPending} busyLabel="Resuming…" onClick={() => resume.mutate(undefined, { onSuccess: () => toast.success('Sending resumed: queued e-mails go out now.') })}>
            <Play className="h-4 w-4" aria-hidden="true" /> Resume sending
          </Button>
        ) : (
          <Button variant="danger" offline="pause" busy={pause.isPending} busyLabel="Pausing…" onClick={() => void onPause()}>
            <Pause className="h-4 w-4" aria-hidden="true" /> Pause sending
          </Button>
        )}
      </section>

      <section className="card divide-y divide-slate-100" aria-label="Sender and replies">
        <Row title="Sender name" hint="Shown as who the e-mail is from." htmlFor="mail-sender-name" problem={show('senderName')}>
          <input id="mail-sender-name" className="input" value={f.senderName} maxLength={60} onChange={(e) => setF({ ...f, senderName: e.target.value })} aria-invalid={!!show('senderName') || undefined} />
        </Row>
        <Row
          title="Sender address"
          hint={s.allowedSenderDomains.length ? `The address mail goes out from, on ${s.allowedSenderDomains.join(' or ')} (the mail server sends for those only).` : 'The address mail goes out from.'}
          htmlFor="mail-sender-address"
          problem={show('senderAddress')}
        >
          <input id="mail-sender-address" className="input" type="email" value={f.senderAddress} maxLength={120} onChange={(e) => setF({ ...f, senderAddress: e.target.value })} aria-invalid={!!show('senderAddress') || undefined} />
        </Row>
        <Row
          title="Reply-to"
          hint={`Where a reader's reply goes${s.allowedReplyToDomains.length ? `: one of the company's own mailboxes, on ${s.allowedReplyToDomains.join(' or ')}` : ''}. Empty: replies go to the sender address.`}
          htmlFor="mail-reply-to"
          problem={show('replyTo')}
        >
          <input id="mail-reply-to" className="input" type="email" value={f.replyTo} maxLength={120} onChange={(e) => setF({ ...f, replyTo: e.target.value })} placeholder="None" aria-invalid={!!show('replyTo') || undefined} />
        </Row>
      </section>

      <section className="card divide-y divide-slate-100" aria-label="Links">
        <Row
          title="Links e-mails may carry"
          hint={
            <>
              Template links and buttons may point only to these hosts{s.appLinkHost ? <>, besides the app&rsquo;s own ({s.appLinkHost})</> : ''}. Anything else is refused when a template is published.
            </>
          }
          problem={show('linkHosts')}
        >
          <div className="space-y-2">
            {hosts.length === 0 && <p className="text-sm text-slate-600">None besides the app&rsquo;s own.</p>}
            {hosts.map((h, i) => (
              <div key={i} className="flex items-center gap-1">
                <input className="input font-mono" value={h} maxLength={253} aria-label={`Host ${i + 1}`} onChange={(e) => setHosts(hosts.map((x, j) => (j === i ? e.target.value : x)))} placeholder="www.choicetradelinks.com" />
                <Button size="sm" variant="ghost" className="px-2 text-rose-700 hover:bg-rose-50" aria-label={`Remove host ${i + 1}`} tooltip={`Remove host ${i + 1}`} onClick={() => setHosts(hosts.filter((_, j) => j !== i))}>
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </Button>
              </div>
            ))}
            {hosts.length < 20 && (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  setHosts([...hosts, '']);
                  setTimeout(() => (document.querySelector<HTMLInputElement>(`input[aria-label="Host ${hosts.length + 1}"]`) ?? null)?.focus(), 0);
                }}
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add a host
              </Button>
            )}
          </div>
        </Row>
      </section>

      <section className="card divide-y divide-slate-100" aria-label="Reminders">
        <Row title="Credit warning at" hint="E-mail a customer once their outstanding reaches this share of the limit (once until they pay again)." htmlFor="mail-credit-warn" problem={show('creditWarnPct')}>
          <span className="flex items-center gap-2">
            <NumberInput id="mail-credit-warn" inputMode="numeric" min={1} max={100} className="w-24 text-right" value={f.creditWarnPct} onChange={(e) => setF({ ...f, creditWarnPct: e.target.value })} />
            <span className="text-xs text-slate-600">% of the credit limit</span>
          </span>
        </Row>
        <Row title="Overdue reminders at" hint="Days past the due date, going up; each stage is sent once per bill. Leave a box empty for fewer stages." problem={show('overdueDays')}>
          {/* Wraps on a 320 px phone (13 Dec 2026, UI audit: three boxes and "days" ran past the card) */}
          <span className="flex flex-wrap items-center gap-2">
            {f.overdueDays.map((d, i) => (
              <NumberInput
                key={i}
                inputMode="numeric"
                min={1}
                max={365}
                className="w-20 text-right"
                value={d}
                aria-label={`Reminder stage ${i + 1}`}
                onChange={(e) => setF({ ...f, overdueDays: f.overdueDays.map((x, j) => (j === i ? e.target.value : x)) })}
              />
            ))}
            <span className="text-xs text-slate-600">days</span>
          </span>
        </Row>
      </section>

      {save.error && <ErrorBox error={save.error}>{emailRefusal(save.error) ?? save.error.message}</ErrorBox>}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-xs text-slate-600">
          Mail provider: <b>{sender.configured ? sender.name : 'none (delivery not configured)'}</b>
          {s.updatedAt && ` · last changed ${formatInstant(s.updatedAt)}`}
        </span>
        <Button disabled={!dirty} busy={save.isPending} busyLabel="Saving…" tooltip={!dirty ? 'Nothing has changed yet' : undefined} onClick={() => void submit()}>
          <Save className="h-4 w-4" aria-hidden="true" /> Save settings <ButtonKey>{keyHint('save')}</ButtonKey>
        </Button>
      </div>
      {tried && !valid && <p className="text-xs text-rose-700">Not saved: fix the fields marked above.</p>}
    </div>
  );
}
