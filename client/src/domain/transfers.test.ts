import { describe, expect, it } from 'vitest';
import { transferEwayWords } from './transfers';

const ewb = (status: string, ewbNo: string | null = '321047250706') => ({ ewayBillId: 'ewb-1', ewbNo, status, docNo: 'DC-00042/26-27', generatedAt: null, validUpto: null, vehicleNo: 'KL01AB1234' });

describe('a transfer\'s e-Way Bill in words (0.2.0 D2-52, D5)', () => {
  it('compliance\'s real number and its state; pending while it is asked; never a number of inventory\'s own', () => {
    expect(transferEwayWords(ewb('ACTIVE'))).toEqual({ text: 'e-Way Bill 3210 4725 0706', tone: 'emerald', ready: true });
    expect(transferEwayWords(ewb('PART_A')).text).toBe('e-Way Bill 3210 4725 0706 · Part B to enter');
    expect(transferEwayWords(ewb('EXPIRED')).tone).toBe('rose');
    expect(transferEwayWords(ewb('CANCELLED'))).toEqual({ text: 'e-Way Bill 3210 4725 0706 cancelled', tone: 'rose', ready: false });
    expect(transferEwayWords(ewb('PENDING', null))).toEqual({ text: 'e-Way Bill pending', tone: 'amber', ready: false });
    expect(transferEwayWords(ewb('PENDING_RETRY', null)).text).toBe('e-Way Bill pending');
    expect(transferEwayWords(ewb('DEAD_LETTER', null)).ready).toBe(false);
    expect(transferEwayWords(null).text).toBe('e-Way Bill pending');
    // Received: an e-Way Bill that ran out since is no alarm; a cancelled one still says so
    expect(transferEwayWords(ewb('EXPIRED'), true)).toEqual({ text: 'e-Way Bill 3210 4725 0706', tone: 'slate', ready: true });
    expect(transferEwayWords(ewb('CANCELLED'), true).tone).toBe('rose');
  });
});
