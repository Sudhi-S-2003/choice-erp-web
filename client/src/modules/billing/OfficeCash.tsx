// A4: the office cash book. Counter closing moves the counted cash in; cash to the MD, Contra, petty cash and credit note refunds draw
// on it, and nothing may take it below zero. Billing and the supervisor record vouchers; billing raises petty cash; the MD views.
import { ArrowDownToLine, ArrowRightLeft, Banknote, Coins, FileSpreadsheet, HandCoins, Landmark, ReceiptText } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { useKeys } from '../../keyboard/useKeys';
import { useNavigate } from 'react-router-dom';
import { SearchSelect } from '../../components/SearchSelect';
import { Badge, Button, KpiTile, NumberInput, PageHeader, ResultsRegion, SectionTitle, Segmented, Table, TBody, TD, TH, THead, TR, cx, type Tone } from '../../components/ui';
import { TableScroll } from '../../components/TableScroll';
import { DESK_ACCESS, DESK_BY_NAME } from '../../auth/deskAccess';
import { useActor } from '../../hooks/useActor';
import { useBillingActions } from '../../hooks/useBillingActions';
import { useAction, useOfficeCash } from '../../hooks/useApi';
import { useOfficeCashBook } from '../../hooks/usePagedLists';
import { usePager } from '../../hooks/usePager';
import { SkeletonMetricGrid, SkeletonTable } from '../../components/LoadingStates';
import { LoadFailed } from '../../components/messages';
import { Pagination } from '../../components/Pagination';
import { formatDate, formatDateTime, formatINR } from '../../lib/format';
import { CONTRA_TYPE_LABEL } from '../../domain/officeCash';
import { toast } from '../../store/toast';
import type { ContraType, PettyVoucherStatus } from '../../types';
import { TallyChip } from '../../components/TallyChip';
import { CASH_BOOK_COLUMNS, CONTRA_COLUMNS, MD_COLUMNS, PETTY_COLUMNS } from './columns';

type Tab = 'BOOK' | 'PETTY' | 'MD' | 'CONTRA';

const PETTY_TONE: Record<PettyVoucherStatus, Tone> = { AWAITING_APPROVAL: 'amber', PAID: 'emerald', REJECTED: 'rose' };

const amountOk = (s: string) => Number(s) > 0;

function CashToMdForm({ balance }: { balance: number }) {
  const actor = useActor();
  const billing = useBillingActions();
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const save = useAction(() => billing.cashToMd({ amount: Number(amount), note }, actor.id));
  const over = Number(amount) > balance;
  return (
    <section className="card space-y-3 p-5">
      <SectionTitle>Cash to the MD</SectionTitle>
      <p className="-mt-1 text-xs text-slate-500">Any time, any amount the office holds. It posts as a Payment to CASH TAKEN BY MD.</p>
      <label className="block">
        <span className="label">Amount ₹</span>
        <NumberInput min={0} className={cx('text-right', over && 'border-rose-400')} value={amount} onChange={(e) => setAmount(e.target.value)} />
        {over && <span className="text-xs text-rose-600">Office cash holds {formatINR(balance)}.</span>}
      </label>
      <label className="block">
        <span className="label">Note</span>
        <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional" />
      </label>
      <Button
        className="w-full"
        disabled={!amountOk(amount) || over}
        busy={save.isPending}
        busyLabel="Recording…"
        onClick={() =>
          save.mutate(undefined, {
            onSuccess: (v) => {
              toast.success(`${v.voucherNo}: ${formatINR(v.amount)} to the MD.`);
              setAmount('');
              setNote('');
            },
          })
        }
      >
        <HandCoins className="h-4 w-4" /> Record cash to the MD
      </Button>
    </section>
  );
}

