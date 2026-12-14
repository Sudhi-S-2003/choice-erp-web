// An external app's change sends only what changed, and says when a book is taken away (the service ends the open sign-ins).
import { describe, expect, it } from 'vitest';
import { appChange, keyAgeDays, keyAgeText, keysLine } from './externalApps';

const app = { name: 'Tally PC, office', companies: ['CTL', 'FS'] };

describe('appChange', () => {
  it('sends nothing when nothing changed, the books in any order included', () => {
    expect(appChange(app, ' Tally PC, office ', ['FS', 'CTL']).body).toBeNull();
  });
  it('sends the name alone, without touching the books', () => {
    expect(appChange(app, 'Tally PC, accounts', ['CTL', 'FS'])).toEqual({ body: { name: 'Tally PC, accounts' }, removed: [], added: [] });
  });
  it('sends the books and names the one taken away', () => {
    expect(appChange(app, 'Tally PC, office', ['CTL'])).toEqual({ body: { companies: ['CTL'] }, removed: ['FS'], added: [] });
    expect(appChange({ ...app, companies: ['CTL'] }, 'Tally PC, office', ['CTL', 'FS'])).toEqual({ body: { companies: ['CTL', 'FS'] }, removed: [], added: ['FS'] });
  });
});

describe('key age (0.2.0 step 3-4)', () => {
  const at = new Date('2026-12-06T10:00:00Z');
  it('counts whole days, never below 0', () => {
    expect(keyAgeDays('2026-12-06T01:00:00Z', at)).toBe(0);
    expect(keyAgeDays('2026-12-05T09:59:00Z', at)).toBe(1);
    expect(keyAgeDays('2025-12-06T10:00:00Z', at)).toBe(365);
    expect(keyAgeDays('2026-12-07T00:00:00Z', at)).toBe(0);
    expect(keyAgeDays(null, at)).toBe(0);
  });
  it('says it in words', () => {
    expect(keyAgeText('2026-12-06T01:00:00Z', at)).toBe('added today');
    expect(keyAgeText('2026-12-05T09:00:00Z', at)).toBe('1 day old');
    expect(keyAgeText('2026-10-27T10:00:00Z', at)).toBe('40 days old');
  });
  it('names the oldest key and, with two, asks for the older to be retired', () => {
    expect(keysLine(undefined, at)).toEqual({ age: null, retireOlder: false });
    expect(keysLine(['2026-10-27T10:00:00Z'], at)).toEqual({ age: '40 days old', retireOlder: false });
    expect(keysLine(['2026-10-27T10:00:00Z', '2026-12-06T09:00:00Z'], at)).toEqual({ age: '40 days old', retireOlder: true });
  });
});
