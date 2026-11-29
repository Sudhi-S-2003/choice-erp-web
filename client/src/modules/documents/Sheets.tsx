// Printable / downloadable compliance documents (blueprint Module E & F). Props-only components:
// they also render inside the detached root lib/pdf.tsx uses for one-click PDF downloads.
import { Phone } from 'lucide-react';
import type { ReactNode } from 'react';
import { QrCode } from '../../components/QrCode';
import { plural, shortName } from '../../lib/format';
import { hsnSummary } from '../../lib/calc';
import { ewayValues } from '../../domain/compliance';
import { formatINR, formatQty } from '../../lib/format';
import { formatRate } from '../../lib/rate';
import { businessZone, formatBusinessDate, formatExpiry, formatInstant, formatPortalDateTime, nowIso } from '../../lib/time';
import { placeOfSupplyLabel } from '../../lib/gstStates';
import { unitsSummary } from '../../lib/units';
import type { TransferView } from '../../domain/transfers';
import type { OrderView, TripView } from '../../domain/views';
import type { Company, EwayBillInfo, Godown } from '../../types';
import { CompanyHeader } from '../billing/shared';
import { batchLabel } from '../../domain/inventory';

const Label = ({ children }: { children: ReactNode }) => <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">{children}</div>;

const StandInNote = ({ children }: { children: ReactNode }) => (
  <div className="mt-3 rounded border border-amber-300 bg-amber-50 px-2 py-1 text-center text-[11px] font-semibold text-amber-800">{children}</div>
);

const Section = ({ n, title, children }: { n: number; title: string; children: ReactNode }) => (
  <div className="mt-3">
    <div className="mb-1 border-b border-slate-300 pb-0.5 text-[11px] font-bold">
      {n}. {title}
    </div>
    {children}
  </div>
);

const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  <div>
    <Label>{label}</Label>
    <div>{children}</div>
  </div>
);

/** "321000000012" → "3210 0000 0012" (as the portal prints it). */
export const groupEwb = (n: string) => n.replace(/(\d{4})(?=\d)/g, '$1 ');

// ---------------------------------------------------------------------------
// e-Invoice (IRP print layout)
// ---------------------------------------------------------------------------

