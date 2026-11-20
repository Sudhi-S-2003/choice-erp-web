// F (point 12): the customer e-mail outbox. Every e-mail the system raised (rendered from its template, with its
// attachments) and what happened to it. Billing and the supervisor use it; the MD reads it. The supervisor can queue mail
// again and run the reminder and statement check. Live, the e-mail service queues, sends and sweeps by itself; the banner
// says what its mail provider really does.
import { AtSign, ChevronRight, Clock, Mail, MailWarning, Paperclip, RefreshCw, Search, Send } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type { EmailMessageView, EmailSenderView, OutboxRowView, WithoutEmailRow } from '../../api/emailViews';
import { LoadFailed } from '../../components/messages';
import { Badge, Button, EmptyState, Modal, PageHeader, ResultsRegion, Segmented, Select, SkeletonForm, SkeletonTable, Table, TableScroll, TBody, TD, TH, THead, TR, cx, type Tone } from '../../components/ui';
import { moreMatches, SearchSelect, type SelectOption } from '../../components/SearchSelect';
import { VirtualList, blockSpacer, tableSpacer } from '../../components/VirtualList';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { useActor } from '../../hooks/useActor';
import { useAction, useCustomerSearch, useCustomersWithoutEmail, useEmailMessage, useEmailOutbox } from '../../hooks/useApi';
import { useDebouncedValue } from '../../hooks/useDebounce';
import { useEmailActions } from '../../hooks/useEmailActions';
import { countOf, formatDateTime } from '../../lib/format';
import { ALL_EMAIL_EVENTS, EMAIL_STATUS_LABEL, EVENT_LABEL } from '../../domain/email';
import { toast } from '../../store/toast';
import type { EmailEvent, EmailStatus } from '../../types';
import { CUSTOMER_TYPE_LABEL } from '../billing/Customers';
import { CustomerEmailButton } from './CustomerEmail';

export const EMAIL_STATUS_TONE: Record<EmailStatus, Tone> = {
  QUEUED: 'blue',
  SENDING: 'blue',
  SENT: 'emerald',
  DELIVERED: 'emerald',
  NOT_SENT: 'amber',
  DELAYED: 'amber',
  HELD: 'amber',
  FAILED: 'rose',
  DELIVERY_FAILED: 'rose',
  BOUNCED: 'rose',
  SKIPPED: 'slate',
};
export const EmailStatusBadge = ({ status }: { status: EmailStatus }) => (
  <Badge tone={EMAIL_STATUS_TONE[status]} dot>
    {EMAIL_STATUS_LABEL[status]}
  </Badge>
);

/** Mail that can be queued again: refused, given up on, bounced, undelivered, or skipped. */
const REQUEUABLE: readonly EmailStatus[] = ['NOT_SENT', 'FAILED', 'SKIPPED', 'BOUNCED', 'DELIVERY_FAILED'];
/** The status chips always offered; any other status with mail in the book joins them. */
const STATUS_CHIPS: readonly EmailStatus[] = ['QUEUED', 'SENT', 'DELIVERED', 'NOT_SENT', 'SKIPPED', 'FAILED', 'BOUNCED'];

/** What the mail provider really does, wherever e-mail shows: nothing when it sends to everyone. */
export function DeliveryBanner({ sender }: { sender: EmailSenderView | undefined }) {
  if (!sender) return null;
  const allow = sender.allowList;
  if (sender.configured && !allow) return null;
  // Who still gets real mail, in words. The server sends counts only, never the addresses or domains themselves, so the
  // banner names no example: a domain list usually holds common public mailbox providers, whose customers are really mailed
  const who = allow
    ? [
        allow.addresses ? `${allow.addresses} exact address${allow.addresses === 1 ? '' : 'es'}` : '',
        allow.domains ? `every address at ${allow.domains} listed domain${allow.domains === 1 ? '' : 's'}` : '',
      ]
        .filter(Boolean)
        .join(', and ')
    : '';
  return (
    <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900" role="status">
      <MailWarning className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      {!sender.configured ? (
        <span>
          <b>E-mail delivery is not configured.</b> Every e-mail is rendered and recorded here exactly as it would be sent, then marked <b>Not sent</b>. Once a mail provider is connected,
          the supervisor can queue these again.
        </span>
      ) : (
        <span>
          <b>Real mail goes out only to the allow-list</b> ({who || 'a few listed addresses'}). Every other e-mail is written and kept here, marked{' '}
          <b>Not sent</b>. A customer whose address is on the list (a common public mailbox domain may be listed) really is mailed, so check the address before you queue
          an e-mail. To see a delivery, use a customer whose address is on the allow-list (set it with the e-mail button on the
          customer&rsquo;s ledger) and queue the e-mail again.
        </span>
      )}
    </div>
  );
}

