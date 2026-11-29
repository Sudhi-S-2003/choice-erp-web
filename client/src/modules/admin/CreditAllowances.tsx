// Supervisor > Credit allowances (release 0.1.0, S2; choice-doc plans/0.1.0/S2-CREDIT.md 3.7 and 3.8, S2-BUILD-CONTRACT.md
// sections 7 and 8). Every allowance the supervisor gave while approving a credit hold, newest first, one page at a time from
// GET /orders/credit-allowances with the service's own filters (a customer, a status, the kind, the days it was given on),
// kept in the address bar (`?customer=<id>&status=ACTIVE|ENDED|REVOKED&kind=TODAY|STANDING&from=YYYY-MM-DD&to=YYYY-MM-DD`)
// so a view survives a refresh and Back. A value the list does not know is dropped, never sent. The service has no text
// filter, so the customer is chosen from a server search of customers.
//
// Each row: the customer, the kind, the amount a day, what is left today, the last day, who gave it and when (the service
// names the people), and the status. Anyone who may read the list (order:credit_override, or the MD's order:credit_allowance_view) sees it; only
// order:credit_override changes the amount or a standing allowance's last day (PUT, with a reason) and revokes (POST
// .../revoke, with a reason asked through the note dialog). Keys: Tab through the filters and the rows' buttons; in the change
// dialog Enter or Ctrl+A saves and Esc closes, asking first when something was typed.
import { CalendarClock, HandCoins, PencilLine, Undo2 } from 'lucide-react';
import { useCallback, useId, useMemo, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { toast } from '../../store/toast';
import { allowanceChangeRefusal, type CreditAllowanceView } from '../../api/creditAllowances';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { LoadFailed } from '../../components/messages';
import { SearchFilterBar, type FilterFacet } from '../../components/SearchFilterBar';
import { type SelectOption } from '../../components/SearchSelect';
import {
  Button,
  ButtonKey,
  Field,
  DateField,
  Dialog,
  EmptyState,
  ErrorBox,
  MappedBadge,
  NumberInput,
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
  cx,
  type StatusLook,
} from '../../components/ui';
import {
  ALLOWANCE_KIND_LABEL,
  ALLOWANCE_KINDS,
  ALLOWANCE_REASON_MAX,
  ALLOWANCE_STATUSES,
  ALLOWANCE_STATUS_LABEL,
  allowanceChangeBody,
  allowanceChangeFormOf,
  allowanceChangeProblems,
  allowanceFiltered,
  allowanceFiltersOf,
  allowanceWords,
  withAllowanceFilter,
  type AllowanceChangeField,
  type AllowanceChangeForm,
  type AllowanceFilterKey,
  type CreditAllowanceStatus,
} from '../../domain/creditAllowance';
import { useActor } from '../../hooks/useActor';
import { useAction, useCustomer, useCustomerSearch } from '../../hooks/useApi';
import { useAppMutation } from '../../hooks/useAppMutation';
import { useCreditAllowanceActions } from '../../hooks/useCreditAllowanceActions';
import { usePageState } from '../../hooks/usePager';
import { useCreditAllowancePage } from '../../hooks/useSupervisorPages';
import { keyHint } from '../../keyboard/keys';
import { useKeys } from '../../keyboard/useKeys';
import { businessToday, formatBusinessDate, formatInstant } from '../../lib/time';
import { formatINR, shortName } from '../../lib/format';
import { askNote } from '../../store/noteDialog';

/** A status's badge (an unknown one shows as its own words in grey). */
export const ALLOWANCE_STATUS_LOOK: Record<CreditAllowanceStatus, StatusLook> = {
  ACTIVE: { label: ALLOWANCE_STATUS_LABEL.ACTIVE, tone: 'emerald' },
  ENDED: { label: ALLOWANCE_STATUS_LABEL.ENDED, tone: 'slate' },
  REVOKED: { label: ALLOWANCE_STATUS_LABEL.REVOKED, tone: 'rose' },
};

/** The columns' widths (the customer takes the rest), so a filter or a page never moves them; the table's least width. */
const WIDTHS = { kind: '7rem', amount: '8.5rem', left: '9rem', ends: '8rem', given: '12rem', status: '12rem', actions: '12.5rem' };
const MIN_WIDTH = 'min-w-[1140px]';

export default function CreditAllowances() {
  const actor = useActor();
  const mayManage = actor.can(DESK_ACCESS.creditAllowanceManage);
  const [params, setParams] = useSearchParams();
  const filters = allowanceFiltersOf(params);
  // Another filter: back to page 1
  const pages = usePageState(JSON.stringify(filters));
  const { data, isLoading, isFetching, error, refetch } = useCreditAllowancePage(filters, pages.page, pages.pageSize);
  const rows = data?.rows ?? [];
  const total = data?.total ?? 0;
  const refreshing = isFetching && !isLoading;
  const filtered = allowanceFiltered(filters);
  const setFilter = useCallback((key: AllowanceFilterKey, value: string | null) => setParams((p) => withAllowanceFilter(p, key, value), { replace: true }), [setParams]);
  const clearFilters = useCallback(() => setParams({}, { replace: true }), [setParams]);
  // The days it was given on, at most today in India; the first never after the last
  const [today] = useState(() => businessToday());
  const kindNow = filters.kind?.[0] ?? '';

  // The customer filter searches the server as you type (one page of matches per pause), never the whole directory
  const [customerText, setCustomerText] = useState('');
  const customerSearch = useCustomerSearch(customerText);
  const customers = customerSearch.data?.rows;
  const customerOptions = useMemo<SelectOption[]>(() => (customers ?? []).map((c) => ({ value: c.id, label: c.name, hint: [c.code, c.area].filter(Boolean).join(' · ') || undefined })), [customers]);
  // The chosen customer's name when the current matches are for other text: from the rows, else the matches, else (a saved
  // address whose filters match nothing) that one customer read by id
  const named = filters.customerId ? (rows.find((r) => r.customerId === filters.customerId)?.customerName ?? customers?.find((c) => c.id === filters.customerId)?.name) : undefined;
  const chosen = useCustomer(filters.customerId && !named && data ? filters.customerId : null);
  const chosenName = named ?? chosen.data?.name;
  const customerId = filters.customerId ?? '';
  // The customer first, a filter of the bar searched on the server (it led the strip as a picker of its own until 29 Nov
  // 2026, never shown as a pill nor cleared with the rest); the kind (two values) a dropdown
  const facets = useMemo<FilterFacet[]>(
    () => [
      {
        id: 'customer',
        label: 'Customer',
        value: customerId,
        allLabel: 'All customers',
        options: customerOptions,
        onChange: (v) => setFilter('customer', v || null),
        search: { placeholder: 'Name, code, phone or GSTIN', onSearch: setCustomerText, loading: customerSearch.isFetching, total: customerSearch.data?.total, capped: customerSearch.data?.capped, selectedName: chosenName },
      },
      { id: 'kind', label: 'Kind', value: kindNow, options: KIND_OPTIONS, onChange: (k) => setFilter('kind', k || null) },
    ],
    [customerId, customerOptions, customerSearch.isFetching, customerSearch.data, chosenName, kindNow, setFilter],
  );

  const allowances = useCreditAllowanceActions();
  const revoke = useAction(({ id, reason }: { id: string; reason: string }) => allowances.revoke(id, reason), allowanceChangeRefusal);
  const [changing, setChanging] = useState<CreditAllowanceView | null>(null);
  const onRevoke = async (a: CreditAllowanceView) => {
    const reason = await askNote({
      title: `Revoke ${a.customerName}'s allowance?`,
      message: `${allowanceWords(a)}. It ends now; bills it already passed keep it. From then on a credit bill over the limit comes to Credit approvals.`,
      label: 'Reason (recorded)',
      placeholder: 'Why the allowance ends',
      confirmLabel: 'Revoke allowance',
      tone: 'danger',
    });
    if (!reason) return;
    revoke.mutate({ id: a.id, reason }, { onSuccess: (r) => toast.success(`${r.customerName}'s allowance revoked.`) });
  };

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Supervisor"
        title="Credit allowances"
        subtitle="What a customer may take on credit a day without a new approval, given while approving a bill on credit hold. One live allowance per customer: a new one ends the old."
        actions={
          actor.can(DESK_ACCESS.creditOverridesView) && (
            <Link to="/admin/overrides">
              <Button variant="secondary" offline="ok">
                Credit approvals
              </Button>
            </Link>
          )
        }
      />
      {!mayManage && <p className="rounded-xl bg-slate-50 px-4 py-2.5 text-sm text-slate-700 ring-1 ring-inset ring-slate-200">Read only: the supervisor changes and revokes allowances.</p>}

      {/* One filter strip (29 Nov 2026, the owner's review: a card with a picker, a date and two chip rows). The status is the
          list's main view, as chips; the customer, searched on the server as you type, and the kind (two values) its filters. */}
      <SearchFilterBar
        filters={facets}
        dates={[
          {
            id: 'given',
            label: 'Given',
            placeholder: 'Given any day',
            value: { from: filters.from ?? '', to: filters.to ?? '' },
            max: today,
            onChange: (r) => setParams((p) => withAllowanceFilter(withAllowanceFilter(p, 'from', r.from || null), 'to', r.to || null), { replace: true }),
          },
        ]}
        chips={{ id: 'status', label: 'Status', value: filters.status ?? '', onChange: (s) => setFilter('status', s || null), options: STATUS_CHIPS }}
        count={{ total: data ? total : null, capped: data?.capped, noun: ['allowance', 'allowances'] }}
        onClear={clearFilters}
        keysName="Credit allowances"
      />

      {/* The results keep their place while the filters change: a shorter answer never pulls the filters up */}
      <ResultsRegion aria-busy={refreshing || undefined}>
        {error && !data ? (
          <LoadFailed error={error} onRetry={refetch} what="the credit allowances" />
        ) : !data ? (
          <SkeletonTable columns={mayManage ? 8 : 7} rows={8} widths={[2.4, 1, 1.1, 1.1, 1, 1.5, 1.5, 1.5]} label="Loading the credit allowances…" />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={HandCoins}
            title={filtered ? 'No allowances match these filters' : 'No credit allowances yet'}
            description={
              filtered
                ? 'Nothing for this customer, status, kind or days. Clear the filters to see every allowance.'
                : 'An allowance is given in Credit approvals, while approving a bill on credit hold: for today, or standing until a last day or until revoked.'
            }
            {...(filtered ? { actionLabel: 'Clear filters', onAction: clearFilters } : {})}
          />
        ) : (
          <div className="relative">
            <PageLoadingIndicator active={refreshing} />
            <AllowanceRows rows={rows} onChange={setChanging} onRevoke={(a) => void onRevoke(a)} revokingId={revoke.isPending ? (revoke.variables?.id ?? null) : null} />
            <Pagination page={pages.page} pageSize={pages.pageSize} total={total} more={data?.capped} onPageChange={pages.setPage} onPageSizeChange={pages.setPageSize} noun="allowances" loading={refreshing} />
          </div>
        )}
      </ResultsRegion>
      {changing && <ChangeAllowanceDialog allowance={changing} onClose={() => setChanging(null)} />}
    </div>
  );
}

