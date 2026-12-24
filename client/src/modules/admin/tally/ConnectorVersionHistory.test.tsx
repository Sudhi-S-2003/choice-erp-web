// 0.2.0 part 5-8c (owner feedback, 9 Dec 2026): Tally sync → Connections → Connector version. The line at the top (part 5-8b's guide
// quotes it), the "Versions" list (Latest on the newest that is out only, Your version marked, the rows in order, relative and exact
// dates, the empty states, the search and the pages) and no file anywhere: no link, archive, checksum or folder, on the screen or
// kept from the answer. Shapes read from tally-sync's connector-version.ts (connectorVersionsView) and setup.service.ts (versions).
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureClient } from '../../../api/client';
import { ENDPOINTS } from '../../../api/endpoints';
import { getConnectorVersions, type ApiConnectorRelease, type ApiConnectorVersions } from '../../../api/tallyAdmin';
import { ROUTES } from '../../../auth/routes.generated';
import { setConfigForTests } from '../../../config';
import { ConnectorVersionHistory, relativeDay, type ConnectorVersionHistoryProps } from './ConnectorVersionHistory';
import { ConnectorVersionBody, versionLine } from './ConnectorVersionPanel';
import { formatDayLong } from '../../../lib/time';

const TODAY = '2026-12-20';
const release = (r: Partial<ApiConnectorRelease> = {}): ApiConnectorRelease => ({
  version: '0.2.0',
  released: '2026-12-10',
  changes: ['The first version.', 'Sends vouchers to Tally.'],
  required: true,
  erpVersion: '0.2.0',
  newerThanYours: false,
  ...r,
});
const view = (v: Partial<ApiConnectorVersions> = {}): ApiConnectorVersions => ({
  companyId: 'CTL',
  paired: true,
  heardAt: '2026-12-09T10:00:00.000Z',
  yours: '0.2.0',
  latest: '0.2.0',
  minimum: '0.2.0',
  update: { state: 'CURRENT', version: '0.2.0', minimum: '0.2.0', latest: '0.2.0', text: 'Connector 0.2.0 is up to date.' },
  newer: 0,
  versions: [release()],
  nextCursor: null,
  ...v,
});
/** Three versions, newest first, the first not out yet; this PC runs the oldest. */
const three = [
  release({ version: '0.3.1', released: null, required: false, erpVersion: '0.3.0', changes: ['Faster reads.', 'Clearer messages.'] }),
  release({ version: '0.3.0', released: '2026-12-12', newerThanYours: true, changes: ['A new read.', 'Needs Choice ERP 0.3.0.'], erpVersion: '0.3.0' }),
  release({ version: '0.2.0', released: '2026-11-15' }),
];
const draw = (versions: ApiConnectorRelease[], yours: string | null = '0.2.0', more: Partial<ConnectorVersionHistoryProps> = {}) =>
  renderToStaticMarkup(<ConnectorVersionHistory versions={versions} yours={yours} latest="0.3.0" newer={1} today={TODAY} {...more} />);
/** The version names of the rendered rows, in order. */
const names = (html: string) => [...html.matchAll(/<h4[^>]*>([^<]+)<\/h4>/g)].map((m) => m[1]);
/** Each rendered row's markup, from its <li aria-labelledby> to the next. */
const rows = (html: string) => html.split(/(?=<li aria-labelledby=)/).slice(1);

describe('the line at the top', () => {
  it('says your connector, the latest and the required version', () => {
    expect(versionLine(view())).toBe('Your connector: 0.2.0. Latest: 0.2.0. Required: 0.2.0 or later.');
    expect(versionLine(view({ yours: null }))).toBe('Your connector: not heard from yet. Latest: 0.2.0. Required: 0.2.0 or later.');
    expect(versionLine(view({ yours: null, paired: false }))).toBe('Your connector: none paired yet. Latest: 0.2.0. Required: 0.2.0 or later.');
  });

  it('comes first with its badge, then the list headed "Versions"', () => {
    const html = renderToStaticMarkup(<ConnectorVersionBody v={view()} today={TODAY} />);
    expect(html.indexOf('Your connector: 0.2.0. Latest: 0.2.0. Required: 0.2.0 or later.')).toBeLessThan(html.indexOf('>Versions<'));
    expect(html).toContain('Up to date');
    const late = renderToStaticMarkup(<ConnectorVersionBody v={view({ latest: '0.3.1', newer: 2, versions: three, update: { state: 'AVAILABLE', version: '0.2.0', minimum: '0.2.0', latest: '0.3.1', text: 'Update available: connector 0.3.1 is out (this PC runs 0.2.0). It keeps working meanwhile.' } })} today={TODAY} />);
    expect(late).toContain('Update available');
    expect(late).toContain('It keeps working meanwhile.');
  });
});

