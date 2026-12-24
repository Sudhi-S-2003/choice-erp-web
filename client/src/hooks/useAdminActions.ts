// The supervisor desk's writes, on the live API (Stage 6). Each answers in the narrow shape the screens read (typed
// below, no casts). A body keeps only the fields the service takes; decisions that take an idempotency key get one per
// click. The person is the session's: the `actorId` the screens pass is not sent.
import { useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { decisionKey, type ApiCountApproval, type ScheduleBody } from '../api/approvals';
import type { CashListBody, CompanyBody, ComplianceSettingsBody, GodownBody, PriceRulesBody } from '../api/settings';
import type { ApiOpeningPreview, OpeningKind } from '../api/opening';
import { toPricePreview } from '../api/adminViews';
import { useSession } from '../auth/session';
import { saveFile } from '../lib/csv';
import type { PriceImportPreview } from '../domain/pricing';
import type { AllowanceGrant } from '../domain/creditAllowance';
import { COMPANY_FIELDS } from '../domain/company';
import type { Company, CompanyCode, ListLevel } from '../types';
import { OPEN_BOOK_PROFILE } from './useApi';
import { invalidateLive, liveRefresh, type LiveRefresh, type LiveScope } from './liveCache';
import type { ResumeTarget } from '../api/jobs';

const loadLive = () => import('../api/billingLive');
type Live = Awaited<ReturnType<typeof loadLive>>;

/** What a screen reads back from each write. */
export interface AdminActions {
  /** With `allowance` (release 0.1.0, S2) the customer is also given the supervisor's allowance; the answer names it. */
  approveCredit: (orderId: string, note: string, actorId: string, allowance?: AllowanceGrant) => Promise<{ status: string; creditAllowance: { label: string } | null }>;
  rejectCredit: (orderId: string, note: string, actorId: string) => Promise<{ status: string }>;
  approvePrice: (orderId: string, note: string, actorId: string) => Promise<{ status: string }>;
  rejectPrice: (orderId: string, note: string, actorId: string) => Promise<{ status: string }>;
  approveCreditNote: (id: string, note: string, actorId: string) => Promise<{ cnNo: string | null }>;
  rejectCreditNote: (id: string, note: string, actorId: string) => Promise<unknown>;
  approvePetty: (id: string, note: string, actorId: string) => Promise<{ voucherNo?: string | null }>;
  rejectPetty: (id: string, note: string, actorId: string) => Promise<{ voucherNo?: string | null }>;
  approveStockDoc: (id: string, note: string, actorId: string) => Promise<{ docNo?: string | null }>;
  rejectStockDoc: (id: string, note: string, actorId: string) => Promise<{ docNo?: string | null }>;
  acknowledgeReturnFlag: (inspectionId: string, note: string, actorId: string) => Promise<unknown>;
  approveCount: (id: string, note: string, actorId: string) => Promise<ApiCountApproval>;
  rejectCount: (id: string, note: string, actorId: string) => Promise<unknown>;
  createCountSchedule: (body: unknown, actorId: string) => Promise<{ name: string; nextDue: string }>;
  updateCountSchedule: (id: string, body: unknown, actorId: string) => Promise<{ name: string; nextDue: string }>;
  setCountScheduleActive: (id: string, active: boolean, actorId: string) => Promise<unknown>;
  updateCompany: (id: string, body: unknown, actorId: string, current?: Company) => Promise<unknown>;
  updateNumbering: (body: Record<string, number>, actorId: string, company?: CompanyCode) => Promise<unknown>;
  updateSettings: (body: Record<string, unknown>, actorId: string) => Promise<unknown>;
  createGodown: (body: unknown, actorId: string) => Promise<{ name: string }>;
  updateGodown: (id: string, body: unknown, actorId: string) => Promise<{ name: string }>;
  setGodownActive: (id: string, active: boolean, actorId: string) => Promise<unknown>;
  moveGodown: (id: string, to: CompanyCode, actorId: string) => Promise<unknown>;
  setListPrice: (body: { itemId: string; level: ListLevel; price: number; effectiveFrom: string; reason: string }, actorId: string) => Promise<{ newPrice: number | null; effectiveFrom: string | null }>;
  cancelScheduledPrice: (body: { itemId: string; level: ListLevel; effectiveFrom: string }, actorId: string) => Promise<unknown>;
  exportPriceCsv: () => Promise<string>;
  priceSampleCsv: () => Promise<string>;
  previewPriceCsv: (text: string) => Promise<PriceImportPreview>;
  importPriceCsv: (text: string, reason: string, actorId: string) => Promise<{ changes: number; items: number }>;
  setOwnerStaff: (ownerId: string, staffUserId: string | null, actorId: string) => Promise<{ staffUserId: string | null }>;
  // Stage 9 (no actorId: the service reads the person from the session)
  saveBank: (body: CashListBody) => Promise<{ name: string; active: boolean }>;
  saveExpenseHead: (body: CashListBody) => Promise<{ name: string; active: boolean }>;
  confirmWmLink: (itemId: string) => Promise<{ name: string }>;
  unlinkWm: (itemId: string, reason: string) => Promise<{ name: string }>;
  linkWm: (wmItemId: string, targetItemId: string) => Promise<{ name: string }>;
  setItemDormant: (itemId: string, dormant: boolean, reason?: string) => Promise<{ dormant: boolean }>;
  /** Saves the kind's sample CSV in the browser; answers its file name. */
  downloadOpeningSample: (kind: OpeningKind) => Promise<{ fileName: string }>;
  previewOpening: (kind: OpeningKind, csv: string) => Promise<ApiOpeningPreview>;
  postOpening: (kind: OpeningKind, csv: string, importId: string | null, replace: boolean) => Promise<{ posted: number }>;
  markGoLive: () => Promise<unknown>;
}

/** The numbering screen names the invoice series by channel; the service by company (CW in CTL, FW in FS ...). */
const SERIES_KEY: Record<CompanyCode, Record<string, string>> = {
  CTL: { INST: 'CW', RET: 'CR', LULU: 'CLU' },
  FS: { INST: 'FW', RET: 'FR', LULU: 'FLU' },
};
export const numberingBody = (body: Record<string, number>, company: CompanyCode) => Object.fromEntries(Object.entries(body).map(([k, v]) => [SERIES_KEY[company][k] ?? k, v]));
/** The screen's series (INST, RET, LULU, CN) for the service's key in a refusal (CW in CTL is INST ...): numberingBody turned round. */
export const screenSeriesKey = (serviceKey: string, company: string | null) =>
  Object.entries(SERIES_KEY[(company ?? '') as CompanyCode] ?? {}).find(([, v]) => v === serviceKey)?.[0] ?? serviceKey;

/** Only the company fields that changed (the service refuses a masked value sent back unchanged as a change). */
export function companyBody(form: Partial<Record<(typeof COMPANY_FIELDS)[number], string>>, current?: Company): CompanyBody {
  const out: Record<string, string> = {};
  for (const k of COMPANY_FIELDS) {
    const v = form[k];
    if (v === undefined) continue;
    if (current && (current[k] ?? '') === v) continue;
    out[k] = v.trim();
  }
  return out as CompanyBody;
}

const COMPLIANCE_KEYS = ['creditWarnPct', 'overdueGraceDays', 'ewayThreshold', 'nearExpiryDays', 'rateAlertPct', 'changeFloat', 'poApprovalLimit', 'creditNoteLimit', 'pettyCashLimit', 'officeCashLedger', 'mdCashLedger', 'gstCallLimit'] as const;
const PRICE_KEYS = ['rateCutHoldPct', 'minMarginPct', 'discountLimitAmount', 'discountLimitPct', 'discountLedger', 'freightLedger'] as const;
/** The rules form split between the two services that keep them. */
export function settingsBodies(body: Record<string, unknown>): { compliance: ComplianceSettingsBody; prices: PriceRulesBody } {
  const pick = (keys: readonly string[]) => Object.fromEntries(keys.filter((k) => body[k] !== undefined && body[k] !== '').map((k) => [k, body[k]]));
  return { compliance: pick(COMPLIANCE_KEYS) as ComplianceSettingsBody, prices: pick(PRICE_KEYS) as PriceRulesBody };
}

/** The schedule form as the service takes it: items only for an ITEMS count, a group only for a GROUP count. */
export function scheduleBody(f: ScheduleBody): ScheduleBody {
  return {
    name: f.name.trim(),
    godownId: f.godownId,
    scope: f.scope,
    ...(f.scope === 'ITEMS' ? { itemIds: f.itemIds ?? [] } : {}),
    ...(f.scope === 'GROUP' && f.groupId ? { groupId: f.groupId } : {}),
    frequency: f.frequency,
    startDate: f.startDate,
    assignedTo: f.assignedTo,
  };
}

const apiLevel = (l: ListLevel) => l;

const BOOKS: readonly CompanyCode[] = ['CTL', 'FS'];
/** The open book (auth/session), for a write that names it. The desks open only once one is chosen. */
function openBook(company: string | null): CompanyCode {
  const book = BOOKS.find((c) => c === company);
  if (!book) throw new Error('Choose a book first.');
  return book;
}

// What each supervisor write changes (liveCache.ts, 0.2.0 step 5-20a C3). A decision refreshes its document and what follows from
// it; a master (godowns, list prices, items, owners, the cash lists, the settings) its own scope. Never every live query
const ORDER: readonly LiveScope[] = ['orders'];
const CREDIT_ALLOWANCE: readonly LiveScope[] = ['orders', 'allowances'];
const CREDIT_NOTE: readonly LiveScope[] = ['creditNotes'];
const OFFICE_CASH: readonly LiveScope[] = ['officeCash'];
const STOCK_DOC: readonly LiveScope[] = ['stockDocs'];
const STOCK_DOC_STOCK: readonly LiveScope[] = ['stockDocs', 'stock'];
const RETURN: readonly LiveScope[] = ['returns'];
const COUNT: readonly LiveScope[] = ['counts'];
const COUNT_STOCK: readonly LiveScope[] = ['counts', 'stock'];
/** The company profile: the settings' scope, and the seller block too (OPEN_BOOK_PROFILE, outside LIVE). */
const COMPANY: readonly LiveScope[] = ['settings'];
const SETTINGS: readonly LiveScope[] = ['settings'];
const GODOWN: readonly LiveScope[] = ['godowns'];
const LIST_PRICE: readonly LiveScope[] = ['listPrices'];
const OWNER: readonly LiveScope[] = ['owners'];
const CASH_LIST: readonly LiveScope[] = ['cashLists'];
/** A World Market link or an item put to sleep: the item master's own scope. */
const ITEM: readonly LiveScope[] = ['items'];
const OPENING: readonly LiveScope[] = ['opening'];
/** Opening balances posted: the opening status, and what each kind opens (stock, customers' bills, suppliers' bills, cash and bank). */
const OPENING_POSTED: Record<OpeningKind, readonly LiveScope[]> = {
  STOCK: ['opening', 'stock'],
  CUSTOMER_BILLS: ['opening', 'invoices'],
  SUPPLIER_BILLS: ['opening', 'supplierBills'],
  CASH_BANK: ['opening', 'officeCash', 'counter'],
};

function liveActions(refresh: LiveRefresh, refreshProfile: () => void, company: string | null): AdminActions {
  const write = async <T>(scopes: readonly LiveScope[], run: (b: Live) => Promise<T>): Promise<T> => {
    const result = await run(await loadLive());
    refresh(scopes);
    return result;
  };
  return {
    approveCredit: (id, note, _actorId, allowance) => write(allowance ? CREDIT_ALLOWANCE : ORDER, (b) => b.approveCredit(id, note, allowance)),
    rejectCredit: (id, note) => write(ORDER, (b) => b.rejectCredit(id, note)),
    approvePrice: (id, note) => write(ORDER, (b) => b.approvePrice(id, note)),
    rejectPrice: (id, note) => write(ORDER, (b) => b.rejectPrice(id, note)),
    approveCreditNote: (id, note) => write(CREDIT_NOTE, async (b) => ({ cnNo: (await b.approveCreditNote(id, note, decisionKey('cn-ok', id))).cnNo ?? null })),
    rejectCreditNote: (id, note) => write(CREDIT_NOTE, (b) => b.rejectCreditNote(id, note, decisionKey('cn-no', id))),
    approvePetty: (id, note) => write(OFFICE_CASH, (b) => b.approvePetty(id, note, decisionKey('pcv-ok', id))),
    rejectPetty: (id, note) => write(OFFICE_CASH, (b) => b.rejectPetty(id, note, decisionKey('pcv-no', id))),
    approveStockDoc: (id, note) => write(STOCK_DOC_STOCK, (b) => b.approveStockDoc(id, note, decisionKey('doc-ok', id))),
    rejectStockDoc: (id, note) => write(STOCK_DOC, (b) => b.rejectStockDoc(id, note, decisionKey('doc-no', id))),
    acknowledgeReturnFlag: (inspectionId, note) => write(RETURN, (b) => b.acknowledgeReturnFlag(inspectionId, note, decisionKey('ack', inspectionId))),
    approveCount: (id, note) => write(COUNT_STOCK, (b) => b.approveCount(id, note)),
    rejectCount: (id, note) => write(COUNT, (b) => b.rejectCount(id, note)),
    createCountSchedule: (body) => write(COUNT, (b) => b.createSchedule(scheduleBody(body as ScheduleBody))),
    updateCountSchedule: (id, body) =>
      write(COUNT, (b) => {
        const f = body as ScheduleBody & { nextDue: string };
        // The godown stays: the route takes none
        const change: Partial<ScheduleBody> = scheduleBody(f);
        delete change.godownId;
        return b.updateSchedule(id, { ...(change as Omit<ScheduleBody, 'godownId'>), nextDue: f.nextDue });
      }),
    setCountScheduleActive: (id, active) => write(COUNT, (b) => b.setScheduleActive(id, active)),
    updateCompany: async (id, body, _actorId, current) => {
      const r = await write(COMPANY, (b) => b.updateCompany(id, current?.code ?? openBook(company), companyBody(body as Partial<Record<(typeof COMPANY_FIELDS)[number], string>>, current)));
      refreshProfile();
      return r;
    },
    updateNumbering: (body, _actorId, code) => write(SETTINGS, (b) => b.updateNumbering(numberingBody(body, code ?? openBook(company)))),
    updateSettings: (body) =>
      write(SETTINGS, async (b) => {
        const { compliance, prices } = settingsBodies(body);
        if (Object.keys(compliance).length) await b.updateComplianceSettings(compliance);
        if (Object.keys(prices).length) await b.updatePriceRules(prices);
        return null;
      }),
    createGodown: (body) => write(GODOWN, (b) => b.createGodown(body as GodownBody)),
    updateGodown: (id, body) => write(GODOWN, (b) => b.updateGodown(id, body as GodownBody)),
    setGodownActive: (id, active) => write(GODOWN, (b) => b.updateGodown(id, { isActive: active })),
    moveGodown: (id, to) => write(GODOWN, (b) => b.moveGodown(id, to)),
    setListPrice: (body) =>
      write(LIST_PRICE, async (b) => {
        const r = await b.setListPrice(body.itemId, { level: apiLevel(body.level), price: body.price, effectiveFrom: body.effectiveFrom, reason: body.reason.trim() });
        return { newPrice: r.newPrice, effectiveFrom: r.effectiveFrom ?? body.effectiveFrom };
      }),
    cancelScheduledPrice: (body) => write(LIST_PRICE, (b) => b.cancelScheduledPrice(body.itemId, apiLevel(body.level), body.effectiveFrom)),
    exportPriceCsv: async () => (await loadLive()).exportPriceCsv(),
    priceSampleCsv: async () => (await loadLive()).priceSampleCsv(),
    previewPriceCsv: async (text) => toPricePreview(await (await loadLive()).previewPriceCsv(text)),
    importPriceCsv: (text, reason) => write(LIST_PRICE, (b) => b.importPriceCsv(text, reason)),
    // The screen offers these only once a customer is chosen
    setOwnerStaff: (ownerId, staffUserId) => write(OWNER, async (b) => ({ staffUserId: (await b.setOwnerStaff(ownerId, staffUserId)).staffUserId ?? null })),
    saveBank: (body) => write(CASH_LIST, (b) => b.saveBank(body)),
    saveExpenseHead: (body) => write(CASH_LIST, (b) => b.saveExpenseHead(body)),
    confirmWmLink: (itemId) => write(ITEM, (b) => b.confirmWmLink(itemId)),
    unlinkWm: (itemId, reason) => write(ITEM, (b) => b.unlinkWm(itemId, reason)),
    linkWm: (wmItemId, targetItemId) => write(ITEM, (b) => b.linkWm(wmItemId, targetItemId)),
    setItemDormant: (itemId, dormant, reason) => write(ITEM, (b) => b.setItemDormant(itemId, dormant, reason)),
    downloadOpeningSample: async (kind) => {
      const { blob, fileName } = await (await loadLive()).downloadOpeningSample(kind);
      const name = fileName ?? `opening-${kind.toLowerCase().replace(/_/g, '-')}-sample.csv`;
      saveFile(name, blob);
      return { fileName: name };
    },
    // Nothing to refresh: a check posts nothing (stock keeps the file for the confirm)
    previewOpening: async (kind, csv) => (await loadLive()).previewOpening(kind, csv),
    postOpening: (kind, csv, importId, replace) => write(OPENING_POSTED[kind], (b) => b.postOpening(kind, csv, importId, replace)),
    markGoLive: () => write(OPENING, (b) => b.markGoLive()),
  };
}

/** The supervisor desk's writes for the book open in the session. */
export function useAdminActions(): AdminActions {
  const qc = useQueryClient();
  const company = useSession((s) => s.activeCompany);
  // The seller block too, after a write of the company master only (updateCompany)
  return useMemo(() => liveActions(liveRefresh(qc), () => void qc.invalidateQueries({ queryKey: [OPEN_BOOK_PROFILE] }), company), [qc, company]);
}

// ---------------------------------------------------------------- release 0.1.0, step 3: the rate-change log and the jobs page

const loadRates = () => import('../api/inventoryRates');
const loadJobs = () => import('../api/jobs');

/**
 * Supervisor > Rate changes' write: mark entries seen (POST /inventory/rate-changes/seen, pricing:rate_changes_ack), by their
 * ids or every unseen one up to an instant. It refreshes only the log and the menu's unseen count (hooks/liveCache.ts).
 */
export function useRateChangeActions() {
  const qc = useQueryClient();
  return useMemo(
    () => ({
      markSeen: async (body: { ids: string[] } | { upTo: string }) => {
        const r = await (await loadRates()).markRateChangesSeen(body);
        void invalidateLive(qc, 'rateChanges');
        return r;
      },
    }),
    [qc],
  );
}

/** Supervisor > Jobs' write: resume one parked cursor, chunk, broadcast or notice; refreshes the status reads only. */
export function useJobActions() {
  const qc = useQueryClient();
  return useMemo(
    () => ({
      resume: async (target: ResumeTarget) => {
        try {
          await (await loadJobs()).resumeParked(target);
        } finally {
          // Resumed, or refused as no longer parked or gone: either way the status on screen is out of date
          void invalidateLive(qc, 'jobs');
        }
      },
    }),
    [qc],
  );
}
