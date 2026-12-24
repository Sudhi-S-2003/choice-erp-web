// Notices to customers (a tab of the outbox): write one, see who it reaches and how it reads, send it, and follow the sent
// ones. Routes, all on notification-email-service: GET /notices (email:notice_send or email:outbox_view), POST
// /notices/preview, POST /notices and POST /notices/:id/resume (email:notice_send). The service picks the recipients itself
// from the audience (never an address typed here), renders the live notice.broadcast template, and writes the e-mails in the
// background; a customer who stopped notices is left out. The preview shows the e-mail in the sandboxed frame.
import { Megaphone, Play, Send } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { noticeGroupRefusal } from '../../api/email';
import { NOTICE_NOT_SENDABLE, type NoticeView } from '../../api/emailViews';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { ErrorRef, LoadFailed } from '../../components/messages';
import { moreMatches, SearchSelect, type SelectOption } from '../../components/SearchSelect';
import { Button, MappedBadge, Pagination, Segmented, SkeletonTable, TextArea, confirm, cx, type StatusLook } from '../../components/ui';
import { useActor } from '../../hooks/useActor';
import { useAction, useCustomerSearch } from '../../hooks/useApi';
import { useRequestKey } from '../../hooks/useRequestKey';
import { useCustomerGroupList } from '../../hooks/useCustomerGroups';
import { useDebouncedValue } from '../../hooks/useDebounce';
import { useEmailStatusCounts, useNoticePreview, useNotices } from '../../hooks/useEmail';
import { useEmailActions } from '../../hooks/useEmailActions';
import { usePageState } from '../../hooks/usePager';
import { countOf } from '../../lib/format';
import { businessToday, formatInstant } from '../../lib/time';
import { isRangeSet } from '../../components/DateRangeField';
import { FilteredEmpty } from '../../components/FilteredEmpty';
import { SearchFilterBar } from '../../components/SearchFilterBar';
import { range, useListFilters } from '../../hooks/useListFilters';
import { toast } from '../../store/toast';
import type { CustomerType } from '../../types';
import { CUSTOMER_TYPE_LABEL } from '../billing/Customers';
import { EmailPreview } from './EmailFrame';
import { outboxLink } from './outboxFilters';

const TYPES: CustomerType[] = ['HORECA', 'SUPERMARKET', 'RETAIL', 'WALKIN'];

const NOTICE_STATUS: Record<NoticeView['status'], StatusLook> = {
  PENDING: { label: 'Waiting to go out', tone: 'blue' },
  DELIVERING: { label: 'Going out', tone: 'blue' },
  COMPLETED: { label: 'E-mails written', tone: 'emerald' },
  FAILED: { label: 'Stopped', tone: 'rose' },
};

/** The service's limits on a notice (NoticeDto): a title of 3 to 150 characters, a body of 1 to 3,000. */
export const NOTICE_TITLE_MIN = 3;
export const NOTICE_TITLE_MAX = 150;
export const NOTICE_BODY_MAX = 3000;

type Audience = { kind: 'ALL' } | { kind: 'TYPES'; types: string[] } | { kind: 'CUSTOMERS'; customerIds: string[] } | { kind: 'GROUP'; groupId: string };