export function EInvoiceSheet({ order }: { order: OrderView }) {
  const e = order.einvoice;
  if (!e) return null;
  const s = order.company;
  const b = order.customer;
  const inter = order.isInterState;
  return (
    <div className="bg-white text-[11px] text-slate-900">
      <div className="flex items-start justify-between border-b-2 border-slate-900 pb-2">
        <div>
          <div className="text-xl font-black tracking-tight">e-Invoice</div>
          <div className="text-[11px] text-slate-500">Tax invoice registered under GST e-invoicing · {order.invoiceNo}</div>
        </div>
        <QrCode value={e.signedQr} size={120} />
      </div>

      <Section n={1} title="e-Invoice Details">
        <div className="grid grid-cols-[2fr_1fr_1fr] gap-3">
          <Field label="IRN">
            <span className="break-all font-mono">{e.irn}</span>
          </Field>
          <Field label="Ack. No">
            <span className="font-mono">{e.ackNo}</span>
          </Field>
          <Field label="Ack. Date">{formatInstant(e.ackDate, businessZone(), 'dateTimeYear')}</Field>
        </div>
      </Section>

      <Section n={2} title="Transaction Details">
        <div className="grid grid-cols-3 gap-3">
          <Field label="Supply type code">B2B</Field>
          <Field label="Document no">
            <span className="font-mono">{order.invoiceNo}</span>
          </Field>
          <Field label="Place of supply">{order.placeOfSupplyLabel}</Field>
          <Field label="Document type">Tax Invoice</Field>
          <Field label="Document date">{formatBusinessDate(order.invoiceDate)}</Field>
          <Field label="IGST on intra-state">No</Field>
          {order.ewayBill && (
            <Field label="e-Way Bill no">
              <span className="font-mono">{groupEwb(order.ewayBill.ewbNo)}</span>
            </Field>
          )}
        </div>
      </Section>

      <Section n={3} title="Party Details">
        <div className="grid grid-cols-2 gap-6">
          <div>
            <Label>Supplier</Label>
            <div>GSTIN: <span className="font-mono">{s.gstin}</span></div>
            <div className="font-semibold">{s.name}</div>
            <div>
              {s.address}, {s.city}
            </div>
            <div>{placeOfSupplyLabel(s.stateCode)}</div>
          </div>
          <div>
            <Label>Recipient</Label>
            <div>GSTIN: <span className="font-mono">{b.gstin}</span></div>
            <div className="font-semibold">{b.name}</div>
            <div>
              {b.address}, {b.pincode}
            </div>
            <div>Place of supply: {order.placeOfSupplyLabel}</div>
          </div>
        </div>
      </Section>

      <Section n={4} title="Details of Goods / Services">
        <table className="w-full text-[11px] tabular-nums">
          <thead>
            <tr className="border-y border-slate-300 bg-slate-50 text-left text-slate-500">
              <th className="py-1 pl-1">Sl</th>
              <th>Item description</th>
              <th>HSN</th>
              <th className="text-right">Qty</th>
              <th>Unit</th>
              <th className="text-right">Unit price</th>
              <th className="text-right">Taxable amt</th>
              <th className="text-right">Tax rate</th>
              <th className="pr-1 text-right">Total</th>
            </tr>
          </thead>
          <tbody>
            {order.items.map((l, i) => (
              <tr key={l.id} className="border-b border-slate-100">
                <td className="py-1 pl-1">{i + 1}</td>
                <td>{l.item.name}</td>
                <td>{l.item.hsnCode}</td>
                <td className="text-right">{formatQty(l.requestedQty, l.item.uomPrecision)}</td>
                <td>{l.item.primaryUom.toUpperCase()}</td>
                <td className="text-right">{formatRate(l.unitPrice)}</td>
                <td className="text-right">{formatINR(l.taxableAmount)}</td>
                <td className="text-right">{l.gstRate}%</td>
                <td className="pr-1 text-right">{formatINR(l.lineTotal)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>

      <Section n={5} title="Value Details">
        <table className="w-full text-[11px] tabular-nums">
          <thead>
            <tr className="border-b border-slate-300 text-right text-slate-500">
              <th className="py-1 text-left">Taxable amt</th>
              <th>CGST</th>
              <th>SGST</th>
              <th>IGST</th>
              <th>Cess</th>
              <th>Other charges</th>
              <th>Discount</th>
              <th>Round off</th>
              <th>Total inv. amt</th>
            </tr>
          </thead>
          <tbody>
            <tr className="text-right">
              <td className="py-1 text-left">{formatINR(order.subtotal)}</td>
              <td>{formatINR(inter ? 0 : order.cgstAmount)}</td>
              <td>{formatINR(inter ? 0 : order.sgstAmount)}</td>
              <td>{formatINR(inter ? order.igstAmount : 0)}</td>
              <td>{formatINR(0)}</td>
              <td>{formatINR(order.extraCharges)}</td>
              <td>{formatINR(order.discountAmount ?? 0)}</td>
              <td>{formatINR(order.roundOff)}</td>
              <td className="font-bold">{formatINR(order.grandTotal)}</td>
            </tr>
          </tbody>
        </table>
      </Section>

      <div className="mt-4 flex justify-between text-[11px] text-slate-500">
        <span>Generated by {s.gstin} · {s.name}</span>
        <span>Print date {formatInstant(nowIso(), businessZone(), 'dateTimeYear')}</span>
      </div>
      <StandInNote>Not registered with the IRP: this IRN, Ack and QR are stand-ins until the licensed GSP connection is live. Not valid for GST.</StandInNote>
    </div>
  );
}

// ---------------------------------------------------------------------------
// e-Way Bill (EWB-01)
// ---------------------------------------------------------------------------

/** Everything the EWB-01 print needs, from an invoice or a delivery challan. */
export interface EwayDoc {
  ewb: EwayBillInfo;
  supplier: Company;
  from: Godown;
  recipientName: string;
  recipientGstin: string | null;
  toAddress: string;
  toPincode: string;
  /** Recipient state (GST code) for place of delivery. */
  toStateCode: string;
  docLabel: string;
  docDate: string;
  reason: string;
  transactionType: string;
  value: number;
  taxable: number;
  cgst: number;
  sgst: number;
  igst: number;
  /** A3: freight − the after-tax discount + round-off (the EWB's "other value"), so the parts add up to the total. */
  other: number;
  goods: { name: string; hsn: string; qty: string; taxable: number; rate: string }[];
  enteredBy: string;
}

export function ewayDocFromOrder(o: OrderView): EwayDoc | null {
  if (!o.ewayBill) return null;
  const from = o.items.find((l) => l.godown.id === o.ewayBill!.fromGodownId)?.godown ?? o.items[0]?.godown;
  return {
    ewb: o.ewayBill,
    supplier: o.company,
    from,
    recipientName: o.customer.name,
    recipientGstin: o.customer.gstin,
    toAddress: o.customer.address,
    toPincode: o.customer.pincode,
    toStateCode: o.placeOfSupply,
    docLabel: `Tax Invoice - ${o.invoiceNo}`,
    docDate: o.invoiceDate ?? o.ewayBill.generatedAt,
    reason: 'Outward - Supply',
    transactionType: 'Regular',
    value: o.grandTotal,
    taxable: o.subtotal,
    cgst: o.isInterState ? 0 : o.cgstAmount,
    sgst: o.isInterState ? 0 : o.sgstAmount,
    igst: o.isInterState ? o.igstAmount : 0,
    other: ewayValues(o).otherValue,
    goods: hsnSummary(o.items.map((l) => ({ ...l, hsnCode: l.item.hsnCode }))).map((h) => ({
      name: o.items.filter((l) => l.item.hsnCode === h.hsnCode && l.gstRate === h.gstRate).map((l) => l.item.name).join(', '),
      hsn: h.hsnCode,
      qty: o.items
        .filter((l) => l.item.hsnCode === h.hsnCode && l.gstRate === h.gstRate)
        .map((l) => `${formatQty(l.requestedQty, l.item.uomPrecision)} ${l.item.primaryUom}`)
        .join(' + '),
      taxable: h.taxable,
      rate: o.isInterState ? `IGST ${h.gstRate}%` : `${h.gstRate / 2}+${h.gstRate / 2}%`,
    })),
    enteredBy: o.company.gstin,
  };
}

export function ewayDocFromTransfer(t: TransferView): EwayDoc | null {
  if (!t.ewayBill) return null;
  return {
    ewb: t.ewayBill,
    supplier: t.company,
    from: t.from,
    recipientName: `${t.company.name} — ${t.to.name}`,
    recipientGstin: t.company.gstin,
    toAddress: t.to.address,
    toPincode: t.to.pincode,
    toStateCode: t.company.stateCode,
    docLabel: `Delivery Challan - ${t.challanNo}`,
    docDate: t.createdAt,
    reason: 'Outward - Own use (stock transfer)',
    transactionType: 'Regular',
    value: t.totalValue,
    taxable: t.totalValue,
    other: 0,
    cgst: 0,
    sgst: 0,
    igst: 0,
    goods: t.lines.map((l) => ({
      name: `${l.item.name} (batch ${batchLabel(l.batch)})`,
      hsn: l.item.hsnCode,
      qty: `${formatQty(l.qty, l.item.uomPrecision)} ${l.item.primaryUom}`,
      taxable: l.value,
      rate: 'Nil (transfer)',
    })),
    enteredBy: t.company.gstin,
  };
}

export function EwayBillSheet({ doc: d }: { doc: EwayDoc }) {
  const e = d.ewb;
  // The portal's own form in the QR text, in the business zone (India time) whoever prints it
  const qr = `${e.ewbNo}/${d.supplier.gstin}/${formatPortalDateTime(e.generatedAt)}`;
  return (
    <div className="bg-white text-[11px] text-slate-900">
      <div className="flex items-start justify-between border-b-2 border-slate-900 pb-2">
        <div>
          <div className="text-xl font-black tracking-tight">e-Way Bill</div>
          <div className="text-[11px] text-slate-500">Form GST EWB-01 · {d.docLabel}</div>
        </div>
        <QrCode value={qr} size={104} />
      </div>

      <div className="mt-2 grid grid-cols-2 gap-x-6 gap-y-1">
        <div>
          <span className="text-slate-500">E-Way Bill No: </span>
          <b className="font-mono text-sm">{groupEwb(e.ewbNo)}</b>
        </div>
        <div>
          <span className="text-slate-500">E-Way Bill Date: </span>
          {formatInstant(e.generatedAt, businessZone(), 'dateTimeYear')}
        </div>
        <div>
          <span className="text-slate-500">Generated By: </span>
          <span className="font-mono">{d.supplier.gstin}</span> - {d.supplier.name}
        </div>
        <div>
          <span className="text-slate-500">Valid From: </span>
          {formatInstant(e.generatedAt, businessZone(), 'dateTimeYear')} [{e.distanceKm} Kms]
        </div>
        <div />
        <div>
          <span className="text-slate-500">Valid Until: </span>
          <b>{formatInstant(e.validUpto, businessZone(), 'dateTimeYear')}</b>
        </div>
      </div>

      <Section n={1} title="Part - A">
        <div className="grid grid-cols-2 gap-x-6 gap-y-1.5">
          <Field label="GSTIN of supplier">
            <span className="font-mono">{d.supplier.gstin}</span>, {d.supplier.name}
          </Field>
          <Field label="Place of dispatch">
            {d.from.name}, {d.from.address} - {d.from.pincode}
          </Field>
          <Field label="GSTIN of recipient">
            <span className="font-mono">{d.recipientGstin ?? 'URP'}</span>, {d.recipientName}
          </Field>
          <Field label="Place of delivery">
            {d.toAddress} - {d.toPincode}, {placeOfSupplyLabel(d.toStateCode)}
          </Field>
          <Field label="Document no.">{d.docLabel}</Field>
          <Field label="Document date">{formatBusinessDate(d.docDate)}</Field>
          <Field label="Transaction type">{d.transactionType}</Field>
          <Field label="Value of goods">{formatINR(d.value)}</Field>
          <Field label={plural(new Set(d.goods.map((g) => g.hsn)).size, 'HSN code')}>{[...new Set(d.goods.map((g) => g.hsn))].join(', ')}</Field>
          <Field label="Reason for transportation">{d.reason}</Field>
          <Field label="Transporter">Own vehicle (supplier)</Field>
        </div>
      </Section>

      <Section n={2} title="Goods Details">
        <table className="w-full text-[11px] tabular-nums">
          <thead>
            <tr className="border-y border-slate-300 bg-slate-50 text-left text-slate-500">
              <th className="py-1 pl-1">HSN</th>
              <th>Product</th>
              <th>Quantity</th>
              <th className="text-right">Taxable amt</th>
              <th className="pr-1 text-right">Tax rate</th>
            </tr>
          </thead>
          <tbody>
            {d.goods.map((g, i) => (
              <tr key={i} className="border-b border-slate-100 align-top">
                <td className="py-1 pl-1">{g.hsn}</td>
                <td>{g.name}</td>
                <td>{g.qty}</td>
                <td className="text-right">{formatINR(g.taxable)}</td>
                <td className="pr-1 text-right">{g.rate}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="mt-1 flex flex-wrap justify-end gap-x-4 text-[11px] tabular-nums text-slate-600">
          <span>Taxable {formatINR(d.taxable)}</span>
          <span>CGST {formatINR(d.cgst)}</span>
          <span>SGST {formatINR(d.sgst)}</span>
          <span>IGST {formatINR(d.igst)}</span>
          {d.other !== 0 && <span>Other {formatINR(d.other)}</span>}
          <span className="font-bold text-slate-900">Total {formatINR(d.value)}</span>
        </div>
      </Section>

      <Section n={3} title="Part - B">
        <table className="w-full text-[11px]">
          <thead>
            <tr className="border-y border-slate-300 bg-slate-50 text-left text-slate-500">
              <th className="py-1 pl-1">Mode</th>
              <th>Vehicle / Trans doc no & dt.</th>
              <th>From</th>
              <th>Entered date</th>
              <th>Entered by</th>
              <th className="pr-1">CEWB no. (if any)</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="py-1 pl-1">Road</td>
              <td className="font-mono font-bold">{e.vehicleNo}</td>
              <td>{d.from?.name ?? ''}</td>
              <td>{formatInstant(e.partBUpdatedAt, businessZone(), 'dateTimeYear')}</td>
              <td className="font-mono">{d.enteredBy}</td>
              <td className="pr-1">—</td>
            </tr>
          </tbody>
        </table>
      </Section>

      <StandInNote>Not filed on the e-Way Bill portal: this number comes from the godown's own series until the e-Way Bill API is connected. Not valid for transport on its own.</StandInNote>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Delivery challan (G2G transfers only)
// ---------------------------------------------------------------------------

export function ChallanSheet({ transfer: t, copyLabel }: { transfer: TransferView; copyLabel?: string }) {
  return (
    <div className="bg-white text-[12px] text-slate-900">
      <CompanyHeader company={t.company} title="DELIVERY CHALLAN" number={t.challanNo} date={formatInstant(t.createdAt, businessZone(), 'dateTimeYear')} copyLabel={copyLabel} />
      <div className="grid grid-cols-3 gap-4 border-b border-slate-200 py-3">
        <div>
          <Label>From (dispatching godown)</Label>
          <div className="font-semibold">{t.from.name}</div>
          <div className="text-slate-600">
            {t.from.address} - {t.from.pincode}
          </div>
        </div>
        <div>
          <Label>To (receiving godown)</Label>
          <div className="font-semibold">{t.to.name}</div>
          <div className="text-slate-600">
            {t.to.address} - {t.to.pincode}
          </div>
        </div>
        <div>
          <Label>Transport</Label>
          <div>Vehicle: {t.vehicle.regNumber}</div>
          {t.ewayBill && (
            <div>
              e-Way Bill: <b className="font-mono">{groupEwb(t.ewayBill.ewbNo)}</b>
            </div>
          )}
          <div>Reason: Stock transfer between own godowns</div>
        </div>
      </div>
      <table className="mt-3 w-full">
        <thead>
          <tr className="border-y border-slate-300 bg-slate-50 text-left text-[11px] uppercase tracking-wider text-slate-500">
            <th className="py-1.5 pl-1">#</th>
            <th>Description · HSN</th>
            <th>Batch</th>
            <th className="text-right">Qty</th>
            <th className="text-right">Rate (cost)</th>
            <th className="pr-1 text-right">Value</th>
          </tr>
        </thead>
        <tbody>
          {t.lines.map((l, i) => (
            <tr key={l.batchId} className="border-b border-slate-100 align-top">
              <td className="py-1.5 pl-1 text-slate-400">{i + 1}</td>
              <td>
                <div className="font-medium">{l.item.name}</div>
                <div className="text-[11px] text-slate-500">HSN {l.item.hsnCode}</div>
              </td>
              <td className="text-[11px]">
                {batchLabel(l.batch)}
                <div className="text-[11px] text-slate-500">Exp {formatExpiry(l.batch.expiryDate)}</div>
              </td>
              <td className="text-right tabular-nums">
                {formatQty(l.qty, l.item.uomPrecision)} {l.item.primaryUom}
              </td>
              <td className="text-right tabular-nums">{formatINR(l.item.lastPurchaseRate)}</td>
              <td className="pr-1 text-right tabular-nums">{formatINR(l.value)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t border-slate-300 font-semibold">
            <td colSpan={5} className="py-1.5 pl-1">
              Total value (at cost, not for sale)
            </td>
            <td className="pr-1 text-right tabular-nums">{formatINR(t.totalValue)}</td>
          </tr>
        </tfoot>
      </table>
      {t.notes && <div className="mt-2 text-[11px] text-slate-600">Notes: {t.notes}</div>}
      <div className="mt-10 grid grid-cols-3 gap-6 text-center text-[11px]">
        <div className="border-t border-slate-400 pt-1">Dispatched by {t.createdByUser ? shortName(t.createdByUser.fullName) : ''}</div>
        <div className="border-t border-slate-400 pt-1">Driver</div>
        <div className="border-t border-slate-400 pt-1">Received by {t.receivedByUser ? shortName(t.receivedByUser.fullName) : ''}</div>
      </div>
      <div className="mt-3 border-t border-slate-100 pt-2 text-[11px] text-slate-500">
        Goods moved between godowns of the same registration; no sale is involved and no tax is charged on this challan.
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Trip manifest
// ---------------------------------------------------------------------------

export function ManifestSheet({ trip }: { trip: TripView }) {
  const collectable = trip.orders.reduce((s, o) => s + o.collectable, 0);
  return (
    <div className="bg-white text-sm text-slate-900">
      <div className="mb-3 flex flex-wrap justify-between gap-2 border-b border-slate-300 pb-2">
        <div>
          <div className="text-lg font-black">
            {trip.status === 'LOADING' || trip.status === 'LOAD_CHECKED' || trip.status === 'CANCELLED' ? 'LOADING LIST' : 'TRIP MANIFEST'} · {trip.tripNumber}
          </div>
          <div className="text-xs text-slate-500">{trip.routeName}</div>
        </div>
        <div className="text-right text-xs">
          <div>
            <b>{trip.vehicle.regNumber}</b> · {trip.vehicle.model}
          </div>
          <div>
            Driver: {shortName(trip.driver.fullName)} · {trip.driver.phone}
          </div>
          <div>Created {formatInstant(trip.createdAt, businessZone(), 'dateTimeYear')}</div>
        </div>
      </div>
      <div className="mb-3 grid grid-cols-3 gap-2 text-center text-xs">
        <div className="rounded bg-slate-50 p-2">
          <div className="text-lg font-bold">{trip.orders.length}</div>Stops
        </div>
        <div className="rounded bg-slate-50 p-2">
          <div className="text-sm font-bold">{unitsSummary(trip.orders)}</div>Load
        </div>
        <div className="rounded bg-slate-50 p-2">
          <div className="text-lg font-bold">{formatINR(collectable)}</div>To collect
        </div>
      </div>
      <table className="w-full text-xs [&_td]:pr-2 [&_th]:pr-2">
        <thead className="text-left text-slate-500">
          <tr className="border-b border-slate-300">
            <th className="py-1">Stop</th>
            <th className="whitespace-nowrap">Invoice / EWB</th>
            <th>Customer / Contact</th>
            <th>Items</th>
            <th className="text-right">Invoice value</th>
            <th className="text-right">Collect</th>
            <th>Sign</th>
          </tr>
        </thead>
        <tbody>
          {trip.orders.map((o) => (
            <tr key={o.id} className="border-b border-slate-100 align-top">
              <td className="py-1.5 font-bold">{o.tripStopPriority}</td>
              <td className="font-mono">
                {o.invoiceNo ?? o.orderNo}
                {o.ewayBill ? (
                  <div className="whitespace-nowrap font-sans text-[11px] font-semibold text-violet-700">EWB {groupEwb(o.ewayBill.ewbNo)}</div>
                ) : (
                  o.ewayBillRequired && <div className="font-sans text-[11px] font-semibold text-violet-700">e-Way Bill req.</div>
                )}
                {o.einvoice && <div className="font-sans text-[11px] text-slate-500">IRN {o.einvoice.irn.slice(0, 10)}…</div>}
              </td>
              <td>
                <div className="font-semibold">{o.customer.name}</div>
                <div className="text-slate-500">{o.customer.address}</div>
                <div className="flex items-center gap-1 text-slate-500">
                  <Phone className="h-3 w-3" /> {o.customer.phone}
                </div>
              </td>
              <td>
                {o.items.map((l) => (
                  <div key={l.id}>
                    {formatQty(l.requestedQty, l.item.uomPrecision)} {l.item.primaryUom} {l.item.name}
                  </div>
                ))}
              </td>
              <td className="text-right tabular-nums">{formatINR(o.grandTotal)}</td>
              <td className="text-right font-semibold tabular-nums">{o.collectable > 0 ? formatINR(o.collectable) : 'Credit'}</td>
              <td className="w-24 border-b border-dotted border-slate-400" />
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
