// A4: the office cash book. Counter closing moves the counted cash in; cash to the MD, Contra, petty cash and credit note refunds draw
// on it, and nothing may take it below zero. Billing and the supervisor record vouchers; billing raises petty cash; the MD views.
import { ArrowDownToLine, ArrowRightLeft, Banknote, Coins, FileSpreadsheet, HandCoins, Landmark, ReceiptText } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Badge, Button, KpiTile, PageHeader, SectionTitle, Segmented, cx, type Tone } from '../../components/ui';
import { DEMO_ACCESS, DEMO_BY_NAME } from '../../data/demoAccess';
import { useActor } from '../../hooks/useActor';
import { useAction, useOfficeCash } from '../../hooks/useApi';
import { formatDate, formatDateTime, formatINR } from '../../lib/format';
import { api } from '../../services/api';
import { CONTRA_TYPE_LABEL } from '../../services/officeCash';
import { toast } from '../../store/toast';
import type { ContraType, PettyVoucherStatus } from '../../types';
import { TallyChip } from '../../components/TallyChip';

type Tab = 'BOOK' | 'PETTY' | 'MD' | 'CONTRA';

const PETTY_TONE: Record<PettyVoucherStatus, Tone> = { AWAITING_APPROVAL: 'amber', PAID: 'emerald', REJECTED: 'rose' };

const amountOk = (s: string) => Number(s) > 0;

