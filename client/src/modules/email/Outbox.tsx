// The e-mail outbox (P8 phase 3; choice-doc plans/EMAIL-TEMPLATE-ENGINE.md section 12). Every e-mail the system made, frozen
// as it was queued, and what happened to it, one page at a time from GET /email/messages with the filters in the address bar
// (modules/email/outboxFilters.ts). A row opens the frozen message (MessagePage). The same screen is the sales desk's
// "E-mail outbox" (/billing/email) and the supervisor's (/admin/email/outbox); its tabs, each by the permission of the route
// that fills it, are the e-mails, the customers without an address, the blocked addresses, the notice opt-outs and the
// notices. Keys: Ctrl+F to the search box, Tab to a row and Enter to open it, [ and ] or PgUp and PgDn to turn the page.
import { ChevronRight, Clock, Inbox, Mail, Paperclip } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import type { MessageRowView } from '../../api/emailViews';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { LoadFailed } from '../../components/messages';
import { SearchFilterBar, type FilterFacet } from '../../components/SearchFilterBar';
import { SectionNav } from '../../components/SectionNav';
import { filterOptions, type SelectOption } from '../../components/SearchSelect';
import {
  Button,
  EmptyState,
  PageHeader,
  PageLoadingIndicator,
  Pagination,
  ResultsRegion,
  SkeletonTable,
  Table,
  TableScroll,
  TBody,
  TD,
  TH,
  THead,
  TR,
} from '../../components/ui';
import { EMAIL_STATUSES, EMAIL_STATUS_LABEL, HELD_AT_PROVIDER_NOTE, SYSTEM_TEMPLATE_NAMES, templateLabel } from '../../domain/email';
import { useActor } from '../../hooks/useActor';
import { useAction, useCustomerSearch } from '../../hooks/useApi';
import { useDebouncedValue } from '../../hooks/useDebounce';
import { useEmailMessages, useEmailStatusCounts, useEmailTemplates } from '../../hooks/useEmail';
import { useEmailActions } from '../../hooks/useEmailActions';
import { id, oneOf, range, text } from '../../hooks/useListFilters';
import { useServerList } from '../../hooks/useServerList';
import { countOf, countText } from '../../lib/format';
import { businessToday, formatInstant } from '../../lib/time';
import { toast } from '../../store/toast';
import { outboxFiltered, outboxFiltersOf } from './outboxFilters';
import { BlockedAddresses, CustomersWithoutEmail, NoticeOptOuts } from './OutboxLists';
import Notices from './Notices';
import { DeliveryBanner, EmailAreaNav, MessageStatusBadge, outboxBase } from './shared';
import { OUTBOX_TABS, type OutboxTab } from './emailSections';
import { growingSearch, SEARCH_SHORT_WORDS, searchTooShort } from '../../lib/search';

export type { OutboxTab };

export default function Outbox() {
  const { pathname } = useLocation();
  const base = outboxBase(pathname);
  const inArea = base.startsWith('/admin/');
  const actor = useActor();
  const email = useEmailActions();
  const [params] = useSearchParams();
  const readsOutbox = actor.can(DESK_ACCESS.emailOutbox);
  // The parts: ./emailSections.ts, which the screen search reads too
  const tabs = useMemo(() => OUTBOX_TABS.filter((t) => actor.can(t.need)), [actor]);
  const tab: OutboxTab | undefined = tabs.find((t) => t.value === params.get('tab'))?.value ?? tabs[0]?.value;
  const status = useEmailStatusCounts(readsOutbox);
  const run = useAction(() => email.runScheduled());
  const managesQueue = actor.can(DESK_ACCESS.emailQueue);
  const toArea = !inArea && (actor.can(DESK_ACCESS.emailTemplates) || actor.can(DESK_ACCESS.emailSettings));
  const allMail = status.data ? countText(status.data.all, status.data.allCapped) : null;
  const sections = useMemo(() => outboxSections(base, tabs, allMail), [base, tabs, allMail]);

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow={inArea ? 'Supervisor' : 'E-mail'}
        title="E-mail outbox"
        subtitle="Every e-mail the system made, kept exactly as it went out: order confirmations, invoice copies, receipts, reminders, statements, delivery confirmations, notices and staff notifications."
        actions={
          <>
            {managesQueue && (
              <Button
                variant="secondary"
                offline="pause"
                busy={run.isPending}
                busyLabel="Checking…"
                onClick={() =>
                  run.mutate(undefined, {
                    onSuccess: (r) =>
                      toast.info(
                        r.overdue + r.paymentDay + r.statements
                          ? `Queued ${countOf(r.overdue, 'overdue reminder')}, ${countOf(r.paymentDay, 'payment-day reminder')} and ${countOf(r.statements, 'statement')}.`
                          : 'Nothing due: reminders and statements are up to date.',
                      ),
                  })
                }
              >
                <Clock className="h-4 w-4" aria-hidden="true" /> Check reminders now
              </Button>
            )}
            {toArea && (
              <Link to="/admin/email">
                <Button variant="secondary" offline="ok">
                  Templates and settings
                </Button>
              </Link>
            )}
          </>
        }
      />
      {inArea && <EmailAreaNav />}
      <DeliveryBanner sender={status.data?.sender} />
      {tabs.length === 0 || !tab ? (
        <EmptyState icon={Inbox} title="Nothing here for your role" description="The outbox, the blocked addresses, the notice opt-outs and the notices each need their own permission." />
      ) : (
        <>
          {/* The outbox's parts as tabs in the address (?tab=; 29 Nov 2026, a five-option switch before): a link each, Back
              and a refresh keep the part, below 640 px one picker */}
          <SectionNav label="Outbox" sections={sections} className="" level={inArea ? 'secondary' : 'primary'} />

          {tab === 'messages' && <Messages base={base} counts={status.data?.counts ?? null} all={status.data?.all ?? null} allCapped={status.data?.allCapped ?? false} />}
          {tab === 'missing' && <CustomersWithoutEmail />}
          {tab === 'blocked' && <BlockedAddresses base={base} />}
          {tab === 'opt-outs' && <NoticeOptOuts />}
          {tab === 'notices' && <Notices base={base} />}
        </>
      )}
    </div>
  );
}

