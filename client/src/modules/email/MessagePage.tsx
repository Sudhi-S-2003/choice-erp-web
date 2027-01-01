// One e-mail, frozen as it was queued (choice-doc plans/EMAIL-TEMPLATE-ENGINE.md section 8): the HTML exactly as it went
// out, in the sandboxed frame; its plain-text part; the values it was rendered from (data and system, a code masked); the
// template and version it came from; who it went to, what happened to it and what it carried. Nothing here changes when the
// template changes later. "Preview with today's version" draws the same values with the live version beside it, saves
// nothing and says so. Resend (a copy of one that went out), cancel (one still queued) and queue again (one that failed,
// bounced, was skipped or cancelled) need email:outbox_manage.
import { ArrowLeft, Ban, Eye, EyeOff, Paperclip, RefreshCw, Send } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { versionWords, type MessageView, type ValueRow } from '../../api/emailViews';
import { isApiError } from '../../api/errors';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { LoadFailed } from '../../components/messages';
import { Photo } from '../../components/Photo';
import { Button, Notice, EmptyState, PageHeader, SkeletonForm, Table, TableScroll, TBody, TD, TH, THead, TR, confirm } from '../../components/ui';
import { CANCELLABLE_STATUSES, EMAIL_STATUS_LABEL, HELD_AT_PROVIDER_NOTE, isSecurityCategory, REQUEUABLE_STATUSES, RESENDABLE_STATUSES, type EmailStatus } from '../../domain/email';
import { useActor } from '../../hooks/useActor';
import { useAction } from '../../hooks/useApi';
import { useRequestKey } from '../../hooks/useRequestKey';
import { useEmailMessage, useMessageTodayPreview } from '../../hooks/useEmail';
import { useEmailActions } from '../../hooks/useEmailActions';
import { formatInstant } from '../../lib/time';
import { askNote } from '../../store/noteDialog';
import { toast } from '../../store/toast';
import { EmailPreview, useStickyFrame } from './EmailFrame';
import { EmailAreaNav, MessageStatusBadge, NoAccess, outboxBase } from './shared';

