// A5: the status chip on a document. Everyone sees it; it carries a word, never a value. A document from before the sync start
// has no job, so no chip.
import { useTallyChips } from '../hooks/useApi';
import type { TallyJobKind } from '../types';
import { Badge } from './ui';

export function TallyChip({ kind, docId, className }: { kind: TallyJobKind; docId: string | null | undefined; className?: string }) {
  const { data } = useTallyChips();
  const chip = docId ? data?.[`${kind}:${docId}`] : null;
  if (!chip) return null;
  return (
    <Badge tone={chip.tone} className={className}>
      {chip.label}
    </Badge>
  );
}