function ContraForm({ balance, banks }: { balance: number; banks: { id: string; name: string; active: boolean }[] }) {
  const actor = useActor();
  const billing = useBillingActions();
  const [type, setType] = useState<ContraType>('DEPOSIT');
  const [amount, setAmount] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [reference, setReference] = useState('');
  const ids = useId();
  const active = banks.filter((b) => b.active);
  const save = useAction(() => billing.recordContra({ type, amount: Number(amount), fromBankId: from || null, toBankId: to || null, reference }, actor.id));
  const needFrom = type !== 'DEPOSIT';
  const needTo = type !== 'WITHDRAWAL';
  const over = type === 'DEPOSIT' && Number(amount) > balance;
  const ready = amountOk(amount) && !over && (!needFrom || !!from) && (!needTo || !!to) && (type !== 'BANK_TO_BANK' || from !== to);
  const bankOptions = active.map((b) => ({ value: b.id, label: b.name }));
  // F4 (Contra) on this screen goes straight to this form, as in Tally, instead of re-opening the page it is already on
  const formRef = useRef<HTMLElement>(null);
  useKeys('Office cash', [
    {
      id: 'contra',
      run: () => {
        const first = formRef.current?.querySelector<HTMLElement>('button:not([disabled]), input:not([disabled])');
        if (!first) return false;
        formRef.current?.scrollIntoView({ block: 'center' });
        first.focus();
      },
    },
  ]);
  // A <div> with label-for, not a wrapping <label>: a click in the open list would reach the label and reopen it
  const select = (key: 'from' | 'to', label: string, value: string, set: (v: string) => void) => (
    <div>
      <label htmlFor={`${ids}-${key}`} className="label">
        {label}
      </label>
      <SearchSelect id={`${ids}-${key}`} placeholder="Choose a bank…" value={value} onChange={set} options={bankOptions} />
    </div>
  );
  return (
    <section ref={formRef} className="card space-y-3 p-5">
      <SectionTitle>Contra</SectionTitle>
      <div className="flex flex-wrap gap-1.5">
        {(Object.keys(CONTRA_TYPE_LABEL) as ContraType[]).map((t) => (
          <button
            key={t}
            type="button"
            aria-pressed={type === t}
            onClick={() => setType(t)}
            className={cx('min-h-[40px] rounded-lg px-3 text-xs font-semibold ring-1 ring-inset', type === t ? 'bg-brand-50 text-brand-700 ring-brand-200' : 'bg-white text-slate-600 ring-slate-200')}
          >
            {CONTRA_TYPE_LABEL[t]}
          </button>
        ))}
      </div>
      {needFrom && select('from', 'From bank', from, setFrom)}
      {needTo && select('to', type === 'DEPOSIT' ? 'Into bank' : 'To bank', to, setTo)}
      <label className="block">
        <span className="label">Amount ₹</span>
        <NumberInput min={0} className={cx('text-right', over && 'border-rose-400')} value={amount} onChange={(e) => setAmount(e.target.value)} />
        {over && <span className="text-xs text-rose-600">Office cash holds {formatINR(balance)}.</span>}
      </label>
      <label className="block">
        <span className="label">Reference</span>
        <input className="input" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Challan or slip number (optional)" />
      </label>
      {active.length === 0 && <p className="text-xs text-amber-700">No banks on the list yet: the supervisor adds them under Rules & settings.</p>}
      <Button
        className="w-full"
        disabled={!ready}
        busy={save.isPending}
        busyLabel="Recording…"
        onClick={() =>
          save.mutate(undefined, {
            onSuccess: (v) => {
              toast.success(`${v.voucherNo}: ${formatINR(v.amount)} recorded.`);
              setAmount('');
              setReference('');
            },
          })
        }
      >
        <ArrowRightLeft className="h-4 w-4" /> Record contra
      </Button>
    </section>
  );
}