/** A file's size in words: 12.4 KB. */
const sizeText = (n: number | null) => (n === null ? '' : n < 1024 ? `${n} bytes` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

export default function MessagePage() {
  const { id } = useParams();
  const { pathname, state } = useLocation();
  const base = outboxBase(pathname);
  const back = typeof (state as { back?: unknown } | null)?.back === 'string' ? (state as { back: string }).back : base;
  const actor = useActor();
  const { data: m, error, refetch, isFetching } = useEmailMessage(id);
  const inArea = base.startsWith('/admin/');

  const header = (
    <Link to={back} className="inline-flex min-h-[36px] items-center gap-1 text-sm font-medium text-brand-700 hover:underline [@media(pointer:coarse)]:min-h-[44px]">
      <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back to the outbox
    </Link>
  );
  if (!actor.can(DESK_ACCESS.emailOutbox)) {
    return (
      <div className="space-y-4">
        {header}
        <NoAccess what="the e-mail outbox" />
      </div>
    );
  }
  if (!m) {
    return (
      <div className="space-y-4">
        {header}
        {error && isApiError(error) && error.status === 404 ? (
          <EmptyState icon={Send} title="This e-mail is not in this book" description="It may belong to the other book (F3 switches books), or the link is wrong." />
        ) : error ? (
          <LoadFailed error={error} onRetry={refetch} what="this e-mail" />
        ) : (
          <SkeletonForm fields={6} />
        )}
      </div>
    );
  }
  return (
    <div className="space-y-5">
      {header}
      <PageHeader eyebrow={`${m.templateName} · ${m.messageNo}`} title={m.subject} subtitle={`From ${m.templateKey}, ${versionWords(m.version, m.isTest)}.`} actions={<MessageActions m={m} />} />
      {inArea && <EmailAreaNav />}
      <MessageBody m={m} onRefresh={() => void refetch()} refreshing={isFetching} />
    </div>
  );
}

function MessageActions({ m }: { m: MessageView }) {
  const actor = useActor();
  const email = useEmailActions();
  // 0.2.0 part 5-20b (N4): one Idempotency-Key per message on this screen, kept until a resend succeeds, so a retry after a lost
  // answer (or a second press) answers the first copy instead of sending a second e-mail
  const resendKey = useRequestKey('resend');
  const resend = useAction(() => resendKey.run(m.id, (key) => email.resend(m.id, key)));
  const cancel = useAction((reason: string) => email.cancel(m.id, reason));
  const requeue = useAction(() => email.requeue([m.id]));
  if (!actor.can(DESK_ACCESS.emailQueue)) return null;
  // A stored body to send again: the text part is kept with the HTML, and both go after 24 months
  const hasBody = m.text !== null && !m.prunedAt;
  const mayResend = RESENDABLE_STATUSES.includes(m.status) && !isSecurityCategory(m.category) && hasBody;
  const mayCancel = CANCELLABLE_STATUSES.includes(m.status);
  const mayRequeue = REQUEUABLE_STATUSES.includes(m.status) && hasBody;
  const onResend = async () => {
    const ok = await confirm({
      title: `Send ${m.messageNo} again?`,
      message: `The same e-mail, exactly as it went out, goes again to ${m.to ?? 'the same address'} as a new e-mail with its own number.${m.cc.length + m.bcc.length > 0 ? ' Only to that address: its copies (CC and BCC) are not sent again.' : ''}`,
      confirmLabel: 'Send again',
    });
    if (ok) resend.mutate(undefined, { onSuccess: (r) => toast.success(r.duplicate ? `${m.messageNo} was already sent again as ${r.messageNo}.` : `${m.messageNo} sent again as ${r.messageNo}.`) });
  };
  const onCancel = async () => {
    const reason = await askNote({
      title: `Cancel ${m.messageNo}?`,
      message: 'It will not go out. It can be queued again later.',
      label: 'Reason (optional)',
      required: false,
      confirmLabel: 'Cancel the e-mail',
      tone: 'danger',
    });
    if (reason !== null) cancel.mutate(reason, { onSuccess: () => toast.info(`${m.messageNo} cancelled.`) });
  };
  return (
    <>
      {mayCancel && (
        <Button variant="secondary" offline="pause" className="text-rose-700" busy={cancel.isPending} busyLabel="Cancelling…" onClick={() => void onCancel()}>
          <Ban className="h-4 w-4" aria-hidden="true" /> Cancel
        </Button>
      )}
      {mayRequeue && (
        <Button offline="pause" busy={requeue.isPending} busyLabel="Queueing…" onClick={() => requeue.mutate(undefined, { onSuccess: () => toast.info(`${m.messageNo} queued again.`) })}>
          <RefreshCw className="h-4 w-4" aria-hidden="true" /> Queue again
        </Button>
      )}
      {mayResend && (
        <Button variant="secondary" offline="pause" busy={resend.isPending} busyLabel="Sending…" onClick={() => void onResend()}>
          <Send className="h-4 w-4" aria-hidden="true" /> Send again
        </Button>
      )}
    </>
  );
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-slate-600">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </>
  );
}

