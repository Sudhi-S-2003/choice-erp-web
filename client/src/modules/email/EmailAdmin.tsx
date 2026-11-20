// F (point 12): the supervisor's customer e-mail screens: sender and switches, templates with merge fields and a preview on
// real data, and notices to all customers or a group. Every save is in the activity log. The e-mail service checks
// the merge fields ({{field}}), fills the preview and writes a notice's e-mails out in the background.
import { Bell, FileText, Megaphone, RotateCcw, Save, Send, SlidersHorizontal } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, Navigate, NavLink, useParams } from 'react-router-dom';
import type { NoticeView } from '../../api/emailViews';
import { LoadFailed } from '../../components/messages';
import { moreMatches } from '../../components/SearchSelect';
import { Badge, MappedBadge, Button, NumberInput, PageHeader, Segmented, SkeletonForm, SkeletonTable, Tooltip, confirm, cx, type Tone } from '../../components/ui';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { useActor } from '../../hooks/useActor';
import { useAction, useCustomerSearch, useEmailPreview, useEmailSettings, useEmailTemplates, useNoticePreview, useNotices } from '../../hooks/useApi';
import { useDebouncedValue } from '../../hooks/useDebounce';
import { useEmailActions } from '../../hooks/useEmailActions';
import { countOf, formatDateTime } from '../../lib/format';
import { ALL_EMAIL_EVENTS, EVENT_LABEL, EVENT_WHEN } from '../../domain/email';
import { toast } from '../../store/toast';
import type { CustomerType, EmailEvent, EmailSettings, NoticeAudience } from '../../types';
import { CUSTOMER_TYPE_LABEL } from '../billing/Customers';
import { DeliveryBanner } from './Outbox';

const TABS = [
  { to: '/admin/email', label: 'Settings', icon: SlidersHorizontal },
  { to: '/admin/email/templates', label: 'Templates', icon: FileText },
  { to: '/admin/email/notices', label: 'Notices', icon: Megaphone },
];

export default function EmailAdmin() {
  const { tab } = useParams();
  const { can } = useActor();
  const { data: settings } = useEmailSettings();
  if (!can(DESK_ACCESS.emailSettings)) return <Navigate to="/billing/email" replace />;
  return (
    <div className="space-y-5">
      <PageHeader eyebrow="Supervisor" title="Customer e-mail" subtitle="What goes to customers from the no-reply address, when, and in what words." />
      <DeliveryBanner sender={settings?.sender} />
      <nav className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1 scrollbar-none" aria-label="Customer e-mail">
        {TABS.map((t) => (
          <NavLink
            key={t.to}
            to={t.to}
            end
            className={({ isActive }) =>
              cx(
                'flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium ring-1 ring-inset [@media(pointer:coarse)]:min-h-[48px]',
                isActive ? 'bg-brand-50 text-brand-700 ring-brand-200' : 'bg-white text-slate-700 ring-slate-200 hover:text-slate-900',
              )
            }
          >
            <t.icon className="h-4 w-4" aria-hidden="true" /> {t.label}
          </NavLink>
        ))}
      </nav>
      {tab === 'templates' ? <Templates /> : tab === 'notices' ? <Notices /> : <SettingsForm />}
    </div>
  );
}

/** A setting: its name (a <label> tied to the field when `htmlFor` is given, its hint the field's description), and the field. */
function Row({ title, hint, children, htmlFor }: { title: ReactNode; hint?: ReactNode; children: ReactNode; htmlFor?: string }) {
  return (
    <div className="grid gap-3 p-5 sm:grid-cols-[1fr_320px] sm:items-center">
      <span>
        {htmlFor ? (
          <label htmlFor={htmlFor} className="block text-sm font-semibold text-slate-900">
            {title}
          </label>
        ) : (
          <span className="block text-sm font-semibold text-slate-900">{title}</span>
        )}
        {hint && (
          <span id={htmlFor ? `${htmlFor}-hint` : undefined} className="mt-0.5 block text-xs text-slate-600">
            {hint}
          </span>
        )}
      </span>
      <span>{children}</span>
    </div>
  );
}

type SettingsDraft = Omit<EmailSettings, 'creditWarnPct' | 'overdueDays'> & { creditWarnPct: string; overdueDays: string[] };

