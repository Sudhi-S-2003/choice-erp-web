// Blueprint Module E: e-Invoice (IRN + signed QR) and e-Way Bill (Part A + Part B).
// DEMO: there is no licensed GSP/IRP connection in the MVP, so acknowledgement and e-Way Bill
// numbers come from local series and the QR token is unsigned. The shapes match what the
// IRP / EWB APIs return, so Phase 2 swaps these bodies for API calls without schema changes.
import { sha256Hex } from '../lib/sha256';
import type { Customer, Database, EInvoiceInfo, EwayBillInfo, SalesOrder } from '../types';

/** "2026-27": the financial-year form the IRN hash uses. */
export function fullFiscalYear(d: Date) {
  const start = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

/** IRN as the IRP derives it: SHA-256 of supplier GSTIN + financial year + document type + document number. */
export const irnFor = (supplierGstin: string, docType: 'INV' | 'CRN' | 'DBN', docNo: string, at: Date) =>
  sha256Hex(`${supplierGstin}${fullFiscalYear(at)}${docType}${docNo}`);

/** e-Invoicing covers B2B supplies: registered (GSTIN) buyers. Walk-in / unregistered get a plain tax invoice. */
export const needsEInvoice = (customer: Customer) => !!customer.gstin;

/** Every dispatched bill gets an e-Way Bill while the threshold setting is 0 (the default). */
export const needsEwayBill = (db: Pick<Database, 'settings'>, order: Pick<SalesOrder, 'deliveryRequired' | 'grandTotal'>) =>
  order.deliveryRequired && order.grandTotal > db.settings.ewayThreshold;

/** "KL-01-BR-7567" → "KL01BR7567" (the EWB portal format). */
export const vehicleNoFor = (regNumber: string) => regNumber.replace(/[^A-Za-z0-9]/g, '').toUpperCase();

/** Validity: one day per 200 km or part of it, each day ending at midnight after the generation date. */
export function ewayValidUpto(generatedAt: Date, distanceKm: number) {
  const days = Math.max(1, Math.ceil(distanceKm / 200));
  const d = new Date(generatedAt);
  d.setDate(d.getDate() + days);
  d.setHours(23, 59, 59, 0);
  return d.toISOString();
}

/** Same rule as views.invoicingCompany; duplicated so the seed can import this module without a cycle. */
const invoicingCompany = (db: Database) => db.companies.find((c) => c.code === (db.settings.invoicingCompanyCode ?? 'CTL')) ?? db.companies[0];

const ddmmyyyy = (d: Date) => `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
const base64Url = (s: string) => btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** Mints the IRN, Ack and QR token for an invoiced B2B order. Call after the invoice number exists. */
export function issueEInvoice(db: Database, order: SalesOrder, customer: Customer, at: Date = new Date()): EInvoiceInfo {
  const company = invoicingCompany(db);
  const irn = irnFor(company.gstin, 'INV', order.invoiceNo!, at);
  const yy = String(at.getFullYear() % 100).padStart(2, '0');
  const ackNo = `${yy}1${String(db.series.ACK++).padStart(12, '0')}`;
  const main = [...order.items].sort((a, b) => b.taxableAmount - a.taxableAmount)[0];
  const mainHsn = main ? db.items.find((i) => i.id === main.itemId)?.hsnCode ?? '' : '';
  // The fields the IRP puts in its signed QR (e-invoice schema, "SignedQRCode" payload).
  const payload = {
    SellerGstin: company.gstin,
    BuyerGstin: customer.gstin,
    DocNo: order.invoiceNo,
    DocTyp: 'INV',
    DocDt: ddmmyyyy(at),
    TotInvVal: order.grandTotal,
    ItemCnt: order.items.length,
    MainHsnCode: mainHsn,
    Irn: irn,
    IrnDt: at.toISOString().slice(0, 19).replace('T', ' '),
  };
  return { irn, ackNo, ackDate: at.toISOString(), signedQr: `DEMO.${base64Url(JSON.stringify(payload))}.UNSIGNED` };
}

export interface EwayInput {
  docType: EwayBillInfo['docType'];
  docNo: string;
  fromGodownId: string;
  distanceKm: number;
  vehicleRegNumber: string;
}

/** Part A (document, value, route) and Part B (vehicle) together, as at dispatch. */
export function issueEwayBill(db: Database, input: EwayInput, at: Date = new Date()): EwayBillInfo {
  const ewbNo = `3210${String(db.series.EWB++).padStart(8, '0')}`;
  return {
    ewbNo,
    generatedAt: at.toISOString(),
    validUpto: ewayValidUpto(at, input.distanceKm),
    docType: input.docType,
    docNo: input.docNo,
    fromGodownId: input.fromGodownId,
    distanceKm: input.distanceKm,
    vehicleNo: vehicleNoFor(input.vehicleRegNumber),
    partBUpdatedAt: at.toISOString(),
  };
}

/** The godown that ships most of the order's value: the e-Way Bill's dispatch-from address. */
export function dispatchGodownFor(order: SalesOrder) {
  const byGodown = new Map<string, number>();
  for (const l of order.items) byGodown.set(l.godownId, (byGodown.get(l.godownId) ?? 0) + l.taxableAmount);
  return [...byGodown.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
}

/** "1a2b3c4d…9f0e" for audit lines. */
export const shortIrn = (irn: string) => `${irn.slice(0, 8)}…${irn.slice(-4)}`;

// ---------------------------------------------------------------------------
// A3: invoice values as the IRP and the EWB portal take them (discount after tax, freight)
// ---------------------------------------------------------------------------

type InvoiceTotals = Pick<SalesOrder, 'subtotal' | 'cgstAmount' | 'sgstAmount' | 'igstAmount' | 'extraCharges' | 'discountAmount' | 'roundOff' | 'grandTotal' | 'isInterState'>;

const r2 = (n: number) => Math.round(Number((n * 100).toPrecision(12))) / 100;

/**
 * e-Invoice (INV-01) `ValDtls`. The invoice discount is after tax, so it goes to `Discount` (invoice level), never into
 * the items' assessable value: GST stays on the full taxable value, as Tally books it. Freight is `OthChrg` (untaxed).
 * The IRP's check holds: AssVal + CGST + SGST + IGST + Cess + OthChrg − Discount + RndOffAmt = TotInvVal.
 */
export function einvoiceValues(o: InvoiceTotals) {
  return {
    AssVal: o.subtotal,
    CgstVal: o.isInterState ? 0 : o.cgstAmount,
    SgstVal: o.isInterState ? 0 : o.sgstAmount,
    IgstVal: o.isInterState ? o.igstAmount : 0,
    CesVal: 0,
    StCesVal: 0,
    Discount: o.discountAmount ?? 0,
    OthChrg: o.extraCharges,
    RndOffAmt: o.roundOff,
    TotInvVal: o.grandTotal,
  };
}

/**
 * e-Way Bill values. The taxable value and the tax are the invoice's (the discount is after tax); `otherValue` carries
 * freight − discount + round-off, so `totInvValue` equals the invoice total.
 */
export function ewayValues(o: InvoiceTotals) {
  return {
    totalValue: o.subtotal,
    cgstValue: o.isInterState ? 0 : o.cgstAmount,
    sgstValue: o.isInterState ? 0 : o.sgstAmount,
    igstValue: o.isInterState ? o.igstAmount : 0,
    cessValue: 0,
    otherValue: r2(o.extraCharges - (o.discountAmount ?? 0) + o.roundOff),
    totInvValue: o.grandTotal,
  };
}

/** A3: the INV-01 JSON for an invoiced B2B order (what the GSP call will send in Phase 2). */
export function einvoiceJson(db: Database, order: SalesOrder) {
  const s = invoicingCompany(db);
  const b = db.customers.find((c) => c.id === order.customerId)!;
  const at = new Date(order.invoicedAt ?? Date.now());
  return {
    Version: '1.1',
    TranDtls: { TaxSch: 'GST', SupTyp: 'B2B', RegRev: 'N', IgstOnIntra: 'N' },
    DocDtls: { Typ: 'INV', No: order.invoiceNo, Dt: ddmmyyyy(at) },
    SellerDtls: { Gstin: s.gstin, LglNm: s.name, Addr1: s.address, Loc: s.city, Stcd: s.stateCode },
    BuyerDtls: { Gstin: b.gstin, LglNm: b.name, Pos: order.placeOfSupply, Addr1: b.address, Loc: b.area, Pin: Number(b.pincode) || null, Stcd: b.stateCode },
    ItemList: order.items.map((l, i) => {
      const item = db.items.find((x) => x.id === l.itemId)!;
      return {
        SlNo: String(i + 1), PrdDesc: item.name, IsServc: 'N', HsnCd: item.hsnCode, Qty: l.requestedQty, Unit: item.primaryUom.toUpperCase(),
        UnitPrice: l.unitPrice, TotAmt: l.taxableAmount, Discount: 0, AssAmt: l.taxableAmount, GstRt: l.gstRate,
        CgstAmt: l.cgstAmount, SgstAmt: l.sgstAmount, IgstAmt: l.igstAmount, TotItemVal: l.lineTotal,
      };
    }),
    ValDtls: einvoiceValues(order),
    ...(order.ewayBill && { EwbDtls: { Distance: order.ewayBill.distanceKm, TransMode: '1', VehNo: order.ewayBill.vehicleNo, VehType: 'R' } }),
  };
}
