// The masters of release 0.1.0 (M1, M2, M4): each new api module's calls, as the services take them.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { setConfigForTests } from '../config';
import { binCodeSchema } from '../domain/bins';
import { licenceChip, licenceNoOk } from '../domain/licence';
import { createBin, listBins } from './bins';
import { configureClient } from './client';
import { createOwner, updateOwner } from './owners';
import { deactivateSupplier, importSuppliers } from './suppliers';

let fetchMock: ReturnType<typeof vi.fn>;
const sent = (call = 0) => JSON.parse((fetchMock.mock.calls[call][1] as RequestInit).body as string);
const urlOf = (call = 0) => new URL(fetchMock.mock.calls[call][0] as string, 'http://localhost');
const answer = (data: unknown) => fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ success: true, data, timestamp: '' }), { status: 200, headers: { 'Content-Type': 'application/json' } }));

beforeEach(() => {
  setConfigForTests({ apiBaseUrl: '/api' });
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  configureClient({ activeCompany: () => 'CTL' });
});
afterEach(() => vi.unstubAllGlobals());

it('a bin: added with its zone, a blank label left out; the list asks for deactivated ones only when told', async () => {
  const bin = { id: 'b1', godownId: 'g1', code: 'A-01', zone: 'DRY', label: null, stockedBatches: 0, active: true };
  answer(bin);
  await createBin('g1', { code: 'A-01', zone: 'DRY', label: ' ' });
  expect(urlOf().pathname).toBe('/api/inventory/godowns/g1/bins');
  expect(sent()).toEqual({ code: 'A-01', zone: 'DRY' });
  answer({ items: [bin], pagination: { currentPage: 1, limit: 25, totalItems: 1, totalPages: 1, hasNextPage: false, hasPrevPage: false }, nextCursor: null });
  await listBins('g1', { limit: 25 });
  expect(urlOf(1).searchParams.has('includeInactive')).toBe(false);
  expect(binCodeSchema.parse(' a  01 ')).toBe('A 01');
  expect(binCodeSchema.safeParse('-A').success).toBe(false);
});

it('an owner: a new one without a Tally group leaves it to the service; a rename never sends the group', async () => {
  const owner = { id: 'o1', name: 'Biju', title: null, tallyGroup: 'BIJU', active: true };
  answer(owner);
  await createOwner({ name: ' Biju ', title: '', tallyGroup: '' });
  expect(sent()).toEqual({ name: 'Biju' });
  answer(owner);
  await updateOwner('o1', { name: 'Biju K', title: '' });
  expect(sent(1)).toEqual({ name: 'Biju K', title: null });
});

it('a supplier: deactivated with a reason; the CSV goes as it is', async () => {
  fetchMock.mockResolvedValueOnce(new Response('{}', { status: 409, headers: { 'Content-Type': 'application/json' } }));
  await expect(deactivateSupplier('s1', 'Closed')).rejects.toThrow();
  expect(urlOf().pathname).toBe('/api/purchase/suppliers/s1/deactivate');
  expect(sent()).toEqual({ reason: 'Closed' });
  answer({ created: 0, updated: 1 });
  expect(await importSuppliers('code,name\n')).toEqual({ created: 0, updated: 1 });
});

it('a driving licence number as the service takes it, and its chip', () => {
  expect(['', 'KL07 20110012345', 'kl-07/123/2009'].map(licenceNoOk)).toEqual([true, true, true]);
  expect(licenceNoOk('KL--07')).toBe(false);
  expect(licenceChip('2020-01-01')?.tone).toBe('rose');
  expect(licenceChip(null)).toBeNull();
});