/** How many templates the Template filter lists for what is typed. */
const TEMPLATE_PICKER_PAGE = 50;
/** The built-in templates by name: the Template filter's choices for everyone who reads the outbox. */
const BUILT_IN_TEMPLATES: readonly SelectOption[] = Object.entries(SYSTEM_TEMPLATE_NAMES).map(([key, name]) => ({ value: key, label: name }));

/** The status chips always offered, in this order; any other status with mail in the book joins them. */
const STATUS_CHIPS: readonly string[] = ['QUEUED', 'SENT', 'DELIVERED', 'NOT_SENT', 'SKIPPED', 'FAILED', 'BOUNCED', 'CANCELLED'];

/**
 * The status chips with the whole book's counts (unknown until the counts arrive): the usual eight, any other status with mail,
 * and the chosen one (a link may name a status with none). The bar shows the busiest six and puts the rest under More. Each
 * chip is one status: the service takes several at once, but one chip per status keeps Delivered apart from Sent and Bounced
 * apart from Failed, which is what someone chasing a missing e-mail asks.
 */
export function outboxStatusOptions(counts: Record<string, number> | null, chosen?: string) {
  const list = [...STATUS_CHIPS, ...Object.keys(counts ?? {}).filter((s) => !STATUS_CHIPS.includes(s) && (counts?.[s] ?? 0) > 0)];
  if (chosen && !list.includes(chosen)) list.push(chosen);
  return list.map((s) => ({ value: s, label: EMAIL_STATUS_LABEL[s as (typeof EMAIL_STATUSES)[number]] ?? s, count: counts ? (counts[s] ?? 0) : null }));
}

/**
 * The outbox's parts as section links: the first part is the page itself, the others `?tab=<part>` (the address kept from
 * before, so old links and the notices' "See its e-mails" still land on their part). The e-mails part says the book's size.
 */
export function outboxSections(base: string, tabs: readonly { value: OutboxTab; label: string }[], allMail: string | null) {
  return tabs.map((t, n) => ({ to: n === 0 ? base : `${base}?tab=${t.value}`, label: t.value === 'messages' && allMail ? `${t.label} (${allMail})` : t.label }));
}

/**
 * The outbox's filters for the server list (the same address keys as outboxFilters.ts, which still reads and checks them: a
 * template key with its dots, a last day before the first dropped); any change drops the cursor. One order: newest first.
 */
const MESSAGE_FILTERS = { q: text('q', 100), status: oneOf(EMAIL_STATUSES, 'status'), template: text('template', 64), customer: id('customer'), made: range('from', 'to') };
const MESSAGE_SORTS = ['createdAt'] as const;
type MessageFilterName = 'q' | 'status' | 'template' | 'customer';

