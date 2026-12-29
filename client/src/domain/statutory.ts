// The statutory documents' rules as the screens need them (web 0.1.0, 26 Nov 2026): the reason codes the IRP and the e-Way
// Bill portal take, the windows in which a document can be cancelled or extended, the refusals of
// compliance-einvoice-service in words, and the GSTR-2B portal file read into the rows the import takes.
//
// The law's lists and windows stay code (the owner's rule for data lists does not cover them): they are the service's own,
// copied from choice-compliance-einvoice-service/src/common/constants/statutory.constants.ts, and the service checks every
// one again. The screen uses them only to offer what the service will take and to say early why a button is off.
import { isApiError } from '../api/errors';
import { formatInstant, now as clock, toInstant } from '../lib/time';
import { BOM } from '../lib/csv';

// ---------------------------------------------------------------- reasons and windows

export interface ReasonOption {
  value: string;
  label: string;
}

/** IRP cancel reasons (the IRN cancel API). */
export const EINVOICE_CANCEL_REASONS: readonly ReasonOption[] = [
  { value: '1', label: 'Duplicate' },
  { value: '2', label: 'Data entry mistake' },
  { value: '3', label: 'Order cancelled' },
  { value: '4', label: 'Other' },
];
/** e-Way Bill cancel reasons (the portal's order differs from the IRP's). */
export const EWB_CANCEL_REASONS: readonly ReasonOption[] = [
  { value: '1', label: 'Duplicate' },
  { value: '2', label: 'Order cancelled' },
  { value: '3', label: 'Data entry mistake' },
  { value: '4', label: 'Other' },
];
/** Part B (vehicle) update reasons. */
export const EWB_VEHICLE_REASONS: readonly ReasonOption[] = [
  { value: '1', label: 'Breakdown' },
  { value: '2', label: 'Transhipment' },
  { value: '4', label: 'First time (no vehicle yet)' },
  { value: '3', label: 'Other' },
];
/** Extension reasons (the portal has no code 3). */
export const EWB_EXTEND_REASONS: readonly ReasonOption[] = [
  { value: '1', label: 'Natural calamity' },
  { value: '2', label: 'Law and order' },
  { value: '4', label: 'Transhipment' },
  { value: '5', label: 'Accident' },
  { value: '99', label: 'Other' },
];

export const reasonLabel = (list: readonly ReasonOption[], code: string | null | undefined) => (code ? (list.find((r) => r.value === code)?.label ?? `Code ${code}`) : null);

const HOUR_MS = 60 * 60 * 1000;
export const EINVOICE_CANCEL_WINDOW_HOURS = 24;
export const EWB_CANCEL_WINDOW_HOURS = 24;
export const EWB_EXTEND_HOURS_BEFORE = 8;
export const EWB_EXTEND_HOURS_AFTER = 8;
export const EWB_MAX_DISTANCE_KM = 4000;
/** A cancel or extension remark: 100 characters at most, none of them control characters. */
export const REMARK_MAX = 100;
/** The portal keeps at most this much of a vehicle change's remark, and of the place it is reported from. */
export const EWB_VEHICLE_REMARK_MAX = 50;
export const EWB_PLACE_MAX = 50;
/** The service's vehicle number: letters, digits, spaces and hyphens, at least one letter or digit, 20 at most. */
const VEHICLE_NO = /^(?=.*[A-Za-z0-9])[A-Za-z0-9 -]+$/;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/;

/** What is wrong with a remark, or null. `required` for a cancellation, whose remark the portal needs. */
export function remarkProblem(remark: string, required: boolean, max: number = REMARK_MAX): string | null {
  const t = remark.trim();
  if (!t) return required ? 'Write a short remark: the portal keeps it with the cancellation.' : null;
  if (t.length > max) return `At most ${max} characters (now ${t.length}).`;
  if (CONTROL.test(t)) return 'Use letters, figures and ordinary punctuation only.';
  return null;
}

