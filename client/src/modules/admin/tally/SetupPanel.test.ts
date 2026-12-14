// 0.2.0 step 3-4: the guided setup of a Tally PC. The step shown as next is the first neither done nor skipped; the setup is looked
// at again only while a step waits on the PC (the enrolment, the first hello, a list being read); the pairing's refusals of an app
// are said in words.
import { describe, expect, it } from 'vitest';
import type { ApiTallySetup } from '../../../api/tallyAdmin';
import { setupWaits } from '../../../hooks/useTally';
import { checkShown, checksLine, checkTitle, connectionLine, currentStep, listLine, pairDefaults, readBeforePairing, refusal, setupFinished, syncStartLine } from './SetupPanel';
import { splitPairings } from './ConnectionsPanel';

const list = { readAt: null, reading: false, parked: false, askedAt: null, error: null };
const base = (over: Partial<ApiTallySetup> = {}): ApiTallySetup => ({
  companyId: 'CTL',
  connection: null,
  app: null,
  connector: { heard: false, lastHelloAt: null, waitingSince: null, version: null, update: null },
  lists: { masters: { ...list }, types: { ...list } },
  ownersRead: true,
  checks: [],
  summary: { ok: 0, missing: 0, notRead: 0 },
  steps: (['APP', 'ENROL', 'PAIR', 'HELLO', 'CHECKS'] as const).map((key) => ({ key, done: false, skipped: false })),
  at: '2026-12-06T10:00:00.000Z',
  ...over,
});
const steps = (done: string[], skipped: string[] = []) => (['APP', 'ENROL', 'PAIR', 'HELLO', 'CHECKS'] as const).map((key) => ({ key, done: done.includes(key), skipped: skipped.includes(key) }));

describe('the guided setup', () => {
  it('names the first step neither done nor skipped as next, none when all are done', () => {
    expect(currentStep(base())).toBe('APP');
    expect(currentStep(base({ steps: steps(['APP']) }))).toBe('ENROL');
    expect(currentStep(base({ steps: steps(['PAIR'], ['APP', 'ENROL']) }))).toBe('HELLO');
    expect(currentStep(base({ steps: steps(['APP', 'ENROL', 'PAIR', 'HELLO', 'CHECKS']) }))).toBeNull();
  });

  it('looks again only while the PC is waited for', () => {
    expect(setupWaits(base())).toBe(false);
    expect(setupWaits(base({ app: { clientId: 'c', read: true, found: true, enrolled: false } }))).toBe(true);
    expect(setupWaits(base({ app: { clientId: 'c', read: true, found: true, enrolled: true } }))).toBe(false);
    const connection = { id: 'x' } as unknown as ApiTallySetup['connection'];
    expect(setupWaits(base({ connection }))).toBe(true);
    expect(setupWaits(base({ connection, connector: { heard: true, lastHelloAt: '2026-12-06T10:00:00.000Z', waitingSince: null, version: '0.2.0', update: null } }))).toBe(false);
    expect(setupWaits(base({ lists: { masters: { ...list, reading: true }, types: { ...list } } }))).toBe(true);
  });

  it('says the pairing’s refusals of an app in words', () => {
    const err = (code: string) => Object.assign(new Error('raw'), { code });
    expect(refusal(err('EXTERNAL_APP_NOT_FOUND')).message).toMatch(/No Tally connector app/);
    expect(refusal(err('EXTERNAL_APP_DISABLED')).message).toMatch(/disabled/);
    expect(refusal(err('EXTERNAL_APP_COMPANY_NOT_ALLOWED')).message).toMatch(/may not work in this book/);
    expect(refusal(err('OTHER')).message).toBe('raw');
  });
});

