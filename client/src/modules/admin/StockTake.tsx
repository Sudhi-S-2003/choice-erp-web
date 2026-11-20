// E (point 11): stock-take for the supervisor — count schedules (items, a product group or a whole godown;
// weekly / 2-weekly / 4-weekly), and the blind counts' variances to approve or reject. Only an approved
// adjustment changes physical stock; reserved and quarantined stock are never touched.
// The counts waiting and the counts done are asked of the server by status, a page at a time, with its count of each; the
// schedules are bounded and paged here. A decided count leaves the waiting list and its page stays on the last one there is.
import { CalendarClock, CalendarPlus, CheckCircle2, ClipboardList, History, Pause, Play, X, XCircle } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { SkeletonTable } from '../../components/LoadingStates';
import { LoadFailed } from '../../components/messages';
import { Pagination } from '../../components/Pagination';
import { moreMatches, SearchSelect, type SelectOption } from '../../components/SearchSelect';
import { shortName } from '../../lib/format';
import { Badge, Button, DateField, EmptyState, PageHeader, SectionTitle, Segmented, Select, Table, TableScroll, TBody, TD, TH, THead, TR, cx, type Tone } from '../../components/ui';
import type { ScheduleView } from '../../api/adminViews';
import { COUNTS_DONE, COUNTS_WAITING, countApprovedMessage } from '../../api/approvals';
import { DESK_ACCESS, DESK_BY_NAME } from '../../auth/deskAccess';
import { useActor } from '../../hooks/useActor';
import { useAction, useGodowns, useItemSearch, useStaffHolding, useStockTake } from '../../hooks/useApi';
import { usePager } from '../../hooks/usePager';
import { useCountPage } from '../../hooks/useSupervisorPages';
import { formatDate, formatDateTime, formatINR, formatQty } from '../../lib/format';
import { useAdminActions } from '../../hooks/useAdminActions';
import { localDate } from '../../domain/orders';
import { COUNT_STATUS_LABEL, FREQUENCY_LABEL, SCOPE_LABEL } from '../../domain/stocktake';
import { toast } from '../../store/toast';
import type { CountFrequency, CountScope, CountStatus } from '../../types';
import { askNote } from '../../store/noteDialog';
import { queueRead, useQueuePage } from './queue';

const COUNT_TONE: Record<CountStatus, Tone> = { OPEN: 'blue', AWAITING_APPROVAL: 'amber', APPROVED: 'emerald', REJECTED: 'slate', MATCHED: 'emerald' };
const NO_SCHEDULES: ScheduleView[] = [];
const FREQUENCY_OPTIONS = (Object.keys(FREQUENCY_LABEL) as CountFrequency[]).map((k) => ({ value: k, label: FREQUENCY_LABEL[k] }));
const HEADER = { eyebrow: 'Supervisor', title: 'Stock-take', subtitle: 'Schedule blind counts for the godown. Counters never see the system quantity; every adjustment waits for your approval.' };

/** The page's shape while the overview is on the way: the waiting counts, then the schedules. */
function StockTakeSkeleton() {
  return (
    <div className="space-y-5">
      <PageHeader {...HEADER} />
      <section>
        <SectionTitle>Variances to approve</SectionTitle>
        <SkeletonTable columns={5} rows={4} widths={[2.4, 1, 1, 1, 1]} tableOnly label="Loading the counts waiting for approval…" />
      </section>
      <section className="card p-5">
        <SectionTitle>Count schedules</SectionTitle>
        <SkeletonTable columns={6} rows={5} widths={[2.2, 1.2, 1.2, 1.4, 0.8, 0.8]} tableOnly label="Loading the count schedules…" />
      </section>
    </div>
  );
}

