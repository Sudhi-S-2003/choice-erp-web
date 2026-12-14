// The credit approval's dialog (release 0.1.0, S2; choice-doc plans/0.1.0/S2-CREDIT.md 3.7 and 3.8): approve this bill only,
// as before, or also give the customer the supervisor's allowance, for today or standing (a day at a time until an optional
// last day, or until revoked), and send `allowance { kind, amount, endDate? }` exactly as POST /orders/:id/credit/approve
// takes it. A customer without a credit facility is offered this bill only. The decision note typed on the card is sent as
// it was, and is the allowance's reason too.
//
// Keys: the first choice has the focus; Up and Down (or Left and Right) move between the choices, as in any group of radio
// buttons; Tab goes on to the amount and the last day; Enter opens the review before approving (from a choice too; F there approves, D2-50); Esc cancels, and asks first when
// an amount or a last day was typed. The service's NO_CREDIT_FACILITY and ALLOWANCE_TOO_SMALL show inside the dialog in
// plain words; any other refusal with the service's own sentence.
import { ShieldCheck } from 'lucide-react';
import { useId, useState, type FormEvent, type KeyboardEvent } from 'react';
import { approvalRefusal } from '../../api/creditAllowances';
import { Button, ButtonKey, Field, DateField, Dialog, ErrorBox, NumberInput, cx } from '../../components/ui';
import {
  APPROVAL_CHOICE_LABEL,
  allowanceWords,
  approvalAllowance,
  approvalChoicesFor,
  approvalPreview,
  approvalProblems,
  approvalTyped,
  NEW_APPROVAL,
  type ApprovalChoice,
  type ApprovalField,
  type ApprovalForm,
} from '../../domain/creditAllowance';
import { useActor } from '../../hooks/useActor';
import { useAdminActions, type AdminActions } from '../../hooks/useAdminActions';
import { useAllowanceLeft } from '../../hooks/useApi';
import { useAppMutation } from '../../hooks/useAppMutation';
import { businessToday } from '../../lib/time';
import { formatINR } from '../../lib/format';
import { confirmFinal, type FinalRequest } from '../../store/confirm';

export type CreditApproved = Awaited<ReturnType<AdminActions['approveCredit']>>;

/** What each choice does, under its name. */
const CHOICE_HINT: Record<ApprovalChoice, string> = {
  BILL_ONLY: 'This bill goes on. The next bill over the limit comes back here.',
  TODAY: "Also lets the customer's credit bills over the limit, or overdue past the grace days, pass today up to an amount, with no new approval.",
  STANDING: 'The same every day, up to the amount a day, until the last day you set or until you revoke it.',
};

export interface ApproveCreditDialogProps {
  orderId: string;
  orderNo: string;
  customerId: string;
  customerName: string;
  orderAmount: number;
  /** The customer has a credit limit above 0: only then may an allowance be given. */
  creditFacility: boolean;
  /** The decision note typed on the card (required there): sent as it is. */
  note: string;
  onClose: () => void;
  onApproved: (result: CreditApproved) => void;
}

