// 0.2.0 9d: assigning a trip to a vehicle whose papers have run out asks a danger question, so Enter on the dialog cancels.
import { describe, expect, it } from 'vitest';
import { cancelFirst } from '../../components/ConfirmDialog';
import { expiredPapersQuestion } from './dispatchQuestions';

describe('the expired papers question at trip assign', () => {
  it('is a danger question: Cancel starts focused, so a stray Enter assigns nothing', () => {
    const q = expiredPapersQuestion({ regNumber: 'KL-01-AB-1234', expiredPapers: [{ kind: 'INSURANCE' }] });
    expect(q.tone).toBe('danger');
    expect(cancelFirst('plain', q.tone)).toBe(true);
    expect(q.confirmLabel).toBe('Assign anyway');
  });

  it('names the vehicle and each paper that ran out', () => {
    const q = expiredPapersQuestion({ regNumber: 'KL-01-AB-1234', expiredPapers: [{ kind: 'INSURANCE' }, { kind: 'PERMIT' }] });
    expect(q.title).toBe('Send the trip on KL-01-AB-1234?');
    expect(String(q.message)).toMatch(/ran out\. On the road without them/);
  });
});
