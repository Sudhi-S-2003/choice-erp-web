// A customer's wider price rules (release 0.1.0, P6e): a percentage on a level for everything, a category or a brand, between dates. What a
// rule covers never changes: it is ended and another added. A price of the customer's own comes before any rule.
import { Pencil, Plus, Power, RotateCcw } from 'lucide-react';
import { useId, useState } from 'react';
import type { ApiPriceRule } from '../../../api/customerPrices';
import { LoadFailed } from '../../../components/messages';
import { TaxonPicker } from '../../../components/MasterPicker';
import { SearchFilterBar } from '../../../components/SearchFilterBar';
import { flag, useListFilters } from '../../../hooks/useListFilters';
import { Badge, Button, DateField, Dialog, EmptyState, ErrorBox, Pagination, ResultsRegion, Select, SkeletonTable, Table, TableScroll, TBody, TD, TH, THead, TR } from '../../../components/ui';
import { CUSTOMER_LEVEL } from '../../../domain/priceLevels';
import { useAction } from '../../../hooks/useApi';
import { useAppMutation } from '../../../hooks/useAppMutation';
import { useCustomerPriceActions, usePriceRules } from '../../../hooks/useCustomerPrices';
import { keysetBar, useKeysetPages, useLearnNext } from '../../../hooks/useKeysetPages';
import { usePriceLevels } from '../../../hooks/usePriceLevels';
import { businessToday, formatBusinessDate } from '../../../lib/time';
import { askReason } from '../../../store/noteDialog';
import { toast } from '../../../store/toast';

const SCOPE = { ALL: 'Every product', CATEGORY: 'A category', BRAND: 'A brand' } as const;
const covers = (r: ApiPriceRule) => (r.scope === 'ALL' ? 'Every product' : `${r.scope === 'BRAND' ? 'Brand' : 'Category'} ${r.scopeName ?? r.scopeId ?? ''}`);