/**
 * What is wrong with a vehicle number, or null. `onPortal`: it goes to the e-Way Bill portal at once, which takes 7 to 15
 * letters and figures (spaces and hyphens are taken out before it is sent).
 */
export function vehicleProblem(vehicleNo: string, onPortal = false): string | null {
  const t = vehicleNo.trim();
  if (!t) return 'Type the vehicle number.';
  if (t.length > 20) return 'At most 20 characters.';
  if (!VEHICLE_NO.test(t)) return 'Letters, figures, spaces and hyphens only (as KL 07 AB 1234).';
  const sent = t.replace(/[^A-Za-z0-9]/g, '').length;
  if (onPortal && (sent < 7 || sent > 15)) return `The portal takes 7 to 15 letters and figures (now ${sent}).`;
  return null;
}

/** What is wrong with the place the goods are at now, or null. */
export function placeProblem(place: string): string | null {
  const t = place.trim();
  if (!t) return 'Type the town or place the goods are at now.';
  if (t.length > EWB_PLACE_MAX) return `At most ${EWB_PLACE_MAX} characters (now ${t.length}).`;
  if (CONTROL.test(t)) return 'Use letters, figures and ordinary punctuation only.';
  return null;
}

/** Whether a document's action can be taken now, and until (or from) when. */
export interface WindowState {
  open: boolean;
  /** Why not, in words, when closed. */
  why: string | null;
  /** The instant the window opens (extension) or closes. */
  opensAt?: Date;
  closesAt?: Date;
}

const at = (iso: string | null | undefined) => {
  return iso ? toInstant(iso) : null;
};
/** A moment some hours later (or earlier, negative). */
const shift = (d: Date, hours: number) => toInstant(d.getTime() + hours * HOUR_MS) as Date;
const when = (d: Date) => formatInstant(d);

/** An IRN can be cancelled for 24 hours from its acknowledgement, while registered. */
export function einvoiceCancelWindow(e: { status: string; irn?: string | null; ackDate?: string | null; ewbNo?: string | null; ewayBillLive?: boolean }, now: Date = clock()): WindowState {
  if (e.status !== 'GENERATED' || !e.irn) return { open: false, why: 'Only a registered e-Invoice (with an IRN) can be cancelled.' };
  const ack = at(e.ackDate);
  if (!ack) return { open: false, why: 'The acknowledgement time is missing, so the window cannot be told.' };
  const closesAt = shift(ack, EINVOICE_CANCEL_WINDOW_HOURS);
  if (now > closesAt) return { open: false, closesAt, why: `The ${EINVOICE_CANCEL_WINDOW_HOURS}-hour window closed at ${when(closesAt)}. Correct the invoice with a credit note.` };
  if (e.ewayBillLive) return { open: false, closesAt, why: `Cancel the e-Way Bill${e.ewbNo ? ` ${e.ewbNo}` : ''} first: an IRN with a live e-Way Bill cannot be cancelled.` };
  return { open: true, closesAt, why: null };
}

const EWB_LIVE = new Set(['PART_A', 'ACTIVE']);
/** Is this e-Way Bill status one that blocks cancelling the IRN behind it? */
export const ewayBillIsLive = (status: string | null | undefined) => !!status && EWB_LIVE.has(status);

/** An e-Way Bill can be cancelled for 24 hours from generation, while PART_A or ACTIVE. */
export function ewayCancelWindow(w: { status: string; ewbNo?: string | null; generatedAt?: string | null }, now: Date = clock()): WindowState {
  if (!EWB_LIVE.has(w.status) || !w.ewbNo) return { open: false, why: 'Only a generated e-Way Bill (Part A or active) can be cancelled.' };
  const gen = at(w.generatedAt);
  if (!gen) return { open: false, why: 'The generation time is missing, so the window cannot be told.' };
  const closesAt = shift(gen, EWB_CANCEL_WINDOW_HOURS);
  if (now > closesAt) return { open: false, closesAt, why: `The ${EWB_CANCEL_WINDOW_HOURS}-hour window closed at ${when(closesAt)}.` };
  return { open: true, closesAt, why: null };
}

