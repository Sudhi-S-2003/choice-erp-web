// A4: credit notes. Billing raises one for goods returned, a price correction or an on-account credit; the note is issued at once
// up to the limit, above it (and for a cash refund) it waits for the supervisor. Goods go to the godown's phone queue for inspection;
// the customer's credit does not wait for that. Goods flagged as not received are acknowledged here.
// URL: /billing/credit-notes?note=<id> opens a note; /billing/credit-notes/new?order=<id> or ?customer=<id> starts one.
import { AlertTriangle, ArrowLeft, CheckCircle2, FileMinus2, FileText, Package, Plus, ShieldAlert, Trash2, Undo2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Combobox, tokenMatch } from '../../components/Combobox';
import { Badge, Button, EmptyState, Modal, PageHeader, SectionTitle, Segmented, cx, type Tone } from '../../components/ui';
import { DEMO_ACCESS, DEMO_BY_NAME } from '../../data/demoAccess';
import { useActor } from '../../hooks/useActor';
import { useAction, useCreditNotePreview, useCreditNotes, useCreditableInvoices, useCustomers, useInvoiceForCredit, useItems, useSettings } from '../../hooks/useApi';
import { pdfFileName } from '../../lib/pdf';
import { formatDateTime, formatINR, formatQty } from '../../lib/format';
import { api } from '../../services/api';
import { CREDIT_NOTE_KIND_LABEL, CREDIT_NOTE_REASONS, CREDIT_NOTE_REASON_LABEL, type CreditNoteView } from '../../services/creditNotes';
import type { CustomerView, ItemView } from '../../services/views';
import { askNote } from '../../store/noteDialog';
import { toast } from '../../store/toast';
import type { CreditNoteKind, CreditNoteReason, CreditNoteStatus } from '../../types';
import { CreditNoteSheet } from '../documents/CreditNoteSheet';
import { DownloadButton } from '../documents/Downloads';
import { TallyChip } from '../../components/TallyChip';

const STATUS: Record<CreditNoteStatus, { label: string; tone: Tone }> = {
  AWAITING_APPROVAL: { label: 'Awaiting approval', tone: 'amber' },
  ISSUED: { label: 'Issued', tone: 'emerald' },
  REJECTED: { label: 'Rejected', tone: 'rose' },
};
const GOODS: Record<CreditNoteView['goodsStage'], { label: string; tone: Tone } | null> = {
  NONE: null,
  NOT_YET: { label: 'Goods: after approval', tone: 'slate' },
  WITH_GODOWN: { label: 'Goods: with the godown', tone: 'blue' },
  BACK: { label: 'Goods: signed off', tone: 'emerald' },
  NOT_RECEIVED: { label: 'Goods: not all received', tone: 'rose' },
};

export const CreditNoteStatusBadge = ({ status }: { status: CreditNoteStatus }) => <Badge tone={STATUS[status].tone}>{STATUS[status].label}</Badge>;

/** What the note credits and where the credit went, shared with the supervisor's approvals. */
export function CreditNoteLines({ note: n }: { note: CreditNoteView }) {
  return (
    <ul className="space-y-0.5 text-sm">
      {n.lines.map((l) => (
        <li key={l.id} className="flex justify-between gap-2">
          <span className="min-w-0 text-slate-700">
            {l.qty != null ? `${formatQty(l.qty, l.item.uomPrecision)} ${l.item.primaryUom} ` : ''}
            {l.item.name}
            {l.rate != null ? ` @ ${formatINR(l.rate)}` : ' (value only)'}
            {l.gstRate ? <span className="text-xs text-slate-400"> · GST {l.gstRate}%</span> : null}
          </span>
          <span className="shrink-0 tabular-nums">{formatINR(l.lineTotal)}</span>
        </li>
      ))}
    </ul>
  );
}

