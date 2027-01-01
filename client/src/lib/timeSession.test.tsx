// P9f in the app, without a server: the session's two zones (GET /auth/me, required), how a screen reads them, the display
// time zone setting (its choices and PATCH /auth/me/preferences), DateTimeText, and the company master's business zone.
// Rendered on the server (no DOM) with the session answered here.
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setConfigForTests } from '../config';
import { authApi } from '../api/auth';
import { configureClient } from '../api/client';
import { getCompanies } from '../api/masters';
import { toCompany } from '../api/masterViews';
import { accountApi } from '../api/staff';
import { DateTimeText } from '../components/DateTimeText';
import { useActor } from '../hooks/useActor';
import { displayZoneOptions, savedDisplayZone } from '../modules/account/DisplayTimeZone';
import { BusinessZone } from '../modules/admin/CompanyMaster';
import { businessZone, displayZone, setTimeZones, timeZoneNames } from './time';

const session = vi.hoisted(() => ({ state: { me: null as null | Record<string, unknown>, activeCompany: 'CTL' as string | null, permissions: new Set<string>() as ReadonlySet<string> } }));
vi.mock('../auth/session', async (importOriginal) => {
  const real = await importOriginal<typeof import('../auth/session')>();
  const useSession = Object.assign(<T,>(select: (s: typeof session.state) => T) => select(session.state), { getState: () => session.state, subscribe: () => () => undefined });
  return { ...real, useSession };
});
const realError = console.error;
const quiet = vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
  if (!String(args[0]).includes('useLayoutEffect does nothing on the server')) realError(...args);
});
afterAll(() => quiet.mockRestore());

let fetchMock: ReturnType<typeof vi.fn>;
const JSON_TYPE = { 'Content-Type': 'application/json' };
const init = (call = 0) => fetchMock.mock.calls[call][1] as RequestInit;
const urlOf = (call = 0) => new URL(fetchMock.mock.calls[call][0] as string, 'http://localhost');
const answer = (data: unknown) => fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ success: true, data, timestamp: '' }), { status: 200, headers: JSON_TYPE }));

beforeEach(() => {
  setConfigForTests({ apiBaseUrl: '/api' });
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  configureClient({ activeCompany: () => 'CTL' });
});
afterEach(() => {
  vi.unstubAllGlobals();
  setTimeZones();
  session.state = { ...session.state, me: null };
});

const ME = { id: 'u1', username: 'anjali', fullName: 'Anjali', actingRole: 'BILLING', roles: [], permissions: [], companies: ['CTL'], godowns: { CTL: 'ALL' }, businessTimeZone: 'Asia/Kolkata', displayTimeZone: 'Asia/Dubai', displayTimeZoneSet: true };

describe('the session’s zones (GET /auth/me)', () => {
  it('reads the business and display zones, which the service always sends', async () => {
    answer(ME);
    const me = await authApi.me();
    expect([me.businessTimeZone, me.displayTimeZone, me.displayTimeZoneSet]).toEqual(['Asia/Kolkata', 'Asia/Dubai', true]);
  });

  it('refuses an answer without them, displayTimeZoneSet included', async () => {
    const { displayTimeZone: _gone, ...older } = ME;
    void _gone;
    answer(older);
    await expect(authApi.me()).rejects.toThrow();
    const { displayTimeZoneSet: _unset, ...noFlag } = ME;
    void _unset;
    answer(noFlag);
    await expect(authApi.me()).rejects.toThrow();
  });

  it('are what lib/time works with once set (auth/session.ts hands them over on sign-in)', () => {
    setTimeZones({ business: ME.businessTimeZone, display: ME.displayTimeZone });
    expect([businessZone(), displayZone()]).toEqual(['Asia/Kolkata', 'Asia/Dubai']);
  });
});

describe('DateTimeText', () => {
  const at = '2026-11-22T10:05:00.000Z';

  it('shows an instant in the person’s display zone with its name, the exact UTC moment in its title', () => {
    session.state = { ...session.state, me: ME };
    setTimeZones({ business: 'Asia/Kolkata', display: 'Asia/Dubai' });
    const html = renderToStaticMarkup(<DateTimeText value={at} style="dateTimeYear" />);
    expect(html).toMatch(/datetime="2026-11-22T10:05:00.000Z"/i);
    expect(html).toContain('title="2026-11-22 10:05:00 UTC · shown in Asia/Dubai"');
    expect(html).toMatch(/>22 Nov 2026, 2:05 pm \S+<\/time>/);
  });

  it('in the company’s zone, no zone name; nothing to show is a dash', () => {
    session.state = { ...session.state, me: { ...ME, displayTimeZone: 'Asia/Kolkata' } };
    expect(renderToStaticMarkup(<DateTimeText value={at} style="time" />)).toContain('>3:35 pm</time>');
    expect(renderToStaticMarkup(<DateTimeText value={null} />)).toBe('<span>—</span>');
  });
});

