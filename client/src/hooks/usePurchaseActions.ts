// The purchase desk's writes, on the live API (Stage 4). A screen calls `purchase.savePo(body, actorId)` and reads the
// answer in a shape it already knows (PurchaseActions, domain/answers.ts). A body keeps only the fields the service takes
// (it refuses any other), the answer is adapted (api/procurementViews.ts) and the live queries of what it changed are refreshed after the
// write. The godown's inspection is not here: it waits in the phone outbox (store/outbox.ts, api/inventoryLive.ts).
import { useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import type { ArrivalBody, BillBody, CostRule, PaymentBody, SavePoBody, SupplierBody } from '../api/procurement';
import { toBillView, toGrnView, toPaymentView, toPoView, toSupplierView } from '../api/procurementViews';
import type { PurchaseActions } from '../domain/answers';
import type { ReceiveIncomingForm } from '../domain/intercompany';
import type { OpeningNow } from '../domain/purchase';
import type { GrnArrivalInput, PoInput, PurchaseBillInput, SupplierInput, SupplierPaymentInput } from '../domain/schemas';
import { liveRefresh, type LiveRefresh, type LiveScope } from './liveCache';
import { useLookupsLoader, type NamedLoader } from './useApi';

export type { PurchaseActions };

const loadLive = () => import('../api/billingLive');
type Live = Awaited<ReturnType<typeof loadLive>>;

/** Text the service trims to null: left out when blank. */
const opt = (s: string | null | undefined) => (s?.trim() ? s.trim() : undefined);

/** `previous` is the opening balance as the supplier has it now: an edit sends it only when it changed (a paid opening bill refuses any change). */
export function supplierBody(f: SupplierInput, previous?: OpeningNow): SupplierBody {
  const balance = f.openingBalance ?? 0;
  const changed = !previous || previous.openingBalance !== balance || (previous.openingAsOf || '') !== (f.openingAsOf ?? '');
  return {
    name: f.name.trim(),
    gstin: f.gstin.trim().toUpperCase(),
    address: f.address.trim(),
    city: f.city.trim(),
    phone: f.phone.trim(),
    email: f.email.trim(),
    paymentTermsDays: f.paymentTermsDays,
    ...(changed ? { openingBalance: balance, ...(f.openingAsOf ? { openingAsOf: f.openingAsOf } : {}) } : {}),
    // 0.1.0 (M4): what the form holds, blank cleared; what it leaves out stays as it is
    ...(f.tallyName !== undefined ? { tallyName: opt(f.tallyName) ?? null } : {}),
    ...(f.bankName !== undefined ? { bankName: opt(f.bankName) ?? null } : {}),
    ...(f.bankAccountNo !== undefined ? { bankAccountNo: opt(f.bankAccountNo) ?? null } : {}),
    ...(f.bankIfsc !== undefined ? { bankIfsc: opt(f.bankIfsc)?.toUpperCase() ?? null } : {}),
    ...(f.bankBranch !== undefined ? { bankBranch: opt(f.bankBranch) ?? null } : {}),
    ...(f.sisterCompany !== undefined ? { sisterCompany: f.sisterCompany } : {}),
  };
}

export const poBody = (f: PoInput): SavePoBody => ({
  ...(f.poId ? { poId: f.poId } : {}),
  supplierId: f.supplierId,
  godownId: f.godownId,
  expectedDate: f.expectedDate,
  ...(opt(f.notes) ? { notes: opt(f.notes) } : {}),
  lines: f.lines.map((l) => ({ itemId: l.itemId, qty: l.qty, rate: l.rate, ...(l.gstRate != null ? { gstRate: l.gstRate } : {}) })),
});

export const arrivalBody = (f: GrnArrivalInput): ArrivalBody => ({
  poId: f.poId,
  supplierDocNo: f.supplierDocNo.trim(),
  supplierDocDate: f.supplierDocDate,
  ...(opt(f.vehicleNo) ? { vehicleNo: opt(f.vehicleNo) } : {}),
  ...(opt(f.notes) ? { notes: opt(f.notes) } : {}),
  assignedTo: f.assignedTo,
  // A line at 0 is dropped by the service anyway; leaving it out keeps the body to what arrived
  lines: f.lines.filter((l) => l.qty > 0).map((l) => ({ poLineId: l.poLineId, qty: l.qty })),
});

/** A bill as the form fills it, with each asked line's cost rule (S3 A6; domain/costRule.ts withCostRules). */
export type BillInput = Omit<PurchaseBillInput, 'lines'> & { lines: (PurchaseBillInput['lines'][number] & { costRule?: CostRule; costRuleReason?: string })[] };

/** The bill as the service takes it: the cost rule only on the lines that carry one, the reason only beside a rule. */
export const billBody = (f: BillInput): BillBody => ({
  supplierId: f.supplierId,
  supplierBillNo: f.supplierBillNo.trim(),
  billDate: f.billDate,
  grnIds: f.grnIds,
  lines: f.lines.map((l) => ({
    poLineId: l.poLineId,
    qty: l.qty,
    rate: l.rate,
    gstRate: l.gstRate,
    ...(l.costRule ? { costRule: l.costRule } : {}),
    ...(l.costRule && l.costRule !== 'AVERAGE' && l.costRuleReason?.trim() ? { costRuleReason: l.costRuleReason.trim() } : {}),
  })),
  ...(f.supplierTotal != null ? { supplierTotal: f.supplierTotal } : {}),
  ...(opt(f.note) ? { note: opt(f.note) } : {}),
});

/** CASH sends no reference (the service ignores it); the bank and cheque date belong to a cheque only. */
export const paymentBody = (f: SupplierPaymentInput): PaymentBody => ({
  supplierId: f.supplierId,
  mode: f.mode,
  amount: f.amount,
  ...(f.mode !== 'CASH' && opt(f.reference) ? { reference: opt(f.reference) } : {}),
  ...(f.mode === 'CHEQUE' && opt(f.bankName) ? { bankName: opt(f.bankName) } : {}),
  ...(f.mode === 'CHEQUE' && f.chequeDate ? { chequeDate: f.chequeDate } : {}),
  allocation: f.allocation,
  ...(f.allocation === 'SELECTED' ? { billIds: f.billIds ?? [] } : {}),
  ...(opt(f.note) ? { note: opt(f.note) } : {}),
});

// What each purchase write changes (liveCache.ts, 0.2.0 step 5-20a C3); never every live query, and the supplier directory only
// when a supplier itself is saved
const SUPPLIER: readonly LiveScope[] = ['suppliers'];
const PURCHASE: readonly LiveScope[] = ['purchases'];
const BILL: readonly LiveScope[] = ['supplierBills', 'purchases'];
const PAYMENT: readonly LiveScope[] = ['supplierPayments'];

function liveActions(named: NamedLoader, refresh: LiveRefresh): PurchaseActions {
  /** Runs a live write, then refreshes the live queries of the scopes it changed. */
  const write = async <T>(scopes: readonly LiveScope[], run: (b: Live) => Promise<T>): Promise<T> => {
    const result = await run(await loadLive());
    refresh(scopes);
    return result;
  };
  return {
    createSupplier: (body: unknown, _actorId: string) => write(SUPPLIER, async (b) => toSupplierView(await b.createSupplier(supplierBody(body as SupplierInput)))),
    updateSupplier: (id: string, body: unknown, _actorId: string, previous?: OpeningNow) =>
      write(SUPPLIER, async (b) => toSupplierView(await b.updateSupplier(id, supplierBody(body as SupplierInput, previous)))),
    savePo: (body: unknown, _actorId: string) => write(PURCHASE, async (b) => named(await b.savePo(poBody(body as PoInput)), toPoView)),
    submitPo: (id: string, _actorId: string) => write(PURCHASE, async (b) => named(await b.submitPo(id), toPoView)),
    approvePo: (id: string, note: string, _actorId: string) => write(PURCHASE, async (b) => named(await b.approvePo(id, note), toPoView)),
    rejectPo: (id: string, note: string, _actorId: string) => write(PURCHASE, async (b) => named(await b.rejectPo(id, note), toPoView)),
    sendPo: (id: string, _actorId: string) => write(PURCHASE, async (b) => named(await b.sendPo(id), toPoView)),
    cancelPo: (id: string, note: string, _actorId: string) => write(PURCHASE, async (b) => named(await b.cancelPo(id, note), toPoView)),
    shortClosePo: (id: string, note: string, _actorId: string) => write(PURCHASE, async (b) => named(await b.shortClosePo(id, note), toPoView)),
    recordArrival: (body: unknown, _actorId: string) => write(PURCHASE, async (b) => named(await b.recordArrival(arrivalBody(body as GrnArrivalInput)), toGrnView)),
    reassignGrn: (id: string, assignedTo: string, _actorId: string) => write(PURCHASE, async (b) => named(await b.reassignGrn(id, assignedTo), toGrnView)),
    receiveIncoming: (id: string, input: ReceiveIncomingForm, _actorId: string) =>
      write(PURCHASE, async (b) => {
        const items = input.items.flatMap((i) => (i.lineId ? [{ lineId: i.lineId, itemId: i.itemId }] : []));
        const r = await b.receiveIncoming(id, { godownId: input.godownId, assignedTo: input.assignedTo, ...(items.length ? { items } : {}) });
        return { poId: r.createdPoId, grnId: r.createdGrnId ?? '', grnNo: r.grnNo ?? '' };
      }),
    billIncoming: (id: string, note: string | undefined, _actorId: string) => write(BILL, async (b) => named(await b.billIncoming(id, note), toBillView)),
    enterBill: (body: unknown, _actorId: string) => write(BILL, async (b) => named(await b.createBill(billBody(body as BillInput)), toBillView)),
    acceptBill: (id: string, note: string, _actorId: string) => write(BILL, async (b) => named(await b.acceptBillDifference(id, note), toBillView)),
    cancelBill: (id: string, note: string, _actorId: string) => write(BILL, async (b) => named(await b.cancelBill(id, note), toBillView)),
    paySupplier: (body: unknown, _actorId: string, requestKey: string) => write(PAYMENT, async (b) => named(await b.recordPayment(paymentBody(body as SupplierPaymentInput), requestKey), toPaymentView)),
  };
}

/** The purchase desk's writes for the desk on screen (the supervisor's approvals use the same). */
export function usePurchaseActions(): PurchaseActions {
  // The names are read when a write answers, by id for what it names (useLookupsLoader), not when the screen opens
  const named = useLookupsLoader();
  const qc = useQueryClient();
  return useMemo(() => liveActions(named, liveRefresh(qc)), [named, qc]);
}