/** The frozen message's parts; exported for its tests. */
export function MessageBody({ m, onRefresh, refreshing }: { m: MessageView; onRefresh?: () => void; refreshing?: boolean }) {
  // The frame of the message as it went out: kept while a queued message is read again, a new one after "Show again"
  const sticky = useStickyFrame(m.frameUrl, m.id);
  const showAgain = onRefresh
    ? () => {
        sticky.renew();
        onRefresh();
      }
    : undefined;
  const actor = useActor();
  // Today's version draws the stored values: the template's preview route, which also asks to read the outbox
  const mayPreview = actor.can(DESK_ACCESS.emailTemplates) && actor.can(DESK_ACCESS.emailOutbox) && !!m.values && !m.isTest;
  const [today, setToday] = useState(false);
  const preview = useMessageTodayPreview(m.templateKey, m.id, mayPreview && today);
  const opensTemplate = actor.can(DESK_ACCESS.emailTemplates) && actor.can(DESK_ACCESS.supervisorDesk);
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <MessageStatusBadge status={m.status} />
        {m.reason && <span className="break-words text-sm text-slate-700">{m.reason}</span>}
      </div>
      <section className="card p-5" aria-label="Who and when">
        <dl className="grid grid-cols-[minmax(6rem,auto)_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-sm sm:grid-cols-[8rem_minmax(0,1fr)]">
          <Detail label="From">
            {m.fromName} &lt;{m.fromAddress}&gt;
          </Detail>
          {m.replyTo && <Detail label="Reply-to">{m.replyTo}</Detail>}
          <Detail label="To">{m.to ? `${m.customerName ?? ''} <${m.to}>`.trim() : <span className="text-slate-600">{m.customerName ?? 'The recipient'}: no e-mail address</span>}</Detail>
          {m.cc.length > 0 && <Detail label="CC">{m.cc.join(', ')}</Detail>}
          {m.bcc.length > 0 && <Detail label="BCC">{m.bcc.join(', ')}</Detail>}
          <Detail label="Made">
            {m.triggeredByName}, {formatInstant(m.createdAt)}
          </Detail>
          <Detail label="Template">
            {opensTemplate ? (
              <Link to={`/admin/email/templates/${encodeURIComponent(m.templateKey)}`} className="font-medium text-brand-700 hover:underline">
                {m.templateName}
              </Link>
            ) : (
              m.templateName
            )}{' '}
            <span className="font-mono text-xs text-slate-600">{m.templateKey}</span>, {versionWords(m.version, m.isTest)}
          </Detail>
          {(m.orderNo || m.invoiceNo) && <Detail label="For">{[m.orderNo && `order ${m.orderNo}`, m.invoiceNo && `invoice ${m.invoiceNo}`].filter(Boolean).join(', ')}</Detail>}
          {m.sentAt && <Detail label="Sent">{formatInstant(m.sentAt)}</Detail>}
          {m.deliveredAt && <Detail label="Delivered">{formatInstant(m.deliveredAt)}</Detail>}
          {m.deliveryDetails && <Detail label="Mail server">{m.deliveryDetails}</Detail>}
          {m.status === 'HELD_AT_PROVIDER' && <Detail label="Held">{HELD_AT_PROVIDER_NOTE}</Detail>}
          <Detail label="Attempts">
            {m.attempts}
            {m.nextAttemptAt && ` · next ${formatInstant(m.nextAttemptAt)}`}
          </Detail>
        </dl>
      </section>

      {m.prunedAt ? (
        <Notice tone="neutral">
          The body and values of this e-mail were removed on {formatInstant(m.prunedAt, undefined, 'date')}, after 24 months. Who it went to and what happened to it stay.
        </Notice>
      ) : (
        <div className={today && mayPreview ? 'grid gap-5 xl:grid-cols-2' : ''}>
          <section className="card p-5" aria-label="As it went out">
            <EmailPreview
              email={{ subject: m.subject, preheader: m.preheader, frameUrl: sticky.frameUrl, text: m.text }}
              title={`${m.messageNo}: as it went out`}
              note="As it went out. It never changes."
              onRefresh={showAgain}
              refreshing={refreshing}
              actions={
                mayPreview && (
                  <Button size="sm" variant="secondary" offline="pause" aria-pressed={today} onClick={() => setToday((t) => !t)}>
                    {today ? <EyeOff className="h-3.5 w-3.5" aria-hidden="true" /> : <Eye className="h-3.5 w-3.5" aria-hidden="true" />} {today ? "Hide today's version" : "Preview with today's version"}
                  </Button>
                )
              }
            />
          </section>
          {today && mayPreview && (
            <section className="card border-dashed p-5" aria-label="Preview with today's version">
              {preview.error ? (
                <LoadFailed error={preview.error} onRetry={preview.refetch} what="today's version of this e-mail" />
              ) : !preview.data ? (
                <SkeletonForm fields={4} />
              ) : (
                <EmailPreview
                  email={preview.data}
                  onRefresh={() => void preview.refetch()}
                  refreshing={preview.isFetching}
                  title={`${m.messageNo}: preview with today's version`}
                  note={`Preview with today's live version${preview.data.source.version ? ` (version ${preview.data.source.version})` : ''} and the values this e-mail was sent with. Not sent, not saved.`}
                />
              )}
            </section>
          )}
        </div>
      )}

      {m.values && <ValuesUsed values={m.values} />}
      {!m.values && !m.prunedAt && (
        <p className="text-sm text-slate-600">{m.isTest ? 'A test e-mail keeps no values: it was filled with the template’s examples.' : 'No values were kept with this e-mail.'}</p>
      )}

      {(m.attachmentNames.length > 0 || m.attachmentsSent.length > 0) && (
        <section className="card p-5" aria-label="Attachments">
          <h2 className="mb-2 text-title-sm font-semibold text-slate-900">Attachments</h2>
          {m.attachmentsSent.length > 0 ? (
            <ul className="space-y-1 text-sm">
              {m.attachmentsSent.map((a, i) => (
                <li key={`${a.name}-${i}`} className="flex flex-wrap items-baseline gap-x-2">
                  <Paperclip className="h-3.5 w-3.5 shrink-0 self-center text-slate-500" aria-hidden="true" />
                  <span className="font-medium text-slate-800 [overflow-wrap:anywhere]">{a.name}</span>
                  {a.skipped ? <span className="text-xs text-amber-800">left out: {a.skipped}</span> : <span className="text-xs text-slate-600">{sizeText(a.size)}</span>}
                  {a.sha256 && <span className="font-mono text-[11px] text-slate-500 [overflow-wrap:anywhere]">SHA-256 {a.sha256}</span>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-slate-700">To attach when it goes out: {m.attachmentNames.join(', ')}.</p>
          )}
          {m.podPhotoUrl && <Photo src={m.podPhotoUrl} alt="Proof of delivery" className="mt-3 h-40 w-full max-w-xs" />}
        </section>
      )}

      <section className="card p-5" aria-label="History">
        <h2 className="mb-2 text-title-sm font-semibold text-slate-900">History</h2>
        <ul className="space-y-1 text-sm text-slate-700">
          {m.history.map((h, i) => (
            <li key={i} className="flex flex-wrap gap-x-2">
              <span className="whitespace-nowrap tabular-nums text-slate-500">{formatInstant(h.at)}</span>
              <span className="font-semibold">{EMAIL_STATUS_LABEL[h.status as EmailStatus] ?? h.status}</span>
              {h.note && <span className="break-words">{h.note}</span>}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function ValueTable({ label, rows }: { label: string; rows: ValueRow[] }) {
  return (
    <TableScroll label={label} className="rounded-xl border border-slate-200">
      <Table density="compact" className="sm:min-w-[480px]">
        <THead>
          <TH width="45%">Value</TH>
          <TH>As sent</TH>
        </THead>
        <TBody>
          {rows.map((r) => (
            <TR key={r.path} hover={false} className="align-top">
              <TD className="font-mono text-xs text-slate-700 [overflow-wrap:anywhere]">{`{{${r.path}}}`}</TD>
              <TD className="whitespace-pre-wrap break-words text-slate-800 [overflow-wrap:anywhere]">{r.value || <span className="text-slate-400">empty</span>}</TD>
            </TR>
          ))}
        </TBody>
      </Table>
    </TableScroll>
  );
}

function ValuesUsed({ values }: { values: { data: ValueRow[]; system: ValueRow[] } }) {
  return (
    <section className="card space-y-4 p-5" aria-label="Values used">
      <div>
        <h2 className="text-title-sm font-semibold text-slate-900">Values used</h2>
        <p className="text-xs text-slate-600">What this e-mail was filled with when it was queued. A one-time code is never kept: it shows as ********.</p>
      </div>
      {values.data.length > 0 && (
        <div className="space-y-1.5">
          <h3 className="text-sm font-semibold text-slate-800">Sent by the caller (data)</h3>
          <ValueTable label="Values sent by the caller" rows={values.data} />
        </div>
      )}
      {values.system.length > 0 && (
        <div className="space-y-1.5">
          <h3 className="text-sm font-semibold text-slate-800">Filled in by the system</h3>
          <ValueTable label="Values filled in by the system" rows={values.system} />
        </div>
      )}
    </section>
  );
}
