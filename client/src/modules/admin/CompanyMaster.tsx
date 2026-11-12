// Rules & settings → Company master: the print details every invoice, receipt, e-Invoice /
// e-Way Bill and challan reads. The supervisor edits; the MD may view.
import { Eye, Lock, Save } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Badge, Button, Segmented } from '../../components/ui';
import { DEMO_ACCESS } from '../../data/demoAccess';
import { useActor } from '../../hooks/useActor';
import { useAction, useCompanies } from '../../hooks/useApi';
import { stateName } from '../../lib/gstStates';
import { api } from '../../services/api';
import { COMPANY_FIELD_LABELS, COMPANY_FIELDS, companyFieldErrors } from '../../services/company';
import { isMasked } from '../../services/schemas';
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
      { key: 'gstin', mono: true, hint: '15 characters; starts with the state code; check digit verified.' },
      { key: 'pan', mono: true, hint: 'Characters 3–12 of the GSTIN.' },
      { key: 'stateCode', mono: true },
      { key: 'fssai', mono: true, hint: '14-digit licence number.' },
    ],
  },
  {
    title: 'Address & contact',
    fields: [{ key: 'address', wide: true }, { key: 'city' }, { key: 'phone' }, { key: 'email', wide: true }],
  },
  {
    title: 'Bank (printed on invoices)',
    fields: [{ key: 'bankName' }, { key: 'bankBranch' }, { key: 'bankAccount', mono: true }, { key: 'bankIfsc', mono: true }],
  },
];

const toForm = (c: Company): Form => Object.fromEntries(COMPANY_FIELDS.map((k) => [k, c[k]])) as Form;

export default function CompanyMaster() {
  const { data: companies = [] } = useCompanies();
  const actor = useActor();
  const canEdit = actor.can(DEMO_ACCESS.companyMaster);
  // A1: each company's book holds its own master, so this is the open company's.
  const [picked, setCompanyId] = useState<string | null>(null);
  const companyId = picked ?? companies[0]?.id ?? '';
  const company = companies.find((c) => c.id === companyId);
  const [form, setForm] = useState<Form | null>(null);
  const [tried, setTried] = useState(false);

  useEffect(() => {
    if (company) setForm(toForm(company));
    setTried(false);
  }, [company]);

  const errors = useMemo(() => (company && form && tried ? companyFieldErrors(company, form) : {}), [company, form, tried]);
  const dirty = !!company && !!form && COMPANY_FIELDS.some((k) => form[k] !== company[k]);

  const save = useAction(() => api.updateCompany(companyId, form, actor.id));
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
          GSTIN, PAN and the bank account number are kept masked with <b>*</b> in the code and on the public demo. A masked value can only be saved
          unchanged. Full values entered here stay only in this browser's local storage, and the activity log records which fields changed — never the
          values.
        </span>
      </div>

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
              <Button disabled={!dirty || save.isPending} onClick={onSave}>
                <Save className="h-4 w-4" /> Save company
              </Button>
            </div>
          )}
        </section>
      )}
    </SettingsShell>
  );
}
