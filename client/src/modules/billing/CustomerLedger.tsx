// Customer ledger & collections (blueprint Module H; Tally "Bill-wise Details"): open bills with
// ageing, the running Dr/Cr ledger, and payments against old bills through the split-payment dialog.
import { useRequestKey } from '../../hooks/useRequestKey';
import { ArrowLeft, FileMinus2, HandCoins, Mail, Pencil, Truck, UserCheck, UserX } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Badge, Button, EmptyState, KpiTile, NumberInput, PageHeader, ResultsRegion, Segmented, SectionTitle, Table, TBody, TD, TH, THead, TR, cx } from '../../components/ui';
import { TableScroll } from '../../components/TableScroll';
import { DESK_ACCESS, DESK_BY_NAME } from '../../auth/deskAccess';
import { useActor } from '../../hooks/useActor';
import { useBillingActions } from '../../hooks/useBillingActions';
import { useAction } from '../../hooks/useApi';
import { useAppMutation } from '../../hooks/useAppMutation';
import { useCustomerMasterActions } from '../../hooks/useCustomerMaster';
import { askNote } from '../../store/noteDialog';
import { confirmFinal } from '../../store/confirm';
import { collectionReview, setOffReview } from './finalReviews';
import { termsOf } from '../../domain/creditTerms';
import { LEDGER_PERIOD_PAGES, useCustomerLedgerPeriod, useCustomerReceipt, type LedgerPeriod } from '../../hooks/usePagedLists';
import { usePager } from '../../hooks/usePager';
import { PageLoadingIndicator, SkeletonMetricGrid, SkeletonTable } from '../../components/LoadingStates';
import { LoadFailed, Notice } from '../../components/messages';
import { Pagination } from '../../components/Pagination';
import { round2 } from '../../lib/calc';
import { countOf, formatINR } from '../../lib/format';
import { addMonths, businessDateOf, businessToday, formatBusinessDate, formatInstant } from '../../lib/time';
import { DATE_PRESET, DateRangeField } from '../../components/DateRangeField';
import { AGE_BUCKETS, allocatePayment, type LedgerEntry } from '../../domain/collections';
import type { ReceiptView } from '../../domain/views';
import { toast } from '../../store/toast';
import { BUCKET_STYLE, CUSTOMER_TYPE_LABEL } from './Customers';
import { CustomerMasterPanel } from './CustomerMasterPanel';
import { CreditTermsBlock } from './CreditTerms';
import { ShelfLifeBlock } from './ShelfLife';
import { CustomerForm } from './CustomerMaster';
import { CustomerEmailButton } from '../email/CustomerEmail';
import { DocumentButton } from '../../components/DocumentButton';
import { statementDoc } from '../../lib/documentRefs';
import { OrderDetailModal } from './OrderDetail';
import { CollectionReceiptModal, CreditPanel, PaymentModal, type CounterPayment } from './shared';
import { LEDGER_COLUMNS } from './columns';
import { TallyFreshness } from '../../components/TallyFreshness';
import { setOffOutcomeWords, tallyRequestRefusal } from '../../domain/tallyRequest';
import { DocNo } from '../../components/DocNo';
import { billRefText, docNoText, namedDoc } from '../../lib/docNo';
import { HistoryPanel } from '../../components/HistoryPanel';

/** The statement's quick periods: whole months and financial years, which is how a customer asks for one. */
const LEDGER_PRESETS = [DATE_PRESET.thisMonth, DATE_PRESET.lastMonth, DATE_PRESET.last30, DATE_PRESET.thisFinancialYear, DATE_PRESET.lastFinancialYear];

type Mode = 'OLDEST_FIRST' | 'SELECTED';

const NO_ENTRIES: LedgerEntry[] = [];
const NO_BILLS: never[] = [];

const STAGE_LABEL = { GOOD: 'Good', WARN: 'Warning', BLOCK: 'Blocked' } as const;

/** A statement period's default: the last three months to today (business days, as the service reads them). */
const defaultPeriod = (): LedgerPeriod => {
  const today = businessToday();
  return { from: addMonths(today, -3), to: today };
};

/** What may be received from the oldest bills first: up to what is owed, and nothing from a customer who is in credit. */
export const dueHint = (outstanding: number) =>
  outstanding > 0
    ? `Up to ${formatINR(outstanding)} (advances are not supported yet).`
    : outstanding < 0
      ? `Nothing to collect: the customer is ${formatINR(-outstanding)} in credit.`
      : 'Nothing is due.';

