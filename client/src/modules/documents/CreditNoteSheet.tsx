// A4: the printable credit note. Props only: it also renders in the detached root of the one-click PDF download.
import { QrCode as QrImage } from '../../components/QrCode';
import { amountInWords, hsnSummary } from '../../lib/calc';
import { formatINR, formatQty } from '../../lib/format';
import { formatRate } from '../../lib/rate';
import { businessZone, formatInstant } from '../../lib/time';
import { placeOfSupplyLabel } from '../../lib/gstStates';
import type { CreditNoteView } from '../../domain/creditNotes';
import { CompanyHeader } from '../billing/shared';

const label = 'text-[11px] font-bold uppercase tracking-wider text-slate-400';

export function CreditNoteSheet({ note: n }: { note: CreditNoteView }) {
  const c = n.customer;
  const inter = n.isInterState;
  const summary = hsnSummary(n.lines.map((l) => ({ ...l, hsnCode: l.hsnCode })));
  const toBills = n.allocations.reduce((s, a) => s + a.amount, 0);
  return (
    <div className="print-area mx-auto max-w-[800px] bg-white text-[12px] text-slate-900">
      <CompanyHeader company={n.company} title="CREDIT NOTE" number={n.cnNo ?? 'NOT ISSUED'} date={n.issuedAt ? formatInstant(n.issuedAt, businessZone(), 'dateTimeYear') : ''} />
      {n.einvoice && (
        <div className="flex items-center justify-between gap-4 border-b border-slate-200 py-2">
          <div className="min-w-0 text-[11px] leading-5">
            <div>
              <span className="font-bold uppercase tracking-wider text-slate-400">IRN </span>
              <span className="break-all font-mono">{n.einvoice.irn}</span>
            </div>
            <div>
              <span className="font-bold uppercase tracking-wider text-slate-400">Ack No </span>
              <span className="font-mono">{n.einvoice.ackNo}</span>
              <span className="ml-3 font-bold uppercase tracking-wider text-slate-400">Ack Date </span>
              {formatInstant(n.einvoice.ackDate, businessZone(), 'dateTimeYear')}
            </div>
            <div className="text-[11px] font-semibold text-amber-700">e-Invoice (document type CRN): not registered with the IRP, a stand-in until the GSP connection is live</div>
          </div>
          <QrImage value={n.einvoice.signedQr} size={84} className="shrink-0" />
        </div>
      )}

      <div className="grid grid-cols-2 gap-4 border-b border-slate-200 py-3">
        <div>
          <div className={label}>Credited to</div>
          <div className="font-semibold">{c.name}</div>
          <div className="text-slate-600">
            {c.address}, {c.pincode}
          </div>
          <div className="mt-0.5">
            GSTIN/UIN: <span className="font-mono">{c.gstin ?? 'Unregistered/Consumer'}</span>
          </div>
        </div>
        <div>
          <div className={label}>Reference</div>
          <div>
            {n.kindLabel}
            {n.invoiceNo ? (
              <>
                {' '}
                against invoice <b className="font-mono">{n.invoiceNo}</b>
              </>
            ) : (
              ' (no invoice)'
            )}
          </div>
          <div>Reason: {n.reasonLabel}</div>
          {n.note && <div className="text-slate-600">{n.note}</div>}
          <div>
            Place of supply: <b>{placeOfSupplyLabel(n.placeOfSupply)}</b> · {inter ? 'IGST' : 'CGST + SGST'}
          </div>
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
          {n.lines.map((l, i) => (
            <tr key={l.id} className="border-b border-slate-100 align-top">
              <td className="py-1.5 pl-1 text-slate-400">{i + 1}</td>
              <td>
                <div className="font-medium">{l.item.name}</div>
                <div className="text-[11px] text-slate-500">HSN {l.hsnCode}</div>
              </td>
              <td className="text-right tabular-nums">{l.qty != null ? `${formatQty(l.qty, l.item.uomPrecision)} ${l.item.primaryUom}` : 'Value only'}</td>
              <td className="text-right tabular-nums">{l.rate != null ? formatRate(l.rate) : '—'}</td>
              <td className="text-right tabular-nums">{formatINR(l.taxableAmount)}</td>
              <td className="text-right tabular-nums">
                {l.gstRate}%<div className="text-[11px] text-slate-500">{inter ? `IGST ${formatINR(l.igstAmount)}` : formatINR(l.cgstAmount + l.sgstAmount)}</div>
              </td>
              <td className="pr-1 text-right font-medium tabular-nums">{formatINR(l.lineTotal)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="mt-3 grid grid-cols-[1fr_auto] gap-6">
        <div>
          <table className="w-full text-[11px] tabular-nums">
            <thead>
              <tr className="border-b border-slate-300 text-left text-[11px] uppercase tracking-wider text-slate-500">
                <th className="py-1">HSN</th>
                <th className="text-right">Taxable</th>
                <th className="text-right">Rate</th>
                {inter ? (
                  <th className="text-right">IGST</th>
                ) : (
                  <>
                    <th className="text-right">CGST</th>
                    <th className="text-right">SGST</th>
                  </>
                )}
              </tr>
            </thead>
            <tbody>
              {summary.map((s) => (
                <tr key={`${s.hsnCode}-${s.gstRate}`} className="border-b border-slate-100">
                  <td className="py-0.5">{s.hsnCode}</td>
                  <td className="text-right">{formatINR(s.taxable)}</td>
                  <td className="text-right">{s.gstRate}%</td>
                  {inter ? (
                    <td className="text-right">{formatINR(s.igst)}</td>
                  ) : (
                    <>
                      <td className="text-right">{formatINR(s.cgst)}</td>
                      <td className="text-right">{formatINR(s.sgst)}</td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mt-3">
            <div className={label}>Amount in words</div>
            <div className="font-semibold">{amountInWords(n.total)}</div>
          </div>
        </div>
        <table className="self-start text-[12px] tabular-nums">
          <tbody>
            {[
              ['Taxable value', n.subtotal],
              ...(inter ? [['IGST', n.igstAmount]] : [['CGST', n.cgstAmount], ['SGST', n.sgstAmount]]),
              ...(n.discountAmount > 0 ? [['Less discount (after tax)', -n.discountAmount]] : []),
              ['Rounded off', n.roundOff],
            ].map(([k, v]) => (
              <tr key={k as string}>
                <td className="pr-6 text-slate-600">{k}</td>
                <td className="text-right">{formatINR(v as number)}</td>
              </tr>
            ))}
            <tr className="border-t border-slate-300 font-bold">
              <td className="pr-6 pt-1">Credit note total</td>
              <td className="pt-1 text-right">{formatINR(n.total)}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div className="mt-4 border-t border-slate-200 pt-3">
        <div className={label}>How this credit was settled</div>
        {!n.cnNo && <div className="text-slate-500">Not issued: nothing credited yet.</div>}
        {toBills > 0 && <div className="tabular-nums">Against bills ({n.allocations.map((a) => a.ref).join(', ')}): {formatINR(toBills)}</div>}
        {n.onAccount > 0 && <div className="tabular-nums">On the customer's account: {formatINR(n.onAccount)}</div>}
        {n.cashRefunded > 0 && <div className="tabular-nums">Paid back in cash: {formatINR(n.cashRefunded)}</div>}
      </div>
      <div className="mt-8 flex justify-between text-[11px] text-slate-500">
        <span>Raised by {n.createdByName}{n.decidedByName ? ` · approved by ${n.decidedByName}` : ''}</span>
        <span>For {n.company.name} · Authorised signatory</span>
      </div>
    </div>
  );
}