function Messages({ base, counts, all, allCapped }: { base: string; counts: Record<string, number> | null; all: number | null; allCapped: boolean }) {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const actor = useActor();
  const filters = outboxFiltersOf(params);
  // The subject words go to the server once typing pauses, not on every key
  const search = useDebouncedValue(filters.search ?? '');
  const asked = useMemo(() => ({ ...filters, search: growingSearch(search) }), [JSON.stringify({ ...filters, search })]); // eslint-disable-line react-hooks/exhaustive-deps
  // 0.2.0 step 2a-2: paged by cursor (useServerList: the cursor and size in the address, no page number kept here)
  const list = useServerList({ filters: MESSAGE_FILTERS, sorts: MESSAGE_SORTS, sort: { by: 'createdAt', order: 'desc' } });
  const { data, isLoading, isFetching, error, refetch } = useEmailMessages(asked, list.query);
  const rows = data?.rows ?? [];
  const counted = list.count(data);
  const refreshing = isFetching && !isLoading;
  const filtered = outboxFiltered(filters);
  const setList = list.set;
  const setFilter = (key: MessageFilterName, value: string | null) => setList(key, (value ?? '') as never);
  const clear = list.clear;
  const [today] = useState(() => businessToday());

  // The customer filter searches the server as you type, never the whole directory: one of the bar's filters (29 Nov 2026: a
  // picker of its own on the right with a pill of its own before), so it folds, sits in the phone's sheet and clears with the rest
  const [customerText, setCustomerText] = useState('');
  const customerSearch = useCustomerSearch(customerText);
  const customers = customerSearch.data?.rows;
  const customerOptions = useMemo<SelectOption[]>(() => (customers ?? []).map((c) => ({ value: c.id, label: c.name, hint: [c.code, c.area].filter(Boolean).join(' · ') || undefined })), [customers]);
  const chosenCustomer = filters.customerId ? (rows.find((r) => r.customerId === filters.customerId)?.customerName ?? customers?.find((c) => c.id === filters.customerId)?.name) : undefined;

  // Templates: the built-in ones by name for everyone who reads the outbox (matched here as typed); for those who may list
  // templates, GET /email/templates?q= once the filter opens, so any custom template can be found (29 Nov 2026: only the first
  // 50 custom ones were offered); a chosen key named by any answer seen, else by its built-in name or its key
  const mayList = actor.can(DESK_ACCESS.emailTemplates);
  const [templateText, setTemplateText] = useState<string | null>(null);
  const templateSearch = useEmailTemplates({ q: templateText || undefined }, 1, TEMPLATE_PICKER_PAGE, mayList && templateText !== null);
  const found = templateSearch.data?.items;
  const template = filters.template;
  const templateOptions = useMemo(() => {
    const keys = new Map<string, string>(filterOptions(BUILT_IN_TEMPLATES, templateText ?? '').map((o) => [o.value, o.label]));
    for (const t of found ?? []) keys.set(t.key, t.name);
    return [...keys].map(([key, name]) => ({ value: key, label: name }));
  }, [found, templateText]);
  const templateNames = useRef(new Map<string, string>());
  for (const t of found ?? []) templateNames.current.set(t.key, t.name);
  const templateName = template ? (templateNames.current.get(template) ?? templateLabel(template)) : null;
  const templateTotal = templateSearch.data?.pagination.totalItems;
  const moreTemplates = templateTotal !== undefined && templateTotal > (found?.length ?? 0) ? templateTotal : undefined;

  const chosenStatus = filters.statuses?.[0];
  const statusChips = useMemo(() => outboxStatusOptions(counts, chosenStatus), [counts, chosenStatus]);
  const customerId = filters.customerId ?? '';
  const facets = useMemo<FilterFacet[]>(
    () => [
      {
        id: 'template',
        label: 'Template',
        value: template ?? '',
        options: templateOptions,
        allLabel: 'All templates',
        inline: true,
        onChange: (v) => setList('template', v),
        search: { placeholder: 'Template name', onSearch: setTemplateText, loading: templateSearch.isFetching, total: moreTemplates, selectedName: templateName },
      },
      {
        id: 'customer',
        label: 'Customer',
        value: customerId,
        options: customerOptions,
        allLabel: 'All customers',
        onChange: (v) => setList('customer', v),
        search: { placeholder: 'Name, code, phone or GSTIN', onSearch: setCustomerText, loading: customerSearch.isFetching, total: customerSearch.data?.total, capped: customerSearch.data?.capped, selectedName: customerId ? (chosenCustomer ?? 'one customer') : null },
      },
    ],
    [template, templateOptions, templateSearch.isFetching, moreTemplates, templateName, customerId, customerOptions, customerSearch.isFetching, customerSearch.data, chosenCustomer, setList],
  );
  const open = (m: MessageRowView) => navigate(`${base}/${encodeURIComponent(m.id)}`, { state: { back: `${location.pathname}${location.search}` } });

  return (
    <>
      {/* The shared filter bar (29 Nov 2026; a card of its own with a chip row before): the subject words, the template and
          the customer (each searched on the server), the day made, the status as chips with the whole book's counts */}
      <div className="space-y-1">
        <SearchFilterBar
          search={{ value: filters.search ?? '', onChange: (v) => setFilter('q', v.slice(0, 100) || null), placeholder: 'Words in the subject', label: 'Search the e-mails by subject' }}
          filters={facets}
          dates={[{ id: 'made', label: 'Made', placeholder: 'Made any day', value: { from: filters.from ?? '', to: filters.to ?? '' }, max: today, onChange: (r) => setList('made', { from: r.from, to: r.to }) }]}
          chips={{ id: 'status', label: 'Status (counts are the whole book)', value: filters.statuses?.[0] ?? '', options: statusChips, onChange: (s) => setFilter('status', s || null) }}
          count={data ? { total: counted.total, capped: counted.capped, noun: ['e-mail', 'e-mails'] } : undefined}
          onClear={clear}
          keysName="E-mail outbox"
        />
        {searchTooShort(filters.search) && <p className="text-xs text-slate-600">{SEARCH_SHORT_WORDS}</p>}
        {/* D2-45: mail Postal holds is deleted there after 7 days unless released, so the screen says so wherever held mail shows */}
        {(filters.statuses?.includes('HELD_AT_PROVIDER') || (counts?.HELD_AT_PROVIDER ?? 0) > 0) && (
          <p className="text-xs text-amber-800" role="note">
            {HELD_AT_PROVIDER_NOTE}
          </p>
        )}
      </div>

      {/* The results keep their place while the search and filters change: a shorter answer never pulls them up */}
      <ResultsRegion aria-busy={refreshing || undefined}>
        {error && !data ? (
          <LoadFailed error={error} onRetry={refetch} what="the outbox" />
        ) : !data ? (
          <SkeletonTable columns={5} rows={8} widths={[1.6, 1.6, 2.4, 1, 1]} label="Loading the outbox…" />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={Mail}
            title={filtered ? 'No e-mails match these filters' : 'No e-mails yet'}
            description={
              filtered
                ? 'Nothing for these words, template, customer, days or status. Clear the filters to see every e-mail.'
                : 'E-mails appear here as orders, invoices, receipts and deliveries happen, and when reminders and statements fall due.'
            }
            {...(filtered ? { actionLabel: 'Clear filters', onAction: clear } : {})}
          />
        ) : (
          <div className="relative">
            <PageLoadingIndicator active={refreshing} />
            <MessageRows rows={rows} onOpen={open} />
            <Pagination {...list.bar(data, refreshing)} noun="e-mails" />
            {all !== null && filtered && counted.total !== null && <p className="mt-2 text-xs text-slate-600">{countOf(counted.total, 'e-mail', 'e-mails', counted.capped)} of {countText(all, allCapped)} in the book match.</p>}
          </div>
        )}
      </ResultsRegion>
    </>
  );
}