/** Extension: from 8 hours before expiry to 8 hours after, while ACTIVE or EXPIRED. */
export function ewayExtendWindow(w: { status: string; ewbNo?: string | null; validUpto?: string | null }, now: Date = clock()): WindowState {
  if ((w.status !== 'ACTIVE' && w.status !== 'EXPIRED') || !w.ewbNo) return { open: false, why: 'Only an active or just-expired e-Way Bill can be extended.' };
  const valid = at(w.validUpto);
  if (!valid) return { open: false, why: 'It has no validity yet (no vehicle on Part B).' };
  const opensAt = shift(valid, -EWB_EXTEND_HOURS_BEFORE);
  const closesAt = shift(valid, EWB_EXTEND_HOURS_AFTER);
  if (now < opensAt) return { open: false, opensAt, closesAt, why: `Extension opens at ${when(opensAt)}, ${EWB_EXTEND_HOURS_BEFORE} hours before it expires.` };
  if (now > closesAt) return { open: false, opensAt, closesAt, why: `Extension closed at ${when(closesAt)}, ${EWB_EXTEND_HOURS_AFTER} hours after it expired.` };
  return { open: true, opensAt, closesAt, why: null };
}

/**
 * Part B (the vehicle): on a bill still waiting for its number the vehicle changes here only (it goes with the generation);
 * on a generated one (Part A or active, not expired) the portal is told.
 */
export function ewayVehicleState(w: { status: string; ewbNo?: string | null; validUpto?: string | null }, now: Date = clock()): WindowState & { local: boolean } {
  if (w.status === 'PENDING_RETRY' || w.status === 'DEAD_LETTER') return { open: true, local: true, why: null };
  if (!EWB_LIVE.has(w.status) || !w.ewbNo) return { open: false, local: false, why: 'A cancelled or expired e-Way Bill keeps its last vehicle.' };
  const valid = at(w.validUpto);
  if (valid && valid < now) return { open: false, local: false, why: `It expired at ${when(valid)}: extend it first.` };
  return { open: true, local: false, why: null };
}

/**
 * Whether a test document carries the test portal's sample times: that portal answers every document with the same acknowledgement,
 * generation and validity, from before the invoice was made. Its windows are then over from the start, whatever the clock says.
 */
export function hasSampleTimes(d: { isSandbox: boolean; invoicedAt?: string | null }, portalTime: string | null | undefined): boolean {
  const issued = at(d.invoicedAt);
  const portal = at(portalTime);
  return d.isSandbox && !!issued && !!portal && portal < issued;
}

// ---------------------------------------------------------------- refusals in words

const detail = (e: { details: unknown }, key: string): string | null => {
  const d = e.details;
  if (typeof d !== 'object' || d === null) return null;
  const v = (d as Record<string, unknown>)[key];
  return typeof v === 'string' ? v : null;
};

/**
 * compliance-einvoice-service's refusals as the people at the desk read them (for useAction's `explain`); null leaves the
 * server's own sentence (already in words, or a validation detail).
 */
