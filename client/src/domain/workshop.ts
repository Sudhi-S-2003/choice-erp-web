// A vehicle's workshop stay (logistics-dispatch-service, fleet/vehicles.service.ts): the checks the service makes on a
// correction of an open stay (0.2.0 piece 9d), made in the form first so a problem shows by its field.

/** The problems of a stay correction, by field: the work is needed; a return date is today or later, unless left as it was. */
export function stayProblems(f: { reason: string; backOn: string }, was: string, today: string): Record<string, string> {
  const problems: Record<string, string> = {};
  if (!f.reason.trim()) problems.reason = 'What the work is.';
  if (f.backOn && f.backOn !== was && f.backOn < today) problems.backOn = 'Today or later.';
  return problems;
}

/** How a stay ended in the workshop history: still in, back, or cancelled (entered by mistake). */
export function stayState(s: { endedAt?: string | null; cancelledAt?: string | null }): 'in' | 'back' | 'cancelled' {
  if (s.cancelledAt) return 'cancelled';
  return s.endedAt ? 'back' : 'in';
}
