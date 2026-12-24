// Tally sync → Names: the names in Tally (the mapping) with its form, the bank of each way of being paid, the sync start, the name
// fixes a person or the app made (changed or removed), and the next number expected of each series.
import { Pencil, Trash2 } from 'lucide-react';
import { Fragment, useId, useMemo, useState, type ReactNode } from 'react';
import { NAME_FIX_KINDS, TALLY_LEDGER_KEYS, TALLY_VOUCHER_KEYS, type ApiNameFix, type ApiTallySeries, type NameFixKind } from '../../../api/tallyAdmin';
import type { TallyConsoleView } from '../../../api/tallyViews';
import { LoadFailed, Notice } from '../../../components/messages';
import { isApiError } from '../../../api/errors';
import { FilteredEmpty } from '../../../components/FilteredEmpty';
import { SearchFilterBar } from '../../../components/SearchFilterBar';
import { oneOf, text, useListFilters } from '../../../hooks/useListFilters';
import { SearchSelect, type SelectOption } from '../../../components/SearchSelect';
import { Badge, Button, DateField, Dialog, ErrorBox, ResultsRegion, SkeletonTable, Table, TableScroll, TBody, TD, TextArea, TH, THead, TR } from '../../../components/ui';
import { useAction } from '../../../hooks/useApi';
import { useAppMutation } from '../../../hooks/useAppMutation';
import { useKeysetPages } from '../../../hooks/useKeysetPages';
import { useNamesById } from '../../../hooks/useNames';
import { useNameFixes, useTallyMapping, useTallySeries } from '../../../hooks/useTally';
import { useTallyActions } from '../../../hooks/useTallyActions';
import { businessDateOf, formatBusinessDate, formatInstant } from '../../../lib/time';
import { confirmDelete, confirmFinal, type FinalRequest } from '../../../store/confirm';
import { askNote } from '../../../store/noteDialog';
import { toast } from '../../../store/toast';
import { LEDGER_LABEL, MappingDialog, VOUCHER_LABEL } from './MappingForm';
import { MissingLedgers } from './MissingLedgers';
import { CursorBar, DATE_LABEL, pageOf, Panel, useCursorList } from './parts';

const HEAD = 'mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500';
const MADE_BY = ['person', 'app'] as const;
const FIX_KIND: Record<NameFixKind, string> = {
  CUSTOMER: 'Customer',
  SUPPLIER: 'Supplier',
  ITEM: 'Item',
  WM_ITEM: 'World Market item',
  BANK: 'Bank',
  HEAD: 'Expense head',
  LEDGER_SETTING: 'Ledger of the settings',
  LEDGER_NAME: 'Ledger name',
  ITEM_NAME: 'Item name',
};
const MODE_LABEL = { UPI: 'UPI', BANK: 'Bank transfer', CARD: 'Card', CHEQUE: 'Cheque' } as const;
const MODE_WAY = { UPI: 'UPI payments', BANK: 'Bank transfers', CARD: 'Card payments', CHEQUE: 'Cheques' } as const;

/** The sync start as the business day it falls on in the business zone (YYYY-MM-DD), for the date field; '' when not set. */
const startDay = (iso: string | null | undefined) => businessDateOf(iso);

// 18 Dec 2026: `break-all` cut Tally's names mid-word ("ledge r") and the units list mid-unit; a name now wraps at its spaces
// (and breaks inside a word only when one word alone is wider than the column), and each unit stays whole
const Names = ({ rows }: { rows: [string, ReactNode][] }) => (
  <dl className="space-y-1 text-sm">
    {rows.map(([k, v]) => (
      <div key={k} className="flex justify-between gap-3">
        <dt className="shrink-0 text-slate-600">{k}</dt>
        <dd className="min-w-0 break-words text-right font-mono text-xs text-slate-800">{v || '—'}</dd>
      </div>
    ))}
  </dl>
);

/** Tally's units, each kept whole on its line: "BAG (2), BOX (2), ..." wraps between units, never inside one. */
const unitList = (units: { name: string; decimals: number; erp?: string | null }[]): ReactNode =>
  units.length === 0
    ? null
    : units.map((u, i) => (
        <Fragment key={u.name}>
          <span className="whitespace-nowrap">
            {u.name} ({u.decimals}
            {u.erp ? `, ${u.erp} here` : ''}){i < units.length - 1 ? ',' : ''}
          </span>{' '}
        </Fragment>
      ));