export function statutoryWords(e: Error): string | null {
  if (!isApiError(e)) return null;
  const instant = (key: string) => {
    const v = detail(e, key);
    return v ? formatInstant(v) : null;
  };
  switch (e.code) {
    case 'EINVOICE_CANCEL_WINDOW_EXPIRED':
      return `The ${EINVOICE_CANCEL_WINDOW_HOURS}-hour window to cancel this IRN has closed${instant('closedAt') ? ` (at ${instant('closedAt')})` : ''}. Correct the invoice with a credit note instead.`;
    case 'EINVOICE_HAS_ACTIVE_EWAY_BILL':
      return `This invoice has a live e-Way Bill${detail(e, 'ewbNo') ? ` (${detail(e, 'ewbNo')})` : ''}. Cancel the e-Way Bill first, then the IRN.`;
    case 'EINVOICE_NOT_CANCELLABLE':
      return 'Only a registered e-Invoice can be cancelled: this one is not registered, or it changed a moment ago. Read it again.';
    case 'EINVOICE_NOT_RETRYABLE':
    case 'EWAY_BILL_NOT_RETRYABLE':
      return 'It is no longer waiting or failed, so there is nothing to try again. Read it again.';
    case 'IRP_REPORTING_WINDOW_EXPIRED':
      return 'The invoice is more than 30 days old, so the IRP will not register it any more. Talk to the accountant.';
    case 'IRP_MODE_MISMATCH':
      return 'This document was made in the other IRP mode (sandbox or live), so it cannot be changed from here.';
    case 'IRP_UNAVAILABLE':
    case 'IRP_TIMEOUT':
      return 'The government portal did not answer in time. Nothing was changed here; read the document again, then try again in a few minutes.';
    case 'IRP_NOT_CONFIGURED':
      return 'The portal connection is not set up for this book. Ask the supervisor.';
    case 'IRP_VALIDATION_FAILED':
      return `The portal refused it: ${e.message}`;
    case 'EWAY_BILL_INVALID_STATE': {
      const status = detail(e, 'status');
      return `The e-Way Bill cannot do this ${status ? `while ${status.replace(/_/g, ' ').toLowerCase()}` : 'now'}, or it changed a moment ago. Read it again.`;
    }
    case 'EWAY_BILL_EXPIRED':
      return `The e-Way Bill has expired. Extend it (up to ${EWB_EXTEND_HOURS_AFTER} hours after expiry) before changing the vehicle.`;
    case 'EWAY_EXTEND_WINDOW_CLOSED':
      return `An e-Way Bill can be extended only from ${EWB_EXTEND_HOURS_BEFORE} hours before to ${EWB_EXTEND_HOURS_AFTER} hours after it expires${instant('opensAt') && instant('closesAt') ? `: between ${instant('opensAt')} and ${instant('closesAt')}` : ''}.`;
    case 'EWAY_CANCEL_WINDOW_EXPIRED':
      return `The ${EWB_CANCEL_WINDOW_HOURS}-hour window to cancel this e-Way Bill has closed${instant('closedAt') ? ` (at ${instant('closedAt')})` : ''}.`;
    case 'EINVOICE_NOT_FOUND':
    case 'EWAY_BILL_NOT_FOUND':
      return 'It is not in this book: it may belong to the other book, or the link is old.';
    default:
      return null;
  }
}

// ---------------------------------------------------------------- the GSTR-2B portal file

/** One invoice of the 2B as the import takes it (POST /compliance/gst/gstr-2b/import). */
export interface Gstr2bRow {
  supplierGstin: string;
  supplierName?: string;
  invoiceNo: string;
  invoiceDate: string;
  taxableValue: number;
  igst: number;
  cgst: number;
  sgst: number;
  cess?: number;
  invoiceValue: number;
  itcAvailable?: boolean;
}

export interface Gstr2bFile {
  rows: Gstr2bRow[];
  /** The return period the file names (YYYY-MM), when it names one. */
  period: string | null;
  /** The buyer GSTIN the file is for, when it names one. */
  gstin: string | null;
  /** Rows of sections the import does not take (credit notes, amendments, ISD, imports), by section. */
  skipped: Record<string, number>;
  /** Invoices left out for a figure or field the service would refuse, with why (first ones). */
  refused: string[];
  totals: { taxable: number; tax: number; value: number; itcBlocked: number };
}