function CreditNoteModal({ note: n, onClose }: { note: CreditNoteView | null; onClose: () => void }) {
  const actor = useActor();
  const setOff = useAction(({ id }: { id: string }) => api.setOffCredit(id, {}, actor.id));
  const ack = useAction(({ id, note }: { id: string; note: string }) => api.acknowledgeReturnFlag(id, note, actor.id));
  const canSetOff = actor.can(DEMO_ACCESS.creditNoteSetOff);
  const canAck = actor.can(DEMO_ACCESS.returnFlagAck);
  if (!n) return null;
  const i = n.inspection;
  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={<span className="flex flex-wrap items-center gap-2">{n.cnNo ?? `${n.kindLabel}, not issued`}<TallyChip kind="CREDIT_NOTE" docId={n.id} /></span>}
      footer={
        <>
          {n.onAccount > 0 && canSetOff && (
            <Button variant="secondary" disabled={setOff.isPending || !n.customerHasOpenBills} title={n.customerHasOpenBills ? undefined : 'This customer has no open bills to set it against'} onClick={() => setOff.mutate({ id: n.id }, { onSuccess: (r) => toast.success(`${r.cnNo}: credit set against open bills; ${formatINR(r.onAccount)} left on account.`) })}>
              Set {formatINR(n.onAccount)} against bills
            </Button>
          )}
          {n.cnNo && <DownloadButton label="Download PDF" size="md" icon={<FileText className="h-4 w-4" />} build={() => [<CreditNoteSheet key={n.id} note={n} />]} fileName={pdfFileName('credit-note', n.cnNo)} />}
        </>
      }
    >
      <div className="space-y-4">
        {n.onAccount > 0 && !n.customerHasOpenBills && <p className="text-xs text-slate-500">{formatINR(n.onAccount)} stays on the customer's account: they have no open bills to set it against yet.</p>}
        <div className="flex flex-wrap items-center gap-2">
          <CreditNoteStatusBadge status={n.status} />
          {GOODS[n.goodsStage] && <Badge tone={GOODS[n.goodsStage]!.tone}>{GOODS[n.goodsStage]!.label}</Badge>}
          {n.approvalReasons.map((r) => (
            <Badge key={r} tone="amber">
              {r}
            </Badge>
          ))}
          {n.decisionNote && <span className="text-xs text-slate-500">{n.decidedByName}: “{n.decisionNote}”</span>}
        </div>
        {i && i.status === 'INSPECTED' && (
          <section className="rounded-xl bg-slate-50 p-3 text-sm">
            <div className="mb-1 font-semibold">Godown sign-off by {n.inspectedByName} at {formatDateTime(i.inspectedAt!)}</div>
            <ul className="space-y-0.5 text-xs text-slate-600">
              {n.lines
                .filter((l) => l.qty != null)
                .map((l) => (
                  <li key={l.id}>
                    {l.item.name}: {l.goodQty ?? 0} good, {l.damagedQty ?? 0} damaged, {l.notReceivedQty ?? 0} not received
                  </li>
                ))}
            </ul>
            {i.notReceivedQty > 0 &&
              (i.flagAckAt ? (
                <p className="mt-2 text-xs text-slate-600">
                  Not received acknowledged: “{i.flagAckNote}”
                </p>
              ) : (
                canAck && (
                  <Button
                    size="sm"
                    variant="secondary"
                    className="mt-2"
                    disabled={ack.isPending}
                    onClick={async () => {
                      const note = await askNote({ title: `Goods not received on ${n.cnNo}`, message: 'The credit stands. Note what you did about the goods.', label: 'What was done?', confirmLabel: 'Acknowledge', tone: 'warning' });
                      if (note) ack.mutate({ id: i.id, note }, { onSuccess: () => toast.success('Acknowledged.') });
                    }}
                  >
                    <ShieldAlert className="h-4 w-4" /> Acknowledge goods not received
                  </Button>
                )
              ))}
          </section>
        )}
        <div className="overflow-x-auto rounded-xl ring-1 ring-slate-200">
          <div className="min-w-[640px] p-4">
            <CreditNoteSheet note={n} />
          </div>
        </div>
      </div>
    </Modal>
  );
}

