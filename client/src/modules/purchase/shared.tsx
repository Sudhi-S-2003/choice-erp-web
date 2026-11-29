// E: purchase building blocks — status badges and the printable purchase order and payment voucher.
// The sheets are props-only so lib/pdf.tsx can render them in its detached root. Their tables keep their paper layout
// (plain <table>, not the screen's table pieces).
//
// The registers no longer scroll inside boxes of their own (20 Nov 2026): the page scrolls, a register's header floats
// (components/TableScroll.tsx), a filter or a search keeps the results in place (components/ResultsRegion.tsx) and a page
// turn brings the list's top into view (components/Pagination.tsx). `useBoxesToTop`, which put each box back at its first
// row, went with the boxes.
import type { ReactNode } from 'react';
import { Badge, MappedBadge, type StatusLook, type Tone } from '../../components/ui';
import { shortName } from '../../lib/format';
import { amountInWords } from '../../lib/calc';
import { formatINR, formatQty } from '../../lib/format';
import { formatRateBare } from '../../lib/rate';
import { businessZone, formatBusinessDate, formatInstant } from '../../lib/time';
import { placeOfSupplyLabel } from '../../lib/gstStates';
import type { PaymentView } from '../../domain/payables';
import { BILL_STATUS_LABEL, PAY_MODE_LABEL } from '../../domain/payables';
import { PO_STATUS_LABEL, type PoView } from '../../domain/purchase';
import type { GrnStatus, PoStatus, PurchaseBillStatus } from '../../types';
import { CompanyHeader } from '../billing/shared';

const PO_TONE: Record<PoStatus, Tone> = {
  DRAFT: 'slate',
  AWAITING_APPROVAL: 'amber',
  APPROVED: 'violet',
  SENT: 'blue',
  PARTLY_RECEIVED: 'teal',
  RECEIVED: 'emerald',
  CLOSED: 'slate',
  CANCELLED: 'slate',
};

/** Each status's words and tone, for lookOf: a status the screen does not know yet shows as its own words in grey, never blank. */
function looksOf<K extends string>(labels: Record<K, string>, tones: Record<K, Tone>): Record<K, StatusLook> {
  return Object.fromEntries((Object.keys(labels) as K[]).map((k) => [k, { label: labels[k], tone: tones[k] }])) as Record<K, StatusLook>;
}

const PO_LOOK = looksOf(PO_STATUS_LABEL, PO_TONE);

export const PoStatusBadge = ({ status }: { status: PoStatus }) => <MappedBadge map={PO_LOOK} value={status} dot />;

const BILL_TONE: Record<PurchaseBillStatus, Tone> = { OPENING: 'slate', MATCHED: 'emerald', NOTED: 'amber', AWAITING_ACCEPTANCE: 'rose', ACCEPTED: 'violet', CANCELLED: 'slate' };
const BILL_LOOK = looksOf(BILL_STATUS_LABEL, BILL_TONE);

export const BillStatusBadge = ({ status }: { status: PurchaseBillStatus }) => <MappedBadge map={BILL_LOOK} value={status} />;

export const GrnStatusBadge = ({ status }: { status: GrnStatus }) =>
  status === 'AWAITING_INSPECTION' ? (
    <Badge tone="amber" dot>
      Awaiting inspection
    </Badge>
  ) : (
    <Badge tone="emerald" dot>
      Inspected
    </Badge>
  );

const Label = ({ children }: { children: ReactNode }) => <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">{children}</div>;

