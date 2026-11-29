// Rules & settings → Company master: the print details every invoice, receipt, e-Invoice /
// e-Way Bill and challan reads. The supervisor edits; the MD may view.
import { Clock, Eye, Lock, Save } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { LoadFailed } from '../../components/messages';
import { Badge, Button, Segmented, SkeletonForm } from '../../components/ui';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { useSession } from '../../auth/session';
import { useActor } from '../../hooks/useActor';
import { useAction, useCompanies } from '../../hooks/useApi';
import { stateName } from '../../lib/gstStates';
import { zoneLabel } from '../../lib/time';
import { useAdminActions } from '../../hooks/useAdminActions';
import { COMPANY_FIELD_LABELS, COMPANY_FIELDS, companyFieldErrors } from '../../domain/company';
import { isMasked } from '../../domain/schemas';
import { toast } from '../../store/toast';
import type { Company } from '../../types';
import { SettingsShell } from './SettingsPage';

type Field = (typeof COMPANY_FIELDS)[number];
type Form = Record<Field, string>;

const SENSITIVE: Field[] = ['gstin', 'pan', 'bankAccount'];

const LAYOUT: { title: string; fields: { key: Field; wide?: boolean; mono?: boolean; hint?: string }[] }[] = [
  {
    title: 'Registration',
    fields: [
      { key: 'name', wide: true },
      { key: 'tallyName', wide: true, mono: true, hint: 'The company’s name in Tally exactly, spaces and capitals included.' },
      { key: 'gstin', mono: true, hint: '15 characters; starts with the state code; check digit verified.' },
      { key: 'pan', mono: true, hint: 'Characters 3–12 of the GSTIN.' },
      { key: 'stateCode', mono: true },
      { key: 'fssai', mono: true, hint: '14-digit licence number.' },
    ],
  },
  {
    title: 'Address & contact',
    fields: [{ key: 'address', wide: true }, { key: 'city' }, { key: 'pincode', mono: true, hint: 'Six digits.' }, { key: 'phone' }, { key: 'email', wide: true }],
  },
  {
    title: 'Bank (printed on invoices)',
    fields: [{ key: 'bankName' }, { key: 'bankBranch' }, { key: 'bankAccount', mono: true }, { key: 'bankIfsc', mono: true }],
  },
];

/**
 * P9e: the company's business time zone, read only. It decides which day every record belongs to (today, invoice dates,
 * report days, the GST periods) and is set for the deployment, not here.
 */
export function BusinessZone({ zone }: { zone: string }) {
  return (
    <div className="mb-4 flex flex-wrap items-start gap-x-3 gap-y-1 rounded-xl bg-slate-50 p-3 text-sm ring-1 ring-inset ring-slate-200" role="group" aria-label="Business time zone">
      <Clock className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
      <div className="min-w-0">
        <div>
          Business time zone <b className="font-mono text-slate-900">{zone}</b>
          <span className="text-slate-500"> ({zoneLabel(zone)})</span>
        </div>
        <div className="text-xs text-slate-600">
          Set for the deployment, not here. It decides which day a record belongs to: today, invoice and due dates, report days and the GST periods. Each person can still show
          times in their own zone (My account).
        </div>
      </div>
    </div>
  );
}

const toForm = (c: Company): Form => Object.fromEntries(COMPANY_FIELDS.map((k) => [k, c[k] ?? ''])) as Form;
const NO_COMPANIES: Company[] = [];

