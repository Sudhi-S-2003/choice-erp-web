// The cost-rule question on a supplier bill line (release 0.1.0, step 3, A6; the owner's D-B1; procurement cost-rule.ts and
// bills.service.ts). A bill line covers every receipt line of the bill's receiving notes for its PO line. When one of their
// lots also holds other stock (another receipt, a transfer, a return, opening stock) at a cost other than the bill's rate,
// the person entering the bill chooses how the rate applies: AVERAGE (pre-selected), WHOLE_LOT or SEPARATE_LOT; any rule but
// AVERAGE needs a reason of at least 3 characters. A line the preview does not mark sends nothing (the service stores
// AVERAGE). Bill entry fails closed: 503 when inventory's lots cannot be read, and nothing is saved.
import type { ApiBillLine, CostRule } from '../api/procurement';
import { isApiError } from '../api/errors';
import { batchLabel } from './inventory';

/** The service's least reason length (cost-rule.ts MIN_REASON_LENGTH). */
export const COST_RULE_REASON_MIN = 3;
/** The service's longest reason (BillLineDto.costRuleReason). */
export const COST_RULE_REASON_MAX = 500;

/** Each rule in plain words: what happens to the lot's cost. AVERAGE first, as the pre-selected one. */
export const COST_RULE_CHOICES: readonly { value: CostRule; label: string; explain: string }[] = [
  {
    value: 'AVERAGE',
    label: 'Average it in (usual)',
    explain: "Only the goods from these receiving notes take this bill's rate. The lot's cost becomes the average of everything in it, weighted by quantity.",
  },
  {
    value: 'WHOLE_LOT',
    label: 'Whole lot at this rate',
    explain: "Every unit in the lot takes this bill's rate, the stock from other receipts included. Choose it when the older cost was wrong too.",
  },
  {
    value: 'SEPARATE_LOT',
    label: 'Keep it as a separate lot',
    explain: "The goods from these receiving notes still free on the shelf move to a new lot at this bill's rate, and the rest of the lot keeps its cost. Goods already reserved or picked stay where they are.",
  },
];

/** "average", "the whole lot", "a separate lot": the rule as a sentence names it. */
export const COST_RULE_WORDS: Record<CostRule, string> = { AVERAGE: 'the weighted average', WHOLE_LOT: "this bill's rate for the whole lot", SEPARATE_LOT: 'a separate lot' };

/** A lot that asks the question. Its cost and free quantity come only to someone holding pricing:cost_view (null otherwise). */
export interface CostRuleLot {
  batchId: string;
  label: string;
  costRate: number | null;
  qtyFree: number | null;
}

/** One bill line that needs the question, as the preview marks it. */
export interface BillCostQuestion {
  poLineId: string;
  lots: CostRuleLot[];
}

/** The preview's lines that need the question (needsCostRule), each with the lots that ask it. */
export function costQuestionsOf(lines: readonly Pick<ApiBillLine, 'poLineId' | 'needsCostRule' | 'costRuleLots'>[]): BillCostQuestion[] {
  return lines
    .filter((l) => l.needsCostRule === true)
    .map((l) => ({
      poLineId: l.poLineId,
      lots: (l.costRuleLots ?? []).map((x) => ({ batchId: x.batchId, label: batchLabel(x), costRate: x.costRate ?? null, qtyFree: x.qtyFree ?? null })),
    }));
}

/** What the person chose for a line: the rule and the reason typed. */
export interface CostChoice {
  rule: CostRule;
  reason: string;
}
export type CostChoices = Readonly<Record<string, CostChoice>>;

/** A line's choice; AVERAGE with no reason until the person picks another. */
export const choiceOf = (choices: CostChoices, poLineId: string): CostChoice => choices[poLineId] ?? { rule: 'AVERAGE', reason: '' };

/** What is wrong with a choice, in words; null when it can be sent. */
export function costRuleProblem(c: CostChoice): string | null {
  if (c.rule === 'AVERAGE') return null;
  return c.reason.trim().length >= COST_RULE_REASON_MIN ? null : `Say why (at least ${COST_RULE_REASON_MIN} characters): it is kept with the bill so the cost can be explained later.`;
}

