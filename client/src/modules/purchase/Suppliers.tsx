// E: supplier master — GSTIN (check digit, state code → IGST when inter-state), contact, payment terms
// and the opening payable carried from Tally — with each supplier's payable and overdue.
// Review 19 Nov 2026 (U7): the list pages on the server (GET /purchase/suppliers with its `search` on name, code and GSTIN)
// and, since the 19 Nov 2026 update, its payables filters too (`overdue`, `hasPayables`, `interState`). A service older than that
// refuses them: the filter then says it comes with the update instead of showing an empty list.
// 0.1.0 (M4): deactivated suppliers on request, the suppliers' CSV, and the Tally name, bank details and sister mark on the form.
// 27 Nov 2026: the filters live in the address (?q=, ?payables=, ?all=1), so Back from a supplier's ledger keeps the view;
// "Show deactivated" is a checkbox (it was a Status dropdown of In use / With deactivated), and the count is under the bar.
// Payables stays one dropdown: the service takes one payables filter at a time (overdue, payable or inter-state).
import { ChevronRight, Download, Plus, Truck, Upload } from 'lucide-react';
import { useId, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { PageLoadingIndicator, SkeletonTable } from '../../components/LoadingStates';
import { LoadFailed, Notice } from '../../components/messages';
import { Pagination } from '../../components/Pagination';
import { SearchFilterBar } from '../../components/SearchFilterBar';
import { FilteredEmpty } from '../../components/FilteredEmpty';
import { flag, oneOf, text, useListFilters } from '../../hooks/useListFilters';
import { Badge, Button, ButtonKey, DateField, Dialog, EmptyState, ErrorBox, NumberInput, PageHeader, ResultsRegion, Select, Table, TableScroll, TBody, TD, TH, THead, TR, cx } from '../../components/ui';
import { VirtualList, blockSpacer, tableSpacer } from '../../components/VirtualList';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { useActor } from '../../hooks/useActor';
import { useAppMutation } from '../../hooks/useAppMutation';
import { useSettled } from '../../hooks/usePagedLists';
import { usePageState } from '../../hooks/usePager';
import { useSupplierPage } from '../../hooks/usePurchaseLists';
import { usePurchaseActions } from '../../hooks/usePurchaseActions';
import { useSupplierMasterActions } from '../../hooks/useSupplierMaster';
import { useSession } from '../../auth/session';
import { keyHint } from '../../keyboard/keys';
import { useKeys } from '../../keyboard/useKeys';
import { COMPANIES } from '../../real/companies';
import { csvFileName, downloadCsv } from '../../lib/csv';
import { countOf, formatINR } from '../../lib/format';
import { businessToday, formatBusinessDate } from '../../lib/time';
import { stateName } from '../../lib/gstStates';
import type { SupplierView } from '../../domain/payables';
import type { SupplierFilter } from '../../api/procurement';
import { supplierSchema } from '../../domain/schemas';
import { toast } from '../../store/toast';
import type { CompanyCode } from '../../types';
import { ImportSuppliers } from './SupplierImport';

type Standing = '' | SupplierFilter;
const NONE: SupplierView[] = [];
/** The empty state's words for each payables filter. */
const STANDING_EMPTY: Record<Exclude<Standing, ''>, string> = {
  OVERDUE: 'No supplier has a bill past its due date',
  PAYABLE: 'Nothing is payable to any supplier',
  IGST: 'No inter-state (IGST) supplier',
};

export default function Suppliers() {
  const navigate = useNavigate();
  const actor = useActor();
  const [adding, setAdding] = useState(false);
  const f = useListFilters({ q: text(), standing: oneOf(['OVERDUE', 'PAYABLE', 'IGST'] as const satisfies readonly SupplierFilter[], 'payables'), deactivated: flag('all') });
  const search = f.values.q;
  const standing: Standing = f.values.standing;
  const shown = f.values.deactivated;
  const [importing, setImporting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const master = useSupplierMasterActions();
  const tableBox = useRef<HTMLDivElement>(null);
  const cardBox = useRef<HTMLDivElement>(null);
  // The search goes to the server once typing pauses; another search or filter opens on page 1
  const settled = useSettled(search.trim());
  const filtered = standing !== '';
  const pages = usePageState(`${settled}|${standing}|${shown}`);
  const active = useSupplierPage({ page: pages.page, limit: pages.pageSize, search: settled, filter: standing || null, includeInactive: shown });
  const view = { rows: active.data?.rows ?? NONE, bar: { page: pages.page, pageSize: pages.pageSize, total: active.data?.total ?? 0, more: active.data?.capped, onPageChange: pages.setPage, onPageSizeChange: pages.setPageSize } };
  // An older purchase service does not know the payables filters yet
  const unsupported = active.data?.unsupported === true;
  const isLoading = active.isLoading;
  const refreshing = active.isFetching && !isLoading;
  const canManage = actor.heldCan(DESK_ACCESS.supplierManage);
  const canCsv = actor.heldCan(DESK_ACCESS.supplierCsv);
  const exportCsv = async () => {
    setExporting(true);
    try {
      const name = csvFileName('suppliers');
      downloadCsv(name, await master.exportCsv());
      toast.success(`${name} downloaded.`);
    } catch (e) {
      toast.error(e as Error);
    } finally {
      setExporting(false);
    }
  };
  // The list's permission (purchase:supplier_read) is one the ledger route accepts: every row opens
  const open = (s: SupplierView) => navigate(`/purchase/suppliers/${s.id}`);
  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Purchase"
        title="Suppliers"
        subtitle="Supplier master with payables. Open a supplier for the ledger, ageing and payments."
        actions={
          <>
            {canCsv && (
              <>
                <Button variant="secondary" busy={exporting} busyLabel="Exporting…" onClick={() => void exportCsv()}>
                  <Download className="h-4 w-4" /> Export CSV
                </Button>
                <Button variant="secondary" onClick={() => setImporting(true)}>
                  <Upload className="h-4 w-4" /> Import CSV
                </Button>
              </>
            )}
            {canManage && (
              <Button onClick={() => setAdding(true)}>
                <Plus className="h-4 w-4" /> Add supplier
              </Button>
            )}
          </>
        }
      />
      <SearchFilterBar
        onClear={f.clear}
        search={{ value: search, onChange: (v) => f.set('q', v), placeholder: 'Name, code or GSTIN', label: 'Search suppliers' }}
        filters={[
          {
            id: 'standing',
            label: 'Payables',
            value: standing,
            onChange: (v) => f.set('standing', v as Standing),
            allLabel: 'All suppliers',
            options: [
              { value: 'OVERDUE', label: 'Overdue' },
              { value: 'PAYABLE', label: 'Something payable' },
              { value: 'IGST', label: 'Inter-state (IGST)' },
            ],
          },
        ]}
        toggles={[{ id: 'deactivated', label: 'Show deactivated', value: shown, onChange: (v) => f.set('deactivated', v) }]}
        count={{ total: isLoading || unsupported ? null : active.data?.total, capped: active.data?.capped, noun: ['supplier', 'suppliers'] }}
        keysName="Suppliers"
      />
      {/* The results keep their place while the search or the filter changes: the filter bar never moves */}
      <ResultsRegion aria-busy={refreshing || undefined}>
        {unsupported ? (
          <Notice>The payables filters come with the next update of the purchase service. Until then pick All suppliers: each row shows its payable and overdue amounts.</Notice>
        ) : active.error && !active.data ? (
          <LoadFailed error={active.error} onRetry={active.refetch} what="the suppliers" />
        ) : isLoading ? (
          <SkeletonTable columns={8} rows={8} widths={[2, 1.6, 0.8, 0.8, 1.1, 1.1, 1, 0.3]} label="Loading suppliers…" />
        ) : view.rows.length === 0 ? (
          !settled && !filtered ? (
            <EmptyState
              icon={Truck}
              title="No suppliers yet"
              description="Add a supplier with their GSTIN and payment terms; purchase orders and bills are raised against them."
              {...(canManage ? { actionLabel: 'Add supplier', onAction: () => setAdding(true) } : {})}
            />
          ) : settled ? (
            <FilteredEmpty
              filtered
              noun="suppliers"
              onClear={f.clear}
              hint={filtered ? 'Search looks at the name and code, and at the whole GSTIN, among the suppliers the payables filter leaves. Check the spelling, or clear the filters.' : 'Search looks at the name and code, and at the whole GSTIN. Check the spelling, or clear the filters.'}
              empty={{ title: 'No supplier matches the search' }}
            />
          ) : (
            <EmptyState
              icon={Truck}
              title={standing ? STANDING_EMPTY[standing] : 'No supplier matches'}
              description="Pick All suppliers to see the whole list."
              actionLabel="Show all suppliers"
              onAction={() => f.set('standing', '')}
            />
          )
        ) : (
          <div className="relative">
            <PageLoadingIndicator active={refreshing} />
            {active.error && <LoadFailed error={active.error} onRetry={active.refetch} what="the latest suppliers" />}
            <div ref={cardBox} className="md:hidden">
              <ul aria-label="Suppliers">
                <VirtualList rows={view.rows} scrollRef={cardBox} estimate={124} getKey={(s) => s.id} spacer={blockSpacer}>
                  {(s, measure) => (
                    <li {...measure} className="pb-2">
                      <button type="button" onClick={() => open(s)} className="card block min-h-[48px] w-full p-4 text-left hover:bg-brand-50/40">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="break-words font-medium text-slate-900">{s.name}</div>
                            <div className="break-words text-xs text-slate-600">
                              {s.code} · {s.city} · {s.paymentTermsDays} d terms
                            </div>
                          </div>
                          <span className="flex flex-col items-end gap-1">
                            {!s.active && <Badge tone="slate">Deactivated</Badge>}
                            {s.interState && <Badge tone="violet">IGST</Badge>}
                          </span>
                        </div>
                        <div className="mt-2 flex flex-wrap items-baseline justify-between gap-2 text-sm">
                          <span className="whitespace-nowrap font-semibold tabular-nums text-slate-900">Payable {formatINR(s.outstanding)}</span>
                          {s.overdue > 0 && <span className="whitespace-nowrap font-semibold tabular-nums text-rose-700">Overdue {formatINR(s.overdue)}</span>}
                        </div>
                        {(s.openPos > 0 || s.nextDue) && (
                          <div className="mt-1 text-xs text-slate-600">
                            {[s.openPos > 0 && `${countOf(s.openPos, 'open PO')}`, s.nextDue && `next due ${formatBusinessDate(s.nextDue)}`].filter(Boolean).join(' · ')}
                          </div>
                        )}
                      </button>
                    </li>
                  )}
                </VirtualList>
              </ul>
            </div>
            {/* Every column at every width: a narrow window scrolls the table sideways (with the cue) instead of hiding columns.
                Fixed column widths: a search or a filter changes the rows, never where the columns are */}
            <TableScroll label="Suppliers" stickyFirst className="card hidden md:block" scrollRef={tableBox}>
              <Table className="min-w-[940px]">
                <THead>
                  <TH>Supplier</TH>
                  <TH width="11rem">GSTIN · state</TH>
                  <TH numeric width="6rem">
                    Terms
                  </TH>
                  <TH numeric width="6.5rem">
                    Open POs
                  </TH>
                  <TH numeric width="8rem">
                    Payable
                  </TH>
                  <TH numeric width="8rem">
                    Overdue
                  </TH>
                  <TH width="7rem">Next due</TH>
                  <TH width="2.75rem">
                    <span className="sr-only">Open</span>
                  </TH>
                </THead>
                <TBody>
                  <VirtualList rows={view.rows} scrollRef={tableBox} estimate={65} getKey={(s) => s.id} spacer={tableSpacer(8)}>
                    {(s, measure) => (
                      <TR {...measure} onOpen={() => open(s)} muted={!s.active}>
                        <TD>
                          <div className="break-words font-medium text-slate-900">
                            {s.name} {!s.active && <Badge tone="slate">Deactivated</Badge>}
                          </div>
                          <div className="break-words text-xs text-slate-600">
                            {s.code} · {s.city} · <span className="whitespace-nowrap">{s.phone}</span>
                          </div>
                        </TD>
                        <TD>
                          <div className="whitespace-nowrap font-mono text-xs">{s.gstin}</div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1 text-xs text-slate-600">
                            {stateName(s.stateCode)} {s.interState && <Badge tone="violet">IGST</Badge>}
                          </div>
                        </TD>
                        <TD numeric>{s.paymentTermsDays} d</TD>
                        <TD numeric>{s.openPos || '—'}</TD>
                        <TD numeric className="font-semibold">
                          {formatINR(s.outstanding)}
                        </TD>
                        <TD numeric className={s.overdue > 0 ? 'font-semibold text-rose-700' : 'text-slate-600'}>
                          {s.overdue > 0 ? formatINR(s.overdue) : '—'}
                          {s.overdue > 0 && <div className="text-xs font-normal">oldest {s.oldestOverdueDays} d</div>}
                        </TD>
                        <TD nowrap className="text-slate-600">
                          {s.nextDue ? formatBusinessDate(s.nextDue) : '—'}
                        </TD>
                        <TD className="text-slate-600">
                          <ChevronRight className="h-4 w-4" aria-hidden="true" />
                        </TD>
                      </TR>
                    )}
                  </VirtualList>
                </TBody>
              </Table>
            </TableScroll>
            <Pagination {...view.bar} noun="suppliers" loading={refreshing} />
          </div>
        )}
      </ResultsRegion>
      {importing && <ImportSuppliers onClose={() => setImporting(false)} />}
      {adding && <SupplierForm onClose={() => setAdding(false)} />}
    </div>
  );
}

/** Each text field with its label, an example and the service's length limit. */
const FIELDS = [
  ['name', 'Name', 'Malabar Spices', 120],
  ['tallyName', 'Tally ledger name (only when Tally names it differently)', '', 120],
  ['gstin', 'GSTIN', '32AAKFS7707Q1ZK', 15],
  ['address', 'Address', 'Market Road', 300],
  ['city', 'City', 'Kozhikode', 80],
  ['phone', 'Phone', '9847000111', 20],
  ['email', 'E-mail', 'orders@supplier.example', 120],
] as const;
const BANK_FIELDS = [
  ['bankName', 'Bank (optional)', 'South Indian Bank', 80],
  ['bankBranch', 'Branch (optional)', 'Chalai', 80],
  ['bankAccountNo', 'Account number (optional)', '', 34],
  ['bankIfsc', 'IFSC (optional)', 'SIBL0000043', 11],
] as const;
const WIDE = new Set<string>(['name', 'tallyName', 'address']);
const MONO = new Set<string>(['gstin', 'bankAccountNo', 'bankIfsc']);

/** Add or edit a supplier. The same Zod rules as the service give field-level messages. */
export function SupplierForm({ onClose, supplier }: { onClose: () => void; supplier?: SupplierView }) {
  const actor = useActor();
  const book = useSession((s) => s.activeCompany);
  const start = () => ({
    name: supplier?.name ?? '',
    gstin: supplier?.gstin ?? '',
    address: supplier?.address ?? '',
    city: supplier?.city ?? '',
    phone: supplier?.phone ?? '',
    email: supplier?.email ?? '',
    paymentTermsDays: String(supplier?.paymentTermsDays ?? 30),
    openingBalance: String(supplier?.openingBalance ?? 0),
    openingAsOf: supplier?.openingAsOf ?? businessToday(),
    tallyName: supplier?.tallyName ?? '',
    bankName: supplier?.bankName ?? '',
    bankAccountNo: supplier?.bankAccountNo ?? '',
    bankIfsc: supplier?.bankIfsc ?? '',
    bankBranch: supplier?.bankBranch ?? '',
    sisterCompany: supplier?.sisterCompany ?? '',
  });
  const [initial] = useState(start);
  const [f, setF] = useState(initial);
  const ids = useId();
  const asOfField = `${ids}-as-of`;
  const dirty = (Object.keys(f) as (keyof typeof f)[]).some((k) => f[k] !== initial[k]);
  const body = { ...f, paymentTermsDays: Number(f.paymentTermsDays), openingBalance: Number(f.openingBalance) || 0, sisterCompany: (f.sisterCompany || null) as CompanyCode | null };
  // The other books of the group, by the shared company list: a company is never its own sister
  const sisterOptions = [{ value: '', label: 'No' }, ...Object.entries(COMPANIES).filter(([code]) => code !== book).map(([code, c]) => ({ value: code, label: `Yes: ${c.name} (${code})` }))];
  const check = supplierSchema.safeParse(body);
  const errors: Record<string, string> = {};
  if (!check.success) for (const i of check.error.issues) errors[String(i.path[0] ?? 'form')] ??= i.message;
  const purchase = usePurchaseActions();
  // A refusal shows in the form: NAME_TAKEN, DUPLICATE_GSTIN, SISTER_SUPPLIER_TAKEN and OPENING_PAID come as sentences
  const save = useAppMutation(
    () => (supplier ? purchase.updateSupplier(supplier.id, body, actor.id, { openingBalance: supplier.openingBalance, openingAsOf: supplier.openingAsOf }) : purchase.createSupplier(body, actor.id)),
    { quietError: true },
  );
  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (!check.success || save.isPending) return;
    save.mutate(undefined, {
      onSuccess: (s) => {
        toast.success(`${s.code} ${s.name} ${supplier ? 'saved' : 'added'}.`);
        onClose();
      },
    });
  };
  useKeys('Supplier form', [{ id: 'save', run: () => submit() }]);
  const touched = (k: string) => (f as Record<string, string>)[k] !== '';
  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      dirty={dirty}
      dismissible={!save.isPending}
      title={supplier ? `Edit ${supplier.code}` : 'Add supplier'}
      subtitle="The GSTIN's check digit is verified; its state code decides CGST + SGST or IGST on purchases."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="supplier-form" disabled={!check.success || (!!supplier && !dirty)} busy={save.isPending} busyLabel="Saving…" data-primary>
            Save supplier <ButtonKey>{keyHint('save')}</ButtonKey>
          </Button>
        </>
      }
    >
      <form id="supplier-form" noValidate onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
        {[...FIELDS, ...BANK_FIELDS].map(([k, label, ph, max]) => (
          <label key={k} className={WIDE.has(k) ? 'sm:col-span-2' : ''}>
            <span className="label">{label}</span>
            <input
              className={cx('input', MONO.has(k) && 'font-mono', (k === 'gstin' || k === 'bankIfsc') && 'uppercase', touched(k) && errors[k] && 'border-rose-400')}
              value={f[k]}
              maxLength={max}
              onChange={(e) => setF({ ...f, [k]: e.target.value })}
              placeholder={ph}
            />
            {touched(k) && errors[k] && <span className="mt-1 block text-xs text-rose-600">{errors[k]}</span>}
            {k === 'gstin' && f.gstin.length >= 2 && !errors.gstin && <span className="mt-1 block text-xs text-slate-500">{stateName(f.gstin.slice(0, 2))}</span>}
          </label>
        ))}
        <label>
          <span className="label">Payment terms (days)</span>
          <NumberInput min={0} className="text-right" value={f.paymentTermsDays} onChange={(e) => setF({ ...f, paymentTermsDays: e.target.value })} />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label>
            <span className="label">Opening payable ₹</span>
            <NumberInput min={0} className="text-right" value={f.openingBalance} onChange={(e) => setF({ ...f, openingBalance: e.target.value })} />
          </label>
          <div>
            <label htmlFor={asOfField} className="label">
              As of
            </label>
            <DateField id={asOfField} value={f.openingAsOf} max={businessToday()} onChange={(openingAsOf) => setF({ ...f, openingAsOf })} />
          </div>
        </div>
        <div className="sm:col-span-2">
          <label htmlFor={`${ids}-sister`} className="label">
            This is our sister company
          </label>
          <Select id={`${ids}-sister`} value={f.sisterCompany} onChange={(v) => setF({ ...f, sisterCompany: v as typeof f.sisterCompany })} options={sisterOptions} />
          <p className="mt-1 text-xs text-slate-600">Its sales to this book then arrive under Incoming. One supplier a book.</p>
        </div>
        {save.error && (
          <div className="sm:col-span-2">
            <ErrorBox error={save.error} />
          </div>
        )}
      </form>
    </Dialog>
  );
}
