// Supervisor > E-mail > Templates (P8 phase 3; choice-doc plans/EMAIL-TEMPLATE-ENGINE.md section 12). Every template
// of the book, one page at a time from GET /email/templates with the service's filters (category, audience, origin, status,
// name or key) in the address bar, each with its on/off switch (PATCH /email/templates/:key { enabled }). A row opens the
// editor. "New template" (Alt+C) makes a custom template (custom.*) with a short first draft; nothing sends until a holder
// of email:template_publish publishes it. Security templates live in code and are never listed.
import { FilePlus2, FileText, PauseCircle } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type { ApiTemplate, TemplateAudience, TemplateFilters } from '../../api/email';
import { emailRefusal } from '../../api/email';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { LoadFailed } from '../../components/messages';
import { SearchFilterBar } from '../../components/SearchFilterBar';
import { SearchSelect, type SelectOption } from '../../components/SearchSelect';
import {
  Badge,
  Button,
  ButtonKey,
  Dialog,
  EmptyState,
  ErrorBox,
  PageHeader,
  PageLoadingIndicator,
  Pagination,
  ResultsRegion,
  Select,
  SkeletonTable,
  Table,
  TableScroll,
  TBody,
  TD,
  TH,
  THead,
  TR,
  confirm,
  cx,
} from '../../components/ui';
import { AUDIENCE_LABEL, CATEGORY_LABEL, ORIGIN_LABEL, RECORD_STATUS_LABEL } from '../../domain/email';
import { useActor } from '../../hooks/useActor';
import { useAction } from '../../hooks/useApi';
import { useAppMutation } from '../../hooks/useAppMutation';
import { useDebouncedValue } from '../../hooks/useDebounce';
import { useEmailLayouts, useEmailTemplates } from '../../hooks/useEmail';
import { useEmailActions } from '../../hooks/useEmailActions';
import { usePageState } from '../../hooks/usePager';
import { keyHint } from '../../keyboard/keys';
import { useKeys } from '../../keyboard/useKeys';
import { toast } from '../../store/toast';
import { CallerPicks } from './CallerPicks';
import { byWords, EmailAreaNav, NoAccess } from './shared';

/** The list's filters from the address (`?category=&audience=&origin=&status=&q=`); a value it does not know is dropped. */
export function templateFiltersOf(params: URLSearchParams): TemplateFilters {
  const pick = <T extends string>(key: string, allowed: readonly T[]): T | undefined => {
    const v = params.get(key);
    return v && (allowed as readonly string[]).includes(v) ? (v as T) : undefined;
  };
  return {
    category: pick('category', ['TRANSACTIONAL', 'BROADCAST'] as const),
    audience: pick('audience', ['CUSTOMER', 'STAFF'] as const),
    origin: pick('origin', ['SYSTEM', 'CUSTOM'] as const),
    status: pick('status', ['ACTIVE', 'ARCHIVED'] as const),
    q: params.get('q')?.slice(0, 100) || undefined,
  };
}

const CATEGORY_OPTIONS = (['TRANSACTIONAL', 'BROADCAST'] as const).map((v) => ({ value: v, label: CATEGORY_LABEL[v] }));
const AUDIENCE_OPTIONS = (['CUSTOMER', 'STAFF'] as const).map((v) => ({ value: v, label: AUDIENCE_LABEL[v] }));
const STATUS_OPTIONS = (['ACTIVE', 'ARCHIVED'] as const).map((v) => ({ value: v, label: RECORD_STATUS_LABEL[v] }));
/** The switch for ?origin=CUSTOM: "Only made here". */
export const ONLY_CUSTOM = `Only ${ORIGIN_LABEL.CUSTOM.toLowerCase()}`;

/** The custom key the service takes: custom. and lower-case words joined by dots, at most 64 characters. */
export const CUSTOM_KEY = /^custom\.[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)*$/;

/** A new custom template's key from what was typed after "custom.": lower case, spaces and dashes as underscores. */
export const customKeyOf = (typed: string) => `custom.${typed.trim().toLowerCase().replace(/^custom\./, '').replace(/[\s-]+/g, '_')}`;