export function PriceRules({ customerId, canEdit }: { customerId: string; canEdit: boolean }) {
  // "Show ended ones" in the address (27 Nov 2026), as ?rulesAll=1 beside the customer
  const f = useListFilters({ all: flag('rulesAll') });
  const includeInactive = f.values.all;
  const pages = useKeysetPages(String(includeInactive));
  const { data, isLoading, isFetching, isPlaceholderData, error, refetch } = usePriceRules(customerId, { includeInactive: includeInactive || undefined, cursor: pages.cursor, limit: pages.pageSize });
  useLearnNext(pages, data, !isPlaceholderData);
  const rows = data?.rows ?? [];
  const bar = keysetBar(pages.page, pages.pageSize, rows.length, data?.nextCursor);
  const [editing, setEditing] = useState<ApiPriceRule | 'new' | null>(null);
  const actions = useCustomerPriceActions();
  const status = useAction(({ r, reason }: { r: ApiPriceRule; reason: string }) => (r.active ? actions.deactivateRule(customerId, r.id, reason) : actions.reactivateRule(customerId, r.id, reason)));
  const ask = async (r: ApiPriceRule) => {
    const reason = await askReason(
      r.active
        ? { title: `End the rule for ${covers(r).toLowerCase()}?`, message: 'The products it covers go back to the customer’s level, or to another rule.', confirmLabel: 'End the rule', tone: 'danger' }
        : { title: `Bring the rule for ${covers(r).toLowerCase()} back?`, message: 'The products it covers take it again.', confirmLabel: 'Bring back', tone: 'primary' },
    );
    if (reason) status.mutate({ r, reason }, { onSuccess: () => toast.success(r.active ? 'Rule ended: its prices are being worked out again.' : 'Rule back in use: its prices are being worked out again.') });
  };
  return (
    <div className="space-y-3">
      <SearchFilterBar
        toggles={[{ id: 'rulesAll', label: 'Show ended ones', value: includeInactive, onChange: (v) => f.set('all', v) }]}
        onClear={f.clear}
        keysName="Wider rules"
        actions={
          canEdit && (
            <Button offline="pause" onClick={() => setEditing('new')}>
              <Plus className="h-4 w-4" /> Add a rule
            </Button>
          )
        }
      />
      <ResultsRegion aria-busy={isFetching || undefined}>
        {error && !data ? (
          <LoadFailed error={error} onRetry={refetch} what="the rules" />
        ) : isLoading ? (
          <SkeletonTable columns={4} rows={3} tableOnly label="Loading the rules…" />
        ) : rows.length === 0 ? (
          <EmptyState compact title="No wider rule" hint="The customer pays its level’s prices, or its own." />
        ) : (
          <section className="card overflow-hidden">
            <TableScroll label="Wider rules">
              <Table className="min-w-[44rem]">
                <THead>
                  <TH>Covers</TH>
                  <TH>Price</TH>
                  <TH>Days</TH>
                  <TH>Reason</TH>
                  {canEdit && <TH width="13rem" />}
                </THead>
                <TBody>
                  {rows.map((r) => (
                    <TR key={r.id} muted={!r.active}>
                      <TD className="font-medium text-slate-900">
                        {covers(r)}
                        {!r.active && (
                          <Badge className="ml-2">
                            Ended
                          </Badge>
                        )}
                      </TD>
                      <TD>
                        {r.baseLevelName ?? 'The customer’s level'} {r.percent >= 0 ? '+' : ''}
                        {r.percent}%
                      </TD>
                      <TD className="text-xs">
                        from {formatBusinessDate(r.effectiveFrom)}
                        {r.effectiveTo ? ` to ${formatBusinessDate(r.effectiveTo)}` : ''}
                      </TD>
                      <TD className="text-xs text-slate-700">
                        {r.reason}
                        {!r.active && r.deactivateReason && <span className="block">Ended: {r.deactivateReason}</span>}
                      </TD>
                      {canEdit && (
                        <TD align="right">
                          <span className="inline-flex gap-1">
                            {r.active && (
                              <Button size="sm" variant="ghost" onClick={() => setEditing(r)}>
                                <Pencil className="h-3.5 w-3.5" /> Change<span className="sr-only"> the rule for {covers(r)}</span>
                              </Button>
                            )}
                            <Button size="sm" variant="ghost" offline="pause" className={r.active ? 'text-rose-700' : undefined} busy={status.isPending && status.variables?.r.id === r.id} busyLabel={r.active ? 'Ending…' : 'Bringing back…'} onClick={() => void ask(r)}>
                              {r.active ? <Power className="h-3.5 w-3.5" /> : <RotateCcw className="h-3.5 w-3.5" />} {r.active ? 'End' : 'Bring back'}
                              <span className="sr-only"> the rule for {covers(r)}</span>
                            </Button>
                          </span>
                        </TD>
                      )}
                    </TR>
                  ))}
                </TBody>
              </Table>
            </TableScroll>
            <div className="border-t border-slate-100 px-4 py-2">
              <Pagination page={pages.page} pageSize={pages.pageSize} total={bar.total} more={bar.more} onPageChange={pages.setPage} onPageSizeChange={pages.setPageSize} noun="rules" loading={isFetching} />
            </div>
          </section>
        )}
      </ResultsRegion>
      {editing && <RuleDialog customerId={customerId} rule={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function RuleDialog({ customerId, rule, onClose }: { customerId: string; rule: ApiPriceRule | null; onClose: () => void }) {
  const { data: levels } = usePriceLevels();
  const [scope, setScope] = useState<'ALL' | 'CATEGORY' | 'BRAND'>(rule?.scope ?? 'ALL');
  const [scopeId, setScopeId] = useState(rule?.scopeId ?? '');
  const [base, setBase] = useState(rule?.baseLevelCode ?? CUSTOMER_LEVEL);
  const [percent, setPercent] = useState(rule ? String(rule.percent) : '');
  const [from, setFrom] = useState(rule?.effectiveFrom ?? businessToday());
  const [to, setTo] = useState(rule?.effectiveTo ?? '');
  const [reason, setReason] = useState('');
  const id = useId();
  const actions = useCustomerPriceActions();
  const pct = Number(percent);
  const pctBad = percent !== '' && (!/^-?\d+(\.\d{1,4})?$/.test(percent) || pct <= -100 || pct > 1000) ? 'A percentage above -100, up to 1,000, with at most 4 decimals.' : null;
  const ready = percent !== '' && !pctBad && reason.trim().length >= 3 && (!to || to >= from) && (scope === 'ALL' || !!scopeId);
  const save = useAppMutation(
    () => {
      const body = { baseLevelCode: base, percent: pct, effectiveFrom: from, effectiveTo: to || null, reason: reason.trim() };
      return rule ? actions.updateRule(customerId, rule.id, body) : actions.createRule(customerId, { ...body, scope, ...(scope === 'ALL' ? {} : { scopeId }) });
    },
    { quietError: true, success: 'Rule saved: its prices are being worked out again.', onSuccess: onClose },
  );
  const submit = () => {
    if (ready && !save.isPending) save.mutate();
  };
  return (
    <Dialog
      open
      title={rule ? `Change the rule for ${covers(rule).toLowerCase()}` : 'Add a rule'}
      subtitle={rule ? 'What it covers never changes: end it and add another.' : undefined}
      onClose={onClose}
      dirty={!!reason || (!rule && !!percent)}
      dismissible={!save.isPending}
      footer={
        <>
          <Button variant="secondary" disabled={save.isPending} onClick={onClose}>
            Cancel
          </Button>
          <Button offline="pause" disabled={!ready} busy={save.isPending} busyLabel="Saving…" onClick={submit}>
            Save
          </Button>
        </>
      }
    >
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <ErrorBox error={save.error} />
        {!rule && (
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor={`${id}-s`}>
                Covers
              </label>
              <Select
                id={`${id}-s`}
                value={scope}
                onChange={(v) => {
                  setScope(v as typeof scope);
                  setScopeId('');
                }}
                options={(['ALL', 'CATEGORY', 'BRAND'] as const).map((v) => ({ value: v, label: SCOPE[v] }))}
              />
            </div>
            {scope !== 'ALL' && (
              <div>
                <label className="label" htmlFor={`${id}-x`}>
                  {scope === 'BRAND' ? 'Brand' : 'Category'}
                </label>
                <TaxonPicker id={`${id}-x`} kind={scope} value={scopeId} onChange={setScopeId} placeholder="Choose…" />
              </div>
            )}
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor={`${id}-b`}>
              On the price of
            </label>
            <Select id={`${id}-b`} value={base} onChange={setBase} options={[{ value: CUSTOMER_LEVEL, label: 'The customer’s level' }, ...(levels ?? []).filter((l) => l.active || l.code === base).map((l) => ({ value: l.code, label: l.name }))]} />
          </div>
          <div>
            <label className="label" htmlFor={`${id}-p`}>
              Percentage (minus for less)
            </label>
            <input id={`${id}-p`} className="input w-32 text-right tabular-nums" inputMode="decimal" value={percent} onChange={(e) => setPercent(e.target.value.trim())} data-autofocus />
            {pctBad && <p className="mt-1 text-xs text-rose-700">{pctBad}</p>}
          </div>
          <div>
            <label className="label" htmlFor={`${id}-f`}>
              From
            </label>
            <DateField id={`${id}-f`} value={from} onChange={setFrom} />
          </div>
          <div>
            <label className="label" htmlFor={`${id}-t`}>
              Last day <span className="font-normal text-slate-500">(empty: until changed)</span>
            </label>
            <DateField id={`${id}-t`} min={from} value={to} onChange={setTo} />
          </div>
        </div>
        <div>
          <label className="label" htmlFor={`${id}-r`}>
            Reason (logged)
          </label>
          <input id={`${id}-r`} className="input" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
        </div>
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}
