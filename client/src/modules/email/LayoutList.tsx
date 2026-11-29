// Supervisor > E-mail > Layouts (P8 phase 3; choice-doc plans/EMAIL-TEMPLATE-ENGINE.md sections 3, 7.1 and 12): the
// frames every e-mail is drawn in, with the company's name at the top (the wordmark), its brand colour and the small print
// for customer and for staff e-mails. One is the default; templates name the one they use. GET /email/layouts, one page at a
// time; "New layout" (Alt+C) starts from a copy of an existing one (POST /email/layouts). A row opens the layout's page.
import { LayoutTemplate, Plus } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { emailRefusal, type ApiLayout, type RecordStatus } from '../../api/email';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { FilteredEmpty } from '../../components/FilteredEmpty';
import { LoadFailed } from '../../components/messages';
import { SearchFilterBar } from '../../components/SearchFilterBar';
import { SearchSelect, type SelectOption } from '../../components/SearchSelect';
import { oneOf, useListFilters } from '../../hooks/useListFilters';
import { Badge, Button, ButtonKey, Dialog, ErrorBox, PageHeader, PageLoadingIndicator, Pagination, ResultsRegion, SkeletonTable, Table, TableScroll, TBody, TD, TH, THead, TR } from '../../components/ui';
import { RECORD_STATUS_LABEL } from '../../domain/email';
import { useActor } from '../../hooks/useActor';
import { useAppMutation } from '../../hooks/useAppMutation';
import { useEmailLayouts } from '../../hooks/useEmail';
import { useEmailActions } from '../../hooks/useEmailActions';
import { usePageState } from '../../hooks/usePager';
import { keyHint } from '../../keyboard/keys';
import { useKeys } from '../../keyboard/useKeys';
import { byWords, EmailAreaNav, NoAccess } from './shared';

/** A layout key: 2 to 40 lower-case letters, digits, - or _, starting with a letter (LAYOUT_KEY). */
export const LAYOUT_KEY = /^[a-z][a-z0-9_-]{1,39}$/;