export default function CreditNotes() {
  const { data: notes = [] } = useCreditNotes();
  const actor = useActor();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [filter, setFilter] = useState<'ALL' | CreditNoteStatus>('ALL');
  const shown = filter === 'ALL' ? notes : notes.filter((n) => n.status === filter);
  const open = notes.find((n) => n.id === params.get('note')) ?? null;
  const flags = notes.filter((n) => n.inspection && n.inspection.notReceivedQty > 0 && !n.inspection.flagAckAt);
  const issued = notes.filter((n) => n.status === 'ISSUED');
  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Sales desk"
        title="Credit notes"
        subtitle="Goods returned, price corrections and on-account credits. The credit goes on the customer's account straight away; returned stock moves only when the godown signs off."
        actions={
          actor.canByName(DEMO_BY_NAME.creditNoteRaise) && (
            <Button onClick={() => navigate('/billing/credit-notes/new')}>
              <Plus className="h-4 w-4" /> New credit note
            </Button>
          )
        }
      />
      {flags.length > 0 && (
        <section className="card tint-alert p-4">
          <SectionTitle>Goods credited but not received · {flags.length}</SectionTitle>
          <ul className="space-y-1 text-sm">
            {flags.map((n) => (
              <li key={n.id} className="flex flex-wrap items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" />
                <button type="button" className="font-mono font-semibold text-brand-700 hover:underline" onClick={() => setParams({ note: n.id })}>
                  {n.cnNo}
                </button>
                <span className="text-slate-600">
                  {n.customer.name}: {n.inspection!.notReceivedQty} not received at {n.inspectedByName ? `${n.inspectedByName}'s sign-off` : 'sign-off'}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented<'ALL' | CreditNoteStatus>
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'ALL', label: `All · ${notes.length}` },
            { value: 'AWAITING_APPROVAL', label: `Awaiting · ${notes.filter((n) => n.status === 'AWAITING_APPROVAL').length}` },
            { value: 'ISSUED', label: `Issued · ${issued.length}` },
            { value: 'REJECTED', label: 'Rejected' },
          ]}
        />
        <span className="text-sm text-slate-500">Credited so far {formatINR(issued.reduce((s, n) => s + n.total, 0))}</span>
      </div>
      {shown.length === 0 ? (
        <EmptyState icon={<FileMinus2 className="h-7 w-7" />} title="No credit notes here" hint="Open an invoice in Orders, or start one with New credit note." />
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[820px] text-sm tabular-nums">
            <thead className="table-head tint-cash">
              <tr>
                <th className="px-3 py-2">Credit note</th>
                <th className="px-3 py-2">Date</th>
                <th className="px-3 py-2">Customer</th>
                <th className="px-3 py-2">Kind · against</th>
                <th className="px-3 py-2">Reason</th>
                <th className="px-3 py-2 text-right">Total</th>
                <th className="px-3 py-2 text-right">On account</th>
                <th className="px-3 py-2">Status</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((n) => (
                <tr key={n.id} onClick={() => setParams({ note: n.id })} className="cursor-pointer border-t border-slate-100 hover:bg-brand-50/40">
                  <td className="whitespace-nowrap px-3 py-2 font-mono text-xs font-semibold">
                    {n.cnNo ?? 'Not issued'}
                    <div><TallyChip kind="CREDIT_NOTE" docId={n.id} /></div>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-xs text-slate-500">{formatDateTime(n.issuedAt ?? n.createdAt)}</td>
                  <td className="min-w-[11rem] px-3 py-2">{n.customer.name}</td>
                  <td className="px-3 py-2 text-xs">
                    {n.kindLabel}
                    {n.invoiceNo && <span className="ml-1 font-mono text-slate-500">{n.invoiceNo}</span>}
                  </td>
                  <td className="px-3 py-2 text-xs text-slate-600">{n.reasonLabel}</td>
                  <td className="px-3 py-2 text-right font-semibold">{formatINR(n.total)}</td>
                  <td className="px-3 py-2 text-right">{n.onAccount > 0 ? formatINR(n.onAccount) : n.cashRefunded > 0 ? <span className="text-xs text-slate-500">cash refund</span> : ''}</td>
                  <td className="px-3 py-2">
                    <div className="flex flex-wrap gap-1">
                      <CreditNoteStatusBadge status={n.status} />
                      {GOODS[n.goodsStage] && <Badge tone={GOODS[n.goodsStage]!.tone}>{GOODS[n.goodsStage]!.label}</Badge>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <CreditNoteModal note={open} onClose={() => setParams({})} />
    </div>
  );
}

interface AccountLine {
  key: number;
  itemId: string | null;
  goods: boolean;
  qty: string;
  rate: string;
  value: string;
}

/** A positive number, or null when the box is empty or not a number. */
const num = (s: string) => {
  const n = Number(s);
  return s.trim() !== '' && Number.isFinite(n) && n > 0 ? n : null;
};

export function NewCreditNote() {
  const actor = useActor();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { data: settings } = useSettings();
  const [kind, setKind] = useState<CreditNoteKind>(params.get('customer') ? 'ON_ACCOUNT' : 'GOODS_RETURN');
  const [orderId, setOrderId] = useState<string | null>(params.get('order'));
  const [search, setSearch] = useState('');
  const [customerId, setCustomerId] = useState<string | null>(params.get('customer'));
  const [entered, setEntered] = useState<Record<string, string>>({});
  const [account, setAccount] = useState<AccountLine[]>([{ key: 1, itemId: null, goods: false, qty: '', rate: '', value: '' }]);
  const [reason, setReason] = useState<CreditNoteReason | ''>('');
  const [note, setNote] = useState('');
  const [refund, setRefund] = useState(false);
  const { data: invoices = [] } = useCreditableInvoices(search);
  const { data: invoice } = useInvoiceForCredit(kind === 'ON_ACCOUNT' ? null : orderId);
  const { data: customers = [] } = useCustomers('');
  const { data: items = [] } = useItems('');
  const customer = customers.find((c) => c.id === customerId) ?? null;

  useEffect(() => setEntered({}), [orderId, kind]);
  useEffect(() => {
    if (!invoice?.isCashSale || kind === 'ON_ACCOUNT') setRefund(false);
  }, [invoice, kind]);

  const input = useMemo(() => {
    if (!reason) return null;
    const base = { kind, reason, note, refundCash: refund };
    if (kind === 'ON_ACCOUNT') {
      const lines = account
        .filter((l) => l.itemId)
        .map((l) => (l.goods ? { itemId: l.itemId!, qty: num(l.qty), rate: num(l.rate) } : { itemId: l.itemId!, value: num(l.value) }));
      return customerId && lines.length ? { ...base, customerId, lines } : null;
    }
    if (!invoice) return null;
    const lines = invoice.lines.flatMap((l) => {
      const v = num(entered[l.id] ?? '');
      if (v == null) return [];
      return [kind === 'GOODS_RETURN' ? { orderItemId: l.id, qty: v } : { orderItemId: l.id, value: v }];
    });
    return lines.length ? { ...base, orderId: invoice.id, lines } : null;
  }, [kind, reason, note, refund, account, customerId, invoice, entered]);

  const { data: preview, error: previewError } = useCreditNotePreview(input);
  const raise = useAction(() => api.raiseCreditNote(input, actor.id));
  const previewOk = !!input && !previewError && !!preview;
  const canSubmit = previewOk && !raise.isPending && (reason !== 'OTHER' || !!note.trim());

  const submit = () =>
    raise.mutate(undefined, {
      onSuccess: (n) => {
        if (n.status === 'ISSUED') toast.success(`${n.cnNo} issued for ${formatINR(n.total)}.${n.lines.some((l) => l.qty != null) ? ' The godown checks the goods next.' : ''}`);
        else toast.warning(`${formatINR(n.total)} credit note is waiting for the supervisor.`);
        navigate(`/billing/credit-notes?note=${n.id}`);
      },
    });

  const setLine = (key: number, patch: Partial<AccountLine>) => setAccount((xs) => xs.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  return (
    <div className="max-w-5xl space-y-5">
      <PageHeader
        eyebrow="Sales desk"
        title="New credit note"
        subtitle={
          <Link to="/billing/credit-notes" className="inline-flex items-center gap-1 text-brand-700 hover:text-brand-800">
            <ArrowLeft className="h-3.5 w-3.5" /> Credit notes
          </Link>
        }
      />
      <section className="card space-y-4 p-5">
        <Segmented<CreditNoteKind>
          value={kind}
          onChange={setKind}
          options={[
            { value: 'GOODS_RETURN', label: CREDIT_NOTE_KIND_LABEL.GOODS_RETURN },
            { value: 'PRICE_CORRECTION', label: CREDIT_NOTE_KIND_LABEL.PRICE_CORRECTION },
            { value: 'ON_ACCOUNT', label: CREDIT_NOTE_KIND_LABEL.ON_ACCOUNT },
          ]}
        />
        <p className="text-sm text-slate-500">
          {kind === 'GOODS_RETURN' && 'Choose the invoice lines that came back. Rate and GST come from the invoice, and the godown inspects the goods before stock moves.'}
          {kind === 'PRICE_CORRECTION' && 'Value only: enter the taxable value to credit on each invoice line. No stock moves.'}
          {kind === 'ON_ACCOUNT' && 'No invoice: the credit sits on the customer’s account and can later be set against bills. Goods are optional.'}
        </p>

        {kind === 'ON_ACCOUNT' ? (
          <div>
            <span className="label">Customer</span>
            <Combobox<CustomerView>
              options={customers}
              value={customer}
              getKey={(c) => c.id}
              getLabel={(c) => c.name}
              filter={(c, q) => tokenMatch(q, c.name, c.code)}
              onSelect={(c) => setCustomerId(c.id)}
              placeholder="Search customer…"
              renderOption={(c) => (
                <div className="flex justify-between gap-2">
                  <span className="font-medium">{c.name}</span>
                  <span className="font-mono text-xs text-slate-400">{c.code}</span>
                </div>
              )}
            />
          </div>
        ) : invoice ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2 text-sm">
            <span>
              <b className="font-mono">{invoice.invoiceNo}</b> · {invoice.customer.name} · {formatINR(invoice.grandTotal)}
              <span className="ml-1 text-xs text-slate-500">{invoice.openOnBill > 0 ? `${formatINR(invoice.openOnBill)} open on the bill` : 'nothing open on the bill: the credit goes on account'}</span>
            </span>
            <button type="button" className="text-xs font-semibold text-brand-700" onClick={() => setOrderId(null)}>
              Change invoice
            </button>
          </div>
        ) : (
          <div>
            <span className="label">Invoice</span>
            <input className="input" placeholder="Search invoice number or customer…" value={search} onChange={(e) => setSearch(e.target.value)} />
            <ul className="mt-2 max-h-72 divide-y divide-slate-100 overflow-y-auto rounded-xl ring-1 ring-slate-200">
              {invoices.length === 0 && <li className="px-3 py-3 text-sm text-slate-400">No delivered invoice or counter sale matches.</li>}
              {invoices.map((o) => (
                <li key={o.id}>
                  <button type="button" onClick={() => setOrderId(o.id)} className="flex min-h-[44px] w-full flex-wrap items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-brand-50/40">
                    <span>
                      <b className="font-mono">{o.invoiceNo}</b> · {o.customer.name}
                    </span>
                    <span className="text-xs tabular-nums text-slate-500">
                      {formatDateTime(o.invoicedAt)} · {formatINR(o.grandTotal)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {invoice?.customer.sisterCompany && kind !== 'ON_ACCOUNT' && (
        <p className="rounded-xl bg-sky-50 px-3 py-2 text-sm text-sky-900 ring-1 ring-inset ring-sky-200">
          A sale to the sister company: this is an ordinary credit note in this company's book. Nothing changes in the sister's book automatically; it books its own side there.
        </p>
      )}

      {kind !== 'ON_ACCOUNT' && invoice && (
        <section className="card overflow-x-auto p-5">
          <SectionTitle>{kind === 'GOODS_RETURN' ? 'Quantity returned' : 'Value to credit (before GST)'}</SectionTitle>
          <table className="w-full min-w-[640px] text-sm tabular-nums">
            <thead className="text-left text-[11px] uppercase tracking-wider text-slate-500">
              <tr>
                <th className="py-2">Item</th>
                <th className="text-right">Invoiced</th>
                <th className="text-right">Rate</th>
                <th className="text-right">GST</th>
                <th className="text-right">{kind === 'GOODS_RETURN' ? 'Left to return' : 'Value left'}</th>
                <th className="w-32 text-right">{kind === 'GOODS_RETURN' ? 'Returned' : '₹ taxable'}</th>
              </tr>
            </thead>
            <tbody>
              {invoice.lines.map((l) => {
                const left = kind === 'GOODS_RETURN' ? l.qtyLeft : l.valueLeft;
                return (
                  <tr key={l.id} className="border-t border-slate-100">
                    <td className="min-w-[12rem] py-2 pr-3">{l.name}</td>
                    <td className="text-right">
                      {formatQty(l.qty, l.precision)} {l.uom}
                    </td>
                    <td className="text-right">{formatINR(l.rate)}</td>
                    <td className="text-right">{l.gstRate}%</td>
                    <td className="text-right">{kind === 'GOODS_RETURN' ? `${formatQty(l.qtyLeft, l.precision)} ${l.uom}` : formatINR(l.valueLeft)}</td>
                    <td className="py-1 pl-2">
                      <input
                        type="number"
                        min={0}
                        step={kind === 'GOODS_RETURN' ? 10 ** -l.precision : 0.01}
                        disabled={left <= 0}
                        aria-label={`${l.name}: ${kind === 'GOODS_RETURN' ? 'quantity returned' : 'value to credit'}`}
                        className={cx('input text-right', Number(entered[l.id] ?? 0) > left && 'border-rose-400')}
                        value={entered[l.id] ?? ''}
                        onChange={(e) => setEntered((x) => ({ ...x, [l.id]: e.target.value }))}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {invoice.discountAmount > 0 && <p className="mt-2 text-xs text-slate-500">This invoice has a {formatINR(invoice.discountAmount)} discount after tax: a return gives back only its share of it.</p>}
        </section>
      )}

      {kind === 'ON_ACCOUNT' && (
        <section className="card space-y-3 p-5">
          <SectionTitle
            action={
              <button type="button" className="inline-flex items-center gap-1 text-xs font-semibold text-brand-700" onClick={() => setAccount((xs) => [...xs, { key: Date.now(), itemId: null, goods: false, qty: '', rate: '', value: '' }])}>
                <Plus className="h-3 w-3" /> Add line
              </button>
            }
          >
            Lines
          </SectionTitle>
          <p className="-mt-1 text-xs text-slate-500">Tally lists an item on every line, even a value-only one. Tick goods only when stock is coming back: the godown then inspects it.</p>
          {account.map((l) => {
            const item = items.find((i) => i.id === l.itemId) ?? null;
            return (
              <div key={l.key} className="grid gap-2 rounded-xl p-3 ring-1 ring-slate-200 md:grid-cols-[minmax(0,1fr)_auto] md:items-end">
                <div>
                  <span className="label">Item</span>
                  <Combobox<ItemView>
                    options={items}
                    value={item}
                    getKey={(i) => i.id}
                    getLabel={(i) => i.name}
                    filter={(i, q) => tokenMatch(q, i.name, i.sku, i.shortCode ?? '')}
                    onSelect={(i) => setLine(l.key, { itemId: i.id })}
                    placeholder="Search item…"
                    renderOption={(i) => (
                      <div className="flex justify-between gap-2">
                        <span className="font-medium">{i.name}</span>
                        <span className="font-mono text-xs text-slate-400">{i.sku}</span>
                      </div>
                    )}
                  />
                </div>
                <div className="flex flex-wrap items-end gap-2">
                  <label className="flex min-h-[40px] items-center gap-1.5 text-xs font-semibold text-slate-600">
                    <input type="checkbox" checked={l.goods} onChange={(e) => setLine(l.key, { goods: e.target.checked })} /> <Package className="h-3.5 w-3.5" /> Goods back
                  </label>
                  {l.goods ? (
                    <>
                      <label className="block w-24">
                        <span className="label">Qty</span>
                        <input type="number" min={0} className="input text-right" value={l.qty} onChange={(e) => setLine(l.key, { qty: e.target.value })} />
                      </label>
                      <label className="block w-28">
                        <span className="label">Rate ₹</span>
                        <input type="number" min={0} className="input text-right" value={l.rate} onChange={(e) => setLine(l.key, { rate: e.target.value })} />
                      </label>
                    </>
                  ) : (
                    <label className="block w-36">
                      <span className="label">₹ taxable</span>
                      <input type="number" min={0} className="input text-right" value={l.value} onChange={(e) => setLine(l.key, { value: e.target.value })} />
                    </label>
                  )}
                  {account.length > 1 && (
                    <button type="button" aria-label="Remove line" className="rounded p-2 text-slate-400 hover:text-rose-600" onClick={() => setAccount((xs) => xs.filter((x) => x.key !== l.key))}>
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </section>
      )}

      <section className="card grid gap-5 p-5 lg:grid-cols-2">
        <div className="space-y-3">
          <label className="block">
            <span className="label">Reason *</span>
            <select className="input" value={reason} onChange={(e) => setReason(e.target.value as CreditNoteReason)}>
              <option value="">Choose a reason…</option>
              {CREDIT_NOTE_REASONS.map((r) => (
                <option key={r} value={r}>
                  {CREDIT_NOTE_REASON_LABEL[r]}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="label">Note {reason === 'OTHER' && <span className="text-rose-600">* required</span>}</span>
            <textarea className="input" rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. 2 cartons came back with the driver" />
          </label>
          {invoice?.isCashSale && kind !== 'ON_ACCOUNT' && (
            <label className="flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-inset ring-amber-200">
              <input type="checkbox" className="mt-1" checked={refund} onChange={(e) => setRefund(e.target.checked)} />
              <span>
                Pay the credit back in cash from office cash (up to {formatINR(invoice.refundable)} on this cash sale). The supervisor always approves a refund. Otherwise the credit stays on the customer's account.
              </span>
            </label>
          )}
        </div>
        <div className="space-y-3">
          {previewError && input ? (
            <p className="flex gap-2 rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-800 ring-1 ring-inset ring-rose-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {(previewError as Error).message}
            </p>
          ) : preview && input ? (
            <>
              <dl className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-0.5 text-sm tabular-nums">
                <dt className="text-slate-600">Taxable value</dt>
                <dd className="text-right">{formatINR(preview.subtotal)}</dd>
                {preview.isInterState ? (
                  <>
                    <dt className="text-slate-600">IGST</dt>
                    <dd className="text-right">{formatINR(preview.igstAmount)}</dd>
                  </>
                ) : (
                  <>
                    <dt className="text-slate-600">CGST + SGST</dt>
                    <dd className="text-right">{formatINR(preview.cgstAmount + preview.sgstAmount)}</dd>
                  </>
                )}
                {preview.discountAmount > 0 && (
                  <>
                    <dt className="text-slate-600">Less discount (after tax)</dt>
                    <dd className="text-right">−{formatINR(preview.discountAmount)}</dd>
                  </>
                )}
                <dt className="text-slate-600">Rounded off</dt>
                <dd className="text-right">{formatINR(preview.roundOff)}</dd>
                <dt className="border-t border-slate-200 pt-1 font-semibold">Credit note total</dt>
                <dd className="border-t border-slate-200 pt-1 text-right font-display text-lg font-semibold">{formatINR(preview.grandTotal)}</dd>
              </dl>
              {preview.approvalReasons.length ? (
                <p className="flex gap-2 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900 ring-1 ring-inset ring-amber-200">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" /> Waits for the supervisor: {preview.approvalReasons.join('; ')}.
                </p>
              ) : (
                <p className="flex gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-xs text-emerald-900 ring-1 ring-inset ring-emerald-200">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /> Within your {formatINR(settings?.creditNoteLimit ?? 0)} limit: it is issued at once.
                </p>
              )}
            </>
          ) : (
            <p className="rounded-xl bg-slate-50 px-3 py-2 text-sm text-slate-500">Enter the lines and a reason to see the total.</p>
          )}
          <Button className="w-full" disabled={!canSubmit} onClick={submit}>
            <Undo2 className="h-4 w-4" /> {preview?.approvalReasons.length ? 'Send to the supervisor' : 'Issue credit note'}
          </Button>
        </div>
      </section>
    </div>
  );
}
