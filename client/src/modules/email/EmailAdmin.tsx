// F (point 12): the supervisor's customer e-mail screens — sender and switches, templates with merge
// fields and a live preview on real data, and notices to all customers or a group. Every save is in the
// activity log. Delivery itself is not configured in this build (see the outbox).
import { useQuery } from '@tanstack/react-query';
import { Bell, FileText, Megaphone, RotateCcw, Save, Send, SlidersHorizontal } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Navigate, NavLink, useParams } from 'react-router-dom';
import { Badge, Button, PageHeader, Segmented, cx } from '../../components/ui';
import { DEMO_ACCESS } from '../../data/demoAccess';
import { useActor } from '../../hooks/useActor';
import { useAction, useCustomers, useEmailSettings, useEmailTemplates, useNotices } from '../../hooks/useApi';
import { formatDateTime } from '../../lib/format';
import { api } from '../../services/api';
import { EMAIL_EVENTS, EVENT_LABEL, EVENT_WHEN } from '../../services/email';
import { toast } from '../../store/toast';
import type { CustomerType, EmailEvent, EmailSettings, NoticeAudience } from '../../types';
import { CUSTOMER_TYPE_LABEL } from '../billing/Customers';
import { DeliveryOffBanner } from './Outbox';

const TABS = [
  { to: '/admin/email', label: 'Settings', icon: SlidersHorizontal },
  { to: '/admin/email/templates', label: 'Templates', icon: FileText },
  { to: '/admin/email/notices', label: 'Notices', icon: Megaphone },
];

export default function EmailAdmin() {
  const { tab } = useParams();
  const { can } = useActor();
  if (!can(DEMO_ACCESS.emailSettings)) return <Navigate to="/billing/email" replace />;
  return (
    <div className="space-y-5">
      <PageHeader eyebrow="Supervisor" title="Customer e-mail" subtitle="What goes to customers from the no-reply address, when, and in what words." />
      <DeliveryOffBanner />
      <nav className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1 scrollbar-none">
        {TABS.map((t) => (
          <NavLink
            key={t.to}
            to={t.to}
            end
            className={({ isActive }) =>
              cx('flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium ring-1 ring-inset', isActive ? 'bg-brand-50 text-brand-700 ring-brand-200' : 'bg-white text-slate-600 ring-slate-200 hover:text-slate-900')
            }
          >
            <t.icon className="h-4 w-4" /> {t.label}
          </NavLink>
        ))}
      </nav>
      {tab === 'templates' ? <Templates /> : tab === 'notices' ? <Notices /> : <SettingsForm />}
    </div>
  );
}

function Row({ title, hint, children }: { title: ReactNode; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="grid gap-3 p-5 sm:grid-cols-[1fr_320px] sm:items-center">
      <span>
        <span className="block text-sm font-semibold text-slate-900">{title}</span>
        {hint && <span className="mt-0.5 block text-xs text-slate-500">{hint}</span>}
      </span>
      <span>{children}</span>
    </div>
  );
}

