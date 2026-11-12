// F (point 12): the customer e-mail outbox. Every e-mail the system raised — rendered from its template,
// with its attachments — and what happened to it. Delivery is not configured in this build, so mail ends
// "Not sent: delivery not configured", shown as such. Billing and the supervisor use it; the MD reads it.
// The supervisor can queue mail again (e.g. once a provider is connected) and run the scheduled check.
import { AtSign, Clock, Mail, MailWarning, Paperclip, RefreshCw, Send } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Badge, Button, EmptyState, Modal, PageHeader, Segmented, cx, type Tone } from '../../components/ui';
import { DEMO_ACCESS } from '../../data/demoAccess';
import { useActor } from '../../hooks/useActor';
import { useAction, useCustomers, useCustomersWithoutEmail, useEmailMessage, useEmailOutbox } from '../../hooks/useApi';
import { formatDateTime } from '../../lib/format';
import { api } from '../../services/api';
import { EMAIL_EVENTS, EMAIL_STATUS_LABEL, EVENT_LABEL } from '../../services/email';
import { toast } from '../../store/toast';
import type { EmailEvent, EmailStatus } from '../../types';
import { CUSTOMER_TYPE_LABEL } from '../billing/Customers';
import { CustomerEmailButton } from './CustomerEmail';

export const EMAIL_STATUS_TONE: Record<EmailStatus, Tone> = { QUEUED: 'blue', SENDING: 'blue', SENT: 'emerald', NOT_SENT: 'amber', FAILED: 'rose', SKIPPED: 'slate' };
export const EmailStatusBadge = ({ status }: { status: EmailStatus }) => (
  <Badge tone={EMAIL_STATUS_TONE[status]} dot>
    {EMAIL_STATUS_LABEL[status]}
  </Badge>
);

/** Delivery is off in this build: say so plainly wherever e-mail shows. */
export function DeliveryOffBanner() {
  return (
    <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
      <MailWarning className="mt-0.5 h-4 w-4 shrink-0" />
      <span>
        <b>E-mail delivery is not configured.</b> Every e-mail is rendered and recorded here exactly as it would be sent, then marked <b>Not sent: delivery not configured</b>. Connecting a mail
        provider (Phase 2) sends them; the supervisor can then queue these again.
      </span>
    </div>
  );
}