// 14 Dec 2026 (live pairing on staging): step 5 called ledgers "Missing" from a read made under an older pairing (11 Dec) while the
// new read ran; the pairing opened on Real Tally for one book and on Simulated for the other; ten disabled pairings were ten cards.
describe('step 5 never calls a name missing from a read older than this pairing', () => {
  const pairedAt = '2026-12-14T05:00:00.000Z';
  const connection = { id: 'p2', createdAt: pairedAt } as unknown as ApiTallySetup['connection'];
  const check = (area: 'LEDGER' | 'GROUP' | 'VOUCHER_TYPE' | 'COMPANY', state: 'OK' | 'MISSING' | 'NOT_READ') => ({ area, key: `${area}:x`, name: 'Sales', state, text: 'Not in Tally.' });
  const lists = (readAt: string | null, reading = false) => ({ masters: { ...list, readAt, reading }, types: { ...list, readAt: '2026-12-14T06:00:00.000Z' } });

  it('knows a read made before the pairing', () => {
    expect(readBeforePairing('2026-12-11T10:00:00.000Z', pairedAt)).toBe(true);
    expect(readBeforePairing('2026-12-14T06:00:00.000Z', pairedAt)).toBe(false);
    expect(readBeforePairing(null, pairedAt)).toBe(false);
    expect(readBeforePairing('2026-12-11T10:00:00.000Z', null)).toBe(false);
  });

  it('shows a ledger missing from the 11 Dec read as not read since pairing, and as being read while the new read runs', () => {
    const s = { connection, lists: lists('2026-12-11T10:00:00.000Z') };
    expect(checkShown(check('LEDGER', 'MISSING'), s)).toMatchObject({ state: 'STALE', label: 'Not read since pairing', tone: 'amber' });
    expect(checkShown(check('LEDGER', 'MISSING'), { connection, lists: lists('2026-12-11T10:00:00.000Z', true) }).label).toBe('Being read again');
    // The voucher types were read after the pairing: their "missing" stands; a company check is not from a list
    expect(checkShown(check('VOUCHER_TYPE', 'MISSING'), s)).toMatchObject({ state: 'MISSING', label: 'Missing' });
    expect(checkShown(check('COMPANY', 'MISSING'), s).label).toBe('Needs fixing');
    expect(checkShown(check('LEDGER', 'OK'), s).label).toBe('Found');
    // A read of this pairing: missing is missing
    expect(checkShown(check('LEDGER', 'MISSING'), { connection, lists: lists('2026-12-14T06:00:00.000Z') }).label).toBe('Missing');
    // No name at all (no bank chosen for UPI) is the app's own gap: missing, however old Tally's list (16 Dec 2026)
    expect(checkShown({ ...check('LEDGER', 'MISSING'), name: null }, s).label).toBe('Missing');
  });

  it('counts what is still to read apart from what is missing', () => {
    expect(checksLine([{ state: 'OK' }, { state: 'STALE' }, { state: 'STALE' }])).toBe('1 found, 0 missing, 2 not read yet.');
    expect(checksLine([{ state: 'OK' }, { state: 'MISSING' }])).toBe('1 found, 1 missing, 0 not read yet. Make what is missing in Tally, or choose or change the name under Names.');
    expect(checksLine([{ state: 'OK' }])).toBe('Every name this book sends is in Tally.');
  });

  it('says what each connection check checks and its result in its own words, and counts them apart from the names', () => {
    const at = (key: string, area: 'APP' | 'COMPANY' | 'LEDGER' = 'COMPANY') => checkTitle({ area, key });
    expect(at('company.open')).not.toBe(at('company.mapping'));
    expect([at('app.found', 'APP'), at('app.active', 'APP'), at('app.company', 'APP')]).toEqual(['Connector app', 'Connector enrolled', 'App may use this book']);
    expect(at('ledgers.cgst', 'LEDGER')).toBe('Ledger');
    const s = { connection, lists: lists(null) };
    expect(checkShown(check('COMPANY', 'OK'), s).label).toBe('OK');
    expect(checkShown(check('COMPANY', 'NOT_READ'), s)).toMatchObject({ label: 'Not known yet', tone: 'amber' });
    const open = (state: 'OK' | 'NOT_READ') => ({ area: 'COMPANY' as const, key: 'company.open', state });
    expect(connectionLine([open('OK'), check('LEDGER', 'MISSING')])).toBeNull();
    expect(connectionLine([open('NOT_READ'), check('LEDGER', 'MISSING')])).toBe('Check the connection first: Company open in Tally.');
  });

  it('says when each list was read, that it was before this pairing, and that a new read runs', () => {
    expect(listLine('Ledgers and groups', { ...list, readAt: '2026-12-11T10:00:00.000Z', reading: true }, pairedAt)).toMatch(/^Ledgers and groups: read .+, before this pairing; a new read is running$/);
    expect(listLine('Voucher types', { ...list, readAt: '2026-12-14T06:00:00.000Z' }, pairedAt)).not.toMatch(/before this pairing|running/);
    expect(listLine('Voucher types', { ...list }, pairedAt)).toBe('Voucher types: not read yet');
    expect(listLine('Voucher types', { ...list, parked: true, error: 'TIMEOUT' }, pairedAt)).toBe('Voucher types: not read yet; the new read stopped (TIMEOUT): resume it on the Pull tab');
  });
});