export default function TemplateList() {
  const actor = useActor();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const filters = templateFiltersOf(params);
  const q = useDebouncedValue(filters.q ?? '');
  const asked = useMemo(() => ({ ...filters, q: q || undefined }), [JSON.stringify({ ...filters, q })]); // eslint-disable-line react-hooks/exhaustive-deps
  const pages = usePageState(JSON.stringify(asked));
  const may = actor.can(DESK_ACCESS.emailTemplates);
  const { data, isLoading, isFetching, error, refetch } = useEmailTemplates(asked, pages.page, pages.pageSize, may);
  const refreshing = isFetching && !isLoading;
  const [creating, setCreating] = useState(false);
  const set = (key: keyof TemplateFilters, value: string | null) =>
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
      },
      { replace: true },
    );
  const filtered = Object.values(filters).some(Boolean);
  const clear = () => setParams({}, { replace: true });
  useKeys('E-mail templates', [{ id: 'create', run: () => setCreating(true) }], may);

  if (!may) {
    return (
      <div className="space-y-4">
        <PageHeader eyebrow="Supervisor" title="E-mail templates" />
        <EmailAreaNav />
        <NoAccess what="the e-mail templates" />
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Supervisor"
        title="E-mail templates"
        subtitle="What each e-mail says. Built-in templates go with an event (an invoice, a receipt); templates made here are sent by other services through the e-mail API. Edits go to a draft until they are published."
        actions={
          <Button offline="pause" onClick={() => setCreating(true)}>
            <FilePlus2 className="h-4 w-4" aria-hidden="true" /> New template <ButtonKey>{keyHint('create')}</ButtonKey>
          </Button>
        }
      />
      <EmailAreaNav />
      {/* The shared filter bar (27 Nov 2026; four chip groups in a card before): kind and who it goes to as dropdowns, "Only
          made here" as a switch (29 Nov 2026: a third dropdown of two choices before; ?origin=CUSTOM as then), the status as
          chips, the count under it. A link's ?origin=SYSTEM still works and shows as a pill. */}
      <SearchFilterBar
        search={{ value: filters.q ?? '', onChange: (v) => set('q', v.slice(0, 100) || null), placeholder: 'invoice, custom.price_list…', label: 'Search templates by name or key' }}
        filters={[
          { id: 'category', label: 'Kind', value: filters.category ?? '', onChange: (v) => set('category', v || null), allLabel: 'Every kind', options: CATEGORY_OPTIONS },
          { id: 'audience', label: 'Goes to', value: filters.audience ?? '', onChange: (v) => set('audience', v || null), allLabel: 'Goes to anyone', options: AUDIENCE_OPTIONS },
        ]}
        toggles={[{ id: 'origin', label: ONLY_CUSTOM, value: filters.origin === 'CUSTOM', onChange: (on) => set('origin', on ? 'CUSTOM' : null) }]}
        pills={filters.origin === 'SYSTEM' ? [{ id: 'origin', text: `Only ${ORIGIN_LABEL.SYSTEM.toLowerCase()}`, onRemove: () => set('origin', null) }] : undefined}
        chips={{ id: 'status', label: 'Status', value: filters.status ?? '', onChange: (v) => set('status', v || null), options: STATUS_OPTIONS }}
        count={data ? { total: data.pagination.totalItems, capped: data.pagination.totalCapped, noun: ['template', 'templates'] } : undefined}
        onClear={clear}
        keysName="E-mail templates"
      />
      <ResultsRegion aria-busy={refreshing || undefined}>
        {error && !data ? (
          <LoadFailed error={error} onRetry={refetch} what="the e-mail templates" />
        ) : !data ? (
          <SkeletonTable columns={5} rows={8} widths={[2.6, 1.2, 1.4, 1, 1]} label="Loading the e-mail templates…" />
        ) : data.items.length === 0 ? (
          <EmptyState
            icon={FileText}
            title={filtered ? 'No template matches these filters' : 'No templates yet'}
            description={filtered ? 'Clear the filters to see every template.' : 'The built-in templates are made when the e-mail service first starts for a book.'}
            {...(filtered ? { actionLabel: 'Clear filters', onAction: clear } : {})}
          />
        ) : (
          <div className="relative">
            <PageLoadingIndicator active={refreshing} />
            <TemplateRows rows={data.items} onOpen={(t) => navigate(`/admin/email/templates/${encodeURIComponent(t.key)}`)} />
            <Pagination page={pages.page} pageSize={pages.pageSize} total={data.pagination.totalItems} more={data.pagination.totalCapped} onPageChange={pages.setPage} onPageSizeChange={pages.setPageSize} noun="templates" loading={refreshing} />
          </div>
        )}
      </ResultsRegion>
      {creating && <NewTemplateDialog onClose={() => setCreating(false)} onCreated={(key) => navigate(`/admin/email/templates/${encodeURIComponent(key)}`)} />}
    </div>
  );
}

/** "Live: version 3 · Draft saved 23 Nov, 10:30". */
export function versionState(t: Pick<ApiTemplate, 'liveVersion' | 'draft'>): string {
  const live = t.liveVersion ? `Live: version ${t.liveVersion}` : 'Not published yet';
  return t.draft ? `${live} · draft saved ${byWords(t.draft.savedAt, t.draft.savedByName)}` : live;
}

