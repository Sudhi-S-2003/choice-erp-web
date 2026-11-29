// The customer's credit terms on the customer page (release 0.1.0, S2; choice-doc plans/0.1.0/S2-CREDIT.md section 3.8): the
// terms in words, the credit limit and the credit days, and a change of them with a reason through PUT
// /customers/:id/credit-terms. Shown only to someone allowed to manage credit terms (customer:credit_terms_manage); everyone
// else reads the terms in words on the credit tile and the credit panel. Open bills keep their due dates. Keys: Tab through
// the form, Ctrl+A saves (as the customer form), Esc closes (asking first when something was typed).
import { CalendarClock } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { creditTermsRefusal } from '../../api/customerMaster';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { Button, ButtonKey, Field, DateField, Dialog, ErrorBox, NumberInput, SectionTitle, Select } from '../../components/ui';
import {
  CREDIT_TERMS_KIND_LABEL,
  CREDIT_TERMS_KINDS,
  creditTermsBody,
  creditTermsFormOf,
  creditTermsProblems,
  formTermsLabel,
  latestCustomStart,
  TERMS_LIMITS,
  termsOf,
  WEEKDAY_LABEL,
  type CreditTermsField,
  type CreditTermsForm,
  type CreditTermsKind,
} from '../../domain/creditTerms';
import type { CustomerView } from '../../domain/views';
import { useActor } from '../../hooks/useActor';
import { useAppMutation } from '../../hooks/useAppMutation';
import { useCustomerMasterActions } from '../../hooks/useCustomerMaster';
import { keyHint } from '../../keyboard/keys';
import { useKeys } from '../../keyboard/useKeys';
import { formatDay, businessToday } from '../../lib/time';
import { countOf, formatINR } from '../../lib/format';

const KIND_OPTIONS = CREDIT_TERMS_KINDS.map((k) => ({ value: k, label: CREDIT_TERMS_KIND_LABEL[k] }));
const WEEKDAY_OPTIONS = WEEKDAY_LABEL.map((d, i) => ({ value: String(i), label: d }));

/** The credit terms block: hidden from anyone not allowed to manage credit terms. */
export function CreditTermsBlock({ customer: c }: { customer: CustomerView }) {
  const mayManage = useActor().can(DESK_ACCESS.creditTermsManage);
  const [editing, setEditing] = useState(false);
  if (!mayManage) return null;
  return (
    <section className="card p-5" aria-label="Credit terms">
      <SectionTitle
        action={
          !c.sisterCompany && (
            <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>
              <CalendarClock className="h-4 w-4" /> Change terms
            </Button>
          )
        }
      >
        Credit terms
      </SectionTitle>
      <dl className="grid gap-4 text-sm sm:grid-cols-3">
        <div>
          <dt className="text-xs text-slate-500">Terms</dt>
          <dd className="font-semibold text-slate-900">{termsOf(c)}</dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500">Credit limit</dt>
          <dd className="font-semibold tabular-nums text-slate-900">{c.creditLimit > 0 ? formatINR(c.creditLimit) : `Cash only (${formatINR(0)})`}</dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500">Credit days</dt>
          <dd className="font-semibold tabular-nums text-slate-900">
            {countOf(c.creditDays, 'day')}
            {c.creditCycle && <span className="block text-xs font-normal text-slate-500">Not used while the bills follow the cycle</span>}
          </dd>
        </div>
      </dl>
      <p className="mt-3 text-xs text-slate-500">
        {c.sisterCompany
          ? "The sister company's own ledger keeps its own credit terms."
          : 'A change needs a reason and is recorded. Bills already open keep their due dates; bills put on account from now on follow the new terms.'}
      </p>
      {editing && <CreditTermsDialog customer={c} onClose={() => setEditing(false)} />}
    </section>
  );
}

