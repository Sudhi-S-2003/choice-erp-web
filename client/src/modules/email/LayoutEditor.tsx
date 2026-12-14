// One e-mail layout (P8 phase 3; choice-doc plans/EMAIL-TEMPLATE-ENGINE.md sections 7.1 and 12): its name, the wordmark (the
// company's name at the top of every e-mail), the brand colour (white text must read on it) and the small print for
// customer and for staff e-mails, at most six lines each, which may use the system's values ({{company.phone}}). Beside
// it, a sample customer e-mail and a sample staff e-mail drawn in the layout as it is being edited (POST
// /email/layouts/:key/preview), in the sandboxed frame. Save (PATCH, Ctrl+A), make it the default, or archive or delete
// it (the default cannot go; one that templates use is archived).
import { ArrowDown, ArrowUp, LayoutTemplate, Plus, Save, Star, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { emailRefusal, issuesOf, type ApiLayout, type ApiVariables, type LayoutContentBody, type TemplateAudience, type TemplateIssue } from '../../api/email';
import { isApiError } from '../../api/errors';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { LoadFailed } from '../../components/messages';
import { Badge, Button, ButtonKey, EmptyState, ErrorBox, PageHeader, Segmented, SkeletonForm, confirm } from '../../components/ui';
import { useActor } from '../../hooks/useActor';
import { useAction } from '../../hooks/useApi';
import { useAppMutation } from '../../hooks/useAppMutation';
import { useDebouncedValue } from '../../hooks/useDebounce';
import { useEmailLayout, useEmailVariables, useLayoutPreview } from '../../hooks/useEmail';
import { useEmailActions } from '../../hooks/useEmailActions';
import { useUnsavedGuard } from '../../hooks/useUnsavedGuard';
import { keyHint } from '../../keyboard/keys';
import { useKeys } from '../../keyboard/useKeys';
import { confirmDelete } from '../../store/confirm';
import { toast } from '../../store/toast';
import { EmailPreview } from './EmailFrame';
import { byWords, NoAccess } from './shared';
import { hashText, moveItem, removeItem } from './templateModel';
import { InsertableField, ValuePickerProvider } from './ValuePicker';

/** The most small-print lines per audience (LayoutFooterDto). */
export const FOOTER_LINES_MAX = 6;

export interface LayoutForm {
  name: string;
  wordmark: string;
  accent: string;
  customer: string[];
  staff: string[];
}

export const layoutFormOf = (l: ApiLayout): LayoutForm => ({ name: l.name, wordmark: l.brand.wordmark, accent: l.brand.accent ?? '', customer: [...l.footer.customer], staff: [...l.footer.staff] });

/** The brand and footer as the service takes them, from the form. */
export const layoutContentOf = (f: LayoutForm): LayoutContentBody => ({ brand: { wordmark: f.wordmark, ...(f.accent.trim() ? { accent: f.accent } : {}) }, footer: { customer: f.customer, staff: f.staff } });

/** A brand colour as typed: #rrggbb (or rrggbb) in lower case; null when it is not one yet. */
export function accentOf(typed: string): string | null {
  const t = typed.trim().toLowerCase();
  if (!t) return null;
  const hex = t.startsWith('#') ? t : `#${t}`;
  return /^#[0-9a-f]{6}$/.test(hex) ? hex : null;
}

/** White text on the brand colour must reach this (WCAG AA); the e-mail service's ACCENT_MIN_CONTRAST, which refuses less. */
export const ACCENT_MIN_CONTRAST = 4.5;

/** The WCAG contrast of white text on a #rrggbb colour, from 1 to 21 (the e-mail service's contrastRatio against white). */
export function whiteContrast(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const c = parseInt(hex.slice(at, at + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05);
}

/** A ratio as people read it, cut (never rounded up) to one decimal, so 4.46 shows as 4.4 and not as a passing 4.5. */
export const ratioText = (ratio: number): string => `${(Math.floor(ratio * 10) / 10).toFixed(1)}:1`;

/** What is wrong with the typed brand colour, or null: empty is fine (the usual teal). */
export function accentProblemOf(typed: string): string | null {
  if (!typed.trim()) return null;
  const accent = accentOf(typed);
  if (!accent) return 'Write the colour as #rrggbb, as #076a7f.';
  const ratio = whiteContrast(accent);
  return ratio < ACCENT_MIN_CONTRAST ? `White text on it reads at only ${ratioText(ratio)}; it needs ${ACCENT_MIN_CONTRAST}:1. Choose a darker colour.` : null;
}

export default function LayoutEditor() {
  const { key } = useParams();
  const actor = useActor();
  const may = actor.can(DESK_ACCESS.emailTemplates);
  const layout = useEmailLayout(may ? key : undefined);
  const catalog = useEmailVariables();
  const back = (
    <Link to="/admin/email/layouts" className="inline-flex min-h-[36px] items-center text-sm font-medium text-brand-700 hover:underline [@media(pointer:coarse)]:min-h-[44px]">
      Back to the layouts
    </Link>
  );
  if (!may) {
    return (
      <div className="space-y-4">
        {back}
        <NoAccess what="the e-mail layouts" />
      </div>
    );
  }
  if (layout.error && isApiError(layout.error) && layout.error.status === 404) {
    return (
      <div className="space-y-4">
        {back}
        <EmptyState icon={LayoutTemplate} title="No such layout in this book" description="It may have been deleted, or it belongs to the other book (F3 switches books)." />
      </div>
    );
  }
  if (layout.error && !layout.data) return <LoadFailed error={layout.error} onRetry={layout.refetch} what="this layout" />;
  if (!layout.data) return <SkeletonForm fields={6} />;
  return <Editor layout={layout.data} catalog={catalog.data} back={back} />;
}

function Editor({ layout: l, catalog, back }: { layout: ApiLayout; catalog: ApiVariables | undefined; back: ReactNode }) {
  const email = useEmailActions();
  const navigate = useNavigate();
  const [f, setF] = useState<LayoutForm>(() => layoutFormOf(l));
  const [base, setBase] = useState<LayoutForm>(() => layoutFormOf(l));
  const dirty = JSON.stringify(f) !== JSON.stringify(base);
  useUnsavedGuard(dirty, 'your changes to this layout');
  // A layout saved elsewhere: taken when nothing here is unsaved
  useEffect(() => {
    const saved = layoutFormOf(l);
    if (JSON.stringify(saved) !== JSON.stringify(base) && !dirty) {
      setF(saved);
      setBase(saved);
    }
  }, [l]); // eslint-disable-line react-hooks/exhaustive-deps

  const accent = accentOf(f.accent);
  const accentProblem = accentProblemOf(f.accent);
  const content = useMemo(() => layoutContentOf({ ...f, accent: accent ?? '' }), [f, accent]);
  const json = useMemo(() => JSON.stringify(content), [content]);
  const settled = useDebouncedValue(json, 800) === json;
  const stamp = useMemo(() => hashText(json), [json]);
  const preview = useLayoutPreview(l.key, settled && !accentProblem ? content : null, stamp);
  const [sample, setSample] = useState<TemplateAudience>('CUSTOMER');
  const previewIssues: TemplateIssue[] = preview.error ? issuesOf(preview.error) : [];
  const issueAt = (path: string) => previewIssues.filter((i) => i.path === path);

  const patch = {
    ...(f.name.trim() !== base.name ? { name: f.name } : {}),
    ...(JSON.stringify(layoutContentOf(f)) !== JSON.stringify(layoutContentOf(base)) ? { content } : {}),
  };
  const problem = !f.name.trim() ? 'Give the layout a name.' : !f.wordmark.trim() ? 'Write the wordmark: the company name at the top.' : accentProblem;
  const save = useAppMutation(() => email.updateLayout(l.key, patch), {
    success: (r) => `Layout ${r.name} saved. E-mails made from now on use it.`,
    quietError: true,
    onSuccess: (r) => {
      const saved = layoutFormOf(r);
      setF(saved);
      setBase(saved);
    },
  });
  const doSave = () => {
    if (!dirty || problem || save.isPending || l.status === 'ARCHIVED') return false;
    save.mutate();
  };
  useKeys('Layout', [{ id: 'save', run: () => doSave() }]);
  const makeDefault = useAction(() => email.updateLayout(l.key, { isDefault: true }));
  const remove = useAction(() => email.deleteLayout(l.key), (e) => emailRefusal(e));
  const doDefault = async () => {
    const ok = await confirm({ title: `Make ${l.name} the default layout?`, message: 'Templates that use the default from now on are drawn in it. The old default stays as a layout of its own.', confirmLabel: 'Make it the default' });
    if (ok) makeDefault.mutate(undefined, { onSuccess: () => toast.success(`${l.name} is the default layout.`) });
  };
  const doRemove = async () => {
    // D2-50: a layout templates use is archived (Deactivate), one none uses is deleted
    const ok = await confirmDelete({
      what: 'e-mail layout',
      name: l.name,
      referenced: !!l.templates,
      effect: l.templates ? `${l.templates === 1 ? 'A template uses' : `${l.templates} templates use`} it, so it is archived: those keep being drawn in it, and no other template can choose it.` : 'No template uses it: it is deleted.',
    });
    if (!ok) return;
    remove.mutate(undefined, {
      onSuccess: (r) => {
        toast.success(r.deleted ? `${l.name} deleted.` : `${l.name} archived.`);
        if (r.deleted) navigate('/admin/email/layouts');
      },
    });
  };
  const readOnly = l.status === 'ARCHIVED';

  const lines = (who: 'customer' | 'staff') => {
    const list = f[who];
    const setList = (next: string[]) => setF((x) => ({ ...x, [who]: next }));
    return (
      <ValuePickerProvider catalog={catalog} audience={who === 'customer' ? 'CUSTOMER' : 'STAFF'} data={[]} disabled={readOnly}>
        <div className="space-y-2">
          {list.length === 0 && <p className="text-sm text-slate-600">No small print for {who} e-mails.</p>}
          {list.map((line, i) => {
            const path = `footer.${who}[${i}]`;
            return (
              <div key={i} className="flex items-end gap-1">
                <div className="min-w-0 flex-1">
                  <InsertableField id={`lay-footer-${who}-${i}`} label={`Line ${i + 1}`} value={line} maxLength={300} readOnly={readOnly} onChange={(v) => setList(list.map((x, j) => (j === i ? v : x)))} errors={issueAt(path)} />
                </div>
                {!readOnly && (
                  <div className="flex items-center pb-0.5">
                    <Button size="sm" variant="ghost" className="px-2" aria-label={`Move line ${i + 1} up`} tooltip={`Move line ${i + 1} up`} disabled={i === 0} onClick={() => setList(moveItem(list, i, -1))}>
                      <ArrowUp className="h-4 w-4" aria-hidden="true" />
                    </Button>
                    <Button size="sm" variant="ghost" className="px-2" aria-label={`Move line ${i + 1} down`} tooltip={`Move line ${i + 1} down`} disabled={i === list.length - 1} onClick={() => setList(moveItem(list, i, 1))}>
                      <ArrowDown className="h-4 w-4" aria-hidden="true" />
                    </Button>
                    <Button size="sm" variant="ghost" className="px-2 text-rose-700 hover:bg-rose-50" aria-label={`Remove line ${i + 1}`} tooltip={`Remove line ${i + 1}`} onClick={() => setList(removeItem(list, i))}>
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </div>
                )}
              </div>
            );
          })}
          {!readOnly && list.length < FOOTER_LINES_MAX && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setList([...list, '']);
                setTimeout(() => document.getElementById(`lay-footer-${who}-${list.length}`)?.focus(), 0);
              }}
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add a line
            </Button>
          )}
        </div>
      </ValuePickerProvider>
    );
  };

  return (
    <div className="space-y-4">
      {back}
      <PageHeader
        eyebrow="E-mail layout"
        title={l.name}
        subtitle={
          <>
            <span className="font-mono">{l.key}</span> · {l.templates === 1 ? 'used by 1 template' : `used by ${l.templates} templates`} · changed {byWords(l.updatedAt, l.updatedByName)}
          </>
        }
        actions={
          <>
            {!readOnly && (
              <Button offline="pause" disabled={!dirty || !!problem} busy={save.isPending} busyLabel="Saving…" tooltip={!dirty ? 'Nothing has changed' : (problem ?? undefined)} onClick={() => void doSave()}>
                <Save className="h-4 w-4" aria-hidden="true" /> Save <ButtonKey>{keyHint('save')}</ButtonKey>
              </Button>
            )}
            {!readOnly && !l.isDefault && (
              <Button variant="secondary" offline="pause" busy={makeDefault.isPending} busyLabel="Saving…" onClick={() => void doDefault()}>
                <Star className="h-4 w-4" aria-hidden="true" /> Make it the default
              </Button>
            )}
            {!l.isDefault && !readOnly && (
              <Button variant="ghost" offline="pause" className="text-rose-700 hover:bg-rose-50" busy={remove.isPending} busyLabel="Deleting…" onClick={() => void doRemove()}>
                <Trash2 className="h-4 w-4" aria-hidden="true" /> {l.templates ? 'Archive' : 'Delete'}
              </Button>
            )}
          </>
        }
      />
      {/* No area tabs on an editor (29 Nov 2026), as on the template editor: "Back to the layouts" is the way out */}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        {l.isDefault && <Badge tone="indigo">Default</Badge>}
        {readOnly && <Badge>Archived</Badge>}
        {dirty && <Badge tone="amber">Unsaved changes</Badge>}
      </div>
      {readOnly && <p className="rounded-xl bg-slate-50 px-4 py-2.5 text-sm text-slate-700 ring-1 ring-inset ring-slate-200">This layout is archived: the templates that use it keep being drawn in it, and it cannot change or be chosen again.</p>}
      {save.error && <ErrorBox error={save.error}>{emailRefusal(save.error) ?? save.error.message}</ErrorBox>}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] xl:items-start">
        <div className="min-w-0 space-y-5">
          <section className="card grid gap-4 p-5 sm:grid-cols-2" aria-label="Name and brand">
            <label className="block sm:col-span-2">
              <span className="label">Name</span>
              <input id="lay-name" className="input" value={f.name} maxLength={80} readOnly={readOnly} onChange={(e) => setF({ ...f, name: e.target.value })} />
            </label>
            <label className="block">
              <span className="label">Wordmark (top of every e-mail)</span>
              <input id="lay-wordmark" className="input" value={f.wordmark} maxLength={80} readOnly={readOnly} onChange={(e) => setF({ ...f, wordmark: e.target.value })} aria-invalid={issueAt('wordmark').length > 0 || undefined} />
              {issueAt('wordmark').map((i, n) => (
                <span key={n} className="mt-1 block text-xs text-rose-700">
                  {i.message}
                </span>
              ))}
            </label>
            <div>
              <label htmlFor="lay-accent" className="label">
                Brand colour
              </label>
              <div className="flex gap-2">
                {/* The code is the main way in (a brand guide gives one); the browser's own picker is for choosing a shade by eye */}
                <input
                  type="color"
                  className="h-[42px] w-12 shrink-0 cursor-pointer rounded-lg border border-slate-300 bg-white p-1 disabled:cursor-not-allowed [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-14 [&::-moz-color-swatch]:rounded-md [&::-moz-color-swatch]:border-0 [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:rounded-md [&::-webkit-color-swatch]:border-0"
                  value={accent ?? '#076a7f'}
                  disabled={readOnly}
                  onChange={(e) => setF({ ...f, accent: e.target.value })}
                  aria-label="Choose the brand colour by eye"
                />
                <input id="lay-accent" className="input min-w-0 flex-1 font-mono" value={f.accent} maxLength={7} readOnly={readOnly} onChange={(e) => setF({ ...f, accent: e.target.value })} placeholder="#076a7f" spellCheck={false} autoComplete="off" aria-invalid={!!accentProblem || issueAt('accent').length > 0 || undefined} aria-describedby="lay-accent-hint" />
              </div>
              <span id="lay-accent-hint" className="mt-1 block text-xs text-slate-600">
                Buttons and links. White text must read on it{accentProblem ? '.' : accent ? `: it reads at ${ratioText(whiteContrast(accent))}.` : `, at ${ACCENT_MIN_CONTRAST}:1 or more. Empty means the usual teal.`}
              </span>
              {[...(accentProblem ? [{ message: accentProblem }] : []), ...issueAt('accent')].map((i, n) => (
                <span key={n} className="mt-1 block text-xs text-rose-700">
                  {i.message}
                </span>
              ))}
            </div>
          </section>
          <section className="card space-y-3 p-5" aria-label="Small print for customer e-mails">
            <h2 className="text-title-sm font-semibold text-slate-900">Small print, customer e-mails</h2>
            <p className="text-xs text-slate-600">At the foot of every e-mail to a customer. System values only ({'{{company.phone}}'}): a layout serves every template.</p>
            {lines('customer')}
          </section>
          <section className="card space-y-3 p-5" aria-label="Small print for staff e-mails">
            <h2 className="text-title-sm font-semibold text-slate-900">Small print, staff e-mails</h2>
            {lines('staff')}
          </section>
        </div>
        <section className="card min-w-0 space-y-3 p-5 xl:sticky xl:top-[4.5rem] xl:max-h-[calc(100dvh-5.5rem)] xl:overflow-y-auto scroll-thin" aria-label="Preview">
          <Segmented ariaLabel="Sample" value={sample} onChange={setSample} options={[{ value: 'CUSTOMER', label: 'A customer e-mail' }, { value: 'STAFF', label: 'A staff e-mail' }]} />
          {preview.data ? (
            <EmailPreview
              key={sample}
              email={sample === 'CUSTOMER' ? preview.data.customer : preview.data.staff}
              onRefresh={settled && !accentProblem ? () => void preview.refetch() : undefined}
              refreshing={preview.isFetching}
              title={`${l.name}: sample ${sample === 'CUSTOMER' ? 'customer' : 'staff'} e-mail`}
              note={
                <>
                  A sample e-mail in this layout{dirty ? ', as it is being edited' : ''}. Not sent.
                  {(preview.isFetching || !settled) && <span className="ml-1 text-amber-800">Updating…</span>}
                </>
              }
            />
          ) : preview.error ? (
            <ErrorBox error={preview.error}>
              {emailRefusal(preview.error) ?? preview.error.message}
              {previewIssues.length > 0 && (
                <ul className="mt-1 list-disc pl-5">
                  {previewIssues.map((i, n) => (
                    <li key={n}>{i.message}</li>
                  ))}
                </ul>
              )}
            </ErrorBox>
          ) : accentProblem ? (
            <p className="text-sm text-slate-600">The sample is drawn once the brand colour is a #rrggbb code that white text reads on.</p>
          ) : (
            <SkeletonForm fields={4} />
          )}
        </section>
      </div>
    </div>
  );
}