export function NamesPanel({ data, canRun }: { data: TallyConsoleView; canRun: boolean }) {
  const tally = useTallyActions();
  const mapping = useTallyMapping();
  const [editing, setEditing] = useState(false);
  const [start, setStart] = useState('');
  const fieldId = useId();
  const syncStart = useAction(({ date, note }: { date: string; note?: string }) => tally.setSyncStart(date, note));
  const tender = useAction(({ mode, bankId }: { mode: keyof typeof MODE_LABEL; bankId: string | null }) => tally.setTenderBank(mode, bankId));
  const [counting, setCounting] = useState(false);
  // Moving the start earlier queues every document since the new date for Tally: counted, said and confirmed first
  const saveStart = async (current: string) => {
    if (!start) return;
    const done = { onSuccess: () => toast.success('Sync start date saved: documents from that day on are queued for Tally.') };
    if (current && start < current) {
      // Moving it back (0.2.0 piece 12): what it sends is counted first, it never goes before the date the connection was paired with,
      // and the reason is kept in the audit. The final review (D2-50) with the reason as its last step. Forward sends nothing
      setCounting(true);
      const preview = await tally.previewSyncStart(start).catch(() => null);
      setCounting(false);
      if (!preview) return void toast.error('What moving the start back would send could not be counted. Try again.');
      if (!preview.allowed) return void toast.warning(`The sync start cannot go before ${formatBusinessDate(businessDateOf(preview.floor))}, the date this connection was paired with: documents before it were in Tally already.`);
      const review = syncStartReview(start, current, data.company, preview.queued, preview.uncounted.length);
      const note = await askNote({ title: review.title ?? 'Move the sync start back?', label: 'Why is it moved back? (kept in the audit)', confirmLabel: review.confirmLabel, review });
      if (note) syncStart.mutate({ date: start, note }, done);
      return;
    }
    syncStart.mutate({ date: start }, done);
  };
  // The bank picker's list, shared by every way of being paid: "Not set" first, then the active banks
  const bankOptions = useMemo<SelectOption[]>(() => [{ value: '', label: 'Not set (waits for a person)' }, ...data.banks.filter((b) => b.active).map((b) => ({ value: b.id, label: b.name }))], [data]);
  const m = mapping.data;
  return (
    <>
      <Panel
        title="Names in Tally"
        action={
          canRun &&
          m && (
            <Button size="sm" variant="secondary" offline="pause" onClick={() => setEditing(true)}>
              <Pencil className="h-4 w-4" /> Change names
            </Button>
          )
        }
      >
        {mapping.error && !m ? (
          <LoadFailed error={mapping.error} onRetry={mapping.refetch} what="the names in Tally" />
        ) : !m ? (
          <SkeletonTable columns={2} rows={6} tableOnly label="Loading the names…" />
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <div className={HEAD}>Voucher types</div>
              <Names rows={TALLY_VOUCHER_KEYS.map((k) => [VOUCHER_LABEL[k], m.voucherTypes[k]])} />
            </div>
            <div>
              <div className={HEAD}>Ledgers</div>
              <Names
                rows={[
                  ...TALLY_LEDGER_KEYS.map((k): [string, string | null | undefined] => [LEDGER_LABEL[k], m.ledgers[k]]),
                  ['Discount', data.systemLedgers?.discount],
                  // 0.2.0 D2-52: a credit note without reference, posted as a financial note; unset, the discount ledger
                  ['Credit note without reference', m.ledgers.creditNoteWithoutRef || (data.systemLedgers?.discount ? `${data.systemLedgers.discount} (the discount ledger)` : null)],
                  ['Freight', data.systemLedgers?.freight],
                  ['Office cash', data.systemLedgers?.officeCash],
                  ['Cash to MD', data.systemLedgers?.mdCash],
                ]}
              />
            </div>
            <div>
              <div className={HEAD}>Company and stock</div>
              <Names
                rows={[
                  ['Company in Tally', m.tallyCompany],
                  ['Customers’ group', m.debtorsGroup],
                  ['Suppliers’ group', m.creditorsGroup],
                  ['Godown', m.godown],
                  ['Batch', m.batch],
                  ['World Market prefix', m.wmPrefix],
                  ['World Market stock group', m.wmStockGroup],
                  ['Price field', `${m.priceUdf.tag}, index ${m.priceUdf.index}`],
                ]}
              />
            </div>
            <div>
              <div className={HEAD}>Units, backup and rules</div>
              <Names
                rows={[
                  ['Units', unitList(m.units)],
                  ['Backup times', m.backupWindows.map((w) => `${w.from} to ${w.to}`).join(', ')],
                  ['Numbers that can change', m.typeCheck === 'OFF' ? 'Send anyway' : m.typeCheck === 'WARN' ? 'Send, with a warning' : 'Hold'],
                  ['Cancelled invoices', m.sendSalesCancel ? 'Sent to Tally' : 'Not sent'],
                ]}
              />
              {m.updatedAt && <p className="mt-2 text-xs text-slate-500">Last changed {formatInstant(m.updatedAt)}</p>}
            </div>
          </div>
        )}
        <div className="mt-4 border-t border-slate-100 pt-3">
          <div className={HEAD}>Which bank each way of being paid goes to</div>
          <div className="grid gap-2 sm:grid-cols-2">
            {(['UPI', 'BANK', 'CARD', 'CHEQUE'] as const).map((mode) => (
              // A <div>, not a <label>, round the searchable field: a click in its open list must not reach the field again
              <div key={mode} className="flex items-center justify-between gap-2 text-sm" aria-busy={(tender.isPending && tender.variables?.mode === mode) || undefined}>
                <span className="text-slate-600">{MODE_LABEL[mode]}</span>
                <SearchSelect
                  className="w-52 max-w-full"
                  ariaLabel={`Bank for ${MODE_LABEL[mode]}`}
                  disabled={!canRun}
                  busy={tender.isPending}
                  value={data.mapping.tenderBanks[mode] ?? ''}
                  options={bankOptions}
                  onChange={(v) => {
                    const bankId = v || null;
                    const name = (id: string | null | undefined) => (id ? (data.banks.find((b) => b.id === id)?.name ?? 'that bank') : 'Not set');
                    // Which bank Tally posts these payments to, from now on and for those waiting: the final review (D2-50)
                    void confirmFinal({
                      title: `Send ${MODE_WAY[mode].toLowerCase()} to ${name(bankId)} in Tally?`,
                      document: `Bank for ${MODE_LABEL[mode]}`,
                      party: data.company,
                      figures: [
                        { label: 'Bank now', value: name(data.mapping.tenderBanks[mode]) },
                        { label: 'New bank', value: bankId ? name(bankId) : 'Not set (they wait for a person)' },
                      ],
                      confirmLabel: 'Save bank',
                      send: () =>
                        tender.mutateAsync(
                          { mode, bankId },
                          { onSuccess: () => toast.success(bankId ? `${MODE_WAY[mode]} now go to ${name(bankId)} in Tally.` : `${MODE_WAY[mode]} have no bank now; they wait for a person.`) },
                        ),
                    });
                  }}
                />
              </div>
            ))}
          </div>
        </div>
        <div className="mt-4 flex flex-wrap items-end gap-2 border-t border-slate-100 pt-3">
          {canRun ? (
            <>
              <div>
                <label htmlFor={`${fieldId}-start`} className={DATE_LABEL}>
                  Sync start date
                </label>
                <DateField id={`${fieldId}-start`} className="mt-1" value={start || startDay(data.syncStart)} onChange={setStart} />
              </div>
              <Button size="sm" variant="secondary" offline="pause" disabled={!start || start === startDay(data.syncStart)} busy={syncStart.isPending || counting} busyLabel={counting ? 'Counting…' : 'Saving…'} onClick={() => void saveStart(startDay(data.syncStart))}>
                Save
              </Button>
            </>
          ) : (
            <div className="text-xs font-semibold text-slate-500">
              Sync start date
              <div className="mt-1 text-sm font-medium text-slate-800">{data.syncStart ? formatBusinessDate(startDay(data.syncStart)) : 'Not set'}</div>
            </div>
          )}
          <p className="w-full text-xs text-slate-500">Only documents created on or after this date are queued, so older history and imported opening balances are not. Moving it earlier queues the documents since then.</p>
        </div>
      </Panel>
      {canRun && <MissingLedgers />}
      {canRun && <NameFixes />}
      <SeriesPanel canRun={canRun} />
      {editing && m && <MappingDialog mapping={m} onClose={() => setEditing(false)} />}
    </>
  );
}