/** Change the terms: the kind with exactly its fields, the credit limit and a reason. */
export function CreditTermsDialog({ customer, onClose }: { customer: CustomerView; onClose: () => void }) {
  const actions = useCustomerMasterActions();
  const ids = useId();
  // Today in India, for the Custom start's latest day
  const [today] = useState(() => businessToday());
  const [start] = useState(() => creditTermsFormOf(customer, today));
  const [f, setF] = useState<CreditTermsForm>(start);
  const [tried, setTried] = useState(false);
  const set = (patch: Partial<CreditTermsForm>) => setF((x) => ({ ...x, ...patch }));
  const setField = (k: CreditTermsField, v: string) => setF((x) => ({ ...x, [k]: v }));

  const problems = creditTermsProblems(f, today);
  const show = (k: CreditTermsField) => (tried ? problems[k] : undefined);
  const valid = Object.keys(problems).length === 0;
  const body = valid ? creditTermsBody(f, customer) : null;
  const preview = formTermsLabel(f, today);
  const latestStart = latestCustomStart(f.periodDays, today);

  const save = useAppMutation(() => actions.setCreditTerms(customer.id, body!), {
    success: (r) => `${r.name}: credit terms now ${termsOf(r)}, limit ${formatINR(r.creditLimit)}.`,
    // The refusal shows in the form, in plain words where it has them
    quietError: true,
    onSuccess: onClose,
  });
  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    setTried(true);
    if (!valid || !body || save.isPending) return;
    save.mutate();
  };
  useKeys('Credit terms', [{ id: 'save', run: () => submit() }]);

  const dirty = (Object.keys(start) as (keyof CreditTermsForm)[]).some((k) => start[k] !== f[k]);
  const refusal = save.error ? (creditTermsRefusal(save.error) ?? save.error.message) : null;
  const number = (field: CreditTermsField, label: string, hint?: string) => {
    const limits = TERMS_LIMITS[field as keyof typeof TERMS_LIMITS];
    return (
      <Field label={label} problem={show(field)} hint={hint ?? (limits ? `${limits.min} to ${limits.max}.` : undefined)}>
        <NumberInput
          inputMode="numeric"
          className="text-right"
          min={limits?.min}
          max={limits?.max}
          value={f[field]}
          onChange={(e) => setField(field, e.target.value.replace(/\D/g, ''))}
          aria-invalid={!!show(field) || undefined}
        />
      </Field>
    );
  };
  const weekdaySelect = (field: 'periodEndDay' | 'weeklyPayDay', label: string, hint: string) => (
    <Field label={label} htmlFor={`${ids}-${field}`} problem={show(field)} hint={hint}>
      <Select id={`${ids}-${field}`} value={f[field]} onChange={(v) => setField(field, v)} options={WEEKDAY_OPTIONS} invalid={!!show(field)} />
    </Field>
  );

  return (
    <Dialog
      open
      size="lg"
      title={`Credit terms for ${customer.name}`}
      subtitle={`Now: ${termsOf(customer)}, limit ${formatINR(customer.creditLimit)}.`}
      dirty={dirty}
      dismissible={!save.isPending}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={save.isPending}>
            Cancel
          </Button>
          <Button type="submit" form={`${ids}-form`} busy={save.isPending} busyLabel="Saving…" data-primary>
            Save terms <ButtonKey>{keyHint('save')}</ButtonKey>
          </Button>
        </>
      }
    >
      <form id={`${ids}-form`} noValidate onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <Field label="Terms" htmlFor={`${ids}-kind`} hint="Days: each bill is due a number of days after its date. A cycle: bills fall due together.">
          <Select id={`${ids}-kind`} value={f.kind} onChange={(v) => set({ kind: v as CreditTermsKind })} options={KIND_OPTIONS} autoFocus />
        </Field>
        {f.kind === 'DAYS' && number('creditDays', 'Credit days', '0 to 365, counted from the bill date.')}
        {f.kind === 'MONTHLY' && number('payDay', 'Pay day', 'Day of the next month, 1 to 31; in a shorter month, its last day.')}
        {f.kind === 'HALF_MONTHLY' && (
          <>
            {number('firstPayDay', 'First pay day', '16 to 31: bills of the 1st to the 15th are due that day of the same month.')}
            {number('secondPayDay', 'Second pay day', '1 to 15: bills of the 16th on are due that day of the next month.')}
          </>
        )}
        {f.kind === 'WEEKLY' && (
          <>
            {weekdaySelect('periodEndDay', 'Week ends on', 'Bills of the week up to this day fall due together.')}
            {weekdaySelect('weeklyPayDay', 'Pay day', 'The first such day after the week ends.')}
          </>
        )}
        {f.kind === 'CUSTOM' && (
          <>
            {number('periodDays', 'Period (days)', '1 to 92 days in each period.')}
            {number('payAfterDays', 'Pay after (days)', '0 to 120 days after the period ends.')}
            <Field
              label="First period starts"
              htmlFor={`${ids}-start`}
              problem={show('startDate')}
              hint={latestStart ? `Not more than one period after today: ${formatDay(latestStart)} at the latest.` : 'Not more than one period after today.'}
            >
              <DateField id={`${ids}-start`} value={f.startDate} max={latestStart ?? undefined} onChange={(v) => set({ startDate: v })} />
            </Field>
          </>
        )}
        <Field label="Credit limit (₹)" problem={show('creditLimit')} hint="0 for cash only.">
          <NumberInput className="text-right" inputMode="decimal" value={f.creditLimit} onChange={(e) => set({ creditLimit: e.target.value })} aria-invalid={!!show('creditLimit') || undefined} />
        </Field>
        <Field label="Reason" problem={show('reason')} hint="Recorded with the change." wide>
          <input className="input" value={f.reason} maxLength={500} onChange={(e) => set({ reason: e.target.value })} aria-invalid={!!show('reason') || undefined} placeholder="Why the terms change" />
        </Field>
        <p className="text-sm text-slate-700 sm:col-span-2" role="status">
          New terms: <b>{preview ?? 'fill the fields above'}</b>. Bills already open keep their due dates.
        </p>
        {tried && valid && !body && (
          <div className="sm:col-span-2">
            <ErrorBox>Nothing to save: change the terms, the credit days or the credit limit first.</ErrorBox>
          </div>
        )}
        {refusal && (
          <div className="sm:col-span-2">
            <ErrorBox error={save.error}>{refusal}</ErrorBox>
          </div>
        )}
      </form>
    </Dialog>
  );
}