/** What a notice still lacks before the service would take it (null: ready). Said beside the button, never a silent grey. */
export function noticeMissing(n: { title: string; body: string; audience: Audience }): string | null {
  const title = n.title.trim();
  if (!title) return 'Write a title (it is the e-mail’s subject).';
  if (title.length < NOTICE_TITLE_MIN) return `The title needs at least ${NOTICE_TITLE_MIN} characters.`;
  if (!n.body.trim()) return 'Write the notice.';
  if (n.audience.kind === 'TYPES' && n.audience.types.length === 0) return 'Choose at least one customer type.';
  if (n.audience.kind === 'CUSTOMERS' && n.audience.customerIds.length === 0) return 'Choose at least one customer.';
  if (n.audience.kind === 'GROUP' && !n.audience.groupId) return 'Choose a customer group.';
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

/** The customer group a notice goes to (0.2.0 step 5-11). */
interface PickedGroup {
  id: string;
  name: string;
  memberCount: number;
}

/** Active customer groups searched on the server (one page of 50 matches); the chosen one stays named whatever the next search finds. */
function GroupPicker({ value, onChange, enabled }: { value: PickedGroup | null; onChange: (g: PickedGroup | null) => void; enabled: boolean }) {
  const [text, setText] = useState('');
  const page = useCustomerGroupList({ q: text, status: 'ACTIVE' }, 50, enabled);
  const items = page.data?.pages[0]?.items;
  const options = useMemo<SelectOption[]>(() => (items ?? []).map((g) => ({ value: g.id, label: g.name, hint: countOf(g.memberCount, 'customer') })), [items]);
  const pick = (id: string) => {
    const g = items?.find((x) => x.id === id);
    onChange(g ? { id: g.id, name: g.name, memberCount: g.memberCount } : null);
  };
  return (
    <SearchSelect
      ariaLabel="Customer group"
      value={value?.id ?? ''}
      onChange={pick}
      options={options}
      onSearch={setText}
      loading={page.isFetching}
      search
      placeholder="Choose a customer group"
      searchPlaceholder="Group name"
      selectedLabel={value?.name}
      more={page.hasNextPage ? 'More groups match: type to narrow' : undefined}
      disabled={!enabled}
    />
  );
}

export default function Notices({ base }: { base: string }) {
  const actor = useActor();
  const email = useEmailActions();
  const canSend = actor.can(DESK_ACCESS.noticeSend);
  // 0.2.0 step 5-11: a customer group as the audience, picked from GET /customers/groups (customer:read)
  const canPickGroup = actor.can(DESK_ACCESS.customerGroupsView);
  const seesOutbox = actor.can(DESK_ACCESS.emailOutbox);
  const counts = useEmailStatusCounts(seesOutbox);
  const allow = counts.data?.sender.allowList ?? null;
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [kind, setKind] = useState<Audience['kind']>('ALL');
  const [types, setTypes] = useState<string[]>(['HORECA']);
  const [picked, setPicked] = useState<Picked[]>([]);
  const [group, setGroup] = useState<PickedGroup | null>(null);
  const ids = useMemo(() => picked.map((c) => c.id), [picked]);
  // Chosen customers: searched on the server once typing pauses (one page of matches), never the whole directory
  const [find, setFind] = useState('');
  const term = useDebouncedValue(find.trim());
  const customerSearch = useCustomerSearch(term, canSend && kind === 'CUSTOMERS');
  const found = customerSearch.data?.rows;
  const pickList = useMemo<Picked[]>(() => {
    const chosen = new Set(ids);
    const matches = (found ?? []).filter((c) => !chosen.has(c.id)).map((c) => ({ id: c.id, name: c.name, code: c.code, area: c.area ?? null, email: c.email ?? null }));
    return [...picked, ...matches];
  }, [found, ids, picked]);
  const toggle = (c: Picked, on: boolean) => setPicked((list) => (on ? [...list.filter((x) => x.id !== c.id), c] : list.filter((x) => x.id !== c.id)));
  const input = useMemo(() => {
    const audience: Audience = kind === 'ALL' ? { kind } : kind === 'TYPES' ? { kind, types } : kind === 'GROUP' ? { kind, groupId: group?.id ?? '' } : { kind, customerIds: ids };
    return { title, body, audience };
  }, [title, body, kind, types, ids, group]);
  const titleShort = title.trim().length > 0 && title.trim().length < NOTICE_TITLE_MIN;
  const missing = noticeMissing(input);
  const ready = missing === null;
  // The preview is asked once typing pauses, not on every key, and only for a notice the service would take
  const [debounced, setDebounced] = useState(input);
  useEffect(() => {
    const h = setTimeout(() => setDebounced(input), 500);
    return () => clearTimeout(h);
  }, [input]);
  const settled = debounced === input;
  const { data: preview, error, isFetching: previewing, refetch: refetchPreview } = useNoticePreview(debounced, canSend && noticeMissing(debounced) === null);
  // 0.2.0 part 5-20b (N3): one clientRequestId while the notice is the same, so a second press or a retry after a lost answer
  // answers the first notice instead of sending it twice; an edited notice, or the next one after a success, gets a new one
  const noticeKey = useRequestKey('notice');
  const send = useAction(() => noticeKey.run(input, (key) => email.sendNotice(input, key)), noticeGroupRefusal);
  const skipped = preview ? preview.total - preview.withEmail : 0;
  const checking = ready && (!settled || previewing || !preview);
  // A notice cannot be called back once it goes: the count and the subject are said before it does
  const askSend = async () => {
    if (!preview) return;
    const ok = await confirm({
      title: `Send “${title.trim()}” to ${countOf(preview.total, 'customer', undefined, preview.totalCapped)}${preview.group ? ` of ${preview.group.name}` : ''}?`,
      message: `${countOf(preview.withEmail, 'e-mail', undefined, preview.withEmailCapped)} go out${skipped ? `; ${countOf(skipped, 'customer')} without an address ${skipped === 1 ? 'is' : 'are'} skipped` : ''}. Customers who stopped notices are left out. A sent notice cannot be called back.`,
      confirmLabel: 'Send notice',
      tone: 'warning',
    });
    if (!ok) return;
    send.mutate(undefined, {
      onSuccess: (r) => {
        toast.success(
          `${r.duplicate ? `${r.noticeNo} was already sent` : `${r.noticeNo}: ${countOf(r.queued, 'e-mail', undefined, r.countsCapped)} to go${r.skipped ? `, ${countOf(r.skipped, 'customer')} skipped` : ''}${r.unsubscribed ? ` (${countOf(r.unsubscribed, 'customer')} stopped notices)` : ''}`}.`,
        );
        setTitle('');
        setBody('');
      },
    });
  };

  return (
    <div className={cx('grid gap-5', canSend && 'lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-start')}>
      {canSend && (
        <section className="card space-y-3 p-5" aria-label="New notice">
          <h2 className="text-title-sm font-semibold text-slate-900">New notice</h2>
          <label className="block">
            <span className="label">Title (the subject)</span>
            <input
              className="input"
              value={title}
              maxLength={NOTICE_TITLE_MAX}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Price revision from 1 December"
              aria-invalid={titleShort || undefined}
              aria-describedby="notice-title-hint"
            />
            <span id="notice-title-hint" className={cx('mt-1 block text-xs', titleShort ? 'text-rose-700' : 'text-slate-500')}>
              {NOTICE_TITLE_MIN} to {NOTICE_TITLE_MAX} characters{titleShort ? ` (${title.trim().length} so far)` : ''}.
            </span>
          </label>
          <label className="block">
            <span className="label">Notice</span>
            <TextArea minRows={6} value={body} maxLength={NOTICE_BODY_MAX} onChange={(e) => setBody(e.target.value)} placeholder="Dear customer, …" />
          </label>
          <div>
            <span className="label" id="notice-to">
              Send to
            </span>
            <Segmented ariaLabel="Send to" value={kind} onChange={setKind} options={[{ value: 'ALL', label: 'All customers' }, { value: 'TYPES', label: 'Customer types' }, { value: 'CUSTOMERS', label: 'Chosen customers' }, ...(canPickGroup ? [{ value: 'GROUP' as const, label: 'A customer group' }] : [])]} />
            {kind === 'GROUP' && (
              <div className="mt-2">
                <GroupPicker value={group} onChange={setGroup} enabled={canSend && canPickGroup} />
              </div>
            )}
            {kind === 'TYPES' && (
              <div className="mt-2 flex flex-wrap gap-2" role="group" aria-labelledby="notice-to">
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
                  <input type="search" className="input min-w-0 flex-1" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find by name, code, phone or GSTIN" aria-label="Find a customer" />
                  <span className="text-xs text-slate-600" aria-live="polite">
                    {countOf(ids.length, 'customer')} chosen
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
                        <span className="block font-mono text-[11px] text-slate-500">{[c.code, c.area].filter(Boolean).join(' · ')}</span>
                      </span>
                      {!c.email && <span className="shrink-0 text-xs text-slate-600">no e-mail</span>}
                    </label>
                  ))}
                  {pickList.length > PICK_SHOWN && (
                    <p className="px-2 py-1.5 text-xs text-slate-500">
                      Showing {PICK_SHOWN} of {pickList.length.toLocaleString('en-IN')}: type to narrow.
                    </p>
                  )}
                  {found && moreMatches(found.length, customerSearch.data?.total, customerSearch.data?.capped) && <p className="px-2 py-1.5 text-xs text-slate-500">{moreMatches(found.length, customerSearch.data?.total, customerSearch.data?.capped)}</p>}
                </div>
              </div>
            )}
          </div>
          {error && (
            <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700" role="alert">
              {noticeGroupRefusal(error) ?? error.message}
              <ErrorRef error={error} />
            </p>
          )}
          <div className="flex flex-wrap items-center justify-end gap-2">
            {missing ? (
              <span className="text-xs text-slate-600" role="status">
                {missing}
              </span>
            ) : preview && settled && preview.total === 0 ? (
              <span className="text-xs text-slate-600" role="status">
                No customer matches the chosen group.
              </span>
            ) : preview && settled && !preview.sendable ? (
              // 0.2.0 part 5-20b: the service refuses a notice with no unsubscribe link (409 UNSUBSCRIBE_NOT_CONFIGURED); said before Send
              <span className="text-xs text-amber-800" role="status">
                {NOTICE_NOT_SENDABLE}
              </span>
            ) : null}
            <Button offline="pause" disabled={!ready || checking || !preview || preview.total === 0 || !preview.sendable} busy={send.isPending} busyLabel="Sending…" onClick={() => void askSend()}>
              <Send className="h-4 w-4" aria-hidden="true" /> {!ready ? 'Send notice' : checking ? 'Checking who gets it…' : `Send to ${countOf(preview?.total ?? 0, 'customer', undefined, preview?.totalCapped)}`}
            </Button>
          </div>
          {preview && (
            <div className="border-t border-slate-100 pt-4">
              <EmailPreview
                email={{ subject: preview.subject, preheader: '', frameUrl: preview.frameUrl, text: preview.text }}
                onRefresh={noticeMissing(debounced) === null ? () => void refetchPreview() : undefined}
                refreshing={previewing}
                title="Notice: preview"
                note={`Preview${preview.sampleCustomer ? `, as ${preview.sampleCustomer} gets it` : ''}. Not sent.`}
              />
              {preview.group && (
                <p className="mt-3 text-xs text-slate-600">
                  To the customer group {preview.group.name} ({countOf(preview.group.memberCount, 'customer')} in it; the deactivated ones and the sister company's ledger are left out).
                </p>
              )}
              <p className="mt-3 text-xs text-slate-600">
                {preview.withEmail.toLocaleString('en-IN')}{preview.withEmailCapped ? ' or more' : ''} with an address ·{' '}
                {skipped > 0 ? `${skipped.toLocaleString('en-IN')} skipped (no address)${preview.skippedNames.length ? `${preview.skippedPartial ? ', for example ' : ': '}${preview.skippedNames.join(', ')}` : ''}` : 'none skipped'}
              </p>
              {allow && (
                <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
                  Only customers whose address is on the allow-list ({allow.addresses} address{allow.addresses === 1 ? '' : 'es'}
                  {allow.domains ? ` and ${allow.domains} domain${allow.domains === 1 ? '' : 's'}` : ''}) really receive it. The rest are queued and end Not sent.
                </p>
              )}
            </div>
          )}
        </section>
      )}
      <SentNotices base={base} seesOutbox={seesOutbox} canSend={canSend} />
    </div>
  );
}