export default function StockTake() {
  const admin = useAdminActions();
  // The schedules and product groups (the overview the menu badge reads too); the counts come a page at a time below
  const { data, error, refetch } = useStockTake();
  const actor = useActor();
  const isAdmin = actor.can(DESK_ACCESS.stocktakeManage);
  const toggle = useAction(({ id, active }: { id: string; active: boolean }) => admin.setCountScheduleActive(id, active, actor.id));
  const approve = useAction(({ id, note }: { id: string; note: string }) => admin.approveCount(id, note, actor.id));
  const reject = useAction(({ id, note }: { id: string; note: string }) => admin.rejectCount(id, note, actor.id));
  const waitingPage = useQueuePage();
  const historyPage = useQueuePage();
  const waitingQuery = useCountPage({ status: COUNTS_WAITING, page: waitingPage.page, limit: waitingPage.size });
  const historyQuery = useCountPage({ status: COUNTS_DONE, page: historyPage.page, limit: historyPage.size });
  const waiting = waitingQuery.data?.rows ?? [];
  const waitingTotal = waitingQuery.data?.total ?? 0;
  const history = historyQuery.data?.rows ?? [];
  const historyTotal = historyQuery.data?.total ?? 0;
  const schedulePage = usePager(data?.schedules ?? NO_SCHEDULES, '', 25);
  const deciding = approve.isPending || reject.isPending;

  if (!data) {
    if (!error) return <StockTakeSkeleton />;
    return (
      <div className="space-y-5">
        <PageHeader {...HEADER} />
        <LoadFailed error={error} onRetry={refetch} what="the stock-take" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader {...HEADER} />

      <section>
        <SectionTitle>Variances to approve{waitingQuery.data ? ` · ${waitingTotal.toLocaleString('en-IN')}` : ''}</SectionTitle>
        {queueRead(waitingQuery, 'the counts waiting for approval') ??
          (waiting.length === 0 ? (
            <EmptyState
              icon={ClipboardList}
              title="No count is waiting for approval"
              description="When a counter submits a blind count that differs from the system, it waits here with its variance until you approve or reject the adjustment."
            />
          ) : (
            <div className="relative space-y-4">
              {waiting.map((c) => (
                <div key={c.id} className="card tint-alert p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="font-mono text-sm font-semibold">{c.countNo}</div>
                      <div className="font-medium text-slate-900">
                        {c.name} · {c.scope}
                      </div>
                      <div className="text-xs text-slate-500">
                        Counted by {c.assigneeName} · submitted {c.submittedAt ? formatDateTime(c.submittedAt) : ''}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className={cx('font-display text-xl font-bold tabular-nums', c.varianceValue < 0 ? 'text-rose-700' : 'text-emerald-700')}>{formatINR(c.varianceValue)}</div>
                      <div className="text-xs text-slate-500">net variance at cost (est.)</div>
                    </div>
                  </div>
                  <TableScroll label="Count variances" className="mt-3">
                    <Table density="compact" className="min-w-[480px] tabular-nums">
                      <THead tint="alert">
                        <TH>Item · batch</TH>
                        <TH numeric>System</TH>
                        <TH numeric>Counted</TH>
                        <TH numeric>Variance</TH>
                        <TH numeric>Value</TH>
                      </THead>
                      <TBody>
                        {c.lines.map((l) => (
                          <TR key={l.id} hover={false} className={l.variance ? 'font-semibold' : 'text-slate-500'}>
                            <TD>
                              {l.itemName} <span className="text-xs font-normal text-slate-500">· {l.batchNumber}</span>
                            </TD>
                            <TD numeric>{formatQty(l.systemQty ?? 0, l.precision)}</TD>
                            <TD numeric>{formatQty(l.countedQty ?? 0, l.precision)}</TD>
                            <TD numeric className={(l.variance ?? 0) < 0 ? 'text-rose-700' : (l.variance ?? 0) > 0 ? 'text-emerald-700' : undefined}>
                              {l.variance ? `${l.variance > 0 ? '+' : ''}${formatQty(l.variance, l.precision)} ${l.uom}` : '—'}
                            </TD>
                            <TD numeric>{l.variance ? formatINR(l.value) : ''}</TD>
                          </TR>
                        ))}
                      </TBody>
                    </Table>
                  </TableScroll>
                  {isAdmin && (
                    <div className="mt-4 flex justify-end gap-2">
                      <Button
                        size="sm"
                        variant="danger"
                        disabled={deciding}
                        busy={reject.isPending && reject.variables?.id === c.id}
                        busyLabel="Rejecting…"
                        onClick={async () => {
                          const note = await askNote({ title: `Reject ${c.countNo}?`, message: 'Stock stays as it is.', label: 'Why is it rejected?', confirmLabel: 'Reject', tone: 'danger' });
                          if (note) reject.mutate({ id: c.id, note }, { onSuccess: () => toast.info(`${c.countNo} rejected; stock unchanged.`) });
                        }}
                      >
                        <XCircle className="h-4 w-4" /> Reject<span className="sr-only"> {c.countNo}</span>
                      </Button>
                      <Button
                        size="sm"
                        variant="success"
                        disabled={deciding}
                        busy={approve.isPending && approve.variables?.id === c.id}
                        busyLabel="Approving…"
                        onClick={async () => {
                          const note = await askNote({ title: `Approve ${c.countNo}?`, message: 'Physical stock is adjusted to the count.', label: 'Approval note', required: false, confirmLabel: 'Approve adjustment', tone: 'success' });
                          if (note !== null) approve.mutate({ id: c.id, note }, { onSuccess: (r) => toast.success(countApprovedMessage({ countNo: r.countNo || c.countNo, adjustmentDocNo: r.adjustmentDocNo })) });
                        }}
                      >
                        <CheckCircle2 className="h-4 w-4" /> Approve adjustment<span className="sr-only"> of {c.countNo}</span>
                      </Button>
                    </div>
                  )}
                </div>
              ))}
              <Pagination
                page={waitingPage.page}
                pageSize={waitingPage.size}
                total={waitingTotal}
                onPageChange={waitingPage.setPage}
                onPageSizeChange={waitingPage.setSize}
                pageSizeOptions={[10, 25, 50]}
                loading={waitingQuery.isFetching}
                noun="counts"
              />
            </div>
          ))}
      </section>

      <section className="card p-5">
        <SectionTitle>Count schedules</SectionTitle>
        {data.schedules.length === 0 ? (
          <EmptyState
            compact
            icon={CalendarClock}
            title="No count schedule yet"
            description={isAdmin ? 'Set one up below: what to count, who counts it and how often. The counter sees it on the godown desk when it falls due.' : 'Schedules set up by the supervisor appear here with their next due date.'}
          />
        ) : (
          <div className="relative">
          {/* Fixed column widths: another page of schedules never moves the columns */}
          <TableScroll label="Stock counts">
            <Table className="min-w-[58rem]">
              <THead>
                <TH>Count</TH>
                <TH width="9rem">Frequency</TH>
                <TH width="11rem">Next due</TH>
                <TH width="11rem">Counted by</TH>
                <TH numeric width="6rem">
                  Batches
                </TH>
                <TH width="8rem" />
              </THead>
              <TBody>
                {schedulePage.rows.map((s) => (
                  <TR key={s.id} muted={!s.active}>
                    <TD>
                      <div className="font-medium">{s.name}</div>
                      <div className="text-xs text-slate-500">{s.scopeText}</div>
                    </TD>
                    <TD>{FREQUENCY_LABEL[s.frequency]}</TD>
                    <TD>
                      {formatDate(s.nextDue)} {s.active && s.nextDue <= localDate() && <Badge tone="amber">Due</Badge>}
                      {!s.active && <Badge>Paused</Badge>}
                    </TD>
                    <TD>{s.assigneeName}</TD>
                    <TD numeric>{s.batches}</TD>
                    <TD align="right">
                      {isAdmin && (
                        <Button
                          size="sm"
                          variant="ghost"
                          offline="pause"
                         
                          busy={toggle.isPending && toggle.variables?.id === s.id}
                          busyLabel={s.active ? 'Pausing…' : 'Resuming…'}
                          onClick={() =>
                            toggle.mutate(
                              { id: s.id, active: !s.active },
                              { onSuccess: () => toast.success(s.active ? `${s.name} paused; no count falls due until you resume it.` : `${s.name} resumed.`) },
                            )
                          }
                        >
                          {s.active ? (
                            <>
                              <Pause className="h-3.5 w-3.5" /> Pause<span className="sr-only"> {s.name}</span>
                            </>
                          ) : (
                            <>
                              <Play className="h-3.5 w-3.5" /> Resume<span className="sr-only"> {s.name}</span>
                            </>
                          )}
                        </Button>
                      )}
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </TableScroll>
          <Pagination {...schedulePage.bar} noun="schedules" keyboard={false} />
          </div>
        )}
        {isAdmin && <ScheduleForm groups={data.groups} />}
      </section>

      <section className="card p-5">
        <SectionTitle>Recent counts{historyQuery.data ? ` · ${historyTotal.toLocaleString('en-IN')}` : ''}</SectionTitle>
        {queueRead(historyQuery, 'the recent counts') ??
          (history.length === 0 ? (
            <EmptyState
              compact
              icon={History}
              title="No other counts yet"
              description="Counts still open on the godown desk, counts that matched the system, and the ones you approved or rejected appear here with your note."
            />
          ) : (
            <div className="relative">
            <ul className="divide-y divide-slate-100 text-sm">
              {history.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span>
                    <span className="font-mono font-semibold">{c.countNo}</span> · {c.name} <span className="text-xs text-slate-500">· {c.assigneeName}</span>
                    {c.decisionNote && <span className="block text-xs text-slate-500">“{c.decisionNote}” — {c.decidedByName}</span>}
                  </span>
                  <span className="flex items-center gap-2">
                    {c.status !== 'OPEN' && c.varianceValue !== 0 && <span className="tabular-nums text-slate-600">{formatINR(c.varianceValue)}</span>}
                    <Badge tone={COUNT_TONE[c.status]}>{COUNT_STATUS_LABEL[c.status]}</Badge>
                  </span>
                </li>
              ))}
            </ul>
            <Pagination
              page={historyPage.page}
              pageSize={historyPage.size}
              total={historyTotal}
              onPageChange={historyPage.setPage}
              onPageSizeChange={historyPage.setSize}
              pageSizeOptions={[10, 25, 50]}
              loading={historyQuery.isFetching}
              noun="counts"
              keyboard={false}
            />
            </div>
          ))}
      </section>
    </div>
  );
}

function ScheduleForm({ groups }: { groups: string[] }) {
  const admin = useAdminActions();
  const actor = useActor();
  const { data: allGodowns = [] } = useGodowns();
  const godowns = useMemo(() => allGodowns.filter((g) => g.active), [allGodowns]);
  // Items are searched on the server as the supervisor types (one page of matches per pause); each item added keeps its
  // name here, so its chip stays when the next search finds other items
  const [itemText, setItemText] = useState('');
  const [itemNames, setItemNames] = useState<Record<string, string>>({});
  // Whoever counts holds inventory:stocktake by name (live, from the staff list; the service checks again)
  const counters = useStaffHolding(DESK_BY_NAME.stockCounter);
  // No one is chosen to count until the supervisor picks; the godown starts at the main one once the list is in
  const blank = { name: '', godownId: '', scope: 'GROUP' as CountScope, itemIds: [] as string[], group: groups[0] ?? '', frequency: 'WEEKLY' as CountFrequency, startDate: localDate(), assignedTo: '' };
  const [f, setF] = useState(blank);
  const godownId = f.godownId || (godowns.find((g) => g.tallyPosting === 'MAIN_LOCATION') ?? godowns[0])?.id || '';
  const create = useAction(() => admin.createCountSchedule({ ...f, godownId }, actor.id));
  const valid = f.name.trim() && godownId && f.assignedTo && (f.scope !== 'ITEMS' || f.itemIds.length > 0) && (f.scope !== 'GROUP' || f.group);
  // The searchable pickers' lists (the username and the SKU are searched too)
  const fieldId = useId();
  const counterOptions = useMemo<SelectOption[]>(() => counters.map((u) => ({ value: u.id, label: shortName(u.fullName), hint: u.username })), [counters]);
  const godownOptions = useMemo(() => godowns.map((g) => ({ value: g.id, label: g.name })), [godowns]);
  const groupOptions = useMemo<SelectOption[]>(() => groups.map((g) => ({ value: g, label: g })), [groups]);
  const itemSearch = useItemSearch(itemText, f.scope === 'ITEMS');
  const found = itemSearch.data?.rows;
  const itemOptions = useMemo<SelectOption[]>(() => {
    const chosen = new Set(f.itemIds);
    return (found ?? []).filter((i) => !chosen.has(i.id)).map((i) => ({ value: i.id, label: i.name, hint: [i.sku, i.shortCode].filter(Boolean).join(' · ') || undefined }));
  }, [found, f.itemIds]);
  const chosenItems = useMemo(() => f.itemIds.map((id) => ({ id, name: itemNames[id] ?? id })), [f.itemIds, itemNames]);
  const addItem = (id: string) => {
    const item = found?.find((i) => i.id === id);
    if (!id || !item) return;
    setItemNames((names) => ({ ...names, [id]: item.name }));
    setF({ ...f, itemIds: [...f.itemIds, id] });
  };
  return (
    <div className="mt-5 rounded-xl bg-slate-50 p-4 ring-1 ring-inset ring-slate-200">
      <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-900">
        <CalendarPlus className="h-4 w-4" /> New count schedule
      </div>
      <div className="grid gap-3 md:grid-cols-4">
        <label className="md:col-span-2">
          <span className="label">Name</span>
          <input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Frozen chicken weekly" />
        </label>
        {/* Pickers and the date get a label beside them, not around them: a click in the open list or the calendar must not
            reach the field again */}
        <div>
          <label htmlFor={`${fieldId}-godown`} className="label">
            Godown
          </label>
          <Select id={`${fieldId}-godown`} value={godownId} onChange={(id) => setF({ ...f, godownId: id })} options={godownOptions} />
        </div>
        <div>
          <label htmlFor={`${fieldId}-counter`} className="label">
            Counted by
          </label>
          <SearchSelect
            id={`${fieldId}-counter`}
            value={f.assignedTo}
            onChange={(assignedTo) => setF({ ...f, assignedTo })}
            options={counterOptions}
            placeholder={counters.length ? 'Choose who counts' : 'No one holds the count duty'}
          />
        </div>
        <div className="md:col-span-2">
          <span className="label">What to count</span>
          <Segmented<CountScope>
            value={f.scope}
            onChange={(scope) => setF({ ...f, scope })}
            options={(['GROUP', 'ITEMS', 'GODOWN'] as CountScope[]).map((s) => ({ value: s, label: SCOPE_LABEL[s] }))}
          />
        </div>
        <div>
          <label htmlFor={`${fieldId}-frequency`} className="label">
            Frequency
          </label>
          <Select id={`${fieldId}-frequency`} value={f.frequency} onChange={(v) => setF({ ...f, frequency: v as CountFrequency })} options={FREQUENCY_OPTIONS} />
        </div>
        <div>
          <label htmlFor={`${fieldId}-start`} className="label">
            First count on
          </label>
          <DateField id={`${fieldId}-start`} value={f.startDate} min={localDate()} onChange={(startDate) => setF({ ...f, startDate })} />
        </div>
        {f.scope === 'GROUP' && (
          <div className="md:col-span-2">
            <label htmlFor={`${fieldId}-group`} className="label">
              Product group
            </label>
            <SearchSelect id={`${fieldId}-group`} value={f.group} onChange={(group) => setF({ ...f, group })} options={groupOptions} placeholder="Choose a product group" />
          </div>
        )}
        {f.scope === 'ITEMS' && (
          // The whole item master is too long to tick through: search and add items one by one, each shown as a chip to remove
          <div className="md:col-span-4">
            <label htmlFor={`${fieldId}-items`} className="label">
              Items{f.itemIds.length > 0 && ` · ${f.itemIds.length.toLocaleString('en-IN')} chosen`}
            </label>
            <SearchSelect
              id={`${fieldId}-items`}
              value=""
              onChange={addItem}
              options={itemOptions}
              onSearch={setItemText}
              loading={itemSearch.isFetching}
              more={moreMatches(found?.length ?? 0, itemSearch.data?.total)}
              searchPlaceholder="Name, SKU, brand or code"
              placeholder="Add an item…"
              className="md:max-w-md"
            />
            {chosenItems.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-2">
                {chosenItems.map((i) => (
                  <span key={i.id} className="inline-flex items-center gap-1 rounded-lg border border-brand-400 bg-white py-1 pl-2.5 pr-1 text-xs">
                    {i.name}
                    <button
                      type="button"
                      onClick={() => setF({ ...f, itemIds: f.itemIds.filter((x) => x !== i.id) })}
                      className="rounded p-0.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 [@media(pointer:coarse)]:p-1.5"
                      aria-label={`Remove ${i.name}`}
                    >
                      <X className="h-3.5 w-3.5" aria-hidden />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
      <div className="mt-3 flex justify-end">
        <Button disabled={!valid} busy={create.isPending} busyLabel="Scheduling…" onClick={() => create.mutate(undefined, { onSuccess: (s) => (toast.success(`${s.name} scheduled; first count ${formatDate(s.nextDue)}.`), setF(blank)) })}>
          <CalendarPlus className="h-4 w-4" /> Schedule
        </Button>
      </div>
    </div>
  );
}