/** The ids of one kind among a page of name fixes, for the by-id name read. */
export function idsOfKind(rows: readonly Pick<ApiNameFix, 'subjectKind' | 'subjectId'>[], kind: NameFixKind): string[] {
  return rows.filter((r) => r.subjectKind === kind).map((r) => r.subjectId);
}

/** The app's name of what a fix renames: a customer's or an item's, once read; null for other kinds or before it is read. */
export function fixSubjectName(o: Pick<ApiNameFix, 'subjectKind' | 'subjectId'>, customers: ReadonlyMap<string, { name: string }>, items: ReadonlyMap<string, { name: string }>): string | null {
  const m = o.subjectKind === 'CUSTOMER' ? customers : o.subjectKind === 'ITEM' ? items : null;
  return m?.get(o.subjectId)?.name ?? null;
}

function NameFixes() {
  const tally = useTallyActions();
  // The kind, who made it and the search in the address (27 Nov 2026), in the bar
  const f = useListFilters({ q: text(), kind: oneOf(NAME_FIX_KINDS, 'kind'), by: oneOf(MADE_BY, 'by') });
  const { q, kind, by } = f.values;
  const search = q.trim();
  const pages = useKeysetPages(`${kind}|${by}|${search}`);
  const list = useCursorList(pages, useNameFixes({ kind: kind || undefined, automatic: by ? by === 'app' : undefined, search }, pageOf(pages)));
  const change = useAction(({ id, name }: { id: string; name: string }) => tally.changeNameFix(id, name));
  const remove = useAction((id: string) => tally.removeNameFix(id));
  // 14 Dec 2026 (live test): a customer or item showed as its id. Its name in the app, read by id for this page's rows only
  // (hooks/useNames.ts: batched, cached per record); a supplier has no such read yet and keeps its id
  const customers = useNamesById('customers', idsOfKind(list.rows, 'CUSTOMER'));
  const items = useNamesById('items', idsOfKind(list.rows, 'ITEM'));
  return (
    <Panel title="Name fixes">
      <p className="mb-2 text-xs text-slate-600">Where Tally calls something by another name. The app adds one when it makes a ledger or an item; a person adds one by fixing a job.</p>
      <SearchFilterBar
        className="mb-3"
        search={{ value: q, onChange: (v) => f.set('q', v), placeholder: 'Name in Tally', label: 'Search the name fixes' }}
        filters={[
          { id: 'kind', label: 'Kind', value: kind, onChange: (v) => f.set('kind', v as NameFixKind | ''), allLabel: 'Every kind', options: NAME_FIX_KINDS.map((k) => ({ value: k, label: FIX_KIND[k] })) },
          {
            id: 'by',
            label: 'Made by',
            value: by,
            onChange: (v) => f.set('by', v as (typeof MADE_BY)[number] | ''),
            allLabel: 'Made by anyone',
            options: [
              { value: 'person', label: 'A person' },
              { value: 'app', label: 'The app' },
            ],
          },
        ]}
        onClear={f.clear}
        keysName="Name fixes"
      />
      <ResultsRegion aria-busy={list.isFetching || undefined}>
        {isApiError(list.error) && (list.error.code === 'SEARCH_TOO_BROAD' || list.error.code === 'SEARCH_NEEDS_DATES') ? (
          // 0.2.0 step 5-17: a search too broad to look through is said plainly, with what to do, not as a failed load
          <Notice>{list.error.message}</Notice>
        ) : list.error && !list.data ? (
          <LoadFailed error={list.error} onRetry={list.refetch} what="the name fixes" />
        ) : list.isLoading ? (
          <SkeletonTable columns={4} rows={4} tableOnly label="Loading the name fixes…" />
        ) : list.rows.length === 0 ? (
          <FilteredEmpty compact filtered={f.active > 0} noun="name fixes" onClear={f.clear} empty={{ title: 'None yet.' }} />
        ) : (
          <TableScroll label="Name fixes">
            <Table className="min-w-[40rem]">
              <THead>
                <TH>What</TH>
                <TH>Name in Tally</TH>
                <TH>Made by</TH>
                <TH width="13rem" />
              </THead>
              <TBody>
                {list.rows.map((o) => {
                  const bank = o.subjectKind === 'BANK';
                  const appName = fixSubjectName(o, customers, items);
                  return (
                    <TR key={o.id} hover={false}>
                      <TD>
                        {FIX_KIND[o.subjectKind as NameFixKind] ?? o.subjectKind}
                        {appName && <span className="block break-words font-medium text-slate-900">{appName}</span>}
                        {!bank && <span className="block break-all font-mono text-xs text-slate-500">{o.subjectId}</span>}
                      </TD>
                      <TD className="break-words font-medium text-slate-800">
                        {o.tallyName}
                        {o.nowInTally && (
                          <span className="mt-1 block text-sm font-normal text-amber-800">
                            Renamed in Tally. Now: <span className="font-medium">{o.nowInTally}</span>
                            <Button
                              size="sm"
                              variant="secondary"
                              offline="pause"
                              className="mt-1"
                              busy={change.isPending && change.variables?.id === o.id}
                              busyLabel="Saving…"
                              onClick={() => change.mutate({ id: o.id, name: o.nowInTally! }, { onSuccess: () => toast.success('The ERP now uses the name Tally holds.') })}
                            >
                              Use this name<span className="sr-only"> {o.nowInTally}</span>
                            </Button>
                          </span>
                        )}
                      </TD>
                      <TD>
                        <Badge tone={o.automatic ? 'slate' : 'blue'}>{o.automatic ? 'The app' : 'A person'}</Badge>
                        {o.createdAt && <span className="block text-xs text-slate-600">{formatInstant(o.createdAt)}</span>}
                      </TD>
                      <TD align="right">
                        <span className="inline-flex gap-1">
                          <Button
                            size="sm"
                            variant="ghost"
                            offline="pause"
                            busy={change.isPending && change.variables?.id === o.id}
                            busyLabel="Saving…"
                            onClick={async () => {
                              const name = await askNote({ title: 'What does Tally call it?', message: 'Every document that names it goes with this name from now on. Nothing is changed in Tally.', label: 'Name in Tally', initial: bank ? '' : o.nowInTally ?? o.tallyName, confirmLabel: 'Save' });
                              if (name) change.mutate({ id: o.id, name }, { onSuccess: () => toast.success('Name fix saved.') });
                            }}
                          >
                            <Pencil className="h-3.5 w-3.5" /> Change<span className="sr-only"> {o.tallyName}</span>
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            offline="pause"
                            className="text-rose-700"
                            busy={remove.isPending && remove.variables === o.id}
                            busyLabel="Removing…"
                            onClick={async () => {
                              const ok = await confirmDelete({ what: 'name fix', name: `"${o.tallyName}"`, referenced: false, effect: 'The app’s own name is used again. If Tally does not hold that name, the documents wait for a person.' });
                              if (ok) remove.mutate(o.id, { onSuccess: () => toast.success('Name fix removed.') });
                            }}
                          >
                            <Trash2 className="h-3.5 w-3.5" /> Remove<span className="sr-only"> {o.tallyName}</span>
                          </Button>
                        </span>
                      </TD>
                    </TR>
                  );
                })}
              </TBody>
            </Table>
          </TableScroll>
        )}
        <CursorBar pages={pages} rows={list.rows.length} nextCursor={list.nextCursor} noun="name fixes" loading={list.isFetching} keyboard={false} />
      </ResultsRegion>
    </Panel>
  );
}