export default function Outbox() {
  const actor = useActor();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'missing' ? 'missing' : 'outbox';
  const [event, setEvent] = useState<EmailEvent | ''>('');
  const [customerId, setCustomerId] = useState('');
  const [status, setStatus] = useState<EmailStatus | ''>('');
  const [openId, setOpenId] = useState<string | null>(params.get('email'));
  const { data } = useEmailOutbox({ event, customerId, status });
  const { data: customers = [] } = useCustomers('');
  const { data: missing = [] } = useCustomersWithoutEmail();
  const managesQueue = actor.can(DEMO_ACCESS.emailQueue);
  const managesSettings = actor.can(DEMO_ACCESS.emailSettings);
  const run = useAction(() => api.runScheduledEmails());

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Customer e-mail"
        title="E-mail outbox"
        subtitle="Invoice copies, receipts, credit notices, reminders, statements, delivery confirmations and notices, from the no-reply address."
        actions={
          <>
            {managesQueue && (
              <Button
                variant="secondary"
                offline="pause"
                disabled={run.isPending}
                onClick={() =>
                  run.mutate(undefined, {
                    onSuccess: (r) => toast.info(r.overdue + r.statements ? `Queued ${r.overdue} overdue reminder(s) and ${r.statements} statement(s).` : 'Nothing due: reminders and statements are up to date.'),
                  })
                }
              >
                <Clock className="h-4 w-4" /> Check reminders now
              </Button>
            )}
            {managesSettings && (
              <Link to="/admin/email">
                <Button variant="secondary" offline="ok">
                  Settings & templates
                </Button>
              </Link>
            )}
          </>
        }
      />
      <DeliveryOffBanner />
      <Segmented
        value={tab}
        onChange={(t) => setParams(t === 'missing' ? { tab: 'missing' } : {})}
        options={[
          { value: 'outbox', label: `Outbox (${data?.total ?? 0})` },
          { value: 'missing', label: `Customers without e-mail (${missing.length})` },
        ]}
      />

      {tab === 'missing' ? (
        <MissingEmails rows={missing} />
      ) : (
        <>
          <div className="flex flex-wrap items-end gap-3">
            <label>
              <span className="label">Event</span>
              <select className="input w-52" value={event} onChange={(e) => setEvent(e.target.value as EmailEvent | '')}>
                <option value="">All events</option>
                {EMAIL_EVENTS.map((e) => (
                  <option key={e} value={e}>
                    {EVENT_LABEL[e]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span className="label">Customer</span>
              <select className="input w-64" value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
                <option value="">All customers</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <div>
              <span className="label">Status</span>
              <div className="flex flex-wrap gap-1.5">
                {(['', 'QUEUED', 'NOT_SENT', 'SKIPPED', 'SENT', 'FAILED'] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setStatus(s)}
                    className={cx('rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset', status === s ? 'bg-brand-600 text-white ring-brand-600' : 'bg-white text-slate-600 ring-slate-200 hover:ring-slate-300')}
                  >
                    {s ? EMAIL_STATUS_LABEL[s] : 'All'} <span className={cx('tabular-nums', status === s ? 'text-white/80' : 'text-slate-400')}>{s ? data?.counts[s] ?? 0 : data?.total ?? 0}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
          {!data || data.rows.length === 0 ? (
            <EmptyState icon={<Mail className="h-7 w-7" />} title="No e-mails here" hint="E-mails appear as invoices, receipts and deliveries happen, and when reminders and statements fall due." />
          ) : (
            <div className="card overflow-x-auto">
              <table className="w-full min-w-[920px] text-sm">
                <thead className="table-head">
                  <tr>
                    <th className="px-4 py-3">E-mail</th>
                    <th className="px-3 py-3">To</th>
                    <th className="px-3 py-3">Subject</th>
                    <th className="px-3 py-3">Status</th>
                    <th className="px-3 py-3">Raised</th>
                  </tr>
                </thead>
                <tbody>
                  {data.rows.map((m) => (
                    <tr key={m.id} onClick={() => setOpenId(m.id)} className="cursor-pointer border-t border-slate-100 hover:bg-brand-50/40">
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900">{EVENT_LABEL[m.event]}</div>
                        <div className="font-mono text-xs text-slate-500">{m.messageNo}</div>
                      </td>
                      <td className="px-3 py-3">
                        <div className="text-slate-900">{m.customerName ?? '—'}</div>
                        <div className="text-xs text-slate-500">{m.to ?? 'no address'}</div>
                      </td>
                      <td className="max-w-[340px] px-3 py-3">
                        <div className="truncate text-slate-800">{m.subject}</div>
                        {m.attachments.length > 0 && (
                          <div className="flex items-center gap-1 truncate text-xs text-slate-500">
                            <Paperclip className="h-3.5 w-3.5 shrink-0" /> {m.attachments.map((x) => x.name).join(', ')}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-3">
                        <EmailStatusBadge status={m.status} />
                        {m.reason && <div className="mt-0.5 max-w-[240px] text-xs text-slate-500">{m.reason}</div>}
                      </td>
                      <td className="px-3 py-3 text-xs text-slate-600">
                        {m.triggeredByName}
                        <div className="text-slate-400">{formatDateTime(m.createdAt)}</div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
      <MessageModal id={openId} onClose={() => setOpenId(null)} canRequeue={managesQueue} />
    </div>
  );
}

function MissingEmails({ rows }: { rows: Awaited<ReturnType<typeof api.customersWithoutEmail>> }) {
  if (rows.length === 0) return <EmptyState icon={<AtSign className="h-7 w-7" />} title="Every customer has an e-mail address" />;
  return (
    <div className="card overflow-x-auto">
      <table className="w-full min-w-[640px] text-sm">
        <thead className="table-head">
          <tr>
            <th className="px-4 py-3">Customer</th>
            <th className="px-3 py-3">Phone</th>
            <th className="px-3 py-3 text-right">E-mails skipped</th>
            <th className="px-3 py-3" />
          </tr>
        </thead>
        <tbody>
          {rows.map((c) => (
            <tr key={c.id} className="border-t border-slate-100">
              <td className="px-4 py-3">
                <Link to={`/billing/customers/${c.id}`} className="font-medium text-slate-900 hover:text-brand-700">
                  {c.name}
                </Link>
                <div className="text-xs text-slate-500">
                  {c.code} · {CUSTOMER_TYPE_LABEL[c.customerType]}
                </div>
              </td>
              <td className="px-3 py-3 text-slate-600">{c.phone}</td>
              <td className="px-3 py-3 text-right tabular-nums">{c.skipped}</td>
              <td className="px-3 py-3 text-right">
                <CustomerEmailButton customerId={c.id} name={c.name} email={null} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function MessageModal({ id, onClose, canRequeue }: { id: string | null; onClose: () => void; canRequeue: boolean }) {
  const { data: m } = useEmailMessage(id);
  const actor = useActor();
  const requeue = useAction(() => api.requeueEmails([id!], actor.id));
  if (!id || !m) return null;
  const again = canRequeue && (m.status === 'NOT_SENT' || m.status === 'FAILED' || m.status === 'SKIPPED');
  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={m.subject}
      subtitle={`${EVENT_LABEL[m.event]} · ${m.messageNo}`}
      footer={
        <>
          <Button variant="secondary" offline="ok" onClick={onClose}>
            Close
          </Button>
          {again && (
            <Button disabled={requeue.isPending} onClick={() => requeue.mutate(undefined, { onSuccess: () => toast.info(`${m.messageNo} queued again.`) })}>
              <RefreshCw className="h-4 w-4" /> Queue again
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <EmailStatusBadge status={m.status} />
          {m.reason && <span className="text-sm text-slate-600">{m.reason}</span>}
        </div>
        <dl className="grid grid-cols-[90px_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
          <dt className="text-slate-500">From</dt>
          <dd>
            {m.fromName} &lt;{m.fromAddress}&gt;
          </dd>
          <dt className="text-slate-500">Reply-to</dt>
          <dd>{m.replyTo}</dd>
          <dt className="text-slate-500">To</dt>
          <dd>{m.to ? `${m.customerName} <${m.to}>` : <span className="text-slate-400">{m.customerName}: no e-mail address</span>}</dd>
          <dt className="text-slate-500">Raised by</dt>
          <dd>
            {m.triggeredByName}, {formatDateTime(m.createdAt)}
          </dd>
        </dl>
        <div className="whitespace-pre-wrap rounded-xl border border-slate-200 bg-white p-4 text-sm leading-relaxed text-slate-800">{m.body}</div>
        {m.attachments.length > 0 && (
          <div>
            <div className="label">Attachments</div>
            <div className="flex flex-wrap gap-2">
              {m.attachments.map((a) => (
                <span key={a.name} className="inline-flex items-center gap-1.5 rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">
                  <Paperclip className="h-3.5 w-3.5" /> {a.name}
                </span>
              ))}
            </div>
            {m.podPhotoUrl && <img src={m.podPhotoUrl} alt="Proof of delivery" className="mt-2 max-h-56 rounded-lg border border-slate-200" />}
          </div>
        )}
        <div>
          <div className="label">History</div>
          <ul className="space-y-1 text-xs text-slate-600">
            {m.history.map((h, i) => (
              <li key={i} className="flex flex-wrap gap-2">
                <span className="tabular-nums text-slate-400">{formatDateTime(h.at)}</span>
                <span className="font-semibold">{EMAIL_STATUS_LABEL[h.status]}</span>
                {h.note && <span>{h.note}</span>}
              </li>
            ))}
          </ul>
          <p className="mt-2 flex items-center gap-1 text-xs text-slate-400">
            <Send className="h-3.5 w-3.5" /> Attempts {m.attempts} of {m.maxAttempts}
            {m.nextAttemptAt && ` · next ${formatDateTime(m.nextAttemptAt)}`}
          </p>
        </div>
      </div>
    </Modal>
  );
}