/** The outbox's rows: every column at every width (a narrow window scrolls the table sideways, the e-mail column pinned). */
export function MessageRows({ rows, onOpen }: { rows: readonly MessageRowView[]; onOpen: (m: MessageRowView) => void }) {
  return (
    <TableScroll label="E-mails" stickyFirst floatingHeader className="card">
      <Table className="min-w-[960px]">
        <THead>
          <TH width="11rem">E-mail</TH>
          <TH width="13rem">To</TH>
          <TH>Subject</TH>
          <TH width="10rem">Status</TH>
          <TH width="10rem">Made</TH>
          <TH width="2.5rem">
            <span className="sr-only">Open</span>
          </TH>
        </THead>
        <TBody>
          {rows.map((m) => (
            <TR key={m.id} onOpen={() => onOpen(m)} className="align-top" aria-label={`${m.templateName} ${m.messageNo}: ${m.subject}`}>
              <TD>
                <div className="break-words font-medium text-slate-900">{m.templateName}</div>
                <div className="whitespace-nowrap font-mono text-xs text-slate-600">{m.messageNo}</div>
              </TD>
              <TD>
                <div className="break-words text-slate-900">{m.customerName ?? (m.customerId ? 'Customer' : 'Staff')}</div>
                <div className="break-all text-xs text-slate-600">{m.to ?? 'no address'}</div>
              </TD>
              <TD>
                <div className="break-words text-slate-800">{m.subject}</div>
                {m.attachmentNames.length > 0 && (
                  <div className="flex items-start gap-1 text-xs text-slate-600">
                    <Paperclip className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span className="min-w-0 [overflow-wrap:anywhere]">{m.attachmentNames.join(', ')}</span>
                  </div>
                )}
              </TD>
              <TD>
                <MessageStatusBadge status={m.status} />
                {m.reason && <div className="mt-0.5 break-words text-xs text-slate-600">{m.reason}</div>}
              </TD>
              <TD className="text-xs text-slate-600">
                <div className="break-words">{m.triggeredByName}</div>
                <div className="whitespace-nowrap text-slate-500">{formatInstant(m.createdAt)}</div>
              </TD>
              <TD className="text-slate-600">
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </TD>
            </TR>
          ))}
        </TBody>
      </Table>
    </TableScroll>
  );
}