function CashToMdForm({ balance }: { balance: number }) {
  const actor = useActor();
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const save = useAction(() => api.cashToMd({ amount: Number(amount), note }, actor.id));
  const over = Number(amount) > balance;
  return (
    <section className="card space-y-3 p-5">
      <SectionTitle>Cash to the MD</SectionTitle>
      <p className="-mt-1 text-xs text-slate-500">Any time, any amount the office holds. It posts as a Payment to CASH TAKEN BY MD.</p>
      <label className="block">
        <span className="label">Amount ₹</span>
        <input type="number" min={0} className={cx('input text-right', over && 'border-rose-400')} value={amount} onChange={(e) => setAmount(e.target.value)} />
        {over && <span className="text-xs text-rose-600">Office cash holds {formatINR(balance)}.</span>}
      </label>
      <label className="block">
        <span className="label">Note</span>
        <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional" />
      </label>
      <Button
        className="w-full"
        disabled={!amountOk(amount) || over || save.isPending}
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
  const [type, setType] = useState<ContraType>('DEPOSIT');
  const [amount, setAmount] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [reference, setReference] = useState('');
  const active = banks.filter((b) => b.active);
  const save = useAction(() => api.recordContra({ type, amount: Number(amount), fromBankId: from || null, toBankId: to || null, reference }, actor.id));
  const needFrom = type !== 'DEPOSIT';
  const needTo = type !== 'WITHDRAWAL';
  const over = type === 'DEPOSIT' && Number(amount) > balance;
  const ready = amountOk(amount) && !over && (!needFrom || !!from) && (!needTo || !!to) && (type !== 'BANK_TO_BANK' || from !== to);
  const select = (label: string, value: string, set: (v: string) => void) => (
    <label className="block">
      <span className="label">{label}</span>
      <select className="input" value={value} onChange={(e) => set(e.target.value)}>
        <option value="">Choose a bank…</option>
        {active.map((b) => (
          <option key={b.id} value={b.id}>
            {b.name}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <section className="card space-y-3 p-5">
      <SectionTitle>Contra</SectionTitle>
      <div className="flex flex-wrap gap-1.5">
        {(Object.keys(CONTRA_TYPE_LABEL) as ContraType[]).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setType(t)}
            className={cx('min-h-[40px] rounded-lg px-3 text-xs font-semibold ring-1 ring-inset', type === t ? 'bg-brand-50 text-brand-700 ring-brand-200' : 'bg-white text-slate-600 ring-slate-200')}
          >
            {CONTRA_TYPE_LABEL[t]}
          </button>
        ))}
      </div>
      {needFrom && select('From bank', from, setFrom)}
      {needTo && select(type === 'DEPOSIT' ? 'Into bank' : 'To bank', to, setTo)}
      <label className="block">
        <span className="label">Amount ₹</span>
        <input type="number" min={0} className={cx('input text-right', over && 'border-rose-400')} value={amount} onChange={(e) => setAmount(e.target.value)} />
        {over && <span className="text-xs text-rose-600">Office cash holds {formatINR(balance)}.</span>}
      </label>
      <label className="block">
        <span className="label">Reference</span>
        <input className="input" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Challan or slip number (optional)" />
      </label>
      {active.length === 0 && <p className="text-xs text-amber-700">No banks on the list yet: the supervisor adds them under Rules & settings.</p>}
      <Button
        className="w-full"
        disabled={!ready || save.isPending}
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
  const [headId, setHeadId] = useState('');
  const [paidTo, setPaidTo] = useState('');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const save = useAction(() => api.raisePetty({ headId, paidTo, amount: Number(amount), note }, actor.id));
  const over = Number(amount) > balance;
  const aboveLimit = Number(amount) > limit;
  return (
    <section className="card space-y-3 p-5">
      <SectionTitle>Petty cash voucher</SectionTitle>
      <p className="-mt-1 text-xs text-slate-500">Paid from office cash, not the drawer. Up to {formatINR(limit)} per voucher you pay it yourself; above that it waits for the supervisor.</p>
      <label className="block">
        <span className="label">Expense head</span>
        <select className="input" value={headId} onChange={(e) => setHeadId(e.target.value)}>
          <option value="">Choose a head…</option>
          {heads
            .filter((h) => h.active)
            .map((h) => (
              <option key={h.id} value={h.id}>
                {h.name}
              </option>
            ))}
        </select>
      </label>
      <label className="block">
        <span className="label">Paid to</span>
        <input className="input" value={paidTo} onChange={(e) => setPaidTo(e.target.value)} placeholder="Who received the cash" />
      </label>
      <label className="block">
        <span className="label">Amount ₹</span>
        <input type="number" min={0} className={cx('input text-right', over && 'border-rose-400')} value={amount} onChange={(e) => setAmount(e.target.value)} />
        {over ? <span className="text-xs text-rose-600">Office cash holds {formatINR(balance)}.</span> : aboveLimit && <span className="text-xs text-amber-700">Above {formatINR(limit)}: the supervisor approves it before the cash is paid.</span>}
      </label>
      <label className="block">
        <span className="label">Note</span>
        <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional" />
      </label>
      <Button
        className="w-full"
        disabled={!headId || !paidTo.trim() || !amountOk(amount) || over || save.isPending}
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

export default function OfficeCash() {
  const { data } = useOfficeCash();
  const actor = useActor();
  const navigate = useNavigate();
  const [tab, setTab] = useState<Tab>('BOOK');
  if (!data) return null;
  const records = actor.can(DEMO_ACCESS.officeCashForms);
  return (
    <div className="space-y-5">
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
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiTile icon={<Banknote className="h-5 w-5" />} accent="violet" label="Office cash now" value={formatINR(data.balance)} sub={`${data.ledgers.office} · ${data.entries} entries`} />
        <KpiTile icon={<ArrowDownToLine className="h-5 w-5" />} accent="emerald" label="In today" value={formatINR(data.inToday)} sub="Counter closing, withdrawals" />
        <KpiTile icon={<Coins className="h-5 w-5" />} accent="amber" label="Out today" value={formatINR(data.outToday)} sub="MD, bank, petty cash, refunds" />
        <KpiTile icon={<ReceiptText className="h-5 w-5" />} accent="rose" label="Petty cash waiting" value={data.pettyWaiting.length} sub={data.pettyWaiting.length ? `${formatINR(data.pettyWaiting.reduce((s, v) => s + v.amount, 0))} above the limit` : `Billing's limit ${formatINR(data.pettyLimit)}`} />
      </div>

      {records && (
        <div className="grid gap-5 lg:grid-cols-3">
          {actor.canByName(DEMO_BY_NAME.pettyRaise) && <PettyForm balance={data.balance} limit={data.pettyLimit} heads={data.heads} />}
          <CashToMdForm balance={data.balance} />
          <ContraForm balance={data.balance} banks={data.banks} />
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

      {tab === 'BOOK' && (
        <section className="card overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm tabular-nums">
            <thead className="table-head tint-cash">
              <tr>
                <th className="px-3 py-2">Date</th>
                <th className="px-3 py-2">Document</th>
                <th className="px-3 py-2">Entry</th>
                <th className="px-3 py-2">Details</th>
                <th className="px-3 py-2 text-right">Cash in</th>
                <th className="px-3 py-2 text-right">Cash out</th>
                <th className="px-3 py-2 text-right">Balance</th>
                <th className="px-3 py-2">By</th>
              </tr>
            </thead>
            <tbody>
              {data.rows.map((r) => (
                <tr key={r.id} className="border-t border-slate-100">
                  <td className="whitespace-nowrap px-3 py-2 text-xs text-slate-500">{formatDate(r.date)}</td>
                  <td className="whitespace-nowrap px-3 py-2 font-mono text-xs font-semibold">{r.ref}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-xs">{r.kindLabel}</td>
                  <td className="min-w-[12rem] px-3 py-2 text-xs text-slate-600">{r.narration}</td>
                  <td className="px-3 py-2 text-right text-emerald-700">{r.cashIn ? formatINR(r.cashIn) : ''}</td>
                  <td className="px-3 py-2 text-right text-rose-700">{r.cashOut ? formatINR(r.cashOut) : ''}</td>
                  <td className="px-3 py-2 text-right font-semibold">{formatINR(r.balance)}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-xs text-slate-500">{r.byName}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {tab === 'PETTY' && (
        <section className="card overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm tabular-nums">
            <thead className="table-head tint-cash">
              <tr>
                <th className="px-3 py-2">Voucher</th>
                <th className="px-3 py-2">Date</th>
                <th className="px-3 py-2">Expense head</th>
                <th className="px-3 py-2">Paid to</th>
                <th className="px-3 py-2 text-right">Amount</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">Raised by</th>
              </tr>
            </thead>
            <tbody>
              {data.petty.map((v) => (
                <tr key={v.id} className="border-t border-slate-100">
                  <td className="whitespace-nowrap px-3 py-2 font-mono text-xs font-semibold">
                    {v.voucherNo}
                    <div><TallyChip kind="PETTY_CASH" docId={v.id} /></div>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-xs text-slate-500">{formatDateTime(v.createdAt)}</td>
                  <td className="px-3 py-2">{v.head.name}</td>
                  <td className="px-3 py-2">
                    {v.paidTo}
                    {v.note && <div className="text-xs text-slate-500">{v.note}</div>}
                  </td>
                  <td className="px-3 py-2 text-right font-semibold">{formatINR(v.amount)}</td>
                  <td className="px-3 py-2">
                    <Badge tone={PETTY_TONE[v.status]}>{v.statusLabel}</Badge>
                    {v.decisionNote && <div className="mt-0.5 text-xs text-slate-500">{v.decisionNote}</div>}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-xs text-slate-500">{v.createdByName}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {tab === 'MD' && (
        <section className="card overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm tabular-nums">
            <thead className="table-head tint-cash">
              <tr>
                <th className="px-3 py-2">Voucher</th>
                <th className="px-3 py-2">Date</th>
                <th className="px-3 py-2">Posting</th>
                <th className="px-3 py-2 text-right">Amount</th>
                <th className="px-3 py-2">By</th>
              </tr>
            </thead>
            <tbody>
              {data.mdVouchers.map((v) => (
                <tr key={v.id} className="border-t border-slate-100">
                  <td className="whitespace-nowrap px-3 py-2 font-mono text-xs font-semibold">
                    {v.voucherNo}
                    <div><TallyChip kind="CASH_TO_MD" docId={v.id} /></div>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-xs text-slate-500">{formatDateTime(v.createdAt)}</td>
                  <td className="px-3 py-2 text-xs text-slate-600">
                    Payment: {v.debitLedger}, from {v.creditLedger}
                    {v.note && <div>{v.note}</div>}
                  </td>
                  <td className="px-3 py-2 text-right font-semibold">{formatINR(v.amount)}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-xs text-slate-500">{v.createdByName}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {tab === 'CONTRA' &&
        (data.contras.length === 0 ? (
          <p className="flex items-center gap-2 text-sm text-slate-500">
            <Landmark className="h-4 w-4" /> No contra vouchers yet.
          </p>
        ) : (
          <section className="card overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm tabular-nums">
              <thead className="table-head tint-cash">
                <tr>
                  <th className="px-3 py-2">Voucher</th>
                  <th className="px-3 py-2">Date</th>
                  <th className="px-3 py-2">Type</th>
                  <th className="px-3 py-2">From → to</th>
                  <th className="px-3 py-2 text-right">Amount</th>
                  <th className="px-3 py-2">By</th>
                </tr>
              </thead>
              <tbody>
                {data.contras.map((v) => (
                  <tr key={v.id} className="border-t border-slate-100">
                    <td className="whitespace-nowrap px-3 py-2 font-mono text-xs font-semibold">
                    {v.voucherNo}
                    <div><TallyChip kind="CONTRA" docId={v.id} /></div>
                  </td>
                    <td className="whitespace-nowrap px-3 py-2 text-xs text-slate-500">{formatDateTime(v.createdAt)}</td>
                    <td className="px-3 py-2 text-xs">{v.typeLabel}</td>
                    <td className="px-3 py-2 text-xs text-slate-600">
                      {v.fromName} → {v.toName}
                      {v.reference && <div>{v.reference}</div>}
                    </td>
                    <td className="px-3 py-2 text-right font-semibold">{formatINR(v.amount)}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-xs text-slate-500">{v.createdByName}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ))}
    </div>
  );
}
