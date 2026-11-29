// The customer's minimum shelf life on the customer page (release 0.1.0 A7, D-B7; choice-doc plans/0.1.0/S3-BUILD-CONTRACT.md
// sections 6 and 6.2): the fewest days a batch must have left to be sold to the customer, and a change of it with a reason
// through PUT /customers/:id/shelf-life. Anyone who opens the page reads it; only someone allowed to manage it
// (customer:shelf_life_manage, DESK_ACCESS.shelfLifeManage) sees Change. The sister company's own ledger takes none: no change
// is offered, and the service's refusal (SISTER_SHELF_LIFE) is said in words. Orders already submitted keep the minimum they
// were reserved with; the next order or edit reads the new one.
//
// Keys: Tab through the form, Ctrl+A or Enter in a field saves (as the credit terms form), Esc closes (asking first when
// something was typed).
import { CalendarRange } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { shelfLifeRefusal } from '../../api/customerMaster';
import { DESK_ACCESS } from '../../auth/deskAccess';
import { Button, ButtonKey, Field, Dialog, ErrorBox, NumberInput, SectionTitle } from '../../components/ui';
import { minShelfLifeWords, SHELF_LIFE_MAX, SHELF_NOTE_MIN } from '../../domain/batchChoice';
import { shelfLifeBody, shelfLifeFormOf, shelfLifeProblems, type ShelfLifeField, type ShelfLifeForm } from '../../domain/shelfLife';
import type { CustomerView } from '../../domain/views';
import { useActor } from '../../hooks/useActor';
import { useAppMutation } from '../../hooks/useAppMutation';
import { useCustomerMasterActions } from '../../hooks/useCustomerMaster';
import { keyHint } from '../../keyboard/keys';
import { useKeys } from '../../keyboard/useKeys';

/** The minimum shelf life block; nothing when the service does not say (an older release). */
export function ShelfLifeBlock({ customer: c }: { customer: CustomerView }) {
  const mayManage = useActor().can(DESK_ACCESS.shelfLifeManage);
  const [editing, setEditing] = useState(false);
  if (c.minShelfLifeDays === undefined) return null;
  return (
    <section className="card p-5" aria-label="Minimum shelf life">
      <SectionTitle
        action={
          mayManage &&
          !c.sisterCompany && (
            <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>
              <CalendarRange className="h-4 w-4" /> Change minimum
            </Button>
          )
        }
      >
        Minimum shelf life
      </SectionTitle>
      <p className="text-sm font-semibold text-slate-900">{minShelfLifeWords(c.minShelfLifeDays)}</p>
      <p className="mt-2 text-xs text-slate-500">
        {c.sisterCompany
          ? "The sister company's own ledger takes no minimum shelf life."
          : c.minShelfLifeDays > 0
            ? 'Order entry offers batches with fewer days left only with a reason, and such an order waits for the supervisor’s approval. An instant counter sale refuses them.'
            : 'Any batch that has not expired can be sold to this customer.'}
      </p>
      {editing && <ShelfLifeDialog customer={c} onClose={() => setEditing(false)} />}
    </section>
  );
}

/** Change the minimum: 0 to 365 days, with the reason recorded with the change. */
export function ShelfLifeDialog({ customer, onClose }: { customer: CustomerView; onClose: () => void }) {
  const actions = useCustomerMasterActions();
  const ids = useId();
  const [start] = useState(() => shelfLifeFormOf(customer.minShelfLifeDays));
  const [f, setF] = useState<ShelfLifeForm>(start);
  const [tried, setTried] = useState(false);
  const problems = shelfLifeProblems(f);
  const show = (k: ShelfLifeField) => (tried ? problems[k] : undefined);
  const valid = Object.keys(problems).length === 0;
  const body = valid ? shelfLifeBody(f, customer.minShelfLifeDays) : null;

  const save = useAppMutation(() => actions.setShelfLife(customer.id, body!), {
    success: (r) => `${r.name}: minimum shelf life now ${minShelfLifeWords(r.minShelfLifeDays).toLowerCase()}.`,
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
  useKeys('Minimum shelf life', [{ id: 'save', run: () => submit() }]);
  const dirty = start.days !== f.days || f.reason.trim().length > 0;
  const refusal = save.error ? (shelfLifeRefusal(save.error) ?? save.error.message) : null;

  return (
    <Dialog
      open
      size="md"
      title={`Minimum shelf life for ${customer.name}`}
      subtitle={`Now: ${minShelfLifeWords(customer.minShelfLifeDays).toLowerCase()}.`}
      dirty={dirty}
      dismissible={!save.isPending}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={save.isPending}>
            Cancel
          </Button>
          <Button type="submit" form={`${ids}-form`} busy={save.isPending} busyLabel="Saving…" data-primary>
            Save minimum <ButtonKey>{keyHint('save')}</ButtonKey>
          </Button>
        </>
      }
    >
      <form id={`${ids}-form`} noValidate onSubmit={submit} className="grid gap-4">
        <Field label="Days left at least" problem={show('days')} hint={`0 for no minimum, up to ${SHELF_LIFE_MAX}. A batch with fewer days left needs a reason and the supervisor's approval on an order.`}>
          <NumberInput
            inputMode="numeric"
            className="text-right"
            min={0}
            max={SHELF_LIFE_MAX}
            autoFocus
            value={f.days}
            onChange={(e) => setF((x) => ({ ...x, days: e.target.value.replace(/\D/g, '') }))}
            aria-invalid={!!show('days') || undefined}
          />
        </Field>
        <Field label="Reason" problem={show('reason')} hint={`Recorded with the change (at least ${SHELF_NOTE_MIN} characters).`}>
          <input className="input" value={f.reason} maxLength={500} onChange={(e) => setF((x) => ({ ...x, reason: e.target.value }))} aria-invalid={!!show('reason') || undefined} placeholder="Why the minimum changes" />
        </Field>
        <p className="text-xs text-slate-600">Orders already submitted keep the minimum they were placed with; the next order or edit uses the new one.</p>
        {tried && valid && !body && <ErrorBox>Nothing to save: the minimum is already {minShelfLifeWords(customer.minShelfLifeDays).toLowerCase()}.</ErrorBox>}
        {refusal && <ErrorBox error={save.error}>{refusal}</ErrorBox>}
      </form>
    </Dialog>
  );
}
