// Tally sync → Reading → Read from Tally: every read tally-sync keeps a place for is named in words. The list is tally-sync's
// TallyPullStream enum (prisma/schema.prisma), read on 18 Dec 2026, when MASTER_CHANGES and BALANCES showed as raw codes.
import { describe, expect, it } from 'vitest';
import { READ_STREAMS, streamWords } from './ReadingPanel';

const SERVICE_STREAMS = ['CHANGES', 'NIGHT_LIST', 'MASTERS', 'TYPES', 'MASTER_CHANGES', 'BALANCES'];

describe('streamWords', () => {
  it('names every stream tally-sync sends, never by its code', () => {
    for (const s of SERVICE_STREAMS) {
      expect(streamWords(s)).not.toBe(s);
      expect(streamWords(s)).not.toMatch(/^[A-Z_]+$/);
    }
    expect(Object.keys(READ_STREAMS).sort()).toEqual([...SERVICE_STREAMS].sort());
  });

  it('names the two that showed their code', () => {
    expect(streamWords('MASTER_CHANGES')).toBe('Ledgers, groups, items and units changed in Tally');
    expect(streamWords('BALANCES')).toBe('Weekly check of customer and supplier balances');
  });

  it('says a stream the web does not know yet in words', () => {
    expect(streamWords('SOMETHING_NEW')).toBe('Another read of Tally');
  });
});
