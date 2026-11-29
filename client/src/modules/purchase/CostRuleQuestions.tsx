// The cost-rule question (release 0.1.0, step 3, A6; the owner's D-B1), shared by the two places a supplier bill is entered:
// purchase's Enter supplier bill (modules/purchase/Bills.tsx) and the scan desk's scanned bill (modules/scan/ScanReview.tsx).
// The words and rules are domain/costRule.ts; which lines ask it is procurement's bill preview (needsCostRule).
import { Layers } from 'lucide-react';
import { useId } from 'react';
import { cx } from '../../components/ui';
import { choiceOf, COST_RULE_CHOICES, COST_RULE_REASON_MAX, COST_RULE_WORDS, costRuleProblem, type BillCostQuestion, type CostChoice, type CostChoices } from '../../domain/costRule';
import { formatINR } from '../../lib/format';

/**
 * The cost-rule question (S3 A6, D-B1) for each bill line the preview marks: its goods went into a lot that also holds other
 * stock at a cost other than this bill's rate. Average it in is pre-selected; another rule needs a reason. The lots' current
 * cost and free quantity show only when the preview carries them (pricing:cost_view). Radios: arrow keys move within a line's
 * choices, Tab to the next line; each choice is a whole-row target.
 */
export function CostRuleQuestions({
  questions,
  nameOf,
  choices,
  onChange,
  dim,
}: {
  questions: readonly BillCostQuestion[];
  nameOf: (poLineId: string) => string;
  choices: CostChoices;
  onChange: (poLineId: string, c: CostChoice) => void;
  dim: boolean;
}) {
  const titleId = useId();
  if (questions.length === 0) return null;
  return (
    <section aria-labelledby={titleId} className={cx('mt-4 space-y-3 rounded-xl border border-sky-200 bg-sky-50/60 p-3 transition-opacity', dim && 'opacity-60')}>
      <div>
        <h3 id={titleId} className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <Layers className="h-4 w-4 shrink-0" aria-hidden /> How should this bill&rsquo;s rate apply to the stock already in the lot?
        </h3>
        <p className="mt-0.5 text-xs text-slate-700">
          {questions.length === 1 ? 'One line went' : `${questions.length} lines went`} into a lot that also holds stock from other receipts at a different cost. Average it in is chosen for you: change it only when the cost should be worked out another way.
        </p>
      </div>
      {questions.map((q) => {
        const c = choiceOf(choices, q.poLineId);
        const problem = costRuleProblem(c);
        const costed = q.lots.filter((l) => l.costRate != null);
        return (
          <fieldset key={q.poLineId} className="rounded-lg bg-white p-3 ring-1 ring-inset ring-slate-200">
            <legend className="px-1 text-sm font-semibold text-slate-900">{nameOf(q.poLineId)}</legend>
            <p className="text-xs text-slate-600">
              {q.lots.length === 1 ? 'Lot' : 'Lots'} {q.lots.map((l) => l.label).join(', ')}
              {costed.length > 0 &&
                `: now ${costed.map((l) => `${formatINR(l.costRate!)} a unit${l.qtyFree != null ? `, ${l.qtyFree.toLocaleString('en-IN', { maximumFractionDigits: 3 })} free` : ''}`).join('; ')}`}
            </p>
            <div className="mt-2 grid gap-2 lg:grid-cols-3">
              {COST_RULE_CHOICES.map((o) => (
                <label
                  key={o.value}
                  className={cx(
                    'flex min-h-[44px] cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2 [@media(pointer:coarse)]:min-h-[48px]',
                    c.rule === o.value ? 'border-brand-500 bg-brand-50 ring-1 ring-brand-500' : 'border-slate-200 hover:border-slate-300',
                  )}
                >
                  <input type="radio" name={`cost-rule-${q.poLineId}`} className="mt-1 h-4 w-4" checked={c.rule === o.value} onChange={() => onChange(q.poLineId, { ...c, rule: o.value })} />
                  <span>
                    <span className="block text-sm font-semibold text-slate-800">{o.label}</span>
                    <span className="block text-xs text-slate-600">{o.explain}</span>
                  </span>
                </label>
              ))}
            </div>
            {c.rule !== 'AVERAGE' && (
              <label className="mt-2 block">
                <span className="label">Why {COST_RULE_WORDS[c.rule]} instead of the average?</span>
                <input
                  className={cx('input', problem && c.reason !== '' && 'border-amber-400')}
                  value={c.reason}
                  maxLength={COST_RULE_REASON_MAX}
                  onChange={(e) => onChange(q.poLineId, { ...c, reason: e.target.value })}
                  placeholder="Old receipt was billed short; supplier corrected the rate"
                  aria-invalid={!!problem || undefined}
                />
                {problem && <span className="mt-1 block text-xs text-amber-800">{problem}</span>}
              </label>
            )}
          </fieldset>
        );
      })}
    </section>
  );
}