/** The status chips and the kind's choices, in the service's order (fixed lists, made once). */
const STATUS_CHIPS = ALLOWANCE_STATUSES.map((s) => ({ value: s, label: ALLOWANCE_STATUS_LABEL[s] }));
const KIND_OPTIONS = ALLOWANCE_KINDS.map((k) => ({ value: k, label: ALLOWANCE_KIND_LABEL[k] }));

/** "Changed by Ravi, 22 Nov, 10:30: reason". */
const byLine = (what: string, name: string | null, at: string | null, reason: string | null) => [`${what}${name ? ` by ${shortName(name)}` : ''}${at ? `, ${formatInstant(at)}` : ''}`, reason].filter(Boolean).join(': ');

/**
 * The allowances' table. Change and Revoke show on an active allowance only, and only to someone allowed to manage
 * allowances (DESK_ACCESS.creditAllowanceManage: order:credit_override, or the supervisor's `*`).
 */
export function AllowanceRows({
  rows,
  onChange,
  onRevoke,
  revokingId = null,
}: {
  rows: readonly CreditAllowanceView[];
  onChange: (a: CreditAllowanceView) => void;
  onRevoke: (a: CreditAllowanceView) => void;
  revokingId?: string | null;
}) {
  const mayManage = useActor().can(DESK_ACCESS.creditAllowanceManage);
  return (
    <TableScroll label="Credit allowances" stickyFirst floatingHeader className="card">
      <Table className={mayManage ? MIN_WIDTH : 'min-w-[940px]'}>
        <THead>
          <TH>Customer</TH>
          <TH width={WIDTHS.kind}>Kind</TH>
          <TH numeric width={WIDTHS.amount}>
            Amount
          </TH>
          <TH numeric width={WIDTHS.left}>
            Left today
          </TH>
          <TH width={WIDTHS.ends}>Last day</TH>
          <TH width={WIDTHS.given}>Given</TH>
          <TH width={WIDTHS.status}>Status</TH>
          {mayManage && (
            <TH width={WIDTHS.actions}>
              <span className="sr-only">Change or revoke</span>
            </TH>
          )}
        </THead>
        <TBody>
          {rows.map((a) => (
            <TR key={a.id} className="align-top" muted={a.status !== 'ACTIVE'} hover={false}>
              <TD>
                <div className="min-w-[12rem] break-words font-medium text-slate-900">{a.customerName}</div>
                <div className="whitespace-nowrap text-xs text-slate-600">
                  with <span className="font-mono">{a.sourceOrderNo}</span>
                </div>
              </TD>
              <TD nowrap>{ALLOWANCE_KIND_LABEL[a.kind]}</TD>
              <TD numeric>
                <div className="whitespace-nowrap font-semibold">{formatINR(a.amountPerDay)}</div>
                <div className="whitespace-nowrap text-xs text-slate-600">{a.kind === 'TODAY' ? 'for the day' : 'a day'}</div>
              </TD>
              <TD numeric>
                {a.status === 'ACTIVE' ? (
                  <>
                    <div className={cx('whitespace-nowrap font-semibold', a.leftToday > 0 ? 'text-emerald-700' : 'text-rose-700')}>{formatINR(a.leftToday)}</div>
                    <div className="whitespace-nowrap text-xs text-slate-600">{formatINR(a.usedToday)} used</div>
                  </>
                ) : (
                  <span className="text-slate-500" aria-label="Nothing: it does not run today">
                    —
                  </span>
                )}
              </TD>
              <TD nowrap>{a.kind === 'TODAY' ? formatBusinessDate(a.startDate) : a.endDate ? formatBusinessDate(a.endDate) : 'Until revoked'}</TD>
              <TD className="text-xs text-slate-600">
                {a.grantedByName && <div className="break-words font-medium text-slate-800">{shortName(a.grantedByName)}</div>}
                <div className="whitespace-nowrap">{formatInstant(a.createdAt)}</div>
                <div className="break-words text-slate-500">“{a.reason}”</div>
              </TD>
              <TD className="text-xs text-slate-600">
                <MappedBadge map={ALLOWANCE_STATUS_LOOK} value={a.status} dot />
                {a.status === 'REVOKED' && <div className="mt-0.5 break-words">{byLine('Revoked', a.revokedByName, a.revokedAt, a.revokeReason)}</div>}
                {a.status === 'ENDED' && <div className="mt-0.5 break-words">{a.replacedById ? 'Replaced by a newer allowance' : 'Past its last day'}</div>}
                {a.changedAt && <div className="mt-0.5 break-words">{byLine('Changed', a.changedByName, a.changedAt, a.changeReason)}</div>}
              </TD>
              {mayManage && (
                <TD>
                  {a.status === 'ACTIVE' && (
                    <div className="flex flex-wrap gap-1.5">
                      <Button size="sm" variant="secondary" offline="pause" onClick={() => onChange(a)}>
                        <PencilLine className="h-3.5 w-3.5" /> Change<span className="sr-only"> {a.customerName}&rsquo;s allowance</span>
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        offline="pause"
                        className="text-rose-700 hover:bg-rose-50"
                        busy={revokingId === a.id}
                        busyLabel="Revoking…"
                        onClick={() => onRevoke(a)}
                      >
                        <Undo2 className="h-3.5 w-3.5" /> Revoke<span className="sr-only"> {a.customerName}&rsquo;s allowance</span>
                      </Button>
                    </div>
                  )}
                </TD>
              )}
            </TR>
          ))}
        </TBody>
      </Table>
    </TableScroll>
  );
}