/** The import takes this many rows at most (the service's GSTR2B_MAX_ROWS). */
export const GSTR2B_MAX_ROWS = 20_000;
const GSTIN = /^[0-9A-Z]{15}$/;
const PORTAL_DATE = /^(\d{2})-(\d{2})-(\d{4})$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_VALUE = 9_999_999_999;
const SKIPPED_SECTIONS = ['b2ba', 'cdnr', 'cdnra', 'isd', 'isda', 'impg', 'impgsez', 'ecom', 'ecoma'] as const;
const SECTION_WORDS: Record<string, string> = {
  b2ba: 'amended invoices',
  cdnr: 'credit and debit notes',
  cdnra: 'amended notes',
  isd: 'ISD credits',
  isda: 'amended ISD credits',
  impg: 'imports of goods',
  impgsez: 'imports from SEZ',
  ecom: 'e-commerce rows',
  ecoma: 'amended e-commerce rows',
};
export const skippedWords = (section: string) => SECTION_WORDS[section] ?? section;

const r2 = (n: number) => Math.round(n * 100) / 100;
const obj = (v: unknown): Record<string, unknown> | null => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const num = (v: unknown): number => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : 0;
  return Number.isFinite(n) ? n : NaN;
};
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '');

/** The portal's DD-MM-YYYY (or YYYY-MM-DD) as YYYY-MM-DD, or null. */
export function portalDate(v: unknown): string | null {
  const s = str(v);
  const p = PORTAL_DATE.exec(s);
  if (p) return `${p[3]}-${p[2]}-${p[1]}`;
  return ISO_DATE.test(s) ? s : null;
}

/** The portal's return period MMYYYY as YYYY-MM, or null. */
export function portalPeriod(v: unknown): string | null {
  const s = str(v);
  const m = /^(0[1-9]|1[0-2])(\d{4})$/.exec(s);
  if (m) return `${m[2]}-${m[1]}`;
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(s) ? s : null;
}

/** One invoice row checked as the service will check it: the row, or why not. */
function checkRow(row: Gstr2bRow): string | null {
  if (!GSTIN.test(row.supplierGstin)) return `supplier GSTIN "${row.supplierGstin}" is not 15 letters and figures`;
  if (!row.invoiceNo || row.invoiceNo.length > 32) return 'the invoice number is missing or longer than 32 characters';
  if (!row.invoiceDate) return 'the invoice date is not a date';
  for (const [k, v] of [
    ['taxable value', row.taxableValue],
    ['IGST', row.igst],
    ['CGST', row.cgst],
    ['SGST', row.sgst],
    ['cess', row.cess ?? 0],
    ['invoice value', row.invoiceValue],
  ] as const) {
    if (!Number.isFinite(v) || v < 0 || v > MAX_VALUE) return `the ${k} is not a figure from 0 up`;
  }
  return null;
}

/** An invoice of the portal's b2b section (inv[] under a supplier), with its rate lines added together. */
function portalInvoice(supplier: Record<string, unknown>, inv: Record<string, unknown>): Gstr2bRow {
  const items = Array.isArray(inv.items) ? inv.items.map(obj).filter((x): x is Record<string, unknown> => !!x) : [];
  const sum = (key: string) => (items.length ? items.reduce((s, it) => s + num(it[key]), 0) : num(inv[key]));
  const name = str(supplier.trdnm);
  return {
    supplierGstin: str(supplier.ctin).toUpperCase(),
    ...(name ? { supplierName: name.slice(0, 200) } : {}),
    invoiceNo: str(inv.inum),
    invoiceDate: portalDate(inv.dt) ?? '',
    taxableValue: r2(sum('txval')),
    igst: r2(sum('igst')),
    cgst: r2(sum('cgst')),
    sgst: r2(sum('sgst')),
    cess: r2(sum('cess')),
    invoiceValue: r2(num(inv.val)),
    // The portal's itcavl: Y available, N not, T temporarily; only N blocks the credit
    itcAvailable: str(inv.itcavl).toUpperCase() !== 'N',
  };
}

