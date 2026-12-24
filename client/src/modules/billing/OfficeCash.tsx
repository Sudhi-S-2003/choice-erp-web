// A4: the office cash book. Counter closing moves the counted cash in; cash to the MD, Contra, petty cash and credit note refunds draw
// on it, and nothing may take it below zero. Billing and the supervisor record vouchers; billing raises petty cash; the MD views.
// Web 0.1.0: the supervisor reverses a cash-to-MD, contra or paid petty voucher with a reason (POST /office-cash/:id/reverse).
// 0.2.0 9c (D2-48): each petty cash, cash-to-MD and Contra voucher opens as receivables' one PDF (Voucher PDF); a credit
// note's cash refund voucher opens from the note.
import { useRequestKey } from '../../hooks/useRequestKey';
import { ArrowDownToLine, ArrowRightLeft, Banknote, Coins, FileSpreadsheet, FileText, HandCoins, Landmark, ReceiptText, Undo2 } from 'lucide-react';
import { useCallback, useId, useMemo, useRef, useState } from 'react';
import { useKeys } from '../../keyboard/useKeys';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { SearchSelect } from '../../components/SearchSelect';
import { Badge, Button, KpiTile, NumberInput, PageHeader, ResultsRegion, SectionTitle, Table, TBody, TD, TH, THead, TR, cx, type Tone } from '../../components/ui';
import { TableScroll } from '../../components/TableScroll';
import { DESK_ACCESS, DESK_BY_NAME } from '../../auth/deskAccess';
import { useActor } from '../../hooks/useActor';
import { useBillingActions } from '../../hooks/useBillingActions';
import { useAction, useOfficeCash } from '../../hooks/useApi';
import { useOfficeCashBook, useOfficeCashRange } from '../../hooks/usePagedLists';
import { usePager } from '../../hooks/usePager';
import { SkeletonMetricGrid, SkeletonTable } from '../../components/LoadingStates';
import { LoadFailed } from '../../components/messages';
import { Pagination } from '../../components/Pagination';
import { countOf, formatINR } from '../../lib/format';
import { businessToday, formatBusinessDate, formatInstant } from '../../lib/time';
import { SearchFilterBar } from '../../components/SearchFilterBar';
import { SectionNav } from '../../components/SectionNav';
import { FilteredEmpty } from '../../components/FilteredEmpty';
import { range, useListFilters } from '../../hooks/useListFilters';
import { CONTRA_TYPE_LABEL } from '../../domain/officeCash';
import { toast } from '../../store/toast';
import { askReason } from '../../store/noteDialog';
import { confirmFinal } from '../../store/confirm';
import { cashToMdReview, contraReview, pettyReview, reverseVoucherReview } from './cashReviews';
import type { ContraType, PettyVoucherStatus } from '../../types';
import { TallyChip } from '../../components/TallyChip';
import { DocumentButton } from '../../components/DocumentButton';
import { officeCashVoucherDoc, type OfficeCashVoucherKind } from '../../lib/documentRefs';
import { CASH_BOOK_COLUMNS, CONTRA_COLUMNS, MD_COLUMNS, PETTY_COLUMNS } from './columns';
import { TallyRequestNote } from '../../components/TallyRequestNote';
import { canWithdraw, mayRequestCancel, PROVEN_IN_T0, reverseOutcomeWords, tallyRequestRefusal, type TallyRequestFields } from '../../domain/tallyRequest';
import { useTallyRequestActions } from '../../hooks/useTallyRequestActions';
import { useTallyWithdraw } from '../../hooks/useTallyWithdraw';
import { DocNo } from '../../components/DocNo';
import { namedDoc, numberOr, printWaitsText } from '../../lib/docNo';

type Tab = 'BOOK' | 'PETTY' | 'MD' | 'CONTRA';

/** The lists under the forms and the word for each in the address (`?part=`); the cash book has none (the page's first). */
const PARTS: readonly { tab: Tab; part: string; label: string }[] = [
  { tab: 'BOOK', part: '', label: 'Cash book' },
  { tab: 'PETTY', part: 'petty', label: 'Petty cash' },
  { tab: 'MD', part: 'md', label: 'Cash to MD' },
  { tab: 'CONTRA', part: 'contra', label: 'Contra' },
];

/** The list the address names; anything else is the cash book. */
export const officeCashPart = (part: string | null): Tab => PARTS.find((p) => p.part && p.part === part)?.tab ?? 'BOOK';

/** The lists as section links on this page. */
export const officeCashSections = (pathname: string) => PARTS.map((p) => ({ to: p.part ? `${pathname}?part=${p.part}` : pathname, label: p.label }));

const PETTY_TONE: Record<PettyVoucherStatus, Tone> = { AWAITING_APPROVAL: 'amber', PAID: 'emerald', REJECTED: 'rose' };