describe('the versions', () => {
  it('lists the rows in the order given, newest first, as a labelled list of labelled rows', () => {
    const html = draw(three);
    expect(names(html)).toEqual(['0.3.1', '0.3.0', '0.2.0']);
    expect(html).toMatch(/<ol [^>]*aria-label="Connector versions, newest first"/);
    expect(rows(html)).toHaveLength(3);
    for (const row of rows(html)) expect(row).toMatch(/^<li aria-labelledby="[^"]+-name" aria-describedby="[^"]+-changes"/);
  });

  it('puts Latest on the newest that is out only', () => {
    const r = rows(draw(three));
    expect(r.map((x) => x.includes('>Latest<'))).toEqual([false, true, false]);
  });

  it('marks Your version on the row this PC runs, and no row when nothing was heard', () => {
    expect(rows(draw(three)).map((x) => x.includes('>Your version<'))).toEqual([false, false, true]);
    expect(draw(three, null)).not.toContain('Your version<');
    expect(draw(three, '9.9.9')).not.toContain('>Your version<');
  });

  it('says Required or Optional, and what changed as the description', () => {
    const r = rows(draw(three));
    expect(r[0]).toContain('>Optional<');
    expect(r[1]).toContain('>Required<');
    expect(r[1]).toContain('<li>A new read.</li>');
    expect(r[0]).toContain('Works with Choice ERP 0.3.0 or later');
  });

  it('shows the release day as people say it, the exact day kept for hover and focus, and "Not released yet" before the tag', () => {
    const r = rows(draw(three));
    expect(r[0]).toContain('Not released yet');
    expect(r[0]).not.toContain('<time');
    expect(r[1]).toMatch(/<time dateTime="2026-12-12"[^>]*>last week<\/time>/);
    expect(r[2]).toMatch(/<time dateTime="2026-11-15"[^>]*>last month<\/time>/);
    // The exact day: the tooltip's text (hover and focus), and read out to a screen reader
    expect(r[1]).toContain('<span class="sr-only"> (Saturday, 12 December 2026)</span>');
    expect(r[2]).toContain('Sunday, 15 November 2026');
    expect(formatDayLong('2026-12-12')).toBe('Saturday, 12 December 2026');
    // The time is a Tab stop (the tooltip shows the exact day on focus as on hover)
    expect(r[1]).toMatch(/tabindex="0"[^>]*>\s*<time/);
  });

  it('says a day relative to today', () => {
    expect(relativeDay('2026-12-20', TODAY)).toBe('today');
    expect(relativeDay('2026-12-19', TODAY)).toBe('yesterday');
    expect(relativeDay('2026-12-17', TODAY)).toBe('3 days ago');
    expect(relativeDay('2026-12-12', TODAY)).toBe('last week');
    expect(relativeDay('2026-11-29', TODAY)).toBe('3 weeks ago');
    expect(relativeDay('2026-11-15', TODAY)).toBe('last month');
    expect(relativeDay('2026-08-20', TODAY)).toBe('4 months ago');
    expect(relativeDay('2025-10-01', TODAY)).toBe('last year');
    expect(relativeDay('2023-12-01', TODAY)).toBe('3 years ago');
    expect(relativeDay('nonsense', TODAY)).toBe('');
  });

  it('says what changed since your version when out of date, and nothing when current', () => {
    expect(draw(three)).toContain('What changed since your version: 1 newer version above the one marked Your version.');
    expect(draw(three, '0.3.0', { newer: 0 })).not.toContain('What changed since your version');
  });

  it('shows the search above the list and the page bar below it; a search that finds nothing says so', () => {
    const html = draw(three, '0.2.0', { filters: <i>the search</i>, pager: <i>the pages</i> });
    expect(html.indexOf('the search')).toBeLessThan(html.indexOf('<ol'));
    expect(html.indexOf('the pages')).toBeGreaterThan(html.indexOf('</ol>'));
    const none = draw([], '0.2.0', { filters: <i>the search</i>, filtered: true, onClear: () => {} });
    expect(none).toContain('the search');
    expect(none).toContain('Clear filters');
    expect(none).not.toContain('No versions listed yet');
  });

  it('says so when no version is listed', () => {
    const html = draw([], null);
    expect(html).toContain('No versions listed yet');
    expect(html).toContain('role="status"');
    expect(html).not.toContain('<ol');
  });

  it('shows no file: no link, archive, checksum, folder or GitHub', () => {
    const html = renderToStaticMarkup(<ConnectorVersionBody v={view({ latest: '0.3.1', versions: three })} today={TODAY} />);
    expect(html).not.toMatch(/<a[\s>]/);
    expect(html).not.toMatch(/href=|download|\.tar|\.gz|\.zip|sha256|github|ghcr|folder/i);
  });
});

describe('the call', () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    setConfigForTests({ apiBaseUrl: '/api' });
    configureClient({ activeCompany: () => 'CTL' });
  });
  afterEach(() => {
    fetchMock.mockReset();
    vi.unstubAllGlobals();
  });

  it('asks GET /tally/connector/versions (endpoints.ts, tally:manage as the setup) and keeps no file field of an answer', async () => {
    // An answer that carried a file would still never reach the screen: the schema keeps only the fields it names
    const withFiles = { ...view({ versions: three }), downloadUrl: 'https://example.invalid/c.tar.gz', versions: three.map((r) => ({ ...r, file: 'choice-tally-connector.tar.gz', sha256: 'x', url: 'https://example.invalid' })) };
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ success: true, data: withFiles }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);
    const v = await getConnectorVersions({ limit: 10, cursor: 'abc', search: ' ledger ', show: 'NEWER' });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(Object.fromEntries(new URL(url, 'http://test').searchParams)).toEqual({ limit: '10', cursor: 'abc', search: 'ledger', show: 'NEWER' });
    expect(new URL(url, 'http://test').pathname.replace(/^\/api/, '')).toBe(ENDPOINTS.tally.connectorVersions);
    expect(ENDPOINTS.tally.connectorVersions).toBe('/tally/connector/versions');
    expect(init?.method ?? 'GET').toBe('GET');
    expect(Object.keys(v.versions[0]).sort()).toEqual(['changes', 'erpVersion', 'newerThanYours', 'released', 'required', 'version']);
    expect(JSON.stringify(v)).not.toMatch(/tar\.gz|sha256|downloadUrl|example\.invalid/);
    expect(v.versions.map((r) => r.version)).toEqual(['0.3.1', '0.3.0', '0.2.0']);
    expect(ROUTES['GET /tally/connector/versions'].anyOf).toEqual(ROUTES['GET /tally/setup'].anyOf);
  });
});