export function ApproveCreditDialog({ orderId, orderNo, customerId, customerName, orderAmount, creditFacility, note, onClose, onApproved }: ApproveCreditDialogProps) {
  const admin = useAdminActions();
  const actor = useActor();
  const ids = useId();
  // Today in India, for the last day's earliest
  const [today] = useState(() => businessToday());
  const [f, setF] = useState<ApprovalForm>(NEW_APPROVAL);
  const [tried, setTried] = useState(false);
  const choices = approvalChoicesFor(creditFacility);
  const problems = approvalProblems(f, today);
  const valid = Object.keys(problems).length === 0;
  const show = (k: ApprovalField) => (tried ? problems[k] : undefined);
  const preview = approvalPreview(f, today);
  // The customer's allowance running now (order:create reads it): a new one ends it (D-C5)
  const current = useAllowanceLeft(creditFacility ? customerId : null).data?.allowance ?? null;

  const approve = useAppMutation(() => admin.approveCredit(orderId, note, actor.id, approvalAllowance(f)), {
    // The refusal shows in the dialog, in plain words where it has them
    quietError: true,
    onSuccess: onApproved,
  });
  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    setTried(true);
    if (!valid || approve.isPending) return;
    // D2-50: validated, then the review; Enter here opens it, F in it approves
    void confirmFinal({
      ...holdDecisionReview({ hold: 'credit', decision: 'approve', orderNo, customer: customerName, amount: orderAmount, note, covers: preview ? `${APPROVAL_CHOICE_LABEL[f.choice]}: ${preview}` : APPROVAL_CHOICE_LABEL[f.choice] }),
      send: () => approve.mutateAsync(),
    });
  };
  // Enter on a choice approves, as Enter in a field does (a radio button has no Enter of its own)
  const enterOnChoice = (e: KeyboardEvent<HTMLFormElement>) => {
    if (e.key === 'Enter' && e.target instanceof HTMLInputElement && e.target.type === 'radio') {
      e.preventDefault();
      submit();
    }
  };
  // A change after a refusal clears it: the next Enter is a new try
  const change = (patch: Partial<ApprovalForm>) => {
    if (approve.error) approve.reset();
    setF((x) => ({ ...x, ...patch }));
  };
  const refusal = approve.error ? (approvalRefusal(approve.error, customerName) ?? approve.error.message) : null;

  return (
    <Dialog
      open
      size="md"
      title={`Approve credit for ${orderNo}`}
      subtitle={`${customerName} · ${formatINR(orderAmount)}`}
      dirty={approvalTyped(f)}
      dismissible={!approve.isPending}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={approve.isPending}>
            Cancel
          </Button>
          <Button type="submit" form={`${ids}-form`} variant="success" busy={approve.isPending} busyLabel="Approving…">
            <ShieldCheck className="h-4 w-4" /> Approve… <ButtonKey>Enter</ButtonKey>
          </Button>
        </>
      }
    >
      <form id={`${ids}-form`} noValidate onSubmit={submit} onKeyDown={enterOnChoice} className="space-y-4">
        <fieldset>
          <legend className="label">What the approval covers</legend>
          <div className="space-y-2">
            {choices.map((c, i) => {
              const on = f.choice === c;
              return (
                <div key={c} className={cx('rounded-xl ring-1 ring-inset', on ? 'bg-brand-50/60 ring-brand-300' : 'ring-slate-200')}>
                  <label className="flex min-h-[48px] cursor-pointer items-start gap-3 px-3 py-2.5">
                    <input
                      type="radio"
                      name={`${ids}-choice`}
                      value={c}
                      checked={on}
                      onChange={() => change({ choice: c })}
                      className="mt-0.5 h-4 w-4 shrink-0"
                      aria-labelledby={`${ids}-${c}-name`}
                      aria-describedby={`${ids}-${c}-hint`}
                      data-autofocus={i === 0 ? '' : undefined}
                    />
                    <span className="min-w-0">
                      <span id={`${ids}-${c}-name`} className="block text-sm font-semibold text-slate-900">
                        {APPROVAL_CHOICE_LABEL[c]}
                      </span>
                      <span id={`${ids}-${c}-hint`} className="block text-xs text-slate-600">
                        {CHOICE_HINT[c]}
                      </span>
                    </span>
                  </label>
                  {on && c !== 'BILL_ONLY' && (
                    <div className="grid gap-3 border-t border-brand-100 px-3 pb-3 pt-2.5 sm:grid-cols-2">
                      <Field label={c === 'TODAY' ? 'Amount for today (₹)' : 'Amount a day (₹)'} htmlFor={`${ids}-amount`} problem={show('amount')} hint="At least the part of this bill not yet approved.">
                        <NumberInput
                          id={`${ids}-amount`}
                          inputMode="decimal"
                          step="0.01"
                          min={0}
                          className="text-right"
                          value={f.amount}
                          onChange={(e) => change({ amount: e.target.value })}
                          aria-invalid={!!show('amount') || undefined}
                        />
                      </Field>
                      {c === 'STANDING' && (
                        <Field label="Last day (optional)" htmlFor={`${ids}-end`} problem={show('endDate')} hint="Leave it empty to run until you revoke it.">
                          <DateField id={`${ids}-end`} value={f.endDate} min={today} clearable onChange={(endDate) => change({ endDate })} />
                        </Field>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </fieldset>

        {!creditFacility && (
          <p className="rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-600 ring-1 ring-inset ring-slate-200">
            {customerName} has no credit facility (credit limit {formatINR(0)}), so no allowance can be given: this bill only.
          </p>
        )}
        {current && f.choice !== 'BILL_ONLY' && (
          <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900 ring-1 ring-inset ring-amber-200">
            This ends {customerName}&rsquo;s current allowance ({allowanceWords(current)}, {formatINR(current.leftToday)} left today). Bills it already passed keep it.
          </p>
        )}
        {preview && (
          <p className="text-sm text-slate-700" role="status">
            New allowance: <b>{preview}</b>. This bill counts against it first.
          </p>
        )}
        <div className="rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-600 ring-1 ring-inset ring-slate-200">
          <span className="font-semibold text-slate-700">Decision note</span> (logged{f.choice !== 'BILL_ONLY' ? ', and the allowance’s reason' : ''}): “{note.trim()}”
        </div>
        {refusal && <ErrorBox error={approve.error}>{refusal}</ErrorBox>}
      </form>
    </Dialog>
  );
}

/**
 * The review before a price or credit hold is decided (D2-50; used by this dialog, CreditOverrides and PriceApprovals): the
 * order, the customer, its value, what the approval covers and the note. The order is not in Tally yet (its invoice goes at
 * trip release), so the fixed line is the local one.
 */
export function holdDecisionReview(a: { hold: 'price' | 'credit'; decision: 'approve' | 'reject'; orderNo: string; customer: string; amount: number; note: string; covers?: string }): FinalRequest {
  const approve = a.decision === 'approve';
  return {
    title: approve ? (a.hold === 'price' ? `Approve the prices on ${a.orderNo}?` : `Approve credit for ${a.orderNo}?`) : `Reject ${a.orderNo} back to draft?`,
    document: `Order ${a.orderNo}`,
    party: a.customer,
    figures: [
      { label: 'Order value', value: formatINR(a.amount) },
      ...(a.covers ? [{ label: 'Approval covers', value: a.covers }] : []),
      { label: approve ? 'Then' : 'Effect', value: approve ? (a.hold === 'price' ? 'The credit check runs next' : 'Released to the godown queue') : 'Back to billing as a draft; its stock released' },
      { label: 'Decision note', value: a.note.trim() },
    ],
    tally: false,
    confirmLabel: approve ? (a.hold === 'price' ? 'Approve prices' : 'Approve credit') : 'Reject to draft',
  };
}