function SeriesPanel({ canRun }: { canRun: boolean }) {
  const pages = useKeysetPages('series');
  const list = useCursorList(pages, useTallySeries(pageOf(pages)));
  const [raising, setRaising] = useState<ApiTallySeries | null>(null);
  return (
    <Panel title="Number series">
      <p className="mb-2 text-xs text-slate-600">Documents go to Tally in the order of their numbers. A later number waits until every earlier one has gone, or is closed with a note.</p>
      <ResultsRegion aria-busy={list.isFetching || undefined}>
        {isApiError(list.error) && (list.error.code === 'SEARCH_TOO_BROAD' || list.error.code === 'SEARCH_NEEDS_DATES') ? (
          // 0.2.0 step 5-17: a search too broad to look through is said plainly, with what to do, not as a failed load
          <Notice>{list.error.message}</Notice>
        ) : list.error && !list.data ? (
          <LoadFailed error={list.error} onRetry={list.refetch} what="the number series" />
        ) : list.isLoading ? (
          <SkeletonTable columns={4} rows={3} tableOnly label="Loading the number series…" />
        ) : list.rows.length === 0 ? (
          <p className="text-sm text-slate-500">None yet.</p>
        ) : (
          <TableScroll label="Number series">
            <Table density="compact" className="min-w-[30rem]">
              <THead>
                <TH>Series</TH>
                <TH>Year</TH>
                <TH numeric>Next number</TH>
                <TH numeric>Waiting</TH>
                {canRun && <TH width="10rem" />}
              </THead>
              <TBody>
                {list.rows.map((s) => (
                  <TR key={`${s.seriesKey}|${s.fy}`} hover={false}>
                    <TD className="font-mono">{s.seriesKey}</TD>
                    <TD>{s.fy}</TD>
                    <TD numeric>{s.expectedNext.toLocaleString('en-IN')}</TD>
                    <TD numeric>{s.held.toLocaleString('en-IN')}</TD>
                    {canRun && (
                      <TD align="right">
                        <Button size="sm" variant="ghost" offline="pause" onClick={() => setRaising(s)}>
                          <Pencil className="h-3.5 w-3.5" /> Set next number<span className="sr-only"> of {s.seriesKey} {s.fy}</span>
                        </Button>
                      </TD>
                    )}
                  </TR>
                ))}
              </TBody>
            </Table>
          </TableScroll>
        )}
        <CursorBar pages={pages} rows={list.rows.length} nextCursor={list.nextCursor} noun="series" loading={list.isFetching} keyboard={false} />
      </ResultsRegion>
      {raising && <RaiseSeries series={raising} onClose={() => setRaising(null)} />}
    </Panel>
  );
}