export default function LayoutList() {
  const actor = useActor();
  const navigate = useNavigate();
  const may = actor.can(DESK_ACCESS.emailTemplates);
  // The status in the address (27 Nov 2026: in memory before), as chips in the shared bar
  const f = useListFilters({ status: oneOf(['ACTIVE', 'ARCHIVED'] as const satisfies readonly RecordStatus[], 'status') });
  const status: RecordStatus | null = f.values.status || null;
  const pages = usePageState(String(status));
  const { data, isLoading, isFetching, error, refetch } = useEmailLayouts(status ?? undefined, pages.page, pages.pageSize, may);
  const refreshing = isFetching && !isLoading;
  const [creating, setCreating] = useState(false);
  useKeys('E-mail layouts', [{ id: 'create', run: () => setCreating(true) }], may);
  if (!may) {
    return (
      <div className="space-y-4">
        <PageHeader eyebrow="Supervisor" title="E-mail layouts" />
        <EmailAreaNav />
        <NoAccess what="the e-mail layouts" />
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Supervisor"
        title="E-mail layouts"
        subtitle="The frame around every e-mail: the company's name at the top, the brand colour and the small print at the foot. A change shows in e-mails made from then on."
        actions={
          <Button offline="pause" onClick={() => setCreating(true)}>
            <Plus className="h-4 w-4" aria-hidden="true" /> New layout <ButtonKey>{keyHint('create')}</ButtonKey>
          </Button>
        }
      />
      <EmailAreaNav />
      <SearchFilterBar
        chips={{ id: 'status', label: 'Status', value: f.values.status, onChange: (v) => f.set('status', v as RecordStatus | ''), options: (['ACTIVE', 'ARCHIVED'] as const).map((v) => ({ value: v, label: RECORD_STATUS_LABEL[v] })) }}
        count={data ? { total: data.pagination.totalItems, capped: data.pagination.totalCapped, noun: ['layout', 'layouts'] } : undefined}
        onClear={f.clear}
        keysName="E-mail layouts"
      />
      <ResultsRegion aria-busy={refreshing || undefined}>
        {error && !data ? (
          <LoadFailed error={error} onRetry={refetch} what="the e-mail layouts" />
        ) : !data ? (
          <SkeletonTable columns={4} rows={4} widths={[2, 1.4, 1, 1]} label="Loading the e-mail layouts…" />
        ) : data.items.length === 0 ? (
          <FilteredEmpty filtered={!!status} noun="layouts" onClear={f.clear} empty={{ icon: LayoutTemplate, title: 'No layouts yet', description: 'The default layout is made when the e-mail service first starts for a book.' }} />
        ) : (
          <div className="relative">
            <PageLoadingIndicator active={refreshing} />
            <LayoutRows rows={data.items} onOpen={(l) => navigate(`/admin/email/layouts/${encodeURIComponent(l.key)}`)} />
            <Pagination page={pages.page} pageSize={pages.pageSize} total={data.pagination.totalItems} more={data.pagination.totalCapped} onPageChange={pages.setPage} onPageSizeChange={pages.setPageSize} noun="layouts" loading={refreshing} />
          </div>
        )}
      </ResultsRegion>
      {creating && <NewLayoutDialog onClose={() => setCreating(false)} onCreated={(key) => navigate(`/admin/email/layouts/${encodeURIComponent(key)}`)} />}
    </div>
  );
}

/** The brand colour as a small swatch, with its value in words for screen readers. */
export const Swatch = ({ accent }: { accent: string | null }) => (
  <span className="inline-flex items-center gap-1.5 font-mono text-xs text-slate-700">
    {/* A colour the service has checked as #rrggbb; anything else falls back to the usual teal */}
    <span className="inline-block h-4 w-4 rounded border border-slate-300" style={{ background: accent && /^#[0-9a-f]{6}$/.test(accent) ? accent : '#076a7f' }} aria-hidden="true" />
    {accent ?? 'the usual teal'}
  </span>
);

export function LayoutRows({ rows, onOpen }: { rows: readonly ApiLayout[]; onOpen: (l: ApiLayout) => void }) {
  return (
    <TableScroll label="E-mail layouts" stickyFirst floatingHeader className="card">
      <Table className="min-w-[760px]">
        <THead>
          <TH>Layout</TH>
          <TH width="13rem">Wordmark</TH>
          <TH width="11rem">Brand colour</TH>
          <TH width="11rem">Used by</TH>
        </THead>
        <TBody>
          {rows.map((l) => (
            <TR key={l.key} onOpen={() => onOpen(l)} muted={l.status === 'ARCHIVED'} className="align-top" aria-label={`${l.name}, ${l.key}`}>
              <TD>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="break-words font-medium text-slate-900">{l.name}</span>
                  {l.isDefault && <Badge tone="indigo">Default</Badge>}
                  {l.status === 'ARCHIVED' && <Badge>Archived</Badge>}
                </div>
                <div className="font-mono text-xs text-slate-600">{l.key}</div>
                <div className="text-xs text-slate-500">Changed {byWords(l.updatedAt, l.updatedByName)}</div>
              </TD>
              <TD className="break-words text-sm text-slate-800">{l.brand.wordmark}</TD>
              <TD>
                <Swatch accent={l.brand.accent} />
              </TD>
              <TD className="text-xs text-slate-700">{l.templates === 1 ? '1 template' : `${l.templates.toLocaleString('en-IN')} templates`}</TD>
            </TR>
          ))}
        </TBody>
      </Table>
    </TableScroll>
  );
}

function NewLayoutDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (key: string) => void }) {
  const email = useEmailActions();
  const ids = useId();
  const layouts = useEmailLayouts(undefined, 1, 100);
  const all = layouts.data?.items;
  const [f, setF] = useState({ key: '', name: '', from: '', isDefault: false });
  const [tried, setTried] = useState(false);
  const source = all?.find((l) => l.key === (f.from || all.find((x) => x.isDefault)?.key));
  const options = useMemo<SelectOption[]>(() => (all ?? []).map((l) => ({ value: l.key, label: l.name, hint: `${l.key}${l.isDefault ? ' · default' : ''}` })), [all]);
  const key = f.key.trim().toLowerCase();
  const problem = !LAYOUT_KEY.test(key) ? 'The key is 2 to 40 lower-case letters, digits, - or _, starting with a letter: seasonal-2026.' : !f.name.trim() ? 'Give the layout a name.' : !source ? 'Choose the layout to start from.' : null;
  const save = useAppMutation(() => email.createLayout(key, f.name, { brand: { wordmark: source!.brand.wordmark, accent: source!.brand.accent ?? undefined }, footer: source!.footer }, f.isDefault), {
    success: (l) => `Layout ${l.name} made. Change its colour, wordmark and small print on its page.`,
    quietError: true,
    onSuccess: (l) => onCreated(l.key),
  });
  const submit = () => {
    setTried(true);
    if (problem || save.isPending) return;
    save.mutate();
  };
  useKeys('New layout', [{ id: 'save', run: () => submit() }]);
  return (
    <Dialog
      open
      size="md"
      title="New e-mail layout"
      subtitle="It starts as a copy of another layout; its page then changes the colour, wordmark and small print."
      dirty={!!f.key || !!f.name}
      dismissible={!save.isPending}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={save.isPending}>
            Cancel
          </Button>
          <Button busy={save.isPending} busyLabel="Making…" onClick={submit}>
            Make the layout <ButtonKey>{keyHint('save')}</ButtonKey>
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <label className="block">
          <span className="label">Key</span>
          <input className="input font-mono" value={f.key} maxLength={40} data-autofocus onChange={(e) => setF({ ...f, key: e.target.value })} placeholder="seasonal-2026" />
          <span className="mt-1 block text-xs text-slate-500">How templates name it; it cannot change later.</span>
        </label>
        <label className="block">
          <span className="label">Name</span>
          <input className="input" value={f.name} maxLength={80} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Festival season" />
        </label>
        <div>
          <label htmlFor={`${ids}-from`} className="label">
            Start from
          </label>
          <SearchSelect id={`${ids}-from`} value={f.from || source?.key || ''} onChange={(v) => setF({ ...f, from: v })} options={options} loading={layouts.isFetching} />
        </div>
        <label className="flex min-h-[44px] cursor-pointer items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" className="h-4 w-4 cursor-pointer" checked={f.isDefault} onChange={(e) => setF({ ...f, isDefault: e.target.checked })} />
          Make it the default (templates without a layout of their own use it)
        </label>
        {tried && problem && <ErrorBox>{problem}</ErrorBox>}
        {save.error && <ErrorBox error={save.error}>{emailRefusal(save.error) ?? save.error.message}</ErrorBox>}
      </div>
    </Dialog>
  );
}