/** The form's values from the saved settings: what it opens with, and what "nothing changed" is measured against. */
const draftOf = (data: EmailSettings): SettingsDraft => ({
  senderName: data.senderName,
  senderAddress: data.senderAddress,
  replyTo: data.replyTo,
  footer: data.footer,
  events: data.events,
  creditWarnPct: String(data.creditWarnPct),
  overdueDays: [0, 1, 2].map((i) => (data.overdueDays[i] != null ? String(data.overdueDays[i]) : '')),
});

function SettingsForm() {
  const { data, error, refetch } = useEmailSettings();
  const { data: templates = [] } = useEmailTemplates();
  const actor = useActor();
  const email = useEmailActions();
  const [f, setF] = useState<SettingsDraft | null>(null);
  useEffect(() => {
    if (data) setF(draftOf(data));
  }, [data]);
  // The switches as the service names them (its own labels), else the events this app knows
  const events = templates.length ? templates.map((t) => ({ event: t.event, label: t.label, when: t.when })) : ALL_EMAIL_EVENTS.map((e) => ({ event: e, label: EVENT_LABEL[e], when: EVENT_WHEN[e] }));
  const save = useAction(() =>
    email.updateSettings(
      {
        senderName: f!.senderName,
        senderAddress: f!.senderAddress,
        replyTo: f!.replyTo,
        footer: f!.footer,
        events: f!.events,
        creditWarnPct: Number(f!.creditWarnPct),
        overdueDays: f!.overdueDays.filter((d) => d.trim() !== '').map(Number),
      },
      actor.id,
    ),
  );
  // Never a blank page: the form's shape while the settings load, or the failure with Try again
  if (!data) return error ? <LoadFailed error={error} onRetry={refetch} what="the e-mail settings" /> : <SkeletonForm fields={7} className="max-w-3xl" />;
  if (!f) return <SkeletonForm fields={7} className="max-w-3xl" />;
  const allow = data.sender.allowList;
  // Save only a real change, and only a valid one (the service refuses the rest anyway)
  const changed = JSON.stringify(f) !== JSON.stringify(draftOf(data));
  const pct = Number(f.creditWarnPct);
  const valid = !!f.replyTo.trim() && !!f.senderName.trim() && Number.isFinite(pct) && pct >= 1 && pct <= 100;
  return (
    <div className="max-w-3xl space-y-5">
      <section className="card divide-y divide-slate-100">
        <Row title="Sender name" hint="Shown as who the e-mail is from." htmlFor="mail-sender-name">
          <input id="mail-sender-name" aria-describedby="mail-sender-name-hint" className="input" value={f.senderName} maxLength={60} onChange={(e) => setF({ ...f, senderName: e.target.value })} />
        </Row>
        <Row title="No-reply address" hint="The address mail goes out from; replies to it are not read." htmlFor="mail-sender-address">
          <input id="mail-sender-address" aria-describedby="mail-sender-address-hint" className="input" type="email" value={f.senderAddress} maxLength={120} onChange={(e) => setF({ ...f, senderAddress: e.target.value })} />
        </Row>
        <Row title="Reply-to" hint="Where a customer’s reply goes. Required." htmlFor="mail-reply-to">
          <input id="mail-reply-to" aria-describedby="mail-reply-to-hint" className="input" type="email" required value={f.replyTo} maxLength={120} onChange={(e) => setF({ ...f, replyTo: e.target.value })} aria-invalid={!f.replyTo.trim()} />
        </Row>
        <Row title="Footer" hint="Added under every e-mail." htmlFor="mail-footer">
          <textarea id="mail-footer" aria-describedby="mail-footer-hint" className="input" rows={3} value={f.footer} maxLength={500} onChange={(e) => setF({ ...f, footer: e.target.value })} />
        </Row>
        <Row title="Credit warning at" hint="E-mail a customer once their outstanding reaches this % of the limit (once until they pay again)." htmlFor="mail-credit-warn">
          <span className="flex items-center gap-2">
            <NumberInput id="mail-credit-warn" aria-describedby="mail-credit-warn-hint" inputMode="numeric" min={1} max={100} className="w-24 text-right" value={f.creditWarnPct} onChange={(e) => setF({ ...f, creditWarnPct: e.target.value })} />
            <span className="text-xs text-slate-600">% of the credit limit</span>
          </span>
        </Row>
        <Row title="Overdue reminders at" hint="Days past the due date, going up; each stage is sent once per bill. Leave a box empty for fewer stages.">
          <span className="flex items-center gap-2">
            {f.overdueDays.map((d, i) => (
              <NumberInput
                key={i}
                inputMode="numeric"
                min={1}
                max={365}
                className="w-20 text-right"
                value={d}
                onChange={(e) => setF({ ...f, overdueDays: f.overdueDays.map((x, j) => (j === i ? e.target.value : x)) })}
                aria-label={`Reminder stage ${i + 1}`}
              />
            ))}
            <span className="text-xs text-slate-600">days</span>
          </span>
        </Row>
      </section>

      <section className="card">
        <div className="border-b border-slate-100 px-5 py-3 text-sm font-semibold text-slate-900">
          <Bell className="mr-1.5 inline h-4 w-4 text-slate-500" aria-hidden="true" />
          Events
        </div>
        <div className="divide-y divide-slate-100">
          {events.map(({ event: e, label, when }) => {
            const on = f.events[e] !== false;
            return (
              <label key={e} className="flex min-h-[48px] cursor-pointer items-start gap-3 px-5 py-3">
                {/* A screen reader hears the event's name, then when it is sent as the description (not one run-on name) */}
                <input
                  type="checkbox"
                  className="mt-1 h-4 w-4 cursor-pointer rounded"
                  checked={on}
                  aria-label={label}
                  aria-describedby={`mail-event-${e}-when`}
                  onChange={(x) => setF({ ...f, events: { ...f.events, [e]: x.target.checked } })}
                />
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-slate-900">{label}</span>
                  <span id={`mail-event-${e}-when`} className="block text-xs text-slate-600">
                    {when}
                  </span>
                </span>
                <Badge tone={on ? 'emerald' : 'slate'} className="ml-auto shrink-0" aria-hidden="true">
                  {on ? 'On' : 'Off'}
                </Badge>
              </label>
            );
          })}
        </div>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-xs text-slate-600">
          Mail provider: <b>{data.sender.configured ? data.sender.name : 'none (delivery not configured)'}</b>
          {allow &&
            ` · allow-list: ${allow.addresses} address${allow.addresses === 1 ? '' : 'es'} and ${allow.domains} domain${allow.domains === 1 ? '' : 's'}`}
        </span>
        <Button
          disabled={!changed || !valid}
          busy={save.isPending}
          busyLabel="Saving…"
          tooltip={!changed ? 'Nothing has changed yet' : !valid ? 'Fill the reply-to and sender name, and a warning between 1 and 100%' : undefined}
          onClick={() => save.mutate(undefined, { onSuccess: () => toast.success('E-mail settings saved.') })}
        >
          <Save className="h-4 w-4" /> Save settings
        </Button>
      </div>
    </div>
  );
}