export default function CustomerLedger() {
  const { id } = useParams();
  // One period of the statement at a time, the newest by default, read newest first (B7): each line with the balance after
  // it, and the balance before its oldest line (the server's); its lines page here, the newest on page 1
  const [period, setPeriod] = useState<LedgerPeriod>(defaultPeriod);
  const { data, error, refetch, isFetching } = useCustomerLedgerPeriod(id, period);
  // A collection's receipt (no order to open) is read on its own, by id (B8, the 19 Nov 2026 update)
  const [receiptOf, setReceiptOf] = useState<{ id: string; day: string } | null>(null);
  const { data: pickedReceipt, isFetching: receiptLoading, error: receiptError } = useCustomerReceipt({ customerId: id, receiptId: receiptOf?.id ?? null, day: receiptOf?.day ?? null });
  const actor = useActor();
  // POST /receivables/collections (receivables:collect): the MD reads the ledger but does not collect
  const collects = actor.can(DESK_ACCESS.receivablesCollect);
  const billing = useBillingActions();
  const navigate = useNavigate();
  const canSetOff = actor.can(DESK_ACCESS.creditNoteSetOff);
  const setOffKey = useRequestKey('so');
  // 0.2.0 piece 13a: a set-off of a note in Tally waits for it (an ALTER request); its refusals in words
  const setOff = useAction((noteId: string) => setOffKey.run({ noteId }, (key) => billing.setOffCredit(noteId, {}, actor.id, key)), tallyRequestRefusal);
  const [mode, setMode] = useState<Mode>('OLDEST_FIRST');
  const [amount, setAmount] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [paying, setPaying] = useState(false);
  const [orderId, setOrderId] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<ReceiptView | null>(null);
  // The customer master: name, address, GSTIN (customer:manage); the credit limit and days only with credit_terms_manage
  const [editing, setEditing] = useState(false);
  const canEdit = actor.can(DESK_ACCESS.customerMasterManage);
  // M3: deactivate and reactivate, each with a reason (customer:manage)
  const canStatus = actor.can(DESK_ACCESS.customerStatus);
  const master = useCustomerMasterActions();
  const setStatus = useAppMutation((a: { id: string; active: boolean; reason: string }) => (a.active ? master.reactivate(a.id, a.reason) : master.deactivate(a.id, a.reason)), {
    success: (r) => (r.active ? `${r.name} is active again: back in the lists and open to new orders.` : `${r.name} is deactivated: left out of the lists, pickers and new orders. Its history stays.`),
    failure: 'Not changed',
  });

  const selectedDue = round2((data?.openBills ?? []).filter((b) => selected.includes(b.id)).reduce((s, b) => s + b.pending, 0));
  const payAmount = mode === 'SELECTED' && amount === '' ? selectedDue : Number(amount) || 0;
  const preview = useMemo(() => {
    if (!data || payAmount <= 0) return { allocations: [], error: null };
    try {
      return { allocations: allocatePayment(data.openBills, payAmount, mode === 'SELECTED' ? selected : undefined), error: null };
    } catch (e) {
      return { allocations: [], error: (e as Error).message };
    }
  }, [data, payAmount, mode, selected]);

  // One key per payment (0.2.0 F7): a second click after a lost reply answers the receipt already made
  const collectKey = useRequestKey('rct');
  const collect = useAction((p: CounterPayment) => {
    const body = { customerId: id, allocation: mode, billIds: mode === 'SELECTED' ? selected : [], components: p.components, cashTendered: p.cashTendered };
    return collectKey.run(body, (key) => billing.recordCollection(body, actor.id, key));
  });

  const statement = usePager(data?.entries ?? NO_ENTRIES, `${id ?? ''}|${period.from}|${period.to}`, 25);
  const bills = usePager(data?.openBills ?? NO_BILLS, `${id}|${mode}`);
  // A receipt asked for and not found, or a failed read: said once, and the dialog does not open
  useEffect(() => {
    if (!receiptOf || receiptLoading) return;
    if (receiptError) toast.error(receiptError, { prefix: 'Could not open the receipt' });
    else if (pickedReceipt === null) toast.error('That receipt is not in this book any more.');
    else return;
    setReceiptOf(null);
  }, [receiptOf, receiptLoading, receiptError, pickedReceipt]);
  if (!data && error) return <LoadFailed error={error} onRetry={refetch} what="the customer's ledger" />;
  if (!data)
    return (
      <div className="space-y-5">
        <div className="space-y-2">
          <span className="block h-3 w-40 animate-pulse rounded bg-slate-200/80" />
          <span className="block h-7 w-64 animate-pulse rounded bg-slate-200/80" />
        </div>
        <SkeletonMetricGrid />
        <SkeletonTable columns={6} rows={6} widths={[1.4, 1, 1, 1, 1, 1]} label="Loading the customer's ledger…" />
      </div>
    );
  const c = data.customer;
  const entries = statement.rows;
  // Newest first: what the account stood at before this page's oldest line is the next older line's balance, or the
  // balance before the oldest line read
  const end = statement.page * statement.pageSize;
  const broughtForward = end < data.entries.length ? data.entries[end].balance : data.openingBalance;
  const before = c.standing.stage;

  // D2-50: the payment checked by the dialog, then the review (each bill settled and its balance after); only its Confirm
  // records it, with the form's kept key, so a retry after a lost reply answers the receipt already made
  const confirm = (p: CounterPayment) =>
    void confirmFinal({
      ...collectionReview({
        customer: c.name,
        payment: p,
        total: payAmount,
        bills: preview.allocations.map((a) => ({ ref: a.ref, amount: a.amount, pending: data.openBills.find((b) => b.id === a.billId)?.pending ?? a.amount })),
      }),
      send: () =>
        collect.mutateAsync(p, {
          onSuccess: (r) => {
            setPaying(false);
            setAmount('');
            setSelected([]);
            toast.success(
              `${r.receipt.receiptNo ?? namedDoc('Receipt', null)}: ${formatINR(r.receipt.total)} received against ${r.receipt.allocations.map((a) => billRefText(a.ref)).join(', ')}.${
                r.standing.stage !== before ? ` Credit standing ${STAGE_LABEL[before]} → ${STAGE_LABEL[r.standing.stage]}.` : ''
              }`,
            );
            setReceipt(r.receipt);
          },
        }),
    });

  // The reason through the shared note dialog (Enter confirms, Esc cancels); the service asks at least 3 characters
  const askStatus = async () => {
    const deactivating = c.active;
    const reason = await askNote(
      deactivating
        ? {
            title: `Deactivate ${c.name}?`,
            message: `It leaves the customer lists and pickers and takes no new order or counter sale. Its ledger and documents stay, and payments against its bills can still be recorded.${
              c.currentOutstanding > 0 ? ` It still owes ${formatINR(c.currentOutstanding)}, so it stays on Customers & dues until that is paid.` : ''
            } It can be reactivated.`,
            label: 'Reason, for the record',
            placeholder: 'Closed down, moved away, merged with another account',
            confirmLabel: 'Deactivate customer',
            tone: 'danger',
          }
        : {
            title: `Reactivate ${c.name}?`,
            message: 'It comes back into the customer lists and pickers and can be billed again.',
            label: 'Reason, for the record',
            confirmLabel: 'Reactivate customer',
          },
    );
    if (reason === null) return;
    if (reason.length < 3) {
      toast.error('Give a reason of at least 3 characters. Nothing was changed.');
      return;
    }
    setStatus.mutate({ id: c.id, active: !deactivating, reason });
  };

  const openEntry = (e: LedgerEntry) => {
    if (e.creditNoteId) navigate(`/billing/credit-notes?note=${e.creditNoteId}`);
    else if (e.kind === 'INVOICE' || (e.kind === 'RECEIPT' && e.orderId)) setOrderId(e.orderId);
    else if (e.kind === 'RECEIPT' && e.receiptId) setReceiptOf({ id: e.receiptId, day: businessDateOf(e.date) });
  };
  // A period's end cannot be cleared (the statement needs both days); a start after the end moves the end with it
  const changePeriod = (patch: Partial<LedgerPeriod>) =>
    setPeriod((p) => {
      const next = { ...p, ...patch };
      if (!next.from || !next.to) return p;
      return next.from > next.to ? (patch.from ? { from: next.from, to: next.from } : { from: next.to, to: next.to }) : next;
    });

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow={`${c.code} · ${CUSTOMER_TYPE_LABEL[c.customerType]} · ${c.area}`}
        title={c.name}
        subtitle={
          <span className="inline-flex flex-wrap items-center gap-2">
            <Link to="/billing/customers" className="inline-flex items-center gap-1 text-brand-700 hover:text-brand-800">
              <ArrowLeft className="h-3.5 w-3.5" /> Customers & dues
            </Link>
            {!c.active && <Badge tone="rose">Inactive</Badge>}
          </span>
        }
        actions={
          // F: where this customer's e-mail goes (invoice copies, receipts, reminders, statements).
          // Wraps: on a narrow screen the address and the buttons go onto more lines instead of running off the edge
          <span className="flex min-w-0 max-w-full flex-wrap items-center gap-2 text-sm text-slate-600">
            <span className="inline-flex min-w-0 max-w-full items-center gap-2 [overflow-wrap:anywhere]">
              <Mail className="h-4 w-4 shrink-0 text-slate-400" />
              {c.email ?? <span className="text-slate-400">No e-mail address</span>}
            </span>
            <CustomerEmailButton customerId={c.id} name={c.name} email={c.email} />
            {actor.canByName(DESK_BY_NAME.creditNoteRaise) && (
              <Button size="sm" variant="secondary" onClick={() => navigate(`/billing/credit-notes/new?customer=${c.id}`)}>
                <FileMinus2 className="h-4 w-4" /> Credit note
              </Button>
            )}
            {canEdit && !c.sisterCompany && (
              <Button size="sm" variant="secondary" onClick={() => setEditing(true)} offline="ok">
                <Pencil className="h-4 w-4" /> Edit details
              </Button>
            )}
            {canStatus && (
              <Button size="sm" variant="secondary" onClick={() => void askStatus()} busy={setStatus.isPending} busyLabel={c.active ? 'Deactivating…' : 'Reactivating…'}>
                {c.active ? <UserX className="h-4 w-4" /> : <UserCheck className="h-4 w-4" />} {c.active ? 'Deactivate' : 'Reactivate'}
              </Button>
            )}
          </span>
        }
      />
      <TallyFreshness className="mb-3" />

      {!c.active && (
        <Notice>
          {c.name} is deactivated: left out of the customer lists and pickers, and no new order or counter sale can be made for them. The ledger stays, and payments against open bills can still be recorded.
        </Notice>
      )}
      {editing && <CustomerForm customer={c} onClose={() => setEditing(false)} />}
      <CustomerMasterPanel customer={c} />
      <CreditTermsBlock customer={c} />
      {/* 0.1.0 (A7): the fewest days of shelf life a batch must have left for this customer */}
      <ShelfLifeBlock customer={c} />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiTile icon={<HandCoins className="h-5 w-5" />} accent="violet" label="Outstanding (Dr)" value={formatINR(c.currentOutstanding)} sub={`${countOf(data.openBills.length, 'open bill')} · ledger balance ${formatINR(data.closingBalance)}`} />
        <KpiTile icon={<HandCoins className="h-5 w-5" />} accent="rose" label="Overdue" value={formatINR(c.standing.overdueAmount)} sub={c.standing.oldestOverdueDays ? `oldest ${countOf(c.standing.oldestOverdueDays, 'day')} past due` : 'nothing past due'} />
        <KpiTile icon={<HandCoins className="h-5 w-5" />} accent="emerald" label="Available credit" value={c.creditLimit > 0 ? formatINR(c.availableCredit) : 'Cash only'} sub={c.creditLimit > 0 ? `limit ${formatINR(c.creditLimit)} · ${termsOf(c)}` : undefined} />
        <KpiTile
          icon={<Truck className="h-5 w-5" />}
          accent="teal"
          label="With driver (COD)"
          value={formatINR(round2(data.awaitingCollection.reduce((s, a) => s + a.amount, 0)))}
          sub="Invoiced, collected on delivery — not on account"
        />
      </div>

      {/* A4: credit on account (New Ref) until it is set against bills. */}
      {data.credits.length > 0 && (
        <section className="card tint-cash p-5">
          <SectionTitle action={<span className="block text-xs text-slate-500">Outstanding is already net of this credit.</span>}>Credit on account · {formatINR(data.creditOnAccount)}</SectionTitle>
          <ul className="divide-y divide-slate-100 text-sm tabular-nums">
            {data.credits.map((n) => (
              <li key={n.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>
                  <button type="button" className="font-mono text-xs font-semibold text-brand-700 hover:underline" onClick={() => navigate(`/billing/credit-notes?note=${n.id}`)}>
                    <DocNo no={n.cnNo} plain short />
                  </button>
                  <span className="ml-2 text-xs text-slate-500">{formatInstant(n.issuedAt)} · {formatINR(n.total)} issued</span>
                </span>
                <span className="flex items-center gap-2">
                  <b>{formatINR(n.onAccount)}</b>
                  {canSetOff && (
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={data.openBills.length === 0}
                      busy={setOff.isPending && setOff.variables === n.id}
                      busyLabel="Setting off…"
                      tooltip={data.openBills.length === 0 ? 'No open bills to set it against' : undefined}
                      onClick={() =>
                        void confirmFinal({
                          ...setOffReview({ cnNo: n.cnNo, customer: c.name, onAccount: n.onAccount }),
                          send: () => setOff.mutateAsync(n.id, { onSuccess: (r) => toast.success(setOffOutcomeWords(r.cnNo ?? n.cnNo ?? namedDoc('Credit note', null), r, formatINR(r.onAccount))) }),
                        })
                      }
                    >
                      Set against bills
                    </Button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] [&>*]:min-w-0">
        <section className="card p-5">
          <SectionTitle
            action={
              <span className="flex flex-wrap items-center justify-end gap-2">
                <span className="text-xs text-slate-500">{mode === 'SELECTED' ? 'Tick the bills being paid' : 'Payment goes to the oldest bill first'}</span>
                {/* The statement of open bills as of today (receivables' PDF) */}
                {data.openBills.length > 0 && <DocumentButton label="Open bills PDF" title={`Statement of open bills, ${c.name}`} doc={statementDoc(c.id, { kind: 'OPEN_BILLS' })} access={DESK_ACCESS.customerStatementPdf} />}
              </span>
            }
          >
            Open bills
          </SectionTitle>
          {data.openBills.length === 0 ? (
            <p className="text-sm text-slate-500">No open bills — the account is clear.</p>
          ) : (
            <div>
            <TableScroll label="Open bills">
              <Table density="compact" className="min-w-[560px] tabular-nums">
                <THead>
                  {mode === 'SELECTED' && <TH className="w-8" />}
                  <TH>Bill</TH>
                  <TH>Date</TH>
                  <TH>Due</TH>
                  <TH>Age</TH>
                  <TH numeric>Pending</TH>
                  <TH numeric>This payment</TH>
                </THead>
                <TBody>
                  {bills.rows.map((b) => {
                    const alloc = preview.allocations.find((a) => a.billId === b.id);
                    return (
                      // The bills this payment settles show green (a light tint, not a hover)
                      <TR key={b.id} hover={false} className={cx(alloc && 'bg-emerald-50/50')}>
                        {mode === 'SELECTED' && (
                          <TD>
                            <input
                              type="checkbox"
                              className="rounded border-slate-300 text-brand-600"
                              aria-label={`Select ${billRefText(b.ref)}`}
                              checked={selected.includes(b.id)}
                              onChange={(e) => setSelected((s) => (e.target.checked ? [...s, b.id] : s.filter((x) => x !== b.id)))}
                            />
                          </TD>
                        )}
                        <TD nowrap className="font-mono text-xs">
                          <DocNo no={b.ref} short />
                        </TD>
                        <TD nowrap className="text-xs">
                          {formatBusinessDate(b.billDate)}
                        </TD>
                        <TD nowrap className="text-xs">
                          {formatBusinessDate(b.dueDate)}
                        </TD>
                        <TD nowrap>
                          <span className={cx('text-xs font-semibold', BUCKET_STYLE[b.bucket]?.text)}>{b.overdueDays > 0 ? `${b.overdueDays}d overdue` : 'Current'}</span>
                        </TD>
                        <TD numeric className="font-semibold">
                          {formatINR(b.pending)}
                        </TD>
                        <TD numeric className="font-semibold text-emerald-700">
                          {alloc ? formatINR(alloc.amount) : ''}
                        </TD>
                      </TR>
                    );
                  })}
                </TBody>
              </Table>
            </TableScroll>
            <Pagination {...bills.bar} noun="open bills" keyboard={false} />
            </div>
          )}
          <div className="mt-4 flex flex-wrap gap-2">
            {data.buckets
              .filter((b) => b.amount > 0)
              .map((b) => (
                <Badge key={b.key} tone="slate">
                  <span className={cx('h-1.5 w-1.5 rounded-full', BUCKET_STYLE[b.key]?.bar)} />
                  {AGE_BUCKETS.find((x) => x.key === b.key)!.label}
                  {b.key === 'CURRENT' ? '' : ' past due'}: {formatINR(b.amount)}
                </Badge>
              ))}
          </div>
        </section>

        {!collects ? (
          <section className="card space-y-4 p-5">
            <SectionTitle>Credit standing</SectionTitle>
            <CreditPanel customer={c} credit={c.standing} compact />
          </section>
        ) : (
        <section className="card space-y-4 p-5">
          <SectionTitle>Record a payment</SectionTitle>
          <Segmented<Mode>
            value={mode}
            onChange={(m) => {
              setMode(m);
              setAmount('');
            }}
            options={[
              { value: 'OLDEST_FIRST', label: 'Oldest bills first' },
              { value: 'SELECTED', label: 'Selected bills' },
            ]}
          />
          <label className="block">
            <span className="label">Amount received</span>
            <NumberInput
              min={0}
              className="text-right text-lg font-semibold"
              placeholder={mode === 'SELECTED' ? String(selectedDue || '') : String(c.standing.overdueAmount || Math.max(c.currentOutstanding, 0) || '')}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
            <span className="mt-1 block text-xs text-slate-500">
              {mode === 'SELECTED' ? 'Defaults to the full pending on the ticked bills; enter less for a part payment.' : dueHint(c.currentOutstanding)}
            </span>
          </label>
          {preview.error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">{preview.error}</p>}
          {preview.allocations.length > 0 && (
            <ul className="space-y-1 rounded-xl bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
              {preview.allocations.map((a) => (
                <li key={a.billId} className="flex justify-between tabular-nums">
                  <span className="font-mono">{billRefText(a.ref)}</span>
                  <span className="font-semibold">{formatINR(a.amount)}</span>
                </li>
              ))}
            </ul>
          )}
          <Button className="w-full" disabled={!preview.allocations.length || c.currentOutstanding <= 0} onClick={() => setPaying(true)}>
            <HandCoins className="h-4 w-4" /> Collect {payAmount > 0 ? formatINR(payAmount) : 'payment'}
          </Button>
          <CreditPanel customer={c} credit={c.standing} compact />
        </section>
        )}
      </div>

      <section className="card relative p-5">
        <PageLoadingIndicator active={isFetching} />
        <SectionTitle action={<span className="block text-xs text-slate-500">Newest first; each line shows the balance after it</span>}>Ledger</SectionTitle>
        <div className="mb-3 flex flex-wrap items-end gap-3 text-sm">
          {/* Named by label-for; the statement needs both days, so it cannot be cleared and a side left empty keeps its day */}
          <div>
            <label htmlFor={`ledger-period-${c.id}`} className="label">
              Period
            </label>
            <DateRangeField
              id={`ledger-period-${c.id}`}
              label="Ledger period"
              value={period}
              presets={LEDGER_PRESETS}
              clearable={false}
              className="w-full sm:w-[15.5rem]"
              onChange={(r) => changePeriod({ from: r.from || period.from, to: r.to || period.to })}
            />
          </div>
          <span className="pb-2 text-xs text-slate-500">
            {formatBusinessDate(period.from)} to {formatBusinessDate(period.to)} · {countOf(data.entries.length, 'line')}
          </span>
          {/* The statement of account for this period, receivables' one PDF (0.2.0 D2-48), the same that is e-mailed */}
          <DocumentButton className="mb-0.5 sm:ml-auto" label="Statement PDF" title={`Statement of account, ${c.name}, ${formatBusinessDate(period.from)} to ${formatBusinessDate(period.to)}`} doc={statementDoc(c.id, { kind: 'ACCOUNT', from: period.from, to: period.to })} access={DESK_ACCESS.customerStatementPdf} />
        </div>
        {/* The lines keep their place under the period: a shorter period never pulls the page up */}
        <ResultsRegion aria-busy={isFetching || undefined}>
        {!data.complete && (
          <div className="mb-3">
            <Notice>
              This period has more than {(LEDGER_PERIOD_PAGES * 100).toLocaleString('en-IN')} ledger lines: only its {data.newestRead ? 'newest' : 'oldest'} {(LEDGER_PERIOD_PAGES * 100).toLocaleString('en-IN')} are shown, so the {data.newestRead ? 'oldest' : 'newest'} are not. Choose a shorter period.
            </Notice>
          </div>
        )}
        {data.entries.length === 0 ? (
          <EmptyState compact icon={HandCoins} title="No ledger entries in this period" description="Invoices, receipts and credit notes for this customer appear here as they are posted. Choose an earlier start to see older ones." />
        ) : (
          // The columns keep their widths whatever period or page is shown; the particulars take the rest
          <TableScroll label="Ledger" floatingHeader>
            <Table className={cx(LEDGER_COLUMNS.min, 'tabular-nums')}>
              <THead tint="cash">
                <TH width={LEDGER_COLUMNS.widths.date}>Date</TH>
                <TH>Particulars</TH>
                <TH numeric width={LEDGER_COLUMNS.widths.debit}>
                  Debit
                </TH>
                <TH numeric width={LEDGER_COLUMNS.widths.credit}>
                  Credit
                </TH>
                <TH numeric width={LEDGER_COLUMNS.widths.balance}>
                  Balance
                </TH>
              </THead>
              <TBody>
                {entries.map((e) => (
                  // An opening bill opens nothing; every other line opens its invoice, receipt or credit note
                  <TR key={`${e.kind}-${e.id}`} onOpen={e.kind !== 'OPENING_BILL' ? () => openEntry(e) : undefined} hover={e.kind !== 'OPENING_BILL'}>
                    <TD nowrap className="text-xs text-slate-500">
                      {e.kind === 'OPENING_BILL' ? formatBusinessDate(e.date) : formatInstant(e.date)}
                    </TD>
                    <TD className="break-words">
                      <span className="whitespace-nowrap text-xs font-semibold"><DocNo no={e.ref} short /></span>
                      <span className="ml-2 text-xs text-slate-500">{e.detail}</span>
                    </TD>
                    <TD numeric>{e.debit ? formatINR(e.debit) : ''}</TD>
                    <TD numeric className="text-emerald-700">
                      {e.credit ? formatINR(e.credit) : ''}
                    </TD>
                    <TD numeric className="font-medium">
                      {formatINR(Math.abs(e.balance))} {e.balance >= 0 ? 'Dr' : 'Cr'}
                    </TD>
                  </TR>
                ))}
                {(end < data.entries.length || broughtForward !== 0) && (
                  <TR hover={false} className="text-xs text-slate-400">
                    <TD colSpan={4}>Brought forward (before these lines)</TD>
                    <TD numeric>
                      {formatINR(Math.abs(broughtForward))} {broughtForward >= 0 ? 'Dr' : 'Cr'}
                    </TD>
                  </TR>
                )}
              </TBody>
            </Table>
          </TableScroll>
        )}
        <Pagination {...statement.bar} noun="ledger lines" />
        </ResultsRegion>
        {data.awaitingCollection.length > 0 && (
          <p className="mt-3 text-xs text-slate-500">
            Not in the ledger yet: {data.awaitingCollection.map((a) => `${docNoText(a.invoiceNo)} (${formatINR(a.amount)})`).join(', ')} — cash on delivery, posted when the driver collects.
          </p>
        )}
      </section>

      {/* 0.2.0 part 5-20b: the customer's trail (master, prices, credit terms, groups, collections, notes), with the ledger's or the manager's permission */}
      <HistoryPanel of={{ kind: 'customer', id: c.id }} />

      <PaymentModal
        open={paying}
        total={payAmount}
        customer={c}
        creditAvailable={0}
        busy={collect.isPending}
        allowOnAccount={false}
        title="Collect against old bills"
        confirmLabel={
          <>
            <HandCoins className="h-4 w-4" /> Record payment & print receipt
          </>
        }
        onClose={() => setPaying(false)}
        onConfirm={confirm}
      >
        <div className="mb-3 rounded-xl bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
          Settles {preview.allocations.map((a) => `${billRefText(a.ref)} (${formatINR(a.amount)})`).join(', ')}
        </div>
      </PaymentModal>
      <OrderDetailModal orderId={orderId} onClose={() => setOrderId(null)} />
      <CollectionReceiptModal
        receipt={receipt ?? (receiptOf && pickedReceipt ? pickedReceipt : null)}
        onClose={() => {
          setReceipt(null);
          setReceiptOf(null);
        }}
      />
    </div>
  );
}