function SentNotices({ base, seesOutbox, canSend }: { base: string; seesOutbox: boolean; canSend: boolean }) {
  const email = useEmailActions();
  // Sent between two business days, asked of the server; in the address (27 Nov 2026: in memory before)
  const f = useListFilters({ sent: range('sentFrom', 'sentTo') });
  const sent = f.values.sent;
  const pages = usePageState(`notices|${sent.from}~${sent.to}`, 10);
  const { data, error, refetch, isLoading } = useNotices(pages.page, pages.pageSize, true, sent);
  const resume = useAction((id: string) => email.resumeNotice(id));
  return (
    <section className="card p-5" aria-label="Sent notices">
      <h2 className="text-title-sm font-semibold text-slate-900">Sent notices</h2>
      <p className="mb-2 mt-0.5 text-xs text-slate-600">Each notice puts one e-mail per customer with an address into the outbox, where it goes out within seconds.</p>
      <SearchFilterBar className="mb-3" dates={[{ id: 'sent', label: 'Sent', placeholder: 'Sent any day', value: sent, onChange: (r) => f.set('sent', r), max: businessToday() }]} onClear={f.clear} keysName="Sent notices" />
      {error && !data ? (
        <LoadFailed error={error} onRetry={refetch} what="the sent notices" />
      ) : isLoading || !data ? (
        <SkeletonTable columns={2} rows={3} widths={[2, 1]} tableOnly label="Loading the sent notices…" />
      ) : data.rows.length === 0 ? (
        isRangeSet(sent) ? (
          <FilteredEmpty compact filtered noun="notices" onClear={f.clear} empty={{ title: 'No notices sent yet.' }} />
        ) : (
          <p className="flex items-center gap-2 text-sm text-slate-600">
            <Megaphone className="h-4 w-4" aria-hidden="true" /> No notices sent yet.
          </p>
        )
      ) : (
        <>
          <ul className="divide-y divide-slate-100 text-sm">
            {data.rows.map((n) => (
              <li key={n.id} className="py-2">
                <div className="flex flex-wrap justify-between gap-2">
                  <span className="min-w-0 break-words font-medium text-slate-900">
                    {n.kind === 'STATEMENT' && <span className="mr-2 rounded bg-violet-50 px-1.5 py-0.5 text-[11px] font-semibold text-violet-800">Statements{n.month ? ` · ${n.month}` : ''}</span>}
                    {n.title}
                  </span>
                  <span className="font-mono text-xs text-slate-600">{n.noticeNo}</span>
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-600">
                  <MappedBadge map={NOTICE_STATUS} value={n.status} />
                  <span>
                    {n.audience.kind === 'GROUP' && n.audience.groupName ? `${n.audience.groupName} · ` : ''}
                    {countOf(n.recipients, 'customer')} · {countOf(n.queued, 'e-mail')} put in the outbox
                    {n.skipped ? ` · ${n.skipped.toLocaleString('en-IN')} skipped` : ''} · {formatInstant(n.createdAt)}
                  </span>
                </div>
                <div className="mt-1 flex flex-wrap gap-3">
                  {seesOutbox && n.queued > 0 && (
                    <Link
                      to={n.kind === 'STATEMENT' ? outboxLink(base, 'statement.monthly') : outboxLink(base, 'notice.broadcast', n.title)}
                      className="inline-flex min-h-[32px] items-center text-xs font-semibold text-brand-700 hover:underline [@media(pointer:coarse)]:min-h-[44px]"
                    >
                      See what happened to each e-mail
                    </Link>
                  )}
                  {canSend && n.parked && (
                    <Button size="sm" variant="secondary" offline="pause" busy={resume.isPending && resume.variables === n.id} busyLabel="Resuming…" onClick={() => resume.mutate(n.id, { onSuccess: () => toast.success(`${n.noticeNo} goes on from where it stopped.`) })}>
                      <Play className="h-3.5 w-3.5" aria-hidden="true" /> Resume<span className="sr-only"> {n.noticeNo}</span>
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
          <Pagination page={pages.page} pageSize={pages.pageSize} total={data.total} more={data.capped} onPageChange={pages.setPage} onPageSizeChange={pages.setPageSize} noun="notices" keyboard={!canSend} />
        </>
      )}
    </section>
  );
}