/** A row already in the import's own shape (a flat JSON a person or another tool prepared). */
function flatRow(r: Record<string, unknown>): Gstr2bRow {
  const name = str(r.supplierName);
  return {
    supplierGstin: str(r.supplierGstin).toUpperCase(),
    ...(name ? { supplierName: name.slice(0, 200) } : {}),
    invoiceNo: str(r.invoiceNo),
    invoiceDate: portalDate(r.invoiceDate) ?? '',
    taxableValue: r2(num(r.taxableValue)),
    igst: r2(num(r.igst)),
    cgst: r2(num(r.cgst)),
    sgst: r2(num(r.sgst)),
    cess: r2(num(r.cess)),
    invoiceValue: r2(num(r.invoiceValue)),
    itcAvailable: r.itcAvailable === false ? false : true,
  };
}

/**
 * Reads a GSTR-2B file: the portal's JSON download (`data.docdata.b2b[].inv[]`, rate lines added per invoice), or a flat JSON
 * of rows in the import's shape (an array, or `{ period?, rows }`). Credit notes, amendments, ISD and import rows are counted
 * and left out (the service matches invoices only). Throws an Error in words when the file is not one of these.
 */
export function readGstr2bFile(text: string): Gstr2bFile {
  let json: unknown;
  try {
    json = JSON.parse(text.startsWith(BOM) ? text.slice(BOM.length) : text);
  } catch {
    throw new Error('This is not a JSON file. On the GST portal open Returns > GSTR-2B, choose the month and download the JSON (not the Excel).');
  }
  const out: Gstr2bFile = { rows: [], period: null, gstin: null, skipped: {}, refused: [], totals: { taxable: 0, tax: 0, value: 0, itcBlocked: 0 } };
  let candidates: Gstr2bRow[] = [];
  const root = obj(json);
  const data = obj(root?.data) ?? root;
  const docdata = obj(data?.docdata);
  if (docdata) {
    out.period = portalPeriod(data?.rtnprd);
    out.gstin = str(data?.gstin) || null;
    for (const s of Array.isArray(docdata.b2b) ? docdata.b2b : []) {
      const supplier = obj(s);
      if (!supplier) continue;
      for (const i of Array.isArray(supplier.inv) ? supplier.inv : []) {
        const inv = obj(i);
        if (inv) candidates.push(portalInvoice(supplier, inv));
      }
    }
    for (const section of SKIPPED_SECTIONS) {
      const list = docdata[section];
      if (!Array.isArray(list)) continue;
      // Each entry is a supplier with its documents (inv, nt, doclist or boe); a supplier-less list counts its entries
      const count = list.reduce((n: number, e: unknown) => {
        const o = obj(e);
        const docs = o ? (['inv', 'nt', 'doclist', 'boe'] as const).map((k) => o[k]).find(Array.isArray) : undefined;
        return n + (docs ? docs.length : 1);
      }, 0);
      if (count) out.skipped[section] = count;
    }
  } else if (Array.isArray(json) || Array.isArray(root?.rows)) {
    const list = (Array.isArray(json) ? json : (root!.rows as unknown[])).map(obj).filter((x): x is Record<string, unknown> => !!x);
    candidates = list.map(flatRow);
    out.period = portalPeriod(root?.period);
  } else {
    throw new Error('This JSON is not a GSTR-2B file: it has no invoices (data.docdata.b2b) and no rows. Download the GSTR-2B JSON from the GST portal.');
  }
  candidates.forEach((row, i) => {
    const why = checkRow(row);
    if (why) {
      if (out.refused.length < 20) out.refused.push(`${row.invoiceNo || `Invoice ${i + 1}`}${row.supplierGstin ? ` (${row.supplierGstin})` : ''}: ${why}`);
      return;
    }
    out.rows.push(row);
    const tax = row.igst + row.cgst + row.sgst + (row.cess ?? 0);
    out.totals.taxable = r2(out.totals.taxable + row.taxableValue);
    out.totals.tax = r2(out.totals.tax + tax);
    out.totals.value = r2(out.totals.value + row.invoiceValue);
    if (row.itcAvailable === false) out.totals.itcBlocked = r2(out.totals.itcBlocked + tax);
  });
  if (candidates.length - out.rows.length > out.refused.length) out.refused.push(`and ${candidates.length - out.rows.length - out.refused.length} more`);
  return out;
}