describe('the pairing opens on what this book has', () => {
  const app = (over: Record<string, unknown> = {}) => ({ clientId: 'a1', type: 'TALLY_CONNECTOR', status: 'ACTIVE', companies: ['FS'], activeKeys: 1, lastTokenAt: null, createdAt: '2026-12-10T10:00:00.000Z', ...over });

  it('on Real Tally with the app chosen on step 1', () => {
    expect(pairDefaults('chosen', [app()], 'FS')).toEqual({ mode: 'REAL', clientId: 'chosen' });
  });

  it('else on Real Tally with the book’s enrolled connector app, the one that signed in last', () => {
    const apps = [app({ clientId: 'old', lastTokenAt: '2026-12-11T10:00:00.000Z' }), app({ clientId: 'new', lastTokenAt: '2026-12-14T10:00:00.000Z' })];
    expect(pairDefaults(null, apps, 'FS')).toEqual({ mode: 'REAL', clientId: 'new' });
  });

  it('else on Simulated: no app, not enrolled, disabled, another book, another type', () => {
    expect(pairDefaults(null, [], 'FS')).toEqual({ mode: 'SIMULATED', clientId: null });
    expect(pairDefaults(null, undefined, 'FS').mode).toBe('SIMULATED');
    expect(pairDefaults(null, [app({ activeKeys: 0 })], 'FS').mode).toBe('SIMULATED');
    expect(pairDefaults(null, [app({ status: 'DISABLED' })], 'FS').mode).toBe('SIMULATED');
    expect(pairDefaults(null, [app({ companies: ['CTL'] })], 'FS').mode).toBe('SIMULATED');
    expect(pairDefaults(null, [app({ type: 'OTHER' })], 'FS').mode).toBe('SIMULATED');
    expect(pairDefaults(null, [app()], null).mode).toBe('SIMULATED');
  });

  it('says plainly what the sync start means', () => {
    expect(syncStartLine('2026-12-14')).toMatch(/^Documents made on or after .*2026 go to Tally\. Documents made before it are not sent\.$/);
    expect(syncStartLine('2026-12-14', 'the simulated Tally')).toContain('go to the simulated Tally.');
    expect(syncStartLine('')).toBe('Choose the date sync starts from.');
  });
});

describe('the connections list', () => {
  it('puts the active pairing apart from the earlier, disabled ones, in the order listed', () => {
    const rows = [{ id: 'a', status: 'ACTIVE' }, { id: 'b', status: 'DISABLED' }, { id: 'c', status: 'DISABLED' }];
    const { active, earlier } = splitPairings(rows);
    expect(active.map((r) => r.id)).toEqual(['a']);
    expect(earlier.map((r) => r.id)).toEqual(['b', 'c']);
    expect(splitPairings(rows.slice(1)).active).toEqual([]);
  });
});

describe('setupFinished (18 Dec 2026: the steps fold when all are done)', () => {
  const all = steps(['APP', 'ENROL', 'PAIR', 'HELLO', 'CHECKS']);
  it('folds only when every step is done or not needed and nothing is watched', () => {
    expect(setupFinished(base())).toBe(false);
    expect(setupFinished(base({ steps: steps(['APP', 'ENROL', 'PAIR', 'HELLO']) }))).toBe(false);
    expect(setupFinished(base({ steps: all }))).toBe(true);
    expect(setupFinished(base({ steps: steps(['PAIR', 'HELLO', 'CHECKS'], ['APP', 'ENROL']) }))).toBe(true);
  });
  it('opens again while a list of Tally is being read', () => {
    expect(setupFinished(base({ steps: all, lists: { masters: { ...list, reading: true }, types: { ...list } } }))).toBe(false);
  });
});