function PettyForm({ balance, limit, heads }: { balance: number; limit: number; heads: { id: string; name: string; active: boolean }[] }) {
  const actor = useActor();
  const billing = useBillingActions();
  const [headId, setHeadId] = useState('');
  const headField = useId();
  const [paidTo, setPaidTo] = useState('');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const save = useAction(() => billing.raisePetty({ headId, paidTo, amount: Number(amount), note }, actor.id));
  const over = Number(amount) > balance;
  const aboveLimit = Number(amount) > limit;
  return (
    <section className="card space-y-3 p-5">
      <SectionTitle>Petty cash voucher</SectionTitle>
      <p className="-mt-1 text-xs text-slate-500">Paid from office cash, not the drawer. Up to {formatINR(limit)} per voucher you pay it yourself; above that it waits for the supervisor.</p>
      <div>
        <label htmlFor={headField} className="label">
          Expense head
        </label>
        <SearchSelect id={headField} placeholder="Choose a head…" value={headId} onChange={setHeadId} options={heads.filter((h) => h.active).map((h) => ({ value: h.id, label: h.name }))} />
      </div>
      <label className="block">
        <span className="label">Paid to</span>
        <input className="input" value={paidTo} onChange={(e) => setPaidTo(e.target.value)} placeholder="Who received the cash" />
      </label>
      <label className="block">
        <span className="label">Amount ₹</span>
        <NumberInput min={0} className={cx('text-right', over && 'border-rose-400')} value={amount} onChange={(e) => setAmount(e.target.value)} />
        {over ? <span className="text-xs text-rose-600">Office cash holds {formatINR(balance)}.</span> : aboveLimit && <span className="text-xs text-amber-700">Above {formatINR(limit)}: the supervisor approves it before the cash is paid.</span>}
      </label>
      <label className="block">
        <span className="label">Note</span>
        <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional" />
      </label>
      <Button
        className="w-full"
        disabled={!headId || !paidTo.trim() || !amountOk(amount) || over}
        busy={save.isPending}
        busyLabel="Saving voucher…"
        onClick={() =>
          save.mutate(undefined, {
            onSuccess: (v) => {
              if (v.status === 'PAID') toast.success(`${v.voucherNo}: ${formatINR(v.amount)} paid to ${v.paidTo}.`);
              else toast.warning(`${v.voucherNo} is waiting for the supervisor.`);
              setAmount('');
              setPaidTo('');
              setNote('');
            },
          })
        }
      >
        <ReceiptText className="h-4 w-4" /> {aboveLimit ? 'Send to the supervisor' : 'Pay voucher'}
      </Button>
    </section>
  );
}

const NO_ROWS: never[] = [];