export default function Outbox() {
  const actor = useActor();
  const email = useEmailActions();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'missing' ? 'missing' : 'outbox';
  // A link can open the outbox already filtered (a notice's e-mails: ?event=NOTICE&search=its title)
  const [event, setEvent] = useState<EmailEvent | ''>(() => {
    const e = params.get('event');
    return e && (ALL_EMAIL_EVENTS as readonly string[]).includes(e) ? (e as EmailEvent) : '';
  });
  const [customerId, setCustomerId] = useState('');
  const [status, setStatus] = useState<EmailStatus | ''>('');
  const [search, setSearch] = useState(() => params.get('search') ?? '');
  // The subject search goes to the server once typing pauses, not on every key
  const subject = useDebouncedValue(search.trim());
  const [pages, setPages] = useState(1);
  const [openId, setOpenId] = useState<string | null>(params.get('email'));
  const { data, isLoading, isFetching, error, refetch } = useEmailOutbox({ event, customerId, status, search: subject }, pages);
  // The customer filter searches the server as you type (one page of matches per pause), so the outbox never reads
  // every customer just to fill a dropdown
  const [customerText, setCustomerText] = useState('');
  const customerSearch = useCustomerSearch(customerText);
  const customers = customerSearch.data?.rows;
  // "All customers" first, then each match with its code and area under the name
  const customerOptions = useMemo<SelectOption[]>(
    () => [{ value: '', label: 'All customers' }, ...(customers ?? []).map((c) => ({ value: c.id, label: c.name, hint: [c.code, c.area].filter(Boolean).join(' · ') || undefined }))],
    [customers],
  );
  // "All events" first, then every event by its name
  const eventOptions = useMemo(() => [{ value: '', label: 'All events' }, ...ALL_EMAIL_EVENTS.map((e) => ({ value: e, label: EVENT_LABEL[e] }))], []);
  const missingQuery = useCustomersWithoutEmail();
  const missing = missingQuery.data;
  const managesQueue = actor.can(DESK_ACCESS.emailQueue);
  const managesSettings = actor.can(DESK_ACCESS.emailSettings);
  const run = useAction(() => email.runScheduled());
  // A changed filter starts again from the newest 100
  const filter = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setPages(1);
  };
  const rows = data?.rows ?? [];
  const counts = data?.counts ?? {};
  const chips = [...STATUS_CHIPS, ...(Object.keys(counts) as EmailStatus[]).filter((s) => !STATUS_CHIPS.includes(s) && (counts[s] ?? 0) > 0)];

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Customer e-mail"
        title="E-mail outbox"
        subtitle="Order confirmations, invoice copies, receipts, credit notices, reminders, statements, delivery confirmations and notices, from the no-reply address."
        actions={
          <>
            {managesQueue && (
              <Button
                variant="secondary"
                offline="pause"
                busy={run.isPending}
                onClick={() =>
                  run.mutate(undefined, {
                    onSuccess: (r) => toast.info(r.overdue + r.statements ? `Queued ${countOf(r.overdue, 'overdue reminder')} and ${countOf(r.statements, 'statement')}.` : 'Nothing due: reminders and statements are up to date.'),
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
      <DeliveryBanner sender={data?.sender} />
      <Segmented
        value={tab}
        onChange={(t) => setParams(t === 'missing' ? { tab: 'missing' } : {})}
        options={[
          { value: 'outbox', label: `Outbox (${data?.total ?? 0})` },
          { value: 'missing', label: `Customers without e-mail${missing ? ` (${missing.total})` : ''}` },
        ]}
      />

      {tab === 'missing' ? (
        missingQuery.error && !missing ? (
          <LoadFailed error={missingQuery.error} onRetry={missingQuery.refetch} what="the customers without an e-mail address" />
        ) : !missing ? (
          <SkeletonTable columns={3} rows={6} widths={[2.4, 1, 1]} tableOnly label="Loading the customers without an e-mail address…" />
        ) : (
          <MissingEmails rows={missing.rows} total={missing.total} />
        )
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:flex lg:flex-wrap lg:items-end">
            <label className="block lg:w-64">
              <span className="label">Subject</span>
              <span className="relative block">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" aria-hidden="true" />
                <input className="input pl-9" type="search" value={search} onChange={(e) => filter(setSearch)(e.target.value)} placeholder="Words in the subject" />
              </span>
            </label>
            <div className="block lg:w-52">
              <label htmlFor="outbox-event" className="label">
                Event
              </label>
              <Select id="outbox-event" value={event} onChange={(v) => filter(setEvent)(v as EmailEvent | '')} options={eventOptions} />
            </div>
            {/* The label sits beside the field, not around it: a click in the open list must not reach the field again */}
            <div className="block sm:col-span-2 lg:w-64">
              <label htmlFor="outbox-customer" className="label">
                Customer
              </label>
              <SearchSelect
                id="outbox-customer"
                value={customerId}
                onChange={filter(setCustomerId)}
                options={customerOptions}
                onSearch={setCustomerText}
                loading={customerSearch.isFetching}
                searchPlaceholder="Name, code, phone or GSTIN"
                more={moreMatches(customers?.length ?? 0, customerSearch.data?.total)}
              />
            </div>
            <div className="sm:col-span-2">
              <span className="label">Status (counts are the whole book)</span>
              <div className="flex flex-wrap gap-1.5">
                {(['', ...chips] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    aria-pressed={status === s}
                    onClick={() => filter(setStatus)(s)}
                    className={cx(
                      'min-h-[36px] cursor-pointer rounded-full px-3 py-1 text-xs font-semibold ring-1 ring-inset [@media(pointer:coarse)]:min-h-[44px]',
                      status === s ? 'bg-brand-600 text-white ring-brand-600' : 'bg-white text-slate-700 ring-slate-200 hover:ring-slate-300',
                    )}
                  >
                    {s ? EMAIL_STATUS_LABEL[s] : 'All'} <span className={cx('tabular-nums', status === s ? 'text-white/80' : 'text-slate-500')}>{s ? (counts[s] ?? 0) : (data?.total ?? 0)}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
          {/* The results keep their place while the search and filters change: a shorter answer never pulls them up */}
          <ResultsRegion className="space-y-5" aria-busy={isFetching || undefined}>
            {error && !data ? (
              <LoadFailed error={error} onRetry={refetch} what="the outbox" />
            ) : rows.length === 0 ? (
              isLoading ? (
                <SkeletonTable columns={5} rows={6} widths={[1.6, 1.6, 2.4, 1, 1]} label="Loading the outbox…" />
              ) : (
                <EmptyState icon={<Mail className="h-7 w-7" />} title="No e-mails here" hint="E-mails appear as orders, invoices, receipts and deliveries happen, and when reminders and statements fall due." />
              )
            ) : (
              <OutboxRows rows={rows} onOpen={setOpenId} />
            )}
            {rows.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                <span>
                  Showing {rows.length.toLocaleString('en-IN')} of {(data?.matched ?? rows.length).toLocaleString('en-IN')}, newest first
                </span>
                {data?.more && (
                  <Button variant="secondary" size="sm" offline="pause" disabled={isFetching} onClick={() => setPages((p) => p + 1)}>
                    Show older e-mails
                  </Button>
                )}
              </div>
            )}
          </ResultsRegion>
        </>
      )}
      <MessageModal id={openId} onClose={() => setOpenId(null)} canRequeue={managesQueue} />
    </div>
  );
}

function OutboxRows({ rows, onOpen }: { rows: OutboxRowView[]; onOpen: (id: string) => void }) {
  // The boxes the rows sit in: no height of their own, so the page scrolls and the rows in view follow the window
  const cardBox = useRef<HTMLDivElement>(null);
  const tableBox = useRef<HTMLDivElement>(null);
  return (
    <>
      <div ref={cardBox} className="md:hidden">
        <ul aria-label="E-mails">
          <VirtualList rows={rows} scrollRef={cardBox} estimate={132} getKey={(m) => m.id} spacer={blockSpacer}>
            {(m, measure) => (
              <li {...measure} className="pb-2">
                <button type="button" onClick={() => onOpen(m.id)} className="card block min-h-[48px] w-full cursor-pointer p-4 text-left hover:bg-brand-50/40">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-medium text-slate-900">{EVENT_LABEL[m.event]}</div>
                      <div className="font-mono text-xs text-slate-600">{m.messageNo}</div>
                    </div>
                    <EmailStatusBadge status={m.status} />
                  </div>
                  <div className="mt-2 break-words text-sm text-slate-800">{m.subject}</div>
                  {m.attachments.length > 0 && (
                    <div className="mt-1 flex items-start gap-1 text-xs text-slate-600">
                      <Paperclip className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span className="min-w-0 [overflow-wrap:anywhere]">{m.attachments.map((x) => x.name).join(', ')}</span>
                    </div>
                  )}
                  <div className="mt-1 text-xs text-slate-600 [overflow-wrap:anywhere]">
                    {m.customerName ?? 'Staff'} · {m.to ?? 'no address'}
                  </div>
                  {m.reason && <div className="mt-1 break-words text-xs text-slate-600">{m.reason}</div>}
                  <div className="mt-1 text-xs text-slate-500">
                    {formatDateTime(m.createdAt)}
                    {m.triggeredByName && <> · {m.triggeredByName}</>}
                  </div>
                </button>
              </li>
            )}
          </VirtualList>
        </ul>
      </div>
      {/* Every column at every width: a narrow window scrolls the table sideways (with the cue) instead of hiding Subject and Raised */}
      {/* The header floats under the top bar on a long list; the widths keep every column in its place whatever a search
          or a filter brings (Subject takes the rest) */}
      <TableScroll label="E-mails" stickyFirst className="card hidden md:block" scrollRef={tableBox}>
        <Table className="min-w-[960px]">
          <THead>
            <TH width="10.5rem">E-mail</TH>
            <TH width="13rem">To</TH>
            <TH>Subject</TH>
            <TH width="10rem">Status</TH>
            <TH width="9.5rem">Raised</TH>
            <TH width="3rem">
              <span className="sr-only">Open</span>
            </TH>
          </THead>
          <TBody>
            <VirtualList rows={rows} scrollRef={tableBox} estimate={72} getKey={(m) => m.id} spacer={tableSpacer(6)}>
              {(m, measure) => (
                <TR {...measure} onOpen={() => onOpen(m.id)} className="align-top">
                  <TD>
                    <div className="break-words font-medium text-slate-900">{EVENT_LABEL[m.event]}</div>
                    <div className="whitespace-nowrap font-mono text-xs text-slate-600">{m.messageNo}</div>
                  </TD>
                  <TD>
                    <div className="break-words text-slate-900">{m.customerName ?? 'Staff'}</div>
                    <div className="break-all text-xs text-slate-600">{m.to ?? 'no address'}</div>
                  </TD>
                  <TD>
                    <div className="break-words text-slate-800">{m.subject}</div>
                    {m.attachments.length > 0 && (
                      <div className="flex items-start gap-1 text-xs text-slate-600">
                        <Paperclip className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span className="min-w-0 [overflow-wrap:anywhere]">{m.attachments.map((x) => x.name).join(', ')}</span>
                      </div>
                    )}
                  </TD>
                  <TD>
                    <EmailStatusBadge status={m.status} />
                    {m.reason && <div className="mt-0.5 break-words text-xs text-slate-600">{m.reason}</div>}
                  </TD>
                  <TD className="text-xs text-slate-600">
                    <div className="break-words">{m.triggeredByName}</div>
                    <div className="whitespace-nowrap text-slate-500">{formatDateTime(m.createdAt)}</div>
                  </TD>
                  <TD className="text-slate-600">
                    <ChevronRight className="h-4 w-4" aria-hidden="true" />
                  </TD>
                </TR>
              )}
            </VirtualList>
          </TBody>
        </Table>
      </TableScroll>
    </>
  );
}

function MissingEmails({ rows, total }: { rows: WithoutEmailRow[]; total: number }) {
  // The list's box: no height of its own, so the page scrolls and the rows in view follow the window
  const box = useRef<HTMLDivElement>(null);
  if (rows.length === 0) return <EmptyState icon={<AtSign className="h-7 w-7" />} title="Every customer has an e-mail address" />;
  return (
    <div className="space-y-2">
      <div ref={box} className="card">
        <ul className="divide-y divide-slate-100" aria-label="Customers without an e-mail address">
          <VirtualList rows={rows} scrollRef={box} estimate={76} getKey={(c) => c.id} spacer={blockSpacer}>
            {(c, measure) => (
              <li {...measure} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <Link to={`/billing/customers/${c.id}`} className="font-medium text-slate-900 hover:text-brand-700">
                    {c.name}
                  </Link>
                  <div className="text-xs text-slate-600">
                    {[c.code, c.customerType && CUSTOMER_TYPE_LABEL[c.customerType], c.phone].filter(Boolean).join(' · ')}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-xs tabular-nums text-slate-600">{c.skipped} skipped</span>
                  <CustomerEmailButton customerId={c.id} name={c.name} email={null} />
                </div>
              </li>
            )}
          </VirtualList>
        </ul>
      </div>
      {total > rows.length && <p className="text-xs text-slate-600">Showing the first {rows.length.toLocaleString('en-IN')} of {total.toLocaleString('en-IN')}.</p>}
    </div>
  );
}

/** Only an address the browser can show by itself (a photo kept elsewhere is named, not shown broken). */
const showable = (url: string | null) => (url && /^(https:|data:image\/|blob:)/.test(url) ? url : null);

function MessageModal({ id, onClose, canRequeue }: { id: string | null; onClose: () => void; canRequeue: boolean }) {
  const { data: m, error, refetch } = useEmailMessage(id);
  const actor = useActor();
  const email = useEmailActions();
  const requeue = useAction(() => email.requeue([id!], actor.id));
  if (!id) return null;
  // While it loads, or when it cannot be read: the dialog opens all the same, with the shape of the e-mail or the failure
  if (!m)
    return (
      <Modal
        open
        onClose={onClose}
        size="lg"
        title="E-mail"
        footer={
          <Button variant="secondary" offline="ok" onClick={onClose}>
            Close
          </Button>
        }
      >
        {error ? <LoadFailed error={error} onRetry={refetch} what="this e-mail" /> : <SkeletonForm fields={4} />}
      </Modal>
    );
  const again = canRequeue && REQUEUABLE.includes(m.status);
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
            <Button offline="pause" busy={requeue.isPending} onClick={() => requeue.mutate(undefined, { onSuccess: () => toast.info(`${m.messageNo} queued again.`) })}>
              <RefreshCw className="h-4 w-4" /> Queue again
            </Button>
          )}
        </>
      }
    >
      <MessageBody m={m} />
    </Modal>
  );
}

function MessageBody({ m }: { m: EmailMessageView }) {
  const photo = showable(m.podPhotoUrl);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <EmailStatusBadge status={m.status} />
        {m.reason && <span className="text-sm text-slate-700">{m.reason}</span>}
      </div>
      <dl className="grid grid-cols-[90px_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
        <dt className="text-slate-600">From</dt>
        <dd className="break-words">
          {m.fromName} &lt;{m.fromAddress}&gt;
        </dd>
        {m.replyTo && (
          <>
            <dt className="text-slate-600">Reply-to</dt>
            <dd className="break-words">{m.replyTo}</dd>
          </>
        )}
        <dt className="text-slate-600">To</dt>
        <dd className="break-words">{m.to ? `${m.toName ?? ''} <${m.to}>` : <span className="text-slate-600">{m.toName ?? 'The customer'}: no e-mail address</span>}</dd>
        <dt className="text-slate-600">Raised by</dt>
        <dd>
          {m.triggeredByName}, {formatDateTime(m.createdAt)}
        </dd>
        {(m.orderNo || m.invoiceNo) && (
          <>
            <dt className="text-slate-600">For</dt>
            <dd>{[m.orderNo && `order ${m.orderNo}`, m.invoiceNo && `invoice ${m.invoiceNo}`].filter(Boolean).join(', ')}</dd>
          </>
        )}
        {m.deliveredAt && (
          <>
            <dt className="text-slate-600">Delivered</dt>
            <dd>{formatDateTime(m.deliveredAt)}</dd>
          </>
        )}
      </dl>
      <div className="whitespace-pre-wrap break-words rounded-xl border border-slate-200 bg-white p-4 text-sm leading-relaxed text-slate-800">{m.body}</div>
      {m.attachments.length > 0 && (
        <div>
          <div className="label">Attachments</div>
          <div className="flex flex-wrap gap-2">
            {m.attachments.map((a) => (
              <span key={`${a.kind}-${a.name}`} className="inline-flex items-center gap-1.5 rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">
                <Paperclip className="h-3.5 w-3.5" aria-hidden="true" /> {a.name}
              </span>
            ))}
          </div>
          {photo && <img src={photo} alt="Proof of delivery" className="mt-2 max-h-56 rounded-lg border border-slate-200" />}
        </div>
      )}
      <div>
        <div className="label">History</div>
        <ul className="space-y-1 text-xs text-slate-700">
          {m.history.map((h, i) => (
            <li key={i} className="flex flex-wrap gap-2">
              <span className="tabular-nums text-slate-500">{formatDateTime(h.at)}</span>
              <span className="font-semibold">{EMAIL_STATUS_LABEL[h.status]}</span>
              {h.note && <span>{h.note}</span>}
            </li>
          ))}
        </ul>
        <p className="mt-2 flex items-center gap-1 text-xs text-slate-600">
          <Send className="h-3.5 w-3.5" aria-hidden="true" /> Attempts {m.attempts}
          {m.maxAttempts != null && ` of ${m.maxAttempts}`}
          {m.nextAttemptAt && ` · next ${formatDateTime(m.nextAttemptAt)}`}
        </p>
      </div>
    </div>
  );
}
