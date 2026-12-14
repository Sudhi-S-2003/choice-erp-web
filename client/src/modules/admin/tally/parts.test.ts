import { describe, expect, it } from 'vitest';
import { jobWhen, queueEmptyLine, xmlInLines } from './parts';
import { totalsGap } from './DifferencesPanel';

describe('xmlInLines', () => {
  it('puts each element on its own line, set in by its depth, and changes no value', () => {
    const xml = '<ENVELOPE><HEADER><VERSION>1</VERSION></HEADER><BODY><A NAME="x &gt; y"/><PARTY>A &amp; B</PARTY></BODY></ENVELOPE>';
    const lines = xmlInLines(xml);
    expect(lines.split('\n')).toEqual(['<ENVELOPE>', '  <HEADER>', '    <VERSION>1</VERSION>', '  </HEADER>', '  <BODY>', '    <A NAME="x &gt; y"/>', '    <PARTY>A &amp; B</PARTY>', '  </BODY>', '</ENVELOPE>']);
    expect(lines.replace(/\n\s*/g, '')).toBe(xml);
  });
});

describe('queueEmptyLine', () => {
  it('says all is sent only when nothing waits for a person', () => {
    expect(queueEmptyLine(0)).toMatch(/every document/);
    expect(queueEmptyLine(1)).not.toMatch(/every document/);
  });
});

describe('jobWhen (18 Dec 2026, the jobs table)', () => {
  const at = new Date('2026-12-18T12:00:00.000Z');
  it('says how long a job not yet in Tally has waited since it was made', () => {
    const w = jobWhen({ state: 'DLQ', createdAt: '2026-12-18T08:00:00.000Z', syncedAt: null }, at);
    expect(w.text).toBe('4 h ago');
    expect(w.title).toMatch(/^Made /);
  });
  it('gives the time it reached Tally once it did', () => {
    const w = jobWhen({ state: 'SYNCED', createdAt: '2026-12-18T08:00:00.000Z', syncedAt: '2026-12-18T08:01:00.000Z' }, at);
    expect(w.text).not.toMatch(/ago/);
    expect(w.title).toMatch(/^In Tally /);
  });
  it('keeps the waiting time for a job that differs after it went (its synced time is not what matters then)', () => {
    expect(jobWhen({ state: 'DRIFT', createdAt: '2026-12-18T11:30:00.000Z', syncedAt: '2026-12-18T11:31:00.000Z' }, at).text).toBe('30 min ago');
  });
});

describe('totalsGap (18 Dec 2026, Differences)', () => {
  const d = { kind: 'EDITED', appLines: [], appTotal: 304, tallyTotal: 293.79 };
  it('says both totals and how far apart they are', () => {
    expect(totalsGap(d)).toBe('The app ₹304.00, Tally ₹293.79: ₹10.21 apart.');
  });
  it('says nothing when they agree, one is unknown, the app has no version, or Tally deleted it', () => {
    expect(totalsGap({ ...d, tallyTotal: 304 })).toBeNull();
    expect(totalsGap({ ...d, tallyTotal: null })).toBeNull();
    expect(totalsGap({ ...d, appLines: null })).toBeNull();
    expect(totalsGap({ ...d, kind: 'DELETED' })).toBeNull();
  });
});
