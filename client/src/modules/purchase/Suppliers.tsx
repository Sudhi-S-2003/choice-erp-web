// E: supplier master — GSTIN (check digit, state code → IGST when inter-state), contact, payment terms
// and the opening payable carried from Tally — with each supplier's payable and overdue.
// Review 19 Nov 2026 (U7): the list pages on the server (GET /purchase/suppliers with its `search` on name, code and GSTIN)
// and, since the 19 Nov 2026 update, its payables filters too (`overdue`, `hasPayables`, `interState`). A service older than that
// refuses them: the filter then says it comes with the update instead of showing an empty list.
import { ChevronRight, Plus, Truck } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { PageLoadingIndicator, SkeletonTable } from '../../components/LoadingStates';
import { LoadFailed, Notice } from '../../components/messages';
import { Pagination } from '../../components/Pagination';
import { SearchFilterBar } from '../../components/SearchFilterBar';
import { Badge, Button, DateField, EmptyState, Modal, NumberInput, PageHeader, ResultsRegion, Table, TableScroll, TBody, TD, TH, THead, TR, cx } from '../../components/ui';
import { VirtualList, blockSpacer, tableSpacer } from '../../components/VirtualList';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { useActor } from '../../hooks/useActor';
import { useAction } from '../../hooks/useApi';
import { useSettled } from '../../hooks/usePagedLists';
import { usePageState } from '../../hooks/usePager';
import { useSupplierPage } from '../../hooks/usePurchaseLists';
import { usePurchaseActions } from '../../hooks/usePurchaseActions';
import { countOf, formatDate, formatINR } from '../../lib/format';
import { stateName } from '../../lib/gstStates';
import { localDate } from '../../domain/orders';
import type { SupplierView } from '../../domain/payables';
import type { SupplierFilter } from '../../api/procurement';
import { supplierSchema } from '../../domain/schemas';
import { toast } from '../../store/toast';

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
  const [search, setSearch] = useState('');
  const [standing, setStanding] = useState<Standing>('');
  const tableBox = useRef<HTMLDivElement>(null);
  const cardBox = useRef<HTMLDivElement>(null);
  // The search goes to the server once typing pauses; another search or filter opens on page 1
  const settled = useSettled(search.trim());
  const filtered = standing !== '';
  const pages = usePageState(`${settled}|${standing}`);
  const active = useSupplierPage({ page: pages.page, limit: pages.pageSize, search: settled, filter: standing || null });
  const view = { rows: active.data?.rows ?? NONE, bar: { page: pages.page, pageSize: pages.pageSize, total: active.data?.total ?? 0, onPageChange: pages.setPage, onPageSizeChange: pages.setPageSize } };
  // An older purchase service does not know the payables filters yet
  const unsupported = active.data?.unsupported === true;
  const isLoading = active.isLoading;
  const refreshing = active.isFetching && !isLoading;
  const canManage = actor.heldCan(DESK_ACCESS.supplierManage);
  // The list's permission (purchase:supplier_read) is one the ledger route accepts: every row opens
  const open = (s: SupplierView) => navigate(`/purchase/suppliers/${s.id}`);
  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Purchase"
        title="Suppliers"
        subtitle="Supplier master with payables. Open a supplier for the ledger, ageing and payments."
        actions={
          canManage && (
            <Button onClick={() => setAdding(true)}>
              <Plus className="h-4 w-4" /> Add supplier
            </Button>
          )
        }
      />
      <SearchFilterBar
        search={{ value: search, onChange: setSearch, placeholder: 'Name, code or GSTIN', label: 'Search suppliers' }}
        filters={[
          {
            id: 'standing',
            label: 'Payables',
            value: standing,
            onChange: (v) => setStanding(v as Standing),
            allLabel: 'All suppliers',
            options: [
              { value: 'OVERDUE', label: 'Overdue' },
              { value: 'PAYABLE', label: 'Something payable' },
              { value: 'IGST', label: 'Inter-state (IGST)' },
            ],
          },
        ]}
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
            <EmptyState
              icon={Truck}
              title="No supplier matches the search"
              description={filtered ? 'Search looks at the name and code, and at the whole GSTIN, among the suppliers the payables filter leaves. Check the spelling, or clear the search.' : 'Search looks at the name and code, and at the whole GSTIN. Check the spelling, or clear the search.'}
              actionLabel="Clear the search"
              onAction={() => setSearch('')}
            />
          ) : (
            <EmptyState
              icon={Truck}
              title={standing ? STANDING_EMPTY[standing] : 'No supplier matches'}
              description="Pick All suppliers to see the whole list."
              actionLabel="Show all suppliers"
              onAction={() => setStanding('')}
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
                          {s.interState && <Badge tone="violet">IGST</Badge>}
                        </div>
                        <div className="mt-2 flex flex-wrap items-baseline justify-between gap-2 text-sm">
                          <span className="whitespace-nowrap font-semibold tabular-nums text-slate-900">Payable {formatINR(s.outstanding)}</span>
                          {s.overdue > 0 && <span className="whitespace-nowrap font-semibold tabular-nums text-rose-700">Overdue {formatINR(s.overdue)}</span>}
                        </div>
                        {(s.openPos > 0 || s.nextDue) && (
                          <div className="mt-1 text-xs text-slate-600">
                            {[s.openPos > 0 && `${countOf(s.openPos, 'open PO')}`, s.nextDue && `next due ${formatDate(s.nextDue)}`].filter(Boolean).join(' · ')}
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
                      <TR {...measure} onOpen={() => open(s)}>
                        <TD>
                          <div className="break-words font-medium text-slate-900">{s.name}</div>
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
                          {s.nextDue ? formatDate(s.nextDue) : '—'}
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
      <SupplierForm open={adding} onClose={() => setAdding(false)} />
    </div>
  );
}

const FIELDS = [
  ['name', 'Name', 'Malabar Spices'],
  ['gstin', 'GSTIN', '32AAKFS7707Q1ZK'],
  ['address', 'Address', 'Market Road'],
  ['city', 'City', 'Kozhikode'],
  ['phone', 'Phone', '9847000111'],
  ['email', 'E-mail', 'orders@supplier.example'],
] as const;

/** Add or edit a supplier. The same Zod rules as the service give field-level messages. */
export function SupplierForm({ open, onClose, supplier }: { open: boolean; onClose: () => void; supplier?: SupplierView }) {
  const actor = useActor();
  const blank = () => ({
    name: supplier?.name ?? '',
    gstin: supplier?.gstin ?? '',
    address: supplier?.address ?? '',
    city: supplier?.city ?? '',
    phone: supplier?.phone ?? '',
    email: supplier?.email ?? '',
    paymentTermsDays: String(supplier?.paymentTermsDays ?? 30),
    openingBalance: String(supplier?.openingBalance ?? 0),
    openingAsOf: supplier?.openingAsOf ?? localDate(),
  });
  const [f, setF] = useState(blank);
  const asOfField = useId();
  useEffect(() => {
    if (open) setF(blank());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, supplier?.id]);
  const body = { ...f, paymentTermsDays: Number(f.paymentTermsDays), openingBalance: Number(f.openingBalance) || 0 };
  const check = supplierSchema.safeParse(body);
  const errors: Record<string, string> = {};
  if (!check.success) for (const i of check.error.issues) errors[String(i.path[0] ?? 'form')] ??= i.message;
  const purchase = usePurchaseActions();
  const save = useAction(() =>
    supplier ? purchase.updateSupplier(supplier.id, body, actor.id, { openingBalance: supplier.openingBalance, openingAsOf: supplier.openingAsOf }) : purchase.createSupplier(body, actor.id),
  );
  const touched = (k: string) => (f as Record<string, string>)[k] !== '';
  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={supplier ? `Edit ${supplier.code}` : 'Add supplier'}
      subtitle="The GSTIN's check digit is verified; its state code decides CGST + SGST or IGST on purchases."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
          <Button disabled={!check.success} busy={save.isPending} busyLabel="Saving…" onClick={() => save.mutate(undefined, { onSuccess: (s) => (toast.success(`${s.code} ${s.name} ${supplier ? 'saved' : 'added'}.`), onClose()) })}>
            Save supplier
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        {FIELDS.map(([k, label, ph]) => (
          <label key={k} className={k === 'name' || k === 'address' ? 'sm:col-span-2' : ''}>
            <span className="label">{label}</span>
            <input className={cx('input', k === 'gstin' && 'font-mono uppercase', touched(k) && errors[k] && 'border-rose-400')} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} placeholder={ph} />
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
            <DateField id={asOfField} value={f.openingAsOf} max={localDate()} onChange={(openingAsOf) => setF({ ...f, openingAsOf })} />
          </div>
        </div>
      </div>
    </Modal>
  );
}