/** Change the amount a day, or a standing allowance's last day, with a reason (PUT /orders/credit-allowances/:id). */
export function ChangeAllowanceDialog({ allowance: a, onClose }: { allowance: CreditAllowanceView; onClose: () => void }) {
  const allowances = useCreditAllowanceActions();
  const ids = useId();
  // Today in India, for the last day's earliest
  const [today] = useState(() => businessToday());
  const [start] = useState(() => allowanceChangeFormOf(a));
  const [f, setF] = useState<AllowanceChangeForm>(start);
  const [tried, setTried] = useState(false);
  const set = (patch: Partial<AllowanceChangeForm>) => setF((x) => ({ ...x, ...patch }));
  const problems = allowanceChangeProblems(f, a, today);
  const show = (k: AllowanceChangeField) => (tried ? problems[k] : undefined);
  const valid = Object.keys(problems).length === 0;
  const body = valid ? allowanceChangeBody(f, a) : null;

  const save = useAppMutation(() => allowances.change(a.id, body!), {
    success: (r) => `${r.customerName}'s allowance is now ${r.label}.`,
    // The refusal shows in the form, in plain words where it has them
    quietError: true,
    onSuccess: onClose,
  });
  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    setTried(true);
    if (!valid || !body || save.isPending) return;
    save.mutate();
  };
  useKeys('Change allowance', [{ id: 'save', run: () => submit() }]);

  const dirty = (Object.keys(start) as (keyof AllowanceChangeForm)[]).some((k) => start[k] !== f[k]);
  const refusal = save.error ? (allowanceChangeRefusal(save.error) ?? save.error.message) : null;

  return (
    <Dialog
      open
      size="md"
      title={`Change ${a.customerName}'s allowance`}
      subtitle={`Now: ${allowanceWords(a, today)}.`}
      dirty={dirty}
      dismissible={!save.isPending}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={save.isPending}>
            Cancel
          </Button>
          <Button type="submit" form={`${ids}-form`} busy={save.isPending} busyLabel="Saving…" data-primary>
            <CalendarClock className="h-4 w-4" /> Save <ButtonKey>{keyHint('save')}</ButtonKey>
          </Button>
        </>
      }
    >
      <form id={`${ids}-form`} noValidate onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <Field label={a.kind === 'TODAY' ? 'Amount for today (₹)' : 'Amount a day (₹)'} htmlFor={`${ids}-amount`} problem={show('amount')} hint={`${formatINR(a.usedToday)} used today.`}>
          <NumberInput
            id={`${ids}-amount`}
            inputMode="decimal"
            step="0.01"
            min={0}
            className="text-right"
            value={f.amount}
            data-autofocus
            onChange={(e) => set({ amount: e.target.value })}
            aria-invalid={!!show('amount') || undefined}
          />
        </Field>
        {a.kind === 'STANDING' ? (
          <Field label="Last day (optional)" htmlFor={`${ids}-end`} problem={show('endDate')} hint="Leave it empty to run until revoked.">
            <DateField id={`${ids}-end`} value={f.endDate} min={today} clearable onChange={(endDate) => set({ endDate })} />
          </Field>
        ) : (
          <p className="self-end text-xs text-slate-600">An allowance for today ends today. Give a standing allowance from Credit approvals for longer.</p>
        )}
        <Field label="Reason" htmlFor={`${ids}-reason`} problem={show('reason')} hint="Recorded with the change." wide>
          <input
            id={`${ids}-reason`}
            className="input"
            value={f.reason}
            maxLength={ALLOWANCE_REASON_MAX}
            onChange={(e) => set({ reason: e.target.value })}
            aria-invalid={!!show('reason') || undefined}
            placeholder="Why the allowance changes"
          />
        </Field>
        {tried && valid && !body && (
          <div className="sm:col-span-2">
            <ErrorBox>Nothing to save: change the amount a day{a.kind === 'STANDING' ? ' or the last day' : ''} first.</ErrorBox>
          </div>
        )}
        {refusal && (
          <div className="sm:col-span-2">
            <ErrorBox error={save.error}>{refusal}</ErrorBox>
          </div>
        )}
      </form>
    </Dialog>
  );
}