export default function CompanyMaster() {
  const admin = useAdminActions();
  const companiesQuery = useCompanies();
  const companies = companiesQuery.data ?? NO_COMPANIES;
  const actor = useActor();
  const canEdit = actor.can(DESK_ACCESS.companyMaster);
  // A1: each company's book holds its own master, so this opens on the open book's (the other is a tab away).
  const book = useSession((s) => s.activeCompany);
  const [picked, setCompanyId] = useState<string | null>(null);
  const companyId = picked ?? (companies.find((c) => c.code === book) ?? companies[0])?.id ?? '';
  const company = companies.find((c) => c.id === companyId);
  const [form, setForm] = useState<Form | null>(null);
  const [tried, setTried] = useState(false);

  useEffect(() => {
    if (company) setForm(toForm(company));
    setTried(false);
  }, [company]);

  const errors = useMemo(() => (company && form && tried ? companyFieldErrors(company, form) : {}), [company, form, tried]);
  const dirty = !!company && !!form && COMPANY_FIELDS.some((k) => form[k] !== (company[k] ?? ''));

  const save = useAction(() => admin.updateCompany(companyId, form, actor.id, company ?? undefined));
  const onSave = () => {
    if (!company || !form) return;
    setTried(true);
    if (Object.keys(companyFieldErrors(company, form)).length) return toast.error('Fix the highlighted fields first.');
    save.mutate(undefined, { onSuccess: () => toast.success(`${company.name} updated.`) });
  };

  return (
    <SettingsShell subtitle="Print details on every invoice, receipt, e-Invoice, e-Way Bill and delivery challan.">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        {companies.length > 1 ? (
          <Segmented value={companyId} onChange={setCompanyId} options={companies.map((c) => ({ value: c.id, label: c.name }))} />
        ) : (
          <span className="text-sm font-semibold text-slate-800">
            {company?.name}
            {company?.tallyName && <span className="ml-1.5 font-mono text-xs font-medium text-slate-500">Tally: {company.tallyName}</span>}
          </span>
        )}
        {!canEdit && (
          <Badge tone="slate">
            <Eye className="h-3.5 w-3.5" /> View only — the supervisor edits
          </Badge>
        )}
      </div>

      <div className="mb-4 flex gap-2.5 rounded-xl bg-amber-50 p-3 text-xs text-amber-900 ring-1 ring-inset ring-amber-200">
        <Lock className="mt-0.5 h-4 w-4 shrink-0" />
        <span>
          GSTIN, PAN and the bank account number may show masked with <b>*</b>. A masked value can only be saved as it is: to change
          one, enter the full value. The compliance service checks every GSTIN against its PAN and state before it saves.
        </span>
      </div>

      {company?.businessTimeZone && <BusinessZone zone={company.businessTimeZone} />}

      {companiesQuery.error && !companiesQuery.data && <LoadFailed error={companiesQuery.error} onRetry={companiesQuery.refetch} what="the company master" />}
      {companiesQuery.isLoading && <SkeletonForm fields={8} />}
      {form && company && (
        <section className="card divide-y divide-slate-100">
          {LAYOUT.map((group) => (
            <div key={group.title} className="p-5">
              <div className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-400">{group.title}</div>
              <div className="grid gap-4 sm:grid-cols-2">
                {group.fields.map((f) => {
                  const err = errors[f.key];
                  const masked = SENSITIVE.includes(f.key) && isMasked(form[f.key]);
                  return (
                    <label key={f.key} className={f.wide ? 'sm:col-span-2' : undefined}>
                      <span className="label flex items-center gap-2">
                        {COMPANY_FIELD_LABELS[f.key]}
                        {masked && <Badge tone="amber">Masked</Badge>}
                        {f.key === 'stateCode' && <span className="font-normal normal-case tracking-normal text-slate-400">{stateName(form.stateCode)}</span>}
                      </span>
                      <input
                        className={`input ${f.mono ? 'font-mono' : ''} ${err ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-500/20' : ''}`}
                        value={form[f.key]}
                        disabled={!canEdit}
                        autoComplete="off"
                        spellCheck={false}
                        onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}
                      />
                      {err ? (
                        <span className="mt-1 block text-xs text-rose-600">{err}</span>
                      ) : (
                        f.hint && <span className="mt-1 block text-xs text-slate-500">{f.hint}</span>
                      )}
                    </label>
                  );
                })}
              </div>
            </div>
          ))}
          {canEdit && (
            <div className="flex flex-wrap items-center justify-end gap-3 p-5">
              {dirty && (
                <Button variant="secondary" onClick={() => (setForm(toForm(company)), setTried(false))}>
                  Discard changes
                </Button>
              )}
              <Button disabled={!dirty} busy={save.isPending} busyLabel="Saving…" onClick={onSave}>
                <Save className="h-4 w-4" /> Save company
              </Button>
            </div>
          )}
        </section>
      )}
    </SettingsShell>
  );
}