const NO_TEMPLATES: never[] = [];

function Templates() {
  const templatesQuery = useEmailTemplates();
  const templates = templatesQuery.data ?? NO_TEMPLATES;
  const actor = useActor();
  const email = useEmailActions();
  // The service's merge fields are {{field}}
  const tokenOf = (field: string) => `{{${field}}}`;
  const [event, setEvent] = useState<EmailEvent>('INVOICE');
  const t = templates.find((x) => x.event === event);
  const [draft, setDraft] = useState<{ subject: string; body: string } | null>(null);
  const [focus, setFocus] = useState<'subject' | 'body'>('body');
  const [asHtml, setAsHtml] = useState(true);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const subjectRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (t) setDraft({ subject: t.subject, body: t.body });
  }, [t?.event, t?.subject, t?.body]); // eslint-disable-line react-hooks/exhaustive-deps
  const [debounced, setDebounced] = useState(draft);
  useEffect(() => {
    const h = setTimeout(() => setDebounced(draft), 300);
    return () => clearTimeout(h);
  }, [draft]);
  const { data: preview, error: previewError } = useEmailPreview(event, debounced && debounced.subject.trim() && debounced.body.trim() ? debounced : null);
  const save = useAction(() => email.saveTemplate(event, draft!, actor.id));
  const reset = useAction(() => email.resetTemplate(event, actor.id));
  const dirty = !!t && !!draft && (draft.subject !== t.subject || draft.body !== t.body);
  const errors = preview?.errors ?? [];

  const insert = (field: string) => {
    if (!draft) return;
    const token = tokenOf(field);
    const el = focus === 'subject' ? subjectRef.current : bodyRef.current;
    const text = draft[focus];
    const at = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? at;
    setDraft({ ...draft, [focus]: text.slice(0, at) + token + text.slice(end) });
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(at + token.length, at + token.length);
    });
  };

  const edited = !t || t.isDefault ? 'Built-in default' : [t.updatedByName ? `Edited by ${t.updatedByName}` : 'Edited', t.updatedAt && formatDateTime(t.updatedAt)].filter(Boolean).join(', ');
  const askReset = async () => {
    if (!t) return;
    const ok = await confirm({
      title: `Reset the ${t.label} template?`,
      message: 'The saved subject and message are replaced by the built-in default for every e-mail from now on. The edited words are not kept.',
      confirmLabel: 'Reset to default',
      tone: 'danger',
    });
    if (ok) reset.mutate(undefined, { onSuccess: () => toast.info(`${t.label}: back to the default.`) });
  };

  // Never a blank page: the list's shape while the templates load, or the failure with Try again
  if (!templatesQuery.data) {
    return templatesQuery.error ? (
      <LoadFailed error={templatesQuery.error} onRetry={templatesQuery.refetch} what="the e-mail templates" />
    ) : (
      <div className="grid gap-5 lg:grid-cols-[240px_minmax(0,1fr)]">
        <SkeletonTable columns={1} rows={8} tableOnly label="Loading the e-mail templates…" />
        <SkeletonForm fields={3} />
      </div>
    );
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[240px_minmax(0,1fr)]">
      <nav className="card h-fit divide-y divide-slate-100" aria-label="Templates">
        {templates.map((x) => (
          <button
            key={x.event}
            type="button"
            aria-current={x.event === event ? 'true' : undefined}
            onClick={() => setEvent(x.event)}
            className={cx('flex min-h-[48px] w-full cursor-pointer items-center justify-between gap-2 px-4 py-2.5 text-left text-sm', x.event === event ? 'bg-brand-50 font-semibold text-brand-800' : 'text-slate-700 hover:bg-slate-50')}
          >
            <span>{x.label}</span>
            <span className="flex gap-1">
              {!x.isDefault && <Badge tone="violet">edited</Badge>}
              {!x.enabled && <Badge tone="slate">off</Badge>}
            </span>
          </button>
        ))}
      </nav>
      {t && draft && (
        <div className="min-w-0 space-y-4">
          <section className="card space-y-3 p-5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-title-sm font-semibold text-slate-900">{t.label}</h2>
                <p className="text-xs text-slate-600">{t.when}</p>
              </div>
              <span className="text-xs text-slate-600">{edited}</span>
            </div>
            <label className="block">
              <span className="label">Subject (one line)</span>
              <input ref={subjectRef} aria-label="Subject" className="input" value={draft.subject} maxLength={150} onFocus={() => setFocus('subject')} onChange={(e) => setDraft({ ...draft, subject: e.target.value })} />
            </label>
            <label className="block">
              <span className="label">Message</span>
              {/* Named outright: inside its <label> the box’s own text would otherwise be read as part of its name */}
              <textarea ref={bodyRef} aria-label="Message" className="input font-mono text-[13px]" rows={10} value={draft.body} maxLength={5000} onFocus={() => setFocus('body')} onChange={(e) => setDraft({ ...draft, body: e.target.value })} />
            </label>
            <div>
              <span className="label">Merge fields (click to insert into the {focus})</span>
              <div className="flex flex-wrap gap-1.5">
                {t.fields.map((m) => (
                  <Tooltip key={m.key} content={m.label}>
                    <button
                      type="button"
                      onClick={() => insert(m.key)}
                      className="min-h-[32px] cursor-pointer rounded-lg bg-slate-100 px-2 py-1 font-mono text-[11px] font-semibold text-slate-700 ring-1 ring-inset ring-slate-200 hover:bg-brand-50 hover:text-brand-700 [@media(pointer:coarse)]:min-h-[44px]"
                    >
                      {tokenOf(m.key)}
                    </button>
                  </Tooltip>
                ))}
              </div>
            </div>
            {(errors.length > 0 || previewError) && (
              <ul className="list-disc rounded-lg bg-rose-50 py-2 pl-8 pr-3 text-xs text-rose-700" role="alert">
                {errors.map((e) => (
                  <li key={e}>{e}</li>
                ))}
                {previewError && errors.length === 0 && <li>{previewError.message}</li>}
              </ul>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              {dirty && (
                <Button variant="ghost" offline="ok" onClick={() => setDraft({ subject: t.subject, body: t.body })}>
                  Undo changes
                </Button>
              )}
              {!t.isDefault && (
                <Button variant="secondary" offline="pause" busy={reset.isPending} onClick={() => void askReset()}>
                  <RotateCcw className="h-4 w-4" /> Reset to default
                </Button>
              )}
              <Button
                offline="pause"
                disabled={!dirty || errors.length > 0 || !draft.subject.trim() || !draft.body.trim()} busy={save.isPending}
                onClick={() => save.mutate(undefined, { onSuccess: () => toast.success(`${t.label} template saved.`) })}
              >
                <Save className="h-4 w-4" /> Save template
              </Button>
            </div>
          </section>
          {preview && (
            <section className="card p-5">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <span className="label mb-0">Preview with real data</span>
                <span className="text-xs text-slate-600">Using {preview.source}</span>
              </div>
              <div className="text-xs text-slate-600">
                To: {preview.customerName ?? '—'} {preview.to ? `<${preview.to}>` : '(no e-mail address)'}
              </div>
              <div className="mt-1 font-semibold text-slate-900">{preview.subject}</div>
              {preview.html && (
                <div className="mt-3">
                  <Segmented
                    value={asHtml ? 'html' : 'text'}
                    onChange={(v) => setAsHtml(v === 'html')}
                    options={[
                      { value: 'html', label: 'As the customer sees it' },
                      { value: 'text', label: 'Plain text' },
                    ]}
                  />
                </div>
              )}
              {preview.html && asHtml ? (
                // The server escapes every field; the frame runs no script and reaches nothing
                <iframe title={`${t.label}: preview`} sandbox="" srcDoc={preview.html} className="mt-3 h-[420px] w-full rounded-xl border border-slate-200 bg-white" />
              ) : (
                <div className="mt-3 whitespace-pre-wrap break-words rounded-xl border border-slate-200 bg-white p-4 text-sm leading-relaxed text-slate-800">{preview.body}</div>
              )}
            </section>
          )}
        </div>
      )}
    </div>
  );
}

const TYPES: CustomerType[] = ['HORECA', 'SUPERMARKET', 'RETAIL', 'WALKIN'];

const NOTICE_STATUS: Record<NoticeView['status'], { label: string; tone: Tone }> = {
  PENDING: { label: 'Waiting to go out', tone: 'blue' },
  DELIVERING: { label: 'Going out', tone: 'blue' },
  COMPLETED: { label: 'E-mails written', tone: 'emerald' },
  FAILED: { label: 'Stopped', tone: 'rose' },
};

/** The service's own limits on a notice (NoticeDto): a title of 3–120 characters, a body of 1–3000. */
const NOTICE_TITLE_MIN = 3;

/** What a notice still lacks before the service would take it (null: ready). Said beside the button, never a silent grey. */
function noticeMissing(n: { title: string; body: string; audience: NoticeAudience }): string | null {
  const title = n.title.trim();
  if (!title) return 'Write a title (it is the e-mail’s subject).';
  if (title.length < NOTICE_TITLE_MIN) return `The title needs at least ${NOTICE_TITLE_MIN} characters.`;
  if (!n.body.trim()) return 'Write the notice.';
  if (n.audience.kind === 'TYPES' && n.audience.types.length === 0) return 'Choose at least one customer type.';
  if (n.audience.kind === 'CUSTOMERS' && n.audience.customerIds.length === 0) return 'Choose at least one customer.';
  return null;
}

/** Rows of the chosen-customers list drawn at a time: typing narrows the rest. */
const PICK_SHOWN = 200;

/** A customer ticked for a notice: kept by itself, so it stays ticked whatever the next search finds. */
interface Picked {
  id: string;
  name: string;
  code: string | null;
  area: string | null;
  email: string | null;
}

function Notices() {
  const actor = useActor();
  const email = useEmailActions();
  const noticesQuery = useNotices();
  const notices = noticesQuery.data ?? [];
  const { data: settings } = useEmailSettings();
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [kind, setKind] = useState<NoticeAudience['kind']>('ALL');
  const [types, setTypes] = useState<CustomerType[]>(['HORECA']);
  const [picked, setPicked] = useState<Picked[]>([]);
  const ids = useMemo(() => picked.map((c) => c.id), [picked]);
  // Chosen customers: searched on the server by name, code, phone or GSTIN once typing pauses (one page of matches), never
  // the whole directory; the ticked ones stay on top
  const [find, setFind] = useState('');
  const term = useDebouncedValue(find.trim());
  const customerSearch = useCustomerSearch(term, kind === 'CUSTOMERS');
  const found = customerSearch.data?.rows;
  const pickList = useMemo<Picked[]>(() => {
    const chosen = new Set(ids);
    const matches = (found ?? []).filter((c) => !chosen.has(c.id)).map((c) => ({ id: c.id, name: c.name, code: c.code, area: c.area ?? null, email: c.email ?? null }));
    return [...picked, ...matches];
  }, [found, ids, picked]);
  const toggle = (c: Picked, on: boolean) => setPicked((list) => (on ? [...list.filter((x) => x.id !== c.id), c] : list.filter((x) => x.id !== c.id)));
  const audience: NoticeAudience = kind === 'ALL' ? { kind } : kind === 'TYPES' ? { kind, types } : { kind, customerIds: ids };
  const input = useMemo(() => ({ title, body, audience }), [title, body, kind, types, ids]); // eslint-disable-line react-hooks/exhaustive-deps
  const titleShort = title.trim().length > 0 && title.trim().length < NOTICE_TITLE_MIN;
  const missing = noticeMissing(input);
  const ready = missing === null;
  // The preview is asked once typing pauses, not on every key, and only for a notice the service would take
  const [debounced, setDebounced] = useState(input);
  useEffect(() => {
    const h = setTimeout(() => setDebounced(input), 400);
    return () => clearTimeout(h);
  }, [input]);
  const settled = debounced === input;
  const { data: preview, error, isFetching: previewing } = useNoticePreview(debounced, noticeMissing(debounced) === null);
  const send = useAction(() => email.sendNotice(input, actor.id));
  const canSend = actor.can(DESK_ACCESS.noticeSend);
  const skipped = preview ? preview.total - preview.withEmail : 0;
  const allow = settings?.sender.allowList;
  const checking = ready && (!settled || previewing || !preview);
  const seesOutbox = actor.allows(DESK_ACCESS.emailOutbox);
  // A notice cannot be called back once it goes: the count and the subject are said before it does
  const askSend = async () => {
    if (!preview) return;
    const ok = await confirm({
      title: `Send “${title.trim()}” to ${countOf(preview.total, 'customer', 'customers')}?`,
      message: `${countOf(preview.withEmail, 'e-mail', 'e-mails')} go out${skipped ? `; ${countOf(skipped, 'customer', 'customers')} without an address ${skipped === 1 ? 'is' : 'are'} skipped` : ''}. A sent notice cannot be called back.`,
      confirmLabel: 'Send notice',
      tone: 'warning',
    });
    if (!ok) return;
    send.mutate(undefined, {
      onSuccess: (r) => {
        toast.success(`${r.noticeNo}: ${countOf(r.queued, 'e-mail', 'e-mails')} to go${r.skipped ? `, ${countOf(r.skipped, 'customer', 'customers')} without an address skipped` : ''}.`);
        setTitle('');
        setBody('');
      },
    });
  };

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <section className="card space-y-3 p-5">
        <h2 className="text-title-sm font-semibold text-slate-900">New notice</h2>
        <label className="block">
          <span className="label">Title (the subject)</span>
          <input
            className="input"
            value={title}
            maxLength={120}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Price revision from 1 November"
            aria-label="Title (the subject)"
            aria-invalid={titleShort || undefined}
            aria-describedby="notice-title-hint"
          />
          <span id="notice-title-hint" className={cx('mt-1 block text-xs', titleShort ? 'text-rose-700' : 'text-slate-500')}>
            {NOTICE_TITLE_MIN} to 120 characters{titleShort ? ` (${title.trim().length} so far)` : ''}.
          </span>
        </label>
        <label className="block">
          <span className="label">Notice</span>
          <textarea aria-label="Notice" className="input" rows={6} value={body} maxLength={3000} onChange={(e) => setBody(e.target.value)} placeholder="Dear customer, …" />
        </label>
        <div>
          <span className="label">Send to</span>
          <Segmented value={kind} onChange={setKind} options={[{ value: 'ALL', label: 'All customers' }, { value: 'TYPES', label: 'Customer types' }, { value: 'CUSTOMERS', label: 'Chosen customers' }]} />
          {kind === 'TYPES' && (
            <div className="mt-2 flex flex-wrap gap-2">
              {TYPES.map((ty) => (
                <label key={ty} className={cx('flex min-h-[44px] cursor-pointer items-center gap-2 rounded-xl border px-3 text-sm', types.includes(ty) ? 'border-brand-400 bg-brand-50' : 'border-slate-200')}>
                  <input type="checkbox" className="cursor-pointer" checked={types.includes(ty)} onChange={(e) => setTypes((x) => (e.target.checked ? [...x, ty] : x.filter((y) => y !== ty)))} />
                  {CUSTOMER_TYPE_LABEL[ty]}
                </label>
              ))}
            </div>
          )}
          {kind === 'CUSTOMERS' && (
            <div className="mt-2 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="search"
                  className="input min-w-0 flex-1"
                  value={find}
                  onChange={(e) => setFind(e.target.value)}
                  placeholder="Find by name, code, phone or GSTIN"
                  aria-label="Find a customer"
                />
                <span className="text-xs text-slate-600" aria-live="polite">
                  {countOf(ids.length, 'customer', 'customers')} chosen
                </span>
                {ids.length > 0 && (
                  <Button size="sm" variant="ghost" onClick={() => setPicked([])}>
                    Clear
                  </Button>
                )}
              </div>
              <div className="max-h-64 space-y-1 overflow-y-auto overscroll-contain rounded-xl border border-slate-200 p-2" aria-busy={customerSearch.isFetching || undefined}>
                {customerSearch.error && !found && <LoadFailed error={customerSearch.error} onRetry={customerSearch.refetch} what="the customers" />}
                {!found && !customerSearch.error && pickList.length === 0 && <p className="px-2 py-3 text-sm text-slate-500">Looking up customers…</p>}
                {found && pickList.length === 0 && <p className="px-2 py-3 text-sm text-slate-500">No customer matches “{find.trim()}”.</p>}
                {pickList.slice(0, PICK_SHOWN).map((c) => (
                  <label key={c.id} className="flex min-h-[44px] cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-slate-50">
                    <input type="checkbox" className="cursor-pointer" checked={ids.includes(c.id)} onChange={(e) => toggle(c, e.target.checked)} />
                    <span className="min-w-0 flex-1">
                      <span className="block break-words">{c.name}</span>
                      {/* The code tells apart customers with the same name */}
                      <span className="block font-mono text-[11px] text-slate-500">
                        {[c.code, c.area].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                    {!c.email && <span className="shrink-0 text-xs text-slate-600">no e-mail</span>}
                  </label>
                ))}
                {pickList.length > PICK_SHOWN && (
                  <p className="px-2 py-1.5 text-xs text-slate-500">
                    Showing {PICK_SHOWN} of {pickList.length.toLocaleString('en-IN')}: type to narrow.
                  </p>
                )}
                {found && moreMatches(found.length, customerSearch.data?.total) && <p className="px-2 py-1.5 text-xs text-slate-500">{moreMatches(found.length, customerSearch.data?.total)}</p>}
              </div>
            </div>
          )}
        </div>
        {error && (
          <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700" role="alert">
            {error.message}
          </p>
        )}
        <div className="flex flex-wrap items-center justify-end gap-2">
          {!canSend ? (
            <span className="text-xs text-slate-600">Your role can write and preview a notice; sending it is for those who send notices.</span>
          ) : missing ? (
            <span className="text-xs text-slate-600" role="status">
              {missing}
            </span>
          ) : preview && settled && preview.total === 0 ? (
            <span className="text-xs text-slate-600" role="status">
              No customer matches the chosen group.
            </span>
          ) : null}
          {canSend && (
            <Button offline="pause" disabled={!ready || checking || !preview || preview.total === 0} busy={send.isPending} busyLabel="Sending…" onClick={() => void askSend()}>
              <Send className="h-4 w-4" /> {!ready ? 'Send notice' : checking ? 'Checking who gets it…' : `Send to ${countOf(preview?.total ?? 0, 'customer', 'customers')}`}
            </Button>
          )}
        </div>
      </section>

      <div className="space-y-5">
        {preview && (
          <section className="card p-5">
            <span className="label">Preview{preview.sampleCustomer && ` (as ${preview.sampleCustomer} gets it)`}</span>
            <div className="font-semibold text-slate-900">{preview.subject}</div>
            <div className="mt-3 whitespace-pre-wrap break-words rounded-xl border border-slate-200 bg-white p-4 text-sm leading-relaxed text-slate-800">{preview.body}</div>
            <div className="mt-3 text-xs text-slate-600">
              {preview.withEmail} with an address ·{' '}
              {skipped > 0 ? (
                <>
                  {skipped} skipped (no address)
                  {preview.skippedNames.length > 0 && `${preview.skippedPartial ? ', for example ' : ': '}${preview.skippedNames.join(', ')}`}
                  {preview.skippedPartial && (
                    <>
                      {' · '}
                      <Link to="/billing/email?tab=missing" className="font-medium text-brand-700 hover:underline">
                        customers without e-mail
                      </Link>
                    </>
                  )}
                </>
              ) : (
                'none skipped'
              )}
            </div>
            {settings && !settings.sender.configured && (
              <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">No mail provider is connected: every one of these e-mails will be recorded and end Not sent.</p>
            )}
            {allow && (
              <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
                Only customers whose address is on the allow-list ({allow.addresses} address{allow.addresses === 1 ? '' : 'es'}
                {allow.domains ? ` and ${allow.domains} domain${allow.domains === 1 ? '' : 's'}` : ''}) really receive it. The rest are queued and end Not sent; the
                outbox shows each one.
              </p>
            )}
          </section>
        )}
        <section className="card p-5">
          <h2 className="text-title-sm font-semibold text-slate-900">Sent notices</h2>
          {/* A notice writes one e-mail per customer with an address into the outbox; what happens to each is there */}
          <p className="mb-2 mt-0.5 text-xs text-slate-600">
            Each notice puts one e-mail per customer with an address into the outbox, where it goes out within seconds.{' '}
            {allow ? 'Only allow-listed addresses receive it; the rest end Not sent.' : ''}
          </p>
          {noticesQuery.error && !noticesQuery.data ? (
            <LoadFailed error={noticesQuery.error} onRetry={noticesQuery.refetch} what="the sent notices" />
          ) : noticesQuery.isLoading ? (
            <SkeletonTable columns={2} rows={3} widths={[2, 1]} tableOnly label="Loading the sent notices…" />
          ) : notices.length === 0 ? (
            <p className="text-sm text-slate-600">No notices sent yet.</p>
          ) : (
            <ul className="divide-y divide-slate-100 text-sm">
              {notices.map((n) => (
                <li key={n.id} className="py-2">
                  <div className="flex flex-wrap justify-between gap-2">
                    <span className="font-medium text-slate-900">{n.title}</span>
                    <span className="font-mono text-xs text-slate-600">{n.noticeNo}</span>
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-600">
                    <MappedBadge map={NOTICE_STATUS} value={n.status} />
                    <span>
                      {countOf(n.recipients, "customer", "customers")}
                      {n.queued != null && ` · ${countOf(n.queued, "e-mail", "e-mails")} put in the outbox`}
                      {n.skipped ? ` · ${n.skipped} without an address` : ''} · {formatDateTime(n.createdAt)}
                    </span>
                  </div>
                  {seesOutbox && (n.queued ?? 0) > 0 && (
                    <Link
                      to={`/billing/email?event=NOTICE&search=${encodeURIComponent(n.title)}`}
                      className="mt-1 inline-flex min-h-[32px] items-center text-xs font-semibold text-brand-700 hover:underline [@media(pointer:coarse)]:min-h-[44px]"
                    >
                      See what happened to each e-mail
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