export default function OfficeCash() {
  const { data, error, refetch } = useOfficeCash();
  const actor = useActor();
  const navigate = useNavigate();
  const [tab, setTab] = useState<Tab>('BOOK');
  // The book: the summary's newest lines, then older ones by cursor (hooks/usePagedLists.ts). The voucher lists hold at
  // most 100 each and page here.
  const [bookSize, setBookSize] = useState(25);
  const book = useOfficeCashBook(data, bookSize);
  const petty = usePager(data?.petty ?? NO_ROWS, 'petty');
  const md = usePager(data?.mdVouchers ?? NO_ROWS, 'md');
  const contras = usePager(data?.contras ?? NO_ROWS, 'contra');
  const header = (
    <PageHeader
      eyebrow="Sales desk"
      title="Office cash"
      subtitle="Every company has one cash book: closings come in, everything else draws on it. The change float stays outside the books."
      actions={
        <Button variant="secondary" onClick={() => navigate('/reports?report=OFFICE_CASH')}>
          <FileSpreadsheet className="h-4 w-4" /> Cash book report
        </Button>
      }
    />
  );
  if (!data && error)
    return (
      <div className="space-y-5">
        {header}
        <LoadFailed error={error} onRetry={refetch} what="the office cash book" />
      </div>
    );
  if (!data)
    return (
      <div className="space-y-5">
        {header}
        <SkeletonMetricGrid />
        <SkeletonTable columns={8} rows={10} widths={[1, 1.3, 1.2, 2.4, 1, 1, 1, 1]} tableOnly label="Loading the cash book…" />
      </div>
    );
  // Each form shows to those its own route lets through (POST /office-cash/cash-to-md, POST /office-cash/contra); petty cash is
  // billing's own (by name)
  const raisesPetty = actor.canByName(DESK_BY_NAME.pettyRaise);
  const paysMd = actor.can(DESK_ACCESS.cashToMd);
  const recordsContra = actor.can(DESK_ACCESS.contra);
  return (
    <div className="space-y-5">
      {header}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiTile icon={<Banknote className="h-5 w-5" />} accent="violet" label="Office cash now" value={formatINR(data.balance)} sub={`${data.ledgers.office} · ${data.entries} entries`} />
        <KpiTile icon={<ArrowDownToLine className="h-5 w-5" />} accent="emerald" label="In today" value={formatINR(data.inToday)} sub="Counter closing, withdrawals" />
        <KpiTile icon={<Coins className="h-5 w-5" />} accent="amber" label="Out today" value={formatINR(data.outToday)} sub="MD, bank, petty cash, refunds" />
        <KpiTile icon={<ReceiptText className="h-5 w-5" />} accent="rose" label="Petty cash waiting" value={data.pettyWaiting.length} sub={data.pettyWaiting.length ? `${formatINR(data.pettyWaiting.reduce((s, v) => s + v.amount, 0))} above the limit` : `Billing's limit ${formatINR(data.pettyLimit)}`} />
      </div>

      {(raisesPetty || paysMd || recordsContra) && (
        <div className="grid gap-5 lg:grid-cols-3">
          {raisesPetty && <PettyForm balance={data.balance} limit={data.pettyLimit} heads={data.heads} />}
          {paysMd && <CashToMdForm balance={data.balance} />}
          {recordsContra && <ContraForm balance={data.balance} banks={data.banks} />}
        </div>
      )}

      <Segmented<Tab>
        value={tab}
        onChange={setTab}
        options={[
          { value: 'BOOK', label: 'Cash book' },
          { value: 'PETTY', label: 'Petty cash' },
          { value: 'MD', label: 'Cash to MD' },
          { value: 'CONTRA', label: 'Contra' },
        ]}
      />

      {/* Each tab's list takes the same place under the tabs, so a shorter one never pulls the page up. The columns of
          each list keep their widths whatever page is shown (./columns.ts); the column without one takes the rest. */}
      <ResultsRegion>
      {tab === 'BOOK' && (
        <div>
        <TableScroll label="Office cash book" className="card" floatingHeader>
          <Table className={cx(CASH_BOOK_COLUMNS.min, 'tabular-nums')}>
            <THead tint="cash">
              <TH width={CASH_BOOK_COLUMNS.widths.date}>Date</TH>
              <TH width={CASH_BOOK_COLUMNS.widths.document}>Document</TH>
              <TH width={CASH_BOOK_COLUMNS.widths.entry}>Entry</TH>
              <TH>Details</TH>
              <TH numeric width={CASH_BOOK_COLUMNS.widths.cashIn}>
                Cash in
              </TH>
              <TH numeric width={CASH_BOOK_COLUMNS.widths.cashOut}>
                Cash out
              </TH>
              <TH numeric width={CASH_BOOK_COLUMNS.widths.balance}>
                Balance
              </TH>
              <TH width={CASH_BOOK_COLUMNS.widths.by}>By</TH>
            </THead>
            <TBody>
              {book.rows.map((r) => (
                <TR key={r.id} hover={false}>
                  <TD nowrap className="text-xs text-slate-500">
                    {formatDate(r.date)}
                  </TD>
                  <TD nowrap className="font-mono text-xs font-semibold">
                    {r.ref}
                  </TD>
                  <TD nowrap className="text-xs">
                    {r.kindLabel}
                  </TD>
                  <TD className="break-words text-xs text-slate-600">{r.narration}</TD>
                  <TD numeric className="text-emerald-700">
                    {r.cashIn ? formatINR(r.cashIn) : ''}
                  </TD>
                  <TD numeric className="text-rose-700">
                    {r.cashOut ? formatINR(r.cashOut) : ''}
                  </TD>
                  <TD numeric className="font-semibold">
                    {formatINR(r.balance)}
                  </TD>
                  <TD className="break-words text-xs text-slate-500">{r.byName}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </TableScroll>
        <Pagination page={book.page} pageSize={bookSize} total={book.total} more={book.more} loading={book.loading} onPageChange={book.setPage} onPageSizeChange={setBookSize} noun="book lines" />
        </div>
      )}

      {tab === 'PETTY' && (
        <div>
        <TableScroll label="Petty cash vouchers" className="card" floatingHeader>
          <Table className={cx(PETTY_COLUMNS.min, 'tabular-nums')}>
            <THead tint="cash">
              <TH width={PETTY_COLUMNS.widths.voucher}>Voucher</TH>
              <TH width={PETTY_COLUMNS.widths.date}>Date</TH>
              <TH width={PETTY_COLUMNS.widths.head}>Expense head</TH>
              <TH>Paid to</TH>
              <TH numeric width={PETTY_COLUMNS.widths.amount}>
                Amount
              </TH>
              <TH width={PETTY_COLUMNS.widths.status}>Status</TH>
              <TH width={PETTY_COLUMNS.widths.by}>Raised by</TH>
            </THead>
            <TBody>
              {petty.rows.map((v) => (
                <TR key={v.id} hover={false}>
                  <TD nowrap className="font-mono text-xs font-semibold">
                    {v.voucherNo}
                    <div>
                      <TallyChip kind="PETTY_CASH" docId={v.id} />
                    </div>
                  </TD>
                  <TD nowrap className="text-xs text-slate-500">
                    {formatDateTime(v.createdAt)}
                  </TD>
                  <TD className="break-words">{v.head.name}</TD>
                  <TD className="break-words">
                    {v.paidTo}
                    {v.note && <div className="text-xs text-slate-500">{v.note}</div>}
                  </TD>
                  <TD numeric className="font-semibold">
                    {formatINR(v.amount)}
                  </TD>
                  <TD className="break-words">
                    <Badge tone={PETTY_TONE[v.status]}>{v.statusLabel}</Badge>
                    {v.decisionNote && <div className="mt-0.5 text-xs text-slate-500">{v.decisionNote}</div>}
                  </TD>
                  <TD className="break-words text-xs text-slate-500">{v.createdByName}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </TableScroll>
        <Pagination {...petty.bar} noun="petty cash vouchers" />
        </div>
      )}

      {tab === 'MD' && (
        <div>
        <TableScroll label="Cash to MD vouchers" className="card" floatingHeader>
          <Table className={cx(MD_COLUMNS.min, 'tabular-nums')}>
            <THead tint="cash">
              <TH width={MD_COLUMNS.widths.voucher}>Voucher</TH>
              <TH width={MD_COLUMNS.widths.date}>Date</TH>
              <TH>Posting</TH>
              <TH numeric width={MD_COLUMNS.widths.amount}>
                Amount
              </TH>
              <TH width={MD_COLUMNS.widths.by}>By</TH>
            </THead>
            <TBody>
              {md.rows.map((v) => (
                <TR key={v.id} hover={false}>
                  <TD nowrap className="font-mono text-xs font-semibold">
                    {v.voucherNo}
                    <div>
                      <TallyChip kind="CASH_TO_MD" docId={v.id} />
                    </div>
                  </TD>
                  <TD nowrap className="text-xs text-slate-500">
                    {formatDateTime(v.createdAt)}
                  </TD>
                  <TD className="break-words text-xs text-slate-600">
                    Payment: {v.debitLedger}, from {v.creditLedger}
                    {v.note && <div>{v.note}</div>}
                  </TD>
                  <TD numeric className="font-semibold">
                    {formatINR(v.amount)}
                  </TD>
                  <TD className="break-words text-xs text-slate-500">{v.createdByName}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </TableScroll>
        <Pagination {...md.bar} noun="vouchers" />
        </div>
      )}

      {tab === 'CONTRA' &&
        (data.contras.length === 0 ? (
          <p className="flex items-center gap-2 text-sm text-slate-500">
            <Landmark className="h-4 w-4" /> No contra vouchers yet.
          </p>
        ) : (
          <div>
          <TableScroll label="Contra vouchers" className="card" floatingHeader>
            <Table className={cx(CONTRA_COLUMNS.min, 'tabular-nums')}>
              <THead tint="cash">
                <TH width={CONTRA_COLUMNS.widths.voucher}>Voucher</TH>
                <TH width={CONTRA_COLUMNS.widths.date}>Date</TH>
                <TH width={CONTRA_COLUMNS.widths.type}>Type</TH>
                <TH>From → to</TH>
                <TH numeric width={CONTRA_COLUMNS.widths.amount}>
                  Amount
                </TH>
                <TH width={CONTRA_COLUMNS.widths.by}>By</TH>
              </THead>
              <TBody>
                {contras.rows.map((v) => (
                  <TR key={v.id} hover={false}>
                    <TD nowrap className="font-mono text-xs font-semibold">
                      {v.voucherNo}
                      <div>
                        <TallyChip kind="CONTRA" docId={v.id} />
                      </div>
                    </TD>
                    <TD nowrap className="text-xs text-slate-500">
                      {formatDateTime(v.createdAt)}
                    </TD>
                    <TD className="break-words text-xs">{v.typeLabel}</TD>
                    <TD className="break-words text-xs text-slate-600">
                      {v.fromName} → {v.toName}
                      {v.reference && <div>{v.reference}</div>}
                    </TD>
                    <TD numeric className="font-semibold">
                      {formatINR(v.amount)}
                    </TD>
                    <TD className="break-words text-xs text-slate-500">{v.createdByName}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </TableScroll>
          <Pagination {...contras.bar} noun="contra vouchers" />
          </div>
        ))}
      </ResultsRegion>
    </div>
  );
}