/** True when every asked line's choice can be sent. */
export const costRulesReady = (questions: readonly BillCostQuestion[], choices: CostChoices) => questions.every((q) => costRuleProblem(choiceOf(choices, q.poLineId)) === null);

/**
 * The bill's lines with the cost rule added where the preview asks it: `costRule` (AVERAGE unless chosen), and the trimmed
 * reason with any other rule. Lines that need no question are sent as they were.
 */
export function withCostRules<L extends { poLineId: string }>(lines: readonly L[], questions: readonly BillCostQuestion[], choices: CostChoices): (L & { costRule?: CostRule; costRuleReason?: string })[] {
  const asked = new Set(questions.map((q) => q.poLineId));
  return lines.map((l) => {
    if (!asked.has(l.poLineId)) return l;
    const c = choiceOf(choices, l.poLineId);
    return c.rule === 'AVERAGE' ? { ...l, costRule: c.rule } : { ...l, costRule: c.rule, costRuleReason: c.reason.trim() };
  });
}

/**
 * Bill entry's refusals about the lots, in plain words (the save's toast and the preview's box). The 503 is inventory's lots
 * that could not be read (procurement fails closed); the two 400s carry the service's own sentence, which names the item and
 * the lots. null for anything else.
 */
export function costRuleRefusal(e: Error): string | null {
  if (!isApiError(e)) return null;
  if (e.status === 503) {
    return "The godown's lot records cannot be read just now, so the bill cannot be checked for how its rate applies to the lots. Nothing was saved. Try again in a minute.";
  }
  if (e.code === 'COST_RULE_REQUIRED' || e.code === 'COST_RULE_REASON_REQUIRED') return e.message;
  return null;
}

/** A saved bill line's rule in words, as the bill dialog shows it. */
export const COST_RULE_SAVED: Record<CostRule, string> = {
  AVERAGE: 'averaged into the lot',
  WHOLE_LOT: "the bill's rate for the whole lot",
  SEPARATE_LOT: "a separate lot at the bill's rate",
};

/** "Lot cost: the bill's rate for the whole lot. Why: Old cost was wrong." The reason only beside a rule other than AVERAGE. */
export function savedRuleWords(rule: CostRule | null, reason: string | null): string | null {
  if (!rule) return null;
  const why = rule !== 'AVERAGE' && reason?.trim() ? ` Why: ${reason.trim()}` : '';
  return `Lot cost: ${COST_RULE_SAVED[rule]}.${why}`;
}

/** The questions shown, with any the latest preview added (one per line, in the order they first came). */
export function mergeQuestions(a: readonly BillCostQuestion[], b: readonly BillCostQuestion[]): BillCostQuestion[] {
  const seen = new Set(a.map((q) => q.poLineId));
  return [...a, ...b.filter((q) => !seen.has(q.poLineId))];
}

/** The end of a conversion that must answer the cost rule: the result, or the questions still to answer (nothing was sent). */
export type CostRuleRound<R> = { kind: 'done'; result: R } | { kind: 'ask'; questions: BillCostQuestion[] };

/**
 * A bill entered where no preview of its own runs (the scan desk's convert-bill): procurement's preview of the same bill
 * (`preview`, POST /payables/bills/preview) says, just before converting, which lines ask the cost rule. A line it asks that
 * the person has not been shown, or a choice not ready (a rule other than AVERAGE without its reason), stops here: nothing is
 * converted and those questions come back to be shown. Otherwise `convert` goes with each asked line's rule and reason, and
 * lines with no question send nothing more. A 503 from the preview (the lots cannot be read) throws as the service's error.
 */
export async function convertWithCostRules<L extends { poLineId: string }, R>(
  lines: readonly L[],
  shown: readonly BillCostQuestion[],
  choices: CostChoices,
  preview: () => Promise<readonly BillCostQuestion[]>,
  convert: (lines: (L & { costRule?: CostRule; costRuleReason?: string })[]) => Promise<R>,
): Promise<CostRuleRound<R>> {
  const asked = await preview();
  const seen = new Set(shown.map((q) => q.poLineId));
  if (asked.some((q) => !seen.has(q.poLineId)) || !costRulesReady(asked, choices)) return { kind: 'ask', questions: [...asked] };
  return { kind: 'done', result: await convert(withCostRules(lines, asked, choices)) };
}