/** "Made 20 Nov 2026 by Ravi K · last changed 23 Nov 2026, 10:30 by Divya": who made the template and who changed it last. */
export const templateHistory = (t: Pick<ApiTemplate, 'createdAt' | 'createdByName' | 'updatedAt' | 'updatedByName'>) =>
  `Made ${byWords(t.createdAt, t.createdByName)} · last changed ${byWords(t.updatedAt, t.updatedByName)}`;

/** The template rows: a row opens the editor (click, or Tab to it and Enter); the switch in it works by itself. */
export function TemplateRows({ rows, onOpen }: { rows: readonly ApiTemplate[]; onOpen: (t: ApiTemplate) => void }) {
  const email = useEmailActions();
  const toggle = useAction(({ key, enabled }: { key: string; enabled: boolean }) => email.updateTemplate(key, { enabled }));
  const onToggle = async (t: ApiTemplate) => {
    const enabled = !t.enabled;
    if (!enabled) {
      const ok = await confirm({
        title: `Switch off ${t.name}?`,
        message: 'Its e-mails are still made and kept in the outbox, marked Skipped, but none goes out until it is switched on again.',
        confirmLabel: 'Switch off',
        tone: 'warning',
      });
      if (!ok) return;
    }
    toggle.mutate({ key: t.key, enabled }, { onSuccess: () => toast.success(`${t.name} is ${enabled ? 'on' : 'off'}.`) });
  };
  return (
    <TableScroll label="E-mail templates" stickyFirst floatingHeader className="card">
      <Table className="min-w-[940px]">
        <THead>
          <TH>Template</TH>
          <TH width="11rem">Kind</TH>
          <TH width="15rem">Versions</TH>
          <TH width="8rem">Layout</TH>
          <TH width="8rem">On or off</TH>
        </THead>
        <TBody>
          {rows.map((t) => (
            <TR key={t.key} onOpen={() => onOpen(t)} muted={t.status === 'ARCHIVED'} className="align-top" aria-label={`${t.name}, ${t.key}`}>
              <TD>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="break-words font-medium text-slate-900">{t.name}</span>
                  {t.status === 'ARCHIVED' && <Badge>Archived</Badge>}
                  {t.newerDefault && <Badge tone="violet">Newer default</Badge>}
                  {t.paused && (
                    <Badge tone="rose">
                      <PauseCircle className="h-3 w-3" aria-hidden="true" /> Paused
                    </Badge>
                  )}
                </div>
                <div className="font-mono text-xs text-slate-600 [overflow-wrap:anywhere]">{t.key}</div>
                {t.description && <div className="mt-0.5 break-words text-xs text-slate-600">{t.description}</div>}
                <div className="mt-0.5 break-words text-xs text-slate-500">Changed {byWords(t.updatedAt, t.updatedByName)}</div>
              </TD>
              <TD className="text-xs text-slate-700">
                <div>{CATEGORY_LABEL[t.category] ?? t.category}</div>
                <div className="text-slate-500">
                  {AUDIENCE_LABEL[t.audience]} · {ORIGIN_LABEL[t.origin]}
                </div>
              </TD>
              <TD className="text-xs text-slate-700">{versionState(t)}</TD>
              <TD className="font-mono text-xs text-slate-700 [overflow-wrap:anywhere]">{t.layoutKey}</TD>
              <TD>
                <button
                  type="button"
                  role="switch"
                  aria-checked={t.enabled}
                  aria-label={`${t.name}: ${t.enabled ? 'on' : 'off'}`}
                  disabled={t.status === 'ARCHIVED' || (toggle.isPending && toggle.variables?.key === t.key)}
                  onClick={(e) => {
                    e.stopPropagation();
                    void onToggle(t);
                  }}
                  onKeyDown={(e) => e.stopPropagation()}
                  className={cx(
                    'inline-flex min-h-[36px] cursor-pointer items-center gap-2 rounded-full px-1 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-60 [@media(pointer:coarse)]:min-h-[44px]',
                    t.enabled ? 'text-emerald-800' : 'text-slate-600',
                  )}
                >
                  <span className={cx('relative inline-block h-5 w-9 rounded-full transition-colors duration-fast', t.enabled ? 'bg-emerald-500' : 'bg-slate-300')} aria-hidden="true">
                    <span className={cx('absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-[left] duration-fast', t.enabled ? 'left-[18px]' : 'left-0.5')} />
                  </span>
                  {t.enabled ? 'On' : 'Off'}
                </button>
              </TD>
            </TR>
          ))}
        </TBody>
      </Table>
    </TableScroll>
  );
}