function SettingsForm() {
  const { data } = useEmailSettings();
  const actor = useActor();
  const [f, setF] = useState<(Omit<EmailSettings, 'creditWarnPct' | 'overdueDays'> & { creditWarnPct: string; overdueDays: string[] }) | null>(null);
  useEffect(() => {
    if (data) setF({ ...data, creditWarnPct: String(data.creditWarnPct), overdueDays: [0, 1, 2].map((i) => (data.overdueDays[i] != null ? String(data.overdueDays[i]) : '')) });
  }, [data]);
  const save = useAction(() =>
    api.updateEmailSettings(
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
  if (!f || !data) return null;
  return (
    <div className="max-w-3xl space-y-5">
      <section className="card divide-y divide-slate-100">
        <Row title="Sender name" hint="Shown as who the e-mail is from.">
          <input className="input" value={f.senderName} onChange={(e) => setF({ ...f, senderName: e.target.value })} />
        </Row>
        <Row title="No-reply address" hint="The address mail goes out from; replies to it are not read.">
          <input className="input" type="email" value={f.senderAddress} onChange={(e) => setF({ ...f, senderAddress: e.target.value })} />
        </Row>
        <Row title="Reply-to" hint="Where a customer’s reply goes.">
          <input className="input" type="email" value={f.replyTo} onChange={(e) => setF({ ...f, replyTo: e.target.value })} />
        </Row>
        <Row title="Footer" hint="Added under every e-mail.">
          <textarea className="input" rows={3} value={f.footer} onChange={(e) => setF({ ...f, footer: e.target.value })} />
        </Row>
        <Row title="Credit warning at" hint="E-mail a customer once their outstanding reaches this % of the limit (once until they pay again).">
          <span className="flex items-center gap-2">
            <input type="number" min={1} max={100} className="input w-24 text-right" value={f.creditWarnPct} onChange={(e) => setF({ ...f, creditWarnPct: e.target.value })} />
            <span className="text-xs text-slate-500">% of the credit limit</span>
          </span>
        </Row>
        <Row title="Overdue reminders at" hint="Days past the due date; each stage is sent once per bill. Leave a box empty for fewer stages.">
          <span className="flex items-center gap-2">
            {f.overdueDays.map((d, i) => (
              <input key={i} type="number" min={1} className="input w-20 text-right" value={d} onChange={(e) => setF({ ...f, overdueDays: f.overdueDays.map((x, j) => (j === i ? e.target.value : x)) })} aria-label={`Reminder stage ${i + 1}`} />
            ))}
            <span className="text-xs text-slate-500">days</span>
          </span>
        </Row>
      </section>

      <section className="card">
        <div className="border-b border-slate-100 px-5 py-3 text-sm font-semibold text-slate-900">
          <Bell className="mr-1.5 inline h-4 w-4 text-slate-400" />
          Events
        </div>
        <div className="divide-y divide-slate-100">
          {EMAIL_EVENTS.map((e) => (
            <label key={e} className="flex min-h-[48px] cursor-pointer items-start gap-3 px-5 py-3">
              <input type="checkbox" className="mt-1 h-4 w-4 rounded" checked={f.events[e]} onChange={(x) => setF({ ...f, events: { ...f.events, [e]: x.target.checked } })} />
              <span>
                <span className="block text-sm font-semibold text-slate-900">{EVENT_LABEL[e]}</span>
                <span className="block text-xs text-slate-500">{EVENT_WHEN[e]}</span>
              </span>
              <Badge tone={f.events[e] ? 'emerald' : 'slate'} className="ml-auto">
                {f.events[e] ? 'On' : 'Off'}
              </Badge>
            </label>
          ))}
        </div>
      </section>

      <div className="flex items-center justify-between gap-3">
        <span className="text-xs text-slate-500">
          Mail provider: <b>{data.sender.configured ? data.sender.name : 'none (delivery not configured)'}</b>
        </span>
        <Button disabled={save.isPending} onClick={() => save.mutate(undefined, { onSuccess: () => toast.success('E-mail settings saved.') })}>
          <Save className="h-4 w-4" /> Save settings
        </Button>
      </div>
    </div>
  );
}

function Templates() {
  const { data: templates = [] } = useEmailTemplates();
  const actor = useActor();
  const [event, setEvent] = useState<EmailEvent>('INVOICE');
  const t = templates.find((x) => x.event === event);
  const [draft, setDraft] = useState<{ subject: string; body: string } | null>(null);
  const [focus, setFocus] = useState<'subject' | 'body'>('body');
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const subjectRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (t) setDraft({ subject: t.subject, body: t.body });
  }, [t?.event, t?.subject, t?.body]); // eslint-disable-line react-hooks/exhaustive-deps
  const [debounced, setDebounced] = useState(draft);
  useEffect(() => {
    const h = setTimeout(() => setDebounced(draft), 250);
    return () => clearTimeout(h);
  }, [draft]);
  const { data: preview } = useQuery({
    queryKey: ['email-preview', event, debounced],
    queryFn: () => api.previewEmailTemplate(event, debounced!),
    enabled: !!debounced,
    placeholderData: (p) => p,
  });
  const save = useAction(() => api.saveEmailTemplate(event, draft, actor.id));
  const reset = useAction(() => api.resetEmailTemplate(event, actor.id));
  const dirty = !!t && !!draft && (draft.subject !== t.subject || draft.body !== t.body);
  const errors = preview?.errors ?? [];

  const insert = (field: string) => {
    if (!draft) return;
    const token = `{${field}}`;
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

  return (
    <div className="grid gap-5 lg:grid-cols-[240px_minmax(0,1fr)]">
      <nav className="card h-fit divide-y divide-slate-100">
        {templates.map((x) => (
          <button
            key={x.event}
            type="button"
            onClick={() => setEvent(x.event)}
            className={cx('flex min-h-[48px] w-full items-center justify-between gap-2 px-4 py-2.5 text-left text-sm', x.event === event ? 'bg-brand-50 font-semibold text-brand-800' : 'text-slate-700 hover:bg-slate-50')}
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
                <p className="text-xs text-slate-500">{t.when}</p>
              </div>
              <span className="text-xs text-slate-500">{t.isDefault ? 'Built-in default' : `Edited by ${t.updatedBy}, ${formatDateTime(t.updatedAt!)}`}</span>
            </div>
            <label className="block">
              <span className="label">Subject</span>
              <input ref={subjectRef} className="input" value={draft.subject} onFocus={() => setFocus('subject')} onChange={(e) => setDraft({ ...draft, subject: e.target.value })} />
            </label>
            <label className="block">
              <span className="label">Message</span>
              <textarea ref={bodyRef} className="input font-mono text-[13px]" rows={10} value={draft.body} onFocus={() => setFocus('body')} onChange={(e) => setDraft({ ...draft, body: e.target.value })} />
            </label>
            <div>
              <span className="label">Merge fields (click to insert into the {focus})</span>
              <div className="flex flex-wrap gap-1.5">
                {t.fields.map((m) => (
                  <button key={m.key} type="button" onClick={() => insert(m.key)} title={m.label} className="rounded-lg bg-slate-100 px-2 py-1 font-mono text-[11px] font-semibold text-slate-700 ring-1 ring-inset ring-slate-200 hover:bg-brand-50 hover:text-brand-700">
                    {`{${m.key}}`}
                  </button>
                ))}
              </div>
            </div>
            {errors.length > 0 && (
              <ul className="list-disc rounded-lg bg-rose-50 py-2 pl-8 pr-3 text-xs text-rose-700">
                {errors.map((e) => (
                  <li key={e}>{e}</li>
                ))}
              </ul>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              {dirty && (
                <Button variant="ghost" offline="ok" onClick={() => setDraft({ subject: t.subject, body: t.body })}>
                  Undo changes
                </Button>
              )}
              {!t.isDefault && (
                <Button variant="secondary" offline="pause" disabled={reset.isPending} onClick={() => reset.mutate(undefined, { onSuccess: () => toast.info(`${t.label}: back to the default.`) })}>
                  <RotateCcw className="h-4 w-4" /> Reset to default
                </Button>
              )}
              <Button disabled={!dirty || errors.length > 0 || save.isPending} onClick={() => save.mutate(undefined, { onSuccess: () => toast.success(`${t.label} template saved.`) })}>
                <Save className="h-4 w-4" /> Save template
              </Button>
            </div>
          </section>
          {preview && (
            <section className="card p-5">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <span className="label mb-0">Preview with real data</span>
                <span className="text-xs text-slate-500">Using {preview.source}</span>
              </div>
              <div className="text-xs text-slate-500">
                To: {preview.customerName ?? '—'} {preview.to ? `<${preview.to}>` : '(no e-mail address)'}
              </div>
              <div className="mt-1 font-semibold text-slate-900">{preview.subject}</div>
              <div className="mt-3 whitespace-pre-wrap rounded-xl border border-slate-200 bg-white p-4 text-sm leading-relaxed text-slate-800">{preview.body}</div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}

const TYPES: CustomerType[] = ['HORECA', 'SUPERMARKET', 'RETAIL', 'WALKIN'];

function Notices() {
  const actor = useActor();
  const { data: customers = [] } = useCustomers('');
  const { data: notices = [] } = useNotices();
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [kind, setKind] = useState<NoticeAudience['kind']>('ALL');
  const [types, setTypes] = useState<CustomerType[]>(['HORECA']);
  const [ids, setIds] = useState<string[]>([]);
  const audience: NoticeAudience = kind === 'ALL' ? { kind } : kind === 'TYPES' ? { kind, types } : { kind, customerIds: ids };
  const input = useMemo(() => ({ title, body, audience }), [title, body, kind, types, ids]); // eslint-disable-line react-hooks/exhaustive-deps
  const { data: preview, error } = useQuery({ queryKey: ['notice-preview', input], queryFn: () => api.previewNotice(input), retry: false, enabled: title.trim().length >= 3 && body.trim().length > 0 });
  const send = useAction(() => api.sendNotice(input, actor.id));

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <section className="card space-y-3 p-5">
        <h2 className="text-title-sm font-semibold text-slate-900">New notice</h2>
        <label className="block">
          <span className="label">Title (the subject)</span>
          <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Price revision from 1 November" />
        </label>
        <label className="block">
          <span className="label">Notice</span>
          <textarea className="input" rows={6} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Dear customer, …" />
        </label>
        <div>
          <span className="label">Send to</span>
          <Segmented value={kind} onChange={setKind} options={[{ value: 'ALL', label: 'All customers' }, { value: 'TYPES', label: 'Customer types' }, { value: 'CUSTOMERS', label: 'Chosen customers' }]} />
          {kind === 'TYPES' && (
            <div className="mt-2 flex flex-wrap gap-2">
              {TYPES.map((t) => (
                <label key={t} className={cx('flex min-h-[40px] cursor-pointer items-center gap-2 rounded-xl border px-3 text-sm', types.includes(t) ? 'border-brand-400 bg-brand-50' : 'border-slate-200')}>
                  <input type="checkbox" checked={types.includes(t)} onChange={(e) => setTypes((x) => (e.target.checked ? [...x, t] : x.filter((y) => y !== t)))} />
                  {CUSTOMER_TYPE_LABEL[t]}
                </label>
              ))}
            </div>
          )}
          {kind === 'CUSTOMERS' && (
            <div className="mt-2 max-h-56 space-y-1 overflow-y-auto rounded-xl border border-slate-200 p-2">
              {customers.map((c) => (
                <label key={c.id} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-slate-50">
                  <input type="checkbox" checked={ids.includes(c.id)} onChange={(e) => setIds((x) => (e.target.checked ? [...x, c.id] : x.filter((y) => y !== c.id)))} />
                  <span className="flex-1">{c.name}</span>
                  {!c.email && <span className="text-xs text-slate-400">no e-mail</span>}
                </label>
              ))}
            </div>
          )}
        </div>
        {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">{(error as Error).message}</p>}
        <div className="flex justify-end">
          <Button
            disabled={!preview || send.isPending}
            onClick={() =>
              send.mutate(undefined, {
                onSuccess: (r) => {
                  toast.success(`${r.notice.noticeNo}: ${r.queued} e-mail(s) queued${r.skipped ? `, ${r.skipped} skipped (no address)` : ''}.`);
                  setTitle('');
                  setBody('');
                },
              })
            }
          >
            <Send className="h-4 w-4" /> Send to {preview?.recipients.length ?? 0} customer(s)
          </Button>
        </div>
      </section>

      <div className="space-y-5">
        {preview && (
          <section className="card p-5">
            <span className="label">Preview{preview.sampleCustomer && ` (as ${preview.sampleCustomer} gets it)`}</span>
            <div className="font-semibold text-slate-900">{preview.subject}</div>
            <div className="mt-3 whitespace-pre-wrap rounded-xl border border-slate-200 bg-white p-4 text-sm leading-relaxed text-slate-800">{preview.body}</div>
            <div className="mt-3 text-xs text-slate-500">
              {preview.recipients.filter((r) => r.email).length} with an address ·{' '}
              {preview.recipients.filter((r) => !r.email).length > 0 ? `skipped (no address): ${preview.recipients.filter((r) => !r.email).map((r) => r.name).join(', ')}` : 'none skipped'}
            </div>
          </section>
        )}
        <section className="card p-5">
          <h2 className="mb-2 text-title-sm font-semibold text-slate-900">Sent notices</h2>
          {notices.length === 0 ? (
            <p className="text-sm text-slate-500">No notices sent yet.</p>
          ) : (
            <ul className="divide-y divide-slate-100 text-sm">
              {notices.map((n) => (
                <li key={n.id} className="py-2">
                  <div className="flex justify-between gap-2">
                    <span className="font-medium text-slate-900">{n.title}</span>
                    <span className="font-mono text-xs text-slate-500">{n.noticeNo}</span>
                  </div>
                  <div className="text-xs text-slate-500">
                    {n.recipients} recipient(s) · {formatDateTime(n.createdAt)}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