function RaiseSeries({ series, onClose }: { series: ApiTallySeries; onClose: () => void }) {
  const tally = useTallyActions();
  const [next, setNext] = useState('');
  const [note, setNote] = useState('');
  const save = useAppMutation(tally.raiseSeries, { quietError: true });
  const id = useId();
  const n = Number(next);
  const bad = next !== '' && (!/^\d{1,9}$/.test(next) || n <= series.expectedNext) ? `A whole number above ${series.expectedNext}.` : null;
  const ready = next !== '' && !bad && note.trim().length > 0;
  const submit = () => ready && save.mutate({ seriesKey: series.seriesKey, fy: series.fy, next: n, note }, { onSuccess: () => (toast.success(`${series.seriesKey} ${series.fy}: the next number is ${n}.`), onClose()) });
  return (
    <Dialog
      open
      title={`Next number of ${series.seriesKey} ${series.fy}`}
      subtitle={`Expected now: ${series.expectedNext}. It can only go up: the numbers passed over are not waited for.`}
      onClose={onClose}
      dirty={!!next || !!note}
      dismissible={!save.isPending}
      footer={
        <>
          <Button variant="secondary" offline="ok" disabled={save.isPending} onClick={onClose}>
            Cancel
          </Button>
          <Button offline="pause" disabled={!ready} busy={save.isPending} busyLabel="Saving…" onClick={submit}>
            Save
          </Button>
        </>
      }
    >
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <ErrorBox error={save.error} />
        <div>
          <label className="label" htmlFor={`${id}-n`}>
            Next number
          </label>
          <input id={`${id}-n`} className="input w-40" inputMode="numeric" value={next} onChange={(e) => setNext(e.target.value.trim())} aria-invalid={!!bad || undefined} data-autofocus />
          {bad && <p className="mt-1 text-xs text-rose-700">{bad}</p>}
        </div>
        <div>
          <label className="label" htmlFor={`${id}-note`}>
            Why
          </label>
          <TextArea id={`${id}-note`} minRows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}

/**
 * The review before the sync start moves back (D2-50): the documents of the days between go to Tally, as many as the service counted
 * (0.2.0 piece 12; `uncounted` views it could not read are said, never guessed), each looked up by its number in Tally first.
 */
export function syncStartReview(start: string, current: string, company: string, queued?: number, uncounted = 0): FinalRequest {
  return {
    title: `Move the sync start back to ${formatBusinessDate(start)}?`,
    document: 'Documents not yet in Tally',
    party: company,
    figures: [
      { label: 'Sync start now', value: formatBusinessDate(current) },
      { label: 'New sync start', value: formatBusinessDate(start) },
      { label: 'Sent to Tally', value: `Every document from ${formatBusinessDate(start)} up to ${formatBusinessDate(current)} not in Tally yet` },
      ...(queued === undefined ? [] : [{ label: 'Documents counted', value: `${queued}${uncounted ? ` (${uncounted} ${uncounted === 1 ? 'list' : 'lists'} could not be counted)` : ''}, each looked up by its number in Tally first` }]),
    ],
    confirmLabel: 'Move the start back',
  };
}