/** What a new template still lacks (null: ready), said beside the button. */
export function newTemplateProblem(f: { key: string; name: string }): string | null {
  const key = customKeyOf(f.key);
  if (!f.key.trim() || key === 'custom.') return 'Give the template a key: what follows custom. (price_list_update).';
  if (key.length > 64 || !CUSTOM_KEY.test(key)) return 'The key is lower-case letters, digits and _, words joined by dots, at most 64 characters with custom.';
  if (!f.name.trim()) return 'Give the template a name.';
  return null;
}

function NewTemplateDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (key: string) => void }) {
  const email = useEmailActions();
  const ids = useId();
  const [f, setF] = useState({ key: '', name: '', description: '', audience: 'CUSTOMER' as TemplateAudience, layoutKey: '', callers: [] as string[] });
  const [tried, setTried] = useState(false);
  const layouts = useEmailLayouts('ACTIVE', 1, 100);
  const layoutOptions = useMemo<SelectOption[]>(
    () => [{ value: '', label: 'The default layout' }, ...(layouts.data?.items ?? []).map((l) => ({ value: l.key, label: l.name, hint: `${l.key}${l.isDefault ? ' · default' : ''}` }))],
    [layouts.data],
  );
  const problem = newTemplateProblem(f);
  const save = useAppMutation(
    () =>
      email.createTemplate({
        key: customKeyOf(f.key),
        name: f.name,
        description: f.description,
        audience: f.audience,
        layoutKey: f.layoutKey || undefined,
        allowedCallers: f.callers,
      }),
    { success: (t) => `${t.name} made, with a first draft to edit.`, quietError: true, onSuccess: (t) => onCreated(t.key) },
  );
  const submit = () => {
    setTried(true);
    if (problem || save.isPending) return;
    save.mutate();
  };
  useKeys('New template', [{ id: 'save', run: () => submit() }]);
  const dirty = Object.entries(f).some(([k, v]) => (k === 'audience' ? v !== 'CUSTOMER' : v.length > 0));
  return (
    <Dialog
      open
      size="md"
      title="New e-mail template"
      subtitle="For another service to send through the e-mail API. Nothing is sent until a draft is published."
      dirty={dirty}
      dismissible={!save.isPending}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={save.isPending}>
            Cancel
          </Button>
          <Button busy={save.isPending} busyLabel="Making…" onClick={submit}>
            Make the template <ButtonKey>{keyHint('save')}</ButtonKey>
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label htmlFor={`${ids}-key`} className="label">
            Key
          </label>
          <div className="flex items-center gap-1">
            <span className="font-mono text-sm text-slate-600">custom.</span>
            <input id={`${ids}-key`} className="input font-mono" value={f.key} data-autofocus maxLength={57} onChange={(e) => setF({ ...f, key: e.target.value })} placeholder="price_list_update" aria-describedby={`${ids}-key-hint`} />
          </div>
          <span id={`${ids}-key-hint`} className="mt-1 block text-xs text-slate-500">
            The name other services send it by; it cannot change later. Will be {customKeyOf(f.key || '…')}.
          </span>
        </div>
        <label className="block sm:col-span-2">
          <span className="label">Name</span>
          <input className="input" value={f.name} maxLength={80} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Price list update" />
        </label>
        <label className="block sm:col-span-2">
          <span className="label">When it is sent (optional)</span>
          <input className="input" value={f.description} maxLength={300} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="When a new price list takes effect" />
        </label>
        <div>
          <label htmlFor={`${ids}-audience`} className="label">
            Goes to
          </label>
          <Select id={`${ids}-audience`} value={f.audience} onChange={(v) => setF({ ...f, audience: v as TemplateAudience })} options={[{ value: 'CUSTOMER', label: 'Customers' }, { value: 'STAFF', label: 'Staff' }]} />
        </div>
        <div>
          <label htmlFor={`${ids}-layout`} className="label">
            Layout
          </label>
          <SearchSelect id={`${ids}-layout`} value={f.layoutKey} onChange={(v) => setF({ ...f, layoutKey: v })} options={layoutOptions} loading={layouts.isFetching} />
        </div>
        <div className="sm:col-span-2">
          <CallerPicks optional value={f.callers} onChange={(callers) => setF({ ...f, callers })} />
        </div>
        {tried && problem && (
          <div className="sm:col-span-2">
            <ErrorBox>{problem}</ErrorBox>
          </div>
        )}
        {save.error && (
          <div className="sm:col-span-2">
            <ErrorBox error={save.error}>{emailRefusal(save.error) ?? save.error.message}</ErrorBox>
          </div>
        )}
      </div>
    </Dialog>
  );
}
