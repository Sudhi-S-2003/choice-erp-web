// A5: the status chip on a document. Everyone sees it; it carries a word, never a value. A document from before the sync start says
// it is not sent (0.3.0). Live, the chips of one screen are asked for together (api/tally getTallyChip).
import { useTallyChip } from '../hooks/useApi';
import type { TallyJobKind } from '../types';
import { Badge } from './ui';

export function TallyChip({ kind, docId, className }: { kind: TallyJobKind; docId: string | null | undefined; className?: string }) {
  const { data: chip } = useTallyChip(kind, docId);
  if (!chip) return null;
  return (
    <Badge tone={chip.tone} className={className}>
      {chip.label}
    </Badge>
  );
}
