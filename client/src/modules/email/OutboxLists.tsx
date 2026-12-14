// Who does not get e-mail, and why (the owner's rule: every piece of data has a home), as tabs of the outbox:
// - Customers without e-mail (GET /email/customers-without-email, email:outbox_view): the address is added from here
//   (PUT /customers/:id/email, customer:manage).
// - Blocked addresses (GET /email/suppressions, email:outbox_view or email:outbox_manage): addresses that bounced or
//   complained get no e-mail; email:outbox_manage lets one get e-mail again, with a reason (DELETE /email/suppressions/:id).
// - Notice opt-outs (GET /email/opt-outs, PUT /email/opt-outs/:customerId, customer:manage or email:outbox_manage):
//   customers who stopped notices, by the link in a notice or on their word to staff; invoices and receipts still go.
// Each list pages on the server by cursor (0.2.0 step 2a-2: useServerList, the cursor and size in the address; each list is a tab
// of its own, so no prefix), in the service's one order; its filters are the service's own.
import { AtSign, BellOff, BellRing, MailX, ShieldCheck } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import type { ApiOptOut, ApiSuppression, SuppressionReason } from '../../api/email';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { LoadFailed } from '../../components/messages';
import { FilteredEmpty } from '../../components/FilteredEmpty';
import { SearchFilterBar } from '../../components/SearchFilterBar';
import { oneOf, range, text } from '../../hooks/useListFilters';
import { moreMatches, SearchSelect, type SelectOption } from '../../components/SearchSelect';
import {
  Badge,
  Button,
  ButtonKey,
  Dialog,
  EmptyState,
  ErrorBox,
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
import { useActor } from '../../hooks/useActor';
import { useAction, useCustomerSearch } from '../../hooks/useApi';
import { useAppMutation } from '../../hooks/useAppMutation';
import { useDebouncedValue } from '../../hooks/useDebounce';
import { useCustomersWithoutEmail, useEmailOptOuts, useEmailSuppressions } from '../../hooks/useEmail';
import { useEmailActions } from '../../hooks/useEmailActions';
import { useServerList } from '../../hooks/useServerList';
import { useKeys } from '../../keyboard/useKeys';
import { keyHint } from '../../keyboard/keys';
import { businessToday, formatInstant } from '../../lib/time';
import { askNote } from '../../store/noteDialog';
import { toast } from '../../store/toast';
import type { CustomerType } from '../../types';
import { CUSTOMER_TYPE_LABEL } from '../billing/Customers';
import { CustomerEmailButton } from './CustomerEmail';
import { countText } from '../../lib/format';
import { growingSearch, SEARCH_SHORT_WORDS, searchTooShort } from '../../lib/search';

/** The service asks a reason of 3 to 300 characters for every change here (ReasonDto, SetOptOutDto). */
export const REASON_MIN = 3;
export const REASON_MAX = 300;

/** A reason asked through the note dialog, or null when cancelled or too short (said so, and nothing is sent). */
async function askReason(title: string, message: string, confirmLabel: string, tone: 'danger' | 'primary' = 'primary'): Promise<string | null> {
  const reason = await askNote({ title, message, label: 'Reason (recorded)', placeholder: 'Why', confirmLabel, tone });
  if (reason === null) return null;
  if (reason.trim().length < REASON_MIN) {
    toast.error(`Nothing changed: write a reason of at least ${REASON_MIN} characters.`);
    return null;
  }
  return reason.trim().slice(0, REASON_MAX);
}

// ---------------------------------------------------------------- customers without e-mail

/** The services' one order for each list (the DTOs take no sort). */
const BY_CUSTOMER = ['customerId'] as const;
const BY_BLOCKED = ['at'] as const;
const BY_CHANGE = ['changedAt'] as const;

export function CustomersWithoutEmail() {
  const list = useServerList({ filters: {}, sorts: BY_CUSTOMER, sort: { by: 'customerId', order: 'asc' } });
  const { data, isLoading, isFetching, error, refetch } = useCustomersWithoutEmail({ cursor: list.query.cursor, limit: list.query.limit });
  const can = useActor().can;
  const refreshing = isFetching && !isLoading;
  return (
    <ResultsRegion aria-busy={refreshing || undefined}>
      {error && !data ? (
        <LoadFailed error={error} onRetry={refetch} what="the customers without an e-mail address" />
      ) : !data ? (
        <SkeletonTable columns={4} rows={6} widths={[2.4, 1.4, 1, 1]} label="Loading the customers without an e-mail address…" />
      ) : data.rows.length === 0 ? (
        <EmptyState icon={AtSign} title="Every customer has an e-mail address" description="Invoice copies, receipts, reminders and statements can reach every customer of this book." />
      ) : (
        <div className="relative">
          <PageLoadingIndicator active={refreshing} />
          <TableScroll label="Customers without an e-mail address" stickyFirst floatingHeader className="card">
            <Table className="min-w-[760px]">
              <THead>
                <TH>Customer</TH>
                <TH width="12rem">Type and phone</TH>
                <TH width="8rem" numeric>
                  E-mails skipped
                </TH>
                <TH width="10rem">
                  <span className="sr-only">Add an address</span>
                </TH>
              </THead>
              <TBody>
                {data.rows.map((c) => (
                  <TR key={c.id} className="align-top" hover={false}>
                    <TD>
                      {can(DESK_ACCESS.customerLedgerView) ? (
                        <Link to={`/billing/customers/${encodeURIComponent(c.id)}`} className="font-medium text-slate-900 hover:text-brand-700">
                          {c.name}
                        </Link>
                      ) : (
                        <span className="font-medium text-slate-900">{c.name}</span>
                      )}
                      <div className="font-mono text-xs text-slate-600">{c.code}</div>
                    </TD>
                    <TD className="text-xs text-slate-600">{[c.customerType && (CUSTOMER_TYPE_LABEL[c.customerType as CustomerType] ?? c.customerType), c.phone].filter(Boolean).join(' · ') || '—'}</TD>
                    <TD numeric>{countText(c.skipped, c.skippedCapped)}</TD>
                    <TD>
                      <CustomerEmailButton customerId={c.id} name={c.name} email={null} />
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </TableScroll>
          <Pagination {...list.bar(data, refreshing)} noun="customers" />
        </div>
      )}
    </ResultsRegion>
  );
}

// ---------------------------------------------------------------- blocked addresses

const REASON_LABEL: Record<SuppressionReason, string> = { BOUNCE: 'Bounced', COMPLAINT: 'Marked as spam' };
const REASONS = ['BOUNCE', 'COMPLAINT'] as const satisfies readonly SuppressionReason[];

export function BlockedAddresses({ base }: { base: string }) {
  const actor = useActor();
  const email = useEmailActions();
  const mayRemove = actor.can(DESK_ACCESS.emailSuppressionRemove);
  // The address, why and the days in the address (27 Nov 2026: in memory before), in the shared bar
  const f = useServerList({ filters: { q: text(undefined, 100), why: oneOf(REASONS, 'why'), blocked: range() }, sorts: BY_BLOCKED, sort: { by: 'at', order: 'desc' } });
  const reason = f.values.why || null;
  const typed = f.values.q;
  const search = useDebouncedValue(typed.trim());
  const { from, to } = f.values.blocked;
  const [today] = useState(() => businessToday());
  const filters = useMemo(() => ({ reason: reason ?? undefined, search: growingSearch(search), from: from || undefined, to: to || undefined }), [reason, search, from, to]);
  const { data, isLoading, isFetching, error, refetch } = useEmailSuppressions(filters, { cursor: f.query.cursor, limit: f.query.limit });
  const counted = f.count(data);
  const refreshing = isFetching && !isLoading;
  const filtered = !!(reason || search || from || to);
  const clear = f.clear;
  const remove = useAction(({ id, why }: { id: string; why: string }) => email.removeSuppression(id, why));
  const onRemove = async (s: ApiSuppression) => {
    const why = await askReason(
      `Let ${s.address} get e-mail again?`,
      `It was blocked after it ${s.reason === 'BOUNCE' ? 'bounced' : 'was marked as spam'}. Only do this when the address is known to work, or the bounce was the mail server's fault.`,
      'Allow the address',
    );
    if (why) remove.mutate({ id: s.id, why }, { onSuccess: () => toast.success(`${s.address} may get e-mail again.`) });
  };

  return (
    <>
      <p className="text-sm text-slate-700">
        An address that bounced or was marked as spam gets no more e-mail, so the company&rsquo;s mail keeps a good name. Changing the address on the customer or staff record ends the
        block; {mayRemove ? 'or allow an address again here, with the reason.' : 'the outbox keepers can also allow an address again.'}
      </p>
      {/* The shared filter bar (27 Nov 2026; a card of labelled fields before), why as chips, the count under it */}
      <div className="space-y-1">
        <SearchFilterBar
          search={{ value: typed, onChange: (v) => f.set('q', v.slice(0, 100)), placeholder: 'Part of the address', label: 'Search the blocked addresses' }}
          dates={[{ id: 'blocked', label: 'Blocked', value: { from, to }, onChange: (r) => f.set('blocked', r), max: today }]}
          chips={{ id: 'why', label: 'Why', value: f.values.why, onChange: (v) => f.set('why', v as SuppressionReason | ''), options: REASONS.map((r) => ({ value: r, label: REASON_LABEL[r] })) }}
          count={data ? { total: counted.total, capped: counted.capped, noun: ['address', 'addresses'] } : undefined}
          onClear={f.clear}
          keysName="Blocked addresses"
        />
        {searchTooShort(typed) && <p className="text-xs text-slate-600">{SEARCH_SHORT_WORDS}</p>}
      </div>
      <ResultsRegion aria-busy={refreshing || undefined}>
        {error && !data ? (
          <LoadFailed error={error} onRetry={refetch} what="the blocked addresses" />
        ) : !data ? (
          <SkeletonTable columns={4} rows={6} widths={[2.4, 1, 1.4, 1]} label="Loading the blocked addresses…" />
        ) : data.rows.length === 0 ? (
          <EmptyState
            icon={ShieldCheck}
            title={filtered ? 'No blocked address matches these filters' : 'No address is blocked'}
            description={filtered ? 'Clear the filters to see every blocked address.' : 'An address is blocked when an e-mail to it bounces for good or is marked as spam.'}
            {...(filtered ? { actionLabel: 'Clear filters', onAction: clear } : {})}
          />
        ) : (
          <div className="relative">
            <PageLoadingIndicator active={refreshing} />
            <TableScroll label="Blocked addresses" stickyFirst floatingHeader className="card">
              <Table className="min-w-[820px]">
                <THead>
                  <TH>Address</TH>
                  <TH width="9rem">Why</TH>
                  <TH width="14rem">Since</TH>
                  {mayRemove && (
                    <TH width="10rem">
                      <span className="sr-only">Allow again</span>
                    </TH>
                  )}
                </THead>
                <TBody>
                  {data.rows.map((s) => (
                    <TR key={s.id} className="align-top" hover={false}>
                      <TD>
                        <div className="break-all font-medium text-slate-900">{s.address}</div>
                        {s.details && <div className="mt-0.5 break-words text-xs text-slate-600">{s.details}</div>}
                      </TD>
                      <TD>
                        <Badge tone={s.reason === 'BOUNCE' ? 'amber' : 'rose'}>{REASON_LABEL[s.reason]}</Badge>
                      </TD>
                      <TD className="text-xs text-slate-600">
                        <div className="whitespace-nowrap">{formatInstant(s.at)}</div>
                        {s.sourceMessageId && actor.can(DESK_ACCESS.emailOutbox) && (
                          <Link to={`${base}/${encodeURIComponent(s.sourceMessageId)}`} className="font-medium text-brand-700 hover:underline [@media(pointer:coarse)]:inline-flex [@media(pointer:coarse)]:min-h-[44px] [@media(pointer:coarse)]:items-center">
                            The e-mail that bounced
                          </Link>
                        )}
                      </TD>
                      {mayRemove && (
                        <TD>
                          <Button size="sm" variant="secondary" offline="pause" busy={remove.isPending && remove.variables?.id === s.id} busyLabel="Allowing…" onClick={() => void onRemove(s)}>
                            Allow again<span className="sr-only"> {s.address}</span>
                          </Button>
                        </TD>
                      )}
                    </TR>
                  ))}
                </TBody>
              </Table>
            </TableScroll>
            <Pagination {...f.bar(data, refreshing)} noun="addresses" />
          </div>
        )}
      </ResultsRegion>
    </>
  );
}

// ---------------------------------------------------------------- notice opt-outs

export function NoticeOptOuts() {
  const email = useEmailActions();
  // Which customers and the days in the address (27 Nov 2026: in memory before), in the shared bar
  const f = useServerList({ filters: { show: oneOf(['out', 'in'] as const, 'show'), changed: range() }, sorts: BY_CHANGE, sort: { by: 'changedAt', order: 'desc' } });
  const state = f.values.show || null;
  const optedOut = state === 'out' ? true : state === 'in' ? false : undefined;
  // Changed between two business days, asked of the server
  const changed = f.values.changed;
  const { data, isLoading, isFetching, error, refetch } = useEmailOptOuts(optedOut, { cursor: f.query.cursor, limit: f.query.limit }, true, changed);
  const counted = f.count(data);
  const refreshing = isFetching && !isLoading;
  const [stopping, setStopping] = useState(false);
  const change = useAction(({ o, out, why }: { o: { customerId: string; customerName: string }; out: boolean; why: string }) => email.setOptOut(o.customerId, out, why));
  const onChange = async (o: ApiOptOut) => {
    const name = o.customerName ?? 'This customer';
    const out = !o.noticesOptOut;
    const why = await askReason(
      out ? `Stop notices to ${name}?` : `Send notices to ${name} again?`,
      out ? 'Invoice copies, receipts, reminders and statements still go: only notices to many customers stop.' : 'From now on the customer gets notices again.',
      out ? 'Stop notices' : 'Send notices again',
      out ? 'danger' : 'primary',
    );
    if (why) change.mutate({ o: { customerId: o.customerId, customerName: name }, out, why }, { onSuccess: () => toast.success(out ? `${name} no longer gets notices.` : `${name} gets notices again.`) });
  };

  return (
    <>
      <p className="text-sm text-slate-700">
        Customers who stopped notices, by the link at the foot of a notice or on their word to you. Invoice copies, receipts, reminders and statements always go: only notices to many
        customers stop.
      </p>
      {/* The shared filter bar (27 Nov 2026; a card of labelled fields before), the count under it */}
      <SearchFilterBar
        dates={[{ id: 'changed', label: 'Changed', value: changed, onChange: (r) => f.set('changed', r), max: businessToday() }]}
        chips={{
          id: 'show',
          label: 'Show',
          value: f.values.show,
          onChange: (v) => f.set('show', v as 'out' | 'in' | ''),
          options: [
            { value: 'out', label: 'Notices stopped' },
            { value: 'in', label: 'Getting notices again' },
          ],
        }}
        count={data ? { total: counted.total, capped: counted.capped, noun: ['customer', 'customers'] } : undefined}
        onClear={f.clear}
        keysName="Notice opt-outs"
        actions={
          <Button variant="secondary" offline="pause" onClick={() => setStopping(true)}>
            <BellOff className="h-4 w-4" aria-hidden="true" /> Stop a customer&rsquo;s notices
          </Button>
        }
      />
      <ResultsRegion aria-busy={refreshing || undefined}>
        {error && !data ? (
          <LoadFailed error={error} onRetry={refetch} what="the notice opt-outs" />
        ) : !data ? (
          <SkeletonTable columns={4} rows={6} widths={[2.2, 1, 2, 1]} label="Loading the notice opt-outs…" />
        ) : data.rows.length === 0 ? (
          <FilteredEmpty
            filtered={f.active > 0}
            noun="customers"
            onClear={f.clear}
            empty={{ icon: BellRing, title: 'Every customer gets notices', description: 'A customer appears here once their notices are stopped, by the link in a notice or by you.' }}
          />
        ) : (
          <div className="relative">
            <PageLoadingIndicator active={refreshing} />
            <TableScroll label="Notice opt-outs" stickyFirst floatingHeader className="card">
              <Table className="min-w-[860px]">
                <THead>
                  <TH>Customer</TH>
                  <TH width="10rem">Notices</TH>
                  <TH width="18rem">Last change</TH>
                  <TH width="11rem">
                    <span className="sr-only">Change</span>
                  </TH>
                </THead>
                <TBody>
                  {data.rows.map((o) => (
                    <TR key={o.id} className="align-top" hover={false}>
                      <TD>
                        <div className="break-words font-medium text-slate-900">{o.customerName ?? o.customerId}</div>
                      </TD>
                      <TD>{o.noticesOptOut ? <Badge tone="amber">Stopped</Badge> : <Badge tone="emerald">Getting them</Badge>}</TD>
                      <TD className="text-xs text-slate-600">
                        <div>{o.changedVia === 'UNSUBSCRIBE_LINK' ? 'By the customer, with the link in a notice' : 'By staff, on the customer’s word'}</div>
                        <div className="whitespace-nowrap">{formatInstant(o.changedAt)}</div>
                        {o.reason && <div className="break-words text-slate-500">“{o.reason}”</div>}
                      </TD>
                      <TD>
                        <Button size="sm" variant="secondary" offline="pause" busy={change.isPending && change.variables?.o.customerId === o.customerId} busyLabel="Saving…" onClick={() => void onChange(o)}>
                          {o.noticesOptOut ? 'Send notices again' : 'Stop notices'}
                          <span className="sr-only"> for {o.customerName ?? 'this customer'}</span>
                        </Button>
                      </TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </TableScroll>
            <Pagination {...f.bar(data, refreshing)} noun="customers" />
          </div>
        )}
      </ResultsRegion>
      {stopping && <StopNoticesDialog onClose={() => setStopping(false)} />}
    </>
  );
}

/** Stop the notices of a customer not on the list yet: chosen by a server search, with the reason. */
function StopNoticesDialog({ onClose }: { onClose: () => void }) {
  const email = useEmailActions();
  const ids = useId();
  const [customerText, setCustomerText] = useState('');
  const customerSearch = useCustomerSearch(customerText);
  const customers = customerSearch.data?.rows;
  const options = useMemo<SelectOption[]>(() => (customers ?? []).map((c) => ({ value: c.id, label: c.name, hint: [c.code, c.area].filter(Boolean).join(' · ') || undefined })), [customers]);
  const [customerId, setCustomerId] = useState('');
  const [reason, setReason] = useState('');
  const [tried, setTried] = useState(false);
  const name = customers?.find((c) => c.id === customerId)?.name ?? '';
  const problem = !customerId ? 'Choose the customer.' : reason.trim().length < REASON_MIN ? `Write a reason of at least ${REASON_MIN} characters.` : null;
  const save = useAppMutation(() => email.setOptOut(customerId, true, reason), { success: () => `${name || 'The customer'} no longer gets notices.`, quietError: true, onSuccess: onClose });
  const submit = () => {
    setTried(true);
    if (problem || save.isPending) return;
    save.mutate();
  };
  useKeys('Stop notices', [{ id: 'save', run: () => submit() }]);
  return (
    <Dialog
      open
      size="md"
      title="Stop a customer's notices"
      subtitle="On the customer's word. Invoice copies, receipts, reminders and statements still go."
      dirty={!!customerId || !!reason.trim()}
      dismissible={!save.isPending}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={save.isPending}>
            Cancel
          </Button>
          <Button variant="danger" busy={save.isPending} busyLabel="Saving…" onClick={submit}>
            <MailX className="h-4 w-4" aria-hidden="true" /> Stop notices <ButtonKey>{keyHint('save')}</ButtonKey>
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div>
          <label htmlFor={`${ids}-customer`} className="label">
            Customer
          </label>
          <SearchSelect
            id={`${ids}-customer`}
            value={customerId}
            onChange={setCustomerId}
            options={options}
            onSearch={setCustomerText}
            loading={customerSearch.isFetching}
            searchPlaceholder="Name, code, phone or GSTIN"
            more={moreMatches(customers?.length ?? 0, customerSearch.data?.total, customerSearch.data?.capped)}
            autoFocus
            invalid={tried && !customerId}
          />
        </div>
        <label className="block">
          <span className="label">Reason (recorded)</span>
          <input className="input" value={reason} maxLength={REASON_MAX} onChange={(e) => setReason(e.target.value)} placeholder="Asked by phone on 23 Nov" aria-invalid={(tried && reason.trim().length < REASON_MIN) || undefined} />
        </label>
        {tried && problem && <ErrorBox>{problem}</ErrorBox>}
        {save.error && <ErrorBox error={save.error}>{save.error.message}</ErrorBox>}
      </div>
    </Dialog>
  );
}