describe('the display time zone setting (My account)', () => {
  it('offers the company’s zone first, then every IANA zone by the name people know, UTC included', () => {
    const options = displayZoneOptions('Asia/Kolkata', timeZoneNames(), new Date('2026-11-22T10:05:00.000Z'));
    expect(options[0]).toMatchObject({ value: '', label: 'Company time zone (Asia/Kolkata)' });
    const values = options.map((o) => o.value);
    expect(values).toContain('UTC');
    expect(values).toContain('Asia/Kolkata');
    expect(values).not.toContain('Asia/Calcutta');
    expect(options.find((o) => o.value === 'America/New_York')).toMatchObject({ label: 'America/New York', hint: 'GMT-5' });
  });

  it('saves the zone chosen, or null to follow the company, with PATCH /auth/me/preferences, and reads its answer', async () => {
    answer({ businessTimeZone: 'Asia/Kolkata', displayTimeZone: 'Asia/Dubai', displayTimeZoneSet: true });
    await accountApi.setDisplayTimeZone('Asia/Dubai');
    expect(init().method).toBe('PATCH');
    expect(urlOf().pathname).toBe('/api/auth/me/preferences');
    expect(JSON.parse(init().body as string)).toEqual({ displayTimeZone: 'Asia/Dubai' });
    answer({ businessTimeZone: 'Asia/Kolkata', displayTimeZone: 'Asia/Kolkata', displayTimeZoneSet: false });
    expect(await accountApi.setDisplayTimeZone(null)).toEqual({ businessTimeZone: 'Asia/Kolkata', displayTimeZone: 'Asia/Kolkata', displayTimeZoneSet: false });
    expect(JSON.parse(init(1).body as string)).toEqual({ displayTimeZone: null });
  });

  it('shows the zone as auth stored it (Temporal’s spelling), not as it was typed', async () => {
    answer({ businessTimeZone: 'Asia/Kolkata', displayTimeZone: 'America/New_York', displayTimeZoneSet: true });
    const p = await accountApi.setDisplayTimeZone('america/new_york');
    expect(savedDisplayZone(p)).toBe('America/New_York');
  });

  it('refuses an answer without the three fields', async () => {
    answer({ message: 'ok' });
    await expect(accountApi.setDisplayTimeZone('Asia/Dubai')).rejects.toThrow();
  });

  it('carries displayTimeZoneSet through useActor: a chosen zone equal to the company’s is still a choice', () => {
    function Probe() {
      const a = useActor();
      return <span>{`${a.displayTimeZone}|${a.displayTimeZoneSet}`}</span>;
    }
    session.state = { ...session.state, me: { ...ME, displayTimeZone: 'Asia/Kolkata', displayTimeZoneSet: true } };
    expect(renderToStaticMarkup(<Probe />)).toBe('<span>Asia/Kolkata|true</span>');
    session.state = { ...session.state, me: { ...ME, displayTimeZone: 'Asia/Kolkata', displayTimeZoneSet: false } };
    expect(renderToStaticMarkup(<Probe />)).toBe('<span>Asia/Kolkata|false</span>');
  });

  it('selects "Company time zone" when none was chosen, and the chosen zone when one was, even the company’s own', () => {
    expect(savedDisplayZone({ displayTimeZone: 'Asia/Kolkata', displayTimeZoneSet: false })).toBe('');
    expect(savedDisplayZone({ displayTimeZone: 'Asia/Kolkata', displayTimeZoneSet: true })).toBe('Asia/Kolkata');
    expect(savedDisplayZone({ displayTimeZone: 'Asia/Dubai', displayTimeZoneSet: true })).toBe('Asia/Dubai');
  });
});

describe('the company master’s business time zone', () => {
  const company = { id: 'cmp-ctl', code: 'CTL', name: 'Choice Trading', businessTimeZone: 'Asia/Kolkata' };

  it('is read with the company, which always carries it, and refused without it', async () => {
    answer([company]);
    expect(toCompany((await getCompanies())[0]).businessTimeZone).toBe('Asia/Kolkata');
    answer([{ id: 'cmp-ctl', code: 'CTL', name: 'Choice Trading' }]);
    await expect(getCompanies()).rejects.toThrow();
  });

  it('shows read only, saying it is set for the deployment', () => {
    const html = renderToStaticMarkup(<BusinessZone zone="Asia/Kolkata" />);
    expect(html).toContain('Asia/Kolkata');
    expect(html).toContain('(IST)');
    expect(html).toContain('Set for the deployment, not here.');
    expect(html).not.toContain('<input');
  });
});