const money = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Printable purchase order (no e-mail in the MVP: "Sent" is a status and this PDF goes to the supplier). */
export function PoSheet({ po }: { po: PoView }) {
  const tax = po.cgstAmount + po.sgstAmount + po.igstAmount;
  return (
    <div className="bg-white text-[12px] text-slate-900">
      <CompanyHeader company={po.company} title="PURCHASE ORDER" number={po.poNo} date={formatBusinessDate(po.sentAt ?? po.createdAt)} />
      <div className="grid grid-cols-3 gap-4 border-b border-slate-200 py-3">
        <div>
          <Label>Supplier</Label>
          <div className="font-semibold">{po.supplier.name}</div>
          <div className="text-slate-600">
            {po.supplier.address}, {po.supplier.city}
          </div>
          <div>
            GSTIN <span className="font-mono">{po.supplier.gstin}</span> · {placeOfSupplyLabel(po.supplier.stateCode)}
          </div>
          <div className="text-slate-600">
            {po.supplier.phone} · {po.supplier.email}
          </div>
        </div>
        <div>
          <Label>Deliver to</Label>
          <div className="font-semibold">{po.godown.name}</div>
          <div className="text-slate-600">
            {po.godown.address} - {po.godown.pincode}
          </div>
        </div>
        <div>
          <Label>Terms</Label>
          <div>Expected by {formatBusinessDate(po.expectedDate)}</div>
          <div>Payment {po.supplier.paymentTermsDays} days from bill date</div>
          <div>{po.isInterState ? 'Inter-state supply: IGST' : 'Intra-state supply: CGST + SGST'}</div>
        </div>
      </div>
      <table className="mt-3 w-full">
        <thead>
          <tr className="border-y border-slate-300 bg-slate-50 text-left text-[11px] uppercase tracking-wider text-slate-500">
            <th className="py-1.5 pl-1">#</th>
            <th>Description · HSN</th>
            <th className="text-right">Qty</th>
            <th className="text-right">Rate</th>
            <th className="text-right">Taxable</th>
            <th className="text-right">GST</th>
            <th className="pr-1 text-right">Amount</th>
          </tr>
        </thead>
        <tbody>
          {po.lines.map((l, i) => (
            <tr key={l.id} className="border-b border-slate-100 align-top">
              <td className="py-1.5 pl-1 text-slate-400">{i + 1}</td>
              <td>
                <div className="font-medium">{l.item.name}</div>
                <div className="text-[11px] text-slate-500">
                  {l.item.sku} · HSN {l.item.hsnCode}
                </div>
              </td>
              <td className="text-right tabular-nums">
                {formatQty(l.qty, l.item.uomPrecision)} {l.item.primaryUom}
              </td>
              <td className="text-right tabular-nums">{formatRateBare(l.rate)}</td>
              <td className="text-right tabular-nums">{money(l.taxableAmount)}</td>
              <td className="text-right tabular-nums">{l.gstRate}%</td>
              <td className="pr-1 text-right tabular-nums">{money(l.lineTotal)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-2 flex justify-between gap-6">
        <div className="max-w-[60%] text-[11px] text-slate-600">
          <div className="font-semibold text-slate-800">{amountInWords(po.grandTotal)}</div>
          {po.notes && <div className="mt-1">Notes: {po.notes}</div>}
          <div className="mt-1">Please quote {po.poNo} on your delivery note and bill. Goods are inspected on arrival; damaged, wrong, short-expiry or excess goods are not accepted.</div>
        </div>
        <table className="text-[12px] tabular-nums">
          <tbody>
            <tr>
              <td className="pr-6 text-slate-500">Taxable value</td>
              <td className="text-right">{money(po.subtotal)}</td>
            </tr>
            {po.isInterState ? (
              <tr>
                <td className="pr-6 text-slate-500">IGST</td>
                <td className="text-right">{money(po.igstAmount)}</td>
              </tr>
            ) : (
              <>
                <tr>
                  <td className="pr-6 text-slate-500">CGST</td>
                  <td className="text-right">{money(po.cgstAmount)}</td>
                </tr>
                <tr>
                  <td className="pr-6 text-slate-500">SGST</td>
                  <td className="text-right">{money(po.sgstAmount)}</td>
                </tr>
              </>
            )}
            <tr>
              <td className="pr-6 text-slate-500">Round-off</td>
              <td className="text-right">{money(po.roundOff)}</td>
            </tr>
            <tr className="border-t border-slate-300 font-bold">
              <td className="pr-6 pt-1">Total (GST {money(tax)})</td>
              <td className="pt-1 text-right">{formatINR(po.grandTotal)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <div className="mt-10 grid grid-cols-3 gap-6 text-center text-[11px]">
        <div className="border-t border-slate-400 pt-1">Raised by {po.createdByUser ? shortName(po.createdByUser.fullName) : ''}</div>
        <div className="border-t border-slate-400 pt-1">{po.approvedByUser ? `Approved by ${shortName(po.approvedByUser.fullName)}${po.approvalAt ? `, ${formatBusinessDate(po.approvalAt)}` : ''}` : 'Within the approval limit'}</div>
        <div className="border-t border-slate-400 pt-1">For {po.company.name}</div>
      </div>
    </div>
  );
}

/** Supplier payment voucher (PAY-), with the bills it settled. */
export function PaymentVoucherSheet({ payment: p }: { payment: PaymentView }) {
  return (
    <div className="bg-white text-[12px] text-slate-900">
      <CompanyHeader company={p.company} title="PAYMENT VOUCHER" number={p.voucherNo} date={formatInstant(p.createdAt, businessZone(), 'dateTimeYear')} />
      <div className="grid grid-cols-2 gap-4 border-b border-slate-200 py-3">
        <div>
          <Label>Paid to</Label>
          <div className="font-semibold">{p.supplier.name}</div>
          <div className="text-slate-600">
            {p.supplier.address}, {p.supplier.city}
          </div>
          <div>
            GSTIN <span className="font-mono">{p.supplier.gstin}</span>
          </div>
        </div>
        <div>
          <Label>Mode</Label>
          <div className="font-semibold">{PAY_MODE_LABEL[p.mode]}</div>
          {p.mode === 'CHEQUE' && (
            <div>
              Cheque no. <span className="font-mono">{p.reference}</span>
              {p.bankName ? ` · ${p.bankName}` : ''}
              {p.chequeDate ? ` · dated ${formatBusinessDate(p.chequeDate)}` : ''}
            </div>
          )}
          {p.mode === 'BANK' && (
            <div>
              Reference <span className="font-mono">{p.reference}</span>
            </div>
          )}
          {p.fromCounter && <div>Paid in cash from the billing counter drawer</div>}
        </div>
      </div>
      <table className="mt-3 w-full">
        <thead>
          <tr className="border-y border-slate-300 bg-slate-50 text-left text-[11px] uppercase tracking-wider text-slate-500">
            <th className="py-1.5 pl-1">Against bill</th>
            <th>Supplier bill no.</th>
            <th>Bill date</th>
            <th className="pr-1 text-right">Amount</th>
          </tr>
        </thead>
        <tbody>
          {p.allocations.map((a) => (
            <tr key={a.billId} className="border-b border-slate-100">
              <td className="py-1.5 pl-1 font-mono">{a.ref}</td>
              <td>{a.supplierBillNo}</td>
              <td>{a.billDate ? formatBusinessDate(a.billDate) : ''}</td>
              <td className="pr-1 text-right tabular-nums">{money(a.amount)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t border-slate-300 font-bold">
            <td colSpan={3} className="py-1.5 pl-1">
              Total paid
            </td>
            <td className="pr-1 text-right tabular-nums">{formatINR(p.amount)}</td>
          </tr>
        </tfoot>
      </table>
      <div className="mt-2 text-[11px] font-semibold">{amountInWords(p.amount)}</div>
      {p.note && <div className="mt-1 text-[11px] text-slate-600">Note: {p.note}</div>}
      <div className="mt-10 grid grid-cols-3 gap-6 text-center text-[11px]">
        <div className="border-t border-slate-400 pt-1">Paid by {p.paidBy}</div>
        <div className="border-t border-slate-400 pt-1">Authorised signatory</div>
        <div className="border-t border-slate-400 pt-1">Received by (supplier)</div>
      </div>
    </div>
  );
}