// ---------------------------------------------------------------- the register's filters

export type StatutoryTab = 'einvoices' | 'eway' | 'queue';
export const STATUTORY_TABS: readonly StatutoryTab[] = ['einvoices', 'eway', 'queue'];
export const isStatutoryTab = (v: string | null): v is StatutoryTab => !!v && (STATUTORY_TABS as readonly string[]).includes(v);

export const EINVOICE_STATUSES = ['PENDING_RETRY', 'GENERATED', 'DEAD_LETTER', 'CANCELLED', 'NOT_APPLICABLE'] as const;
export const EWAY_STATUSES = ['PENDING_RETRY', 'PART_A', 'ACTIVE', 'EXPIRED', 'DEAD_LETTER', 'CANCELLED'] as const;
export const QUEUE_STATUSES = ['PENDING_RETRY', 'DEAD_LETTER'] as const;
export const CHANNELS = ['INSTITUTIONAL', 'RETAIL', 'LULU'] as const;

/** The value of a filter only when the list knows it, else '' (a hand-typed address never sends what the service refuses). */
export const knownValue = (value: string | null, known: readonly string[]) => (value && known.includes(value) ? value : '');

/** The register's view in the address bar: `?tab=eway&status=ACTIVE&from=2026-11-01&to=2026-11-26&vfrom=&vto=&queue=eway`. */
export interface StatutoryView {
  tab: StatutoryTab;
  /** Which retry queue the queue tab shows. */
  queue: 'einvoice' | 'eway';
  status: string;
  channel: string;
  from: string;
  to: string;
  validFrom: string;
  validTo: string;
}

const day = (v: string | null) => (v && ISO_DATE.test(v) ? v : '');

/** The view from the address, every unknown value dropped; `first` is the tab to open when none (or one not offered) is named. */
export function statutoryViewOf(params: URLSearchParams, first: StatutoryTab = 'einvoices'): StatutoryView {
  const tab = isStatutoryTab(params.get('tab')) ? (params.get('tab') as StatutoryTab) : first;
  const statuses = tab === 'einvoices' ? EINVOICE_STATUSES : tab === 'eway' ? EWAY_STATUSES : QUEUE_STATUSES;
  return {
    tab,
    queue: params.get('queue') === 'eway' ? 'eway' : 'einvoice',
    status: knownValue(params.get('status'), statuses),
    channel: knownValue(params.get('channel'), CHANNELS),
    from: day(params.get('from')),
    to: day(params.get('to')),
    validFrom: tab === 'eway' ? day(params.get('vfrom')) : '',
    validTo: tab === 'eway' ? day(params.get('vto')) : '',
  };
}

/** The address after one change: '' removes the value; another tab drops the filters that belong to the old one. */
export function withStatutoryParam(params: URLSearchParams, key: 'tab' | 'queue' | 'status' | 'channel' | 'from' | 'to' | 'vfrom' | 'vto', value: string): URLSearchParams {
  const next = new URLSearchParams(params);
  if (key === 'tab' || key === 'queue') {
    next.delete('status');
    if (key === 'tab') {
      next.delete('vfrom');
      next.delete('vto');
      next.delete('queue');
    }
  }
  if (value) next.set(key, value);
  else next.delete(key);
  return next;
}

/** Are any of the view's filters in force (the empty state then offers to clear them)? */
export const statutoryFiltered = (v: StatutoryView, search: string) => !!(v.status || v.channel || v.from || v.to || v.validFrom || v.validTo || search.trim());