const amountOk = (s: string) => Number(s) > 0;

function CashToMdForm({ balance }: { balance: number }) {
  const actor = useActor();
  const billing = useBillingActions();
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const key = useRequestKey('cmd');
  const save = useAction(() => { const body = { amount: Number(amount), note }; return key.run(body, (k) => billing.cashToMd(body, actor.id, k)); });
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
        onClick={() => {
          if (!amountOk(amount) || over) return;
          // D2-50: the review first; it sends with the form's kept key, and a failure keeps it open for the same key
          void confirmFinal({
            ...cashToMdReview({ amount: Number(amount), balance, note }),
            send: () =>
              save.mutateAsync(undefined, {
                onSuccess: (v) => {
                  toast.success(`${numberOr(v.voucherNo, 'Voucher')}: ${formatINR(v.amount)} to the MD.`);
                  setAmount('');
                  setNote('');
                },
              }),
          });
        }}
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
  const key = useRequestKey('ctr');
  const save = useAction(() => { const body = { type, amount: Number(amount), fromBankId: from || null, toBankId: to || null, reference }; return key.run(body, (k) => billing.recordContra(body, actor.id, k)); });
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
        onClick={() => {
          if (!ready) return;
          const bank = (id: string) => (id ? (active.find((b) => b.id === id)?.name ?? null) : null);
          void confirmFinal({
            ...contraReview({ kind: CONTRA_TYPE_LABEL[type], amount: Number(amount), from: needFrom ? bank(from) : null, to: needTo ? bank(to) : null, reference }),
            send: () =>
              save.mutateAsync(undefined, {
                onSuccess: (v) => {
                  toast.success(`${numberOr(v.voucherNo, 'Voucher')}: ${formatINR(v.amount)} recorded.`);
                  setAmount('');
                  setReference('');
                },
              }),
          });
        }}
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
  const key = useRequestKey('pcv');
  const save = useAction(() => { const body = { headId, paidTo, amount: Number(amount), note }; return key.run(body, (k) => billing.raisePetty(body, actor.id, k)); });
  const over = Number(amount) > balance;
  const aboveLimit = Number(amount) > limit;
  const pettyReady = !!headId && !!paidTo.trim() && amountOk(amount) && !over;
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
        disabled={!pettyReady}
        busy={save.isPending}
        busyLabel="Saving voucher…"
        onClick={() => {
          if (!pettyReady) return;
          void confirmFinal({
            ...pettyReview({ head: heads.find((h) => h.id === headId)?.name ?? '', paidTo, amount: Number(amount), note, aboveLimit }),
            send: () =>
              save.mutateAsync(undefined, {
                onSuccess: (v) => {
                  if (v.status === 'PAID') toast.success(`${numberOr(v.voucherNo, 'Voucher')}: ${formatINR(v.amount)} paid to ${v.paidTo}.`);
                  else toast.warning(`${numberOr(v.voucherNo, 'Voucher')} is waiting for the supervisor.`);
                  setAmount('');
                  setPaidTo('');
                  setNote('');
                },
              }),
          });
        }}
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
  // The list shown, in the address (?part=petty|md|contra; none is the cash book)
  const { pathname } = useLocation();
  const [params] = useSearchParams();
  const tab = officeCashPart(params.get('part'));
  const sections = useMemo(() => officeCashSections(pathname), [pathname]);
  // The book: the summary's newest lines, then older ones by cursor (hooks/usePagedLists.ts). The voucher lists hold at
  // most 100 each and page here.
  const [bookSize, setBookSize] = useState(25);
  const newest = useOfficeCashBook(data, bookSize);
  // Posted between two business days: the book read from the entries with the dates instead (the balances stay the book's own)
  // In the address (?from=&to=; 27 Nov 2026), so a refresh keeps the dates
  const bookFilters = useListFilters({ posted: range('from', 'to') });
  const posted = bookFilters.values.posted;
  const dated = useOfficeCashRange(posted, bookSize);
  const book = dated.on ? dated : newest;
  const petty = usePager(data?.petty ?? NO_ROWS, 'petty');
  const md = usePager(data?.mdVouchers ?? NO_ROWS, 'md');
  const contras = usePager(data?.contras ?? NO_ROWS, 'contra');
  const reverser = useVoucherReverser();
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
        <KpiTile icon={<Banknote className="h-5 w-5" />} accent="violet" label="Office cash now" value={formatINR(data.balance)} sub={`${data.ledgers.office} · ${countOf(data.entries, 'entry', 'entries')}`} />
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

      {/* The four lists as tabs in the address (?part=; 29 Nov 2026, a switch held in memory before): a refresh or Back keeps
          the list, and the page opens on the cash book */}
      <SectionNav label="Office cash lists" sections={sections} className="" />

      {/* Each tab's list takes the same place under the tabs, so a shorter one never pulls the page up. The columns of
          each list keep their widths whatever page is shown (./columns.ts); the column without one takes the rest. */}
      <ResultsRegion>
      {tab === 'BOOK' && (
        <div>
        <SearchFilterBar
        onClear={bookFilters.clear}
          className="mb-3"
          dates={[{ id: 'posted', label: 'Posted', placeholder: 'Posted any day', value: posted, onChange: (r) => bookFilters.set('posted', r), max: businessToday() }]}
          actions={dated.on && <span className="text-xs text-slate-500">Balances are the book's own, after each line.</span>}
          keysName="Office cash"
        />
        {dated.on && dated.error && !dated.rows.length ? (
          <LoadFailed error={dated.error} onRetry={() => void dated.refetch()} what="the cash book for these dates" />
        ) : dated.on && !dated.firstLoad && !dated.rows.length ? (
          <FilteredEmpty filtered noun="cash book lines" onClear={bookFilters.clear} hint="Choose other dates, or clear the filters for the newest lines." empty={{ icon: Banknote, title: 'No cash book lines' }} />
        ) : (
        <>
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
                    {formatBusinessDate(r.date)}
                  </TD>
                  <TD nowrap className="font-mono text-xs font-semibold">
                    <DocNo no={r.ref} short />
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
        </>
        )}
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
                    <DocNo no={v.voucherNo} origin={v.origin} tally={{ kind: 'PETTY_CASH', docId: v.id }} short />
                    <div>
                      <TallyChip kind="PETTY_CASH" docId={v.id} />
                      <VoucherReversalCell v={v} what={`Petty cash to ${v.paidTo}`} eligible={v.status === 'PAID'} reverser={reverser} />
                      <VoucherPdf kind="petty" id={v.id} voucherNo={v.voucherNo} />
                    </div>
                  </TD>
                  <TD nowrap className="text-xs text-slate-500">
                    {formatInstant(v.createdAt)}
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
                    <DocNo no={v.voucherNo} origin={v.origin} tally={{ kind: 'CASH_TO_MD', docId: v.id }} short />
                    <div>
                      <TallyChip kind="CASH_TO_MD" docId={v.id} />
                      <VoucherReversalCell v={v} what="Cash to the MD" eligible reverser={reverser} />
                      <VoucherPdf kind="cash-to-md" id={v.id} voucherNo={v.voucherNo} />
                    </div>
                  </TD>
                  <TD nowrap className="text-xs text-slate-500">
                    {formatInstant(v.createdAt)}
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
                      <DocNo no={v.voucherNo} origin={v.origin} tally={{ kind: 'CONTRA', docId: v.id }} short />
                      <div>
                        <TallyChip kind="CONTRA" docId={v.id} />
                        <VoucherReversalCell v={v} what={v.typeLabel} eligible reverser={reverser} />
                        <VoucherPdf kind="contra" id={v.id} voucherNo={v.voucherNo} />
                      </div>
                    </TD>
                    <TD nowrap className="text-xs text-slate-500">
                      {formatInstant(v.createdAt)}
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

// ---------------------------------------------------------------- reversing a voucher (web 0.1.0; 0.2.0 piece 13a)
// POST /office-cash/:id/reverse (office_cash:reverse, the supervisor's): a cash-to-MD, contra or paid petty voucher is undone
// with a reason. The book gets the opposite line under the same number; the voucher shows who reversed it, when and why.
// The reason dialog is the confirmation (it names the voucher, the amount and that it cannot be undone). The refusals the
// service gives are said in words (already reversed, petty not paid, the cash would go below zero). 0.2.0 piece 13a (D2-49
// amended): a voucher that may be in Tally is not reversed at once: the service records "Cancel requested: waits for Tally",
// nothing moves until Tally confirms the cancel, and the request can be withdrawn until it is handed to Tally.

interface Reversible extends TallyRequestFields {
  id: string;
  voucherNo: string | null;
  origin?: string | null;
  amount: number;
  reversedAt?: string | null;
  reversalReason?: string | null;
}

/** A refusal of the reversal in words; anything else keeps the service's own sentence. */
export function reverseRefusal(e: Error): string | null {
  const err = e as { status?: number; code?: string };
  if (err.code === 'ALREADY_REVERSED') return 'Not reversed: it was reversed already. Read the list again to see it.';
  if (err.code === 'INVALID_STATE') return 'Not reversed: only a paid petty cash voucher can be reversed.';
  if (err.code === 'OFFICE_CASH_SHORT') return 'Not reversed: undoing it would take the office cash below zero.';
  if (err.status === 404) return 'Not reversed: that voucher is no longer there.';
  const words = tallyRequestRefusal(e);
  return words ? `Not reversed: ${words}` : null;
}

/** One reverse action for the whole page: the button of the voucher on its way turns, the others wait. */
function useVoucherReverser() {
  const actor = useActor();
  const billing = useBillingActions();
  const tally = useTallyRequestActions();
  const reverseKey = useRequestKey('rev');
  const reverse = useAction((v: { id: string; reason: string }) => reverseKey.run(v, (k) => billing.reverseOfficeVoucher(v.id, v.reason, k)), reverseRefusal);
  const withdraw = useTallyWithdraw(tally.withdrawOfficeCash);
  const may = PROVEN_IN_T0.officeCashReverse && actor.can(DESK_ACCESS.officeCashReverse);
  const mayWithdraw = actor.can(DESK_ACCESS.officeCashRequestWithdraw);
  const { mutate, isPending, variables } = reverse;
  const ask = useCallback(
    async (v: Reversible, what: string) => {
      const reason = await askReason({
        title: `Reverse ${numberOr(v.voucherNo, 'voucher')}?`,
        message: `${what}, ${formatINR(v.amount)}. Its cash book line is undone by an opposite line under the same number (a bank-to-bank contra has none and is only marked), and the voucher shows it was reversed. If it may be in Tally already, the reversal waits for Tally to cancel it and nothing moves until then. This cannot be undone.`,
        confirmLabel: 'Reverse voucher',
        tone: 'danger',
        // D2-50: Tally-bound, so the reason is the last step of a final post (the same review; Enter never confirms)
        review: reverseVoucherReview({ voucherNo: v.voucherNo, amount: v.amount, what }),
      });
      if (reason === null) return;
      mutate({ id: v.id, reason }, { onSuccess: (r) => toast.success(reverseOutcomeWords(r.voucherNo ?? null, r, 'the opposite line is in the cash book.')) });
    },
    [mutate],
  );
  return { may, mayWithdraw, ask, busyId: isPending ? (variables?.id ?? null) : null, withdraw };
}

function VoucherReversalCell({ v, what, eligible, reverser }: { v: Reversible; what: string; eligible: boolean; reverser: ReturnType<typeof useVoucherReverser> }) {
  if (v.reversedAt)
    return (
      <div className="mt-1 whitespace-normal font-sans text-[11px] font-normal text-rose-700">
        <Badge tone="rose">Reversed</Badge> <span className="text-slate-600">{formatInstant(v.reversedAt)}</span>
        {v.reversalReason && <span className="block break-words text-slate-600">{v.reversalReason}</span>}
        <TallyRequestNote doc={v} undone noun="voucher" compact />
      </div>
    );
  const withdrawable = reverser.mayWithdraw && canWithdraw(v, reverser.withdraw.wasSent(v.id));
  const note = (
    <TallyRequestNote
      doc={v}
      noun="voucher"
      compact
      withdrawing={reverser.withdraw.busyId === v.id}
      onWithdraw={withdrawable ? () => void reverser.withdraw.ask({ id: v.id, noun: 'voucher', number: v.voucherNo, action: 'CANCEL' }) : undefined}
    />
  );
  if (!reverser.may || !eligible || !mayRequestCancel(v)) return note;
  return (
    <>
      {note}
      <Button
        size="sm"
        variant="ghost"
        offline="pause"
        className="mt-1 px-1.5 font-sans text-xs text-rose-700"
        disabled={reverser.busyId !== null && reverser.busyId !== v.id}
        busy={reverser.busyId === v.id}
        busyLabel="Reversing…"
        onClick={() => void reverser.ask(v, what)}
      >
        <Undo2 className="h-3.5 w-3.5" aria-hidden /> Reverse<span className="sr-only"> {numberOr(v.voucherNo, 'voucher')}</span>
      </Button>
    </>
  );
}

/** The voucher as receivables' one PDF (0.2.0 D2-48), for those who may view office cash. */
function VoucherPdf({ kind, id, voucherNo }: { kind: OfficeCashVoucherKind; id: string; voucherNo: string | null }) {
  return (
    <DocumentButton
      size="sm"
      variant="ghost"
      className="mt-1 px-1.5 font-sans text-xs"
      label={
        <>
          Voucher PDF<span className="sr-only"> {numberOr(voucherNo, 'voucher')}</span>
        </>
      }
      title={namedDoc('Voucher', voucherNo)}
      waitsFor={printWaitsText({ no: voucherNo })}
      doc={officeCashVoucherDoc(kind, id)}
      access={DESK_ACCESS.officeCashVoucherPdf}
      icon={<FileText className="h-3.5 w-3.5" aria-hidden />}
    />
  );
}
