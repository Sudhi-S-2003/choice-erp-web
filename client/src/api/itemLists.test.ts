// The brands, categories, groups and units without a server: the paths and the bodies the service takes (M6, M7).
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { setConfigForTests } from '../config';
import { configureClient } from './client';
import { createTaxon, mergeTaxon } from './taxa';
import { createUnit } from './units';

let fetchMock: ReturnType<typeof vi.fn>;
const sent = (call = 0) => JSON.parse((fetchMock.mock.calls[call][1] as RequestInit).body as string);
const pathOf = (call = 0) => new URL(fetchMock.mock.calls[call][0] as string, 'http://localhost').pathname;
const answer = (data: unknown) => fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ success: true, data, timestamp: '' }), { status: 200, headers: { 'Content-Type': 'application/json' } }));

beforeEach(() => {
  setConfigForTests({ apiBaseUrl: '/api' });
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  configureClient({ activeCompany: () => 'CTL' });
});
afterEach(() => vi.unstubAllGlobals());

it('adds a brand of its kind (a blank Tally name is none) and merges one into another with the reason', async () => {
  const brand = { id: 'brd-1', kind: 'BRAND', name: 'Amul', tallyName: null, items: 0, activeItems: 0, active: true };
  answer(brand);
  await createTaxon('BRAND', { name: ' Amul ', tallyName: ' ' });
  expect(pathOf()).toBe('/api/inventory/taxa');
  expect(sent()).toEqual({ kind: 'BRAND', name: 'Amul', tallyName: null });
  answer(brand);
  await mergeTaxon('brd-2', 'brd-1', ' written twice ');
  expect(pathOf(1)).toBe('/api/inventory/taxa/brd-2/merge');
  expect(sent(1)).toEqual({ intoId: 'brd-1', reason: 'written twice' });
});

it('adds a unit with its code, GST unit and decimals', async () => {
  answer({ id: 'u1', code: 'Box', name: 'Boxes', uqc: 'BOX', uqcName: 'Box', decimals: 0, items: 0, activeItems: 0, active: true });
  const u = await createUnit(' Box ', { name: ' Boxes ', uqc: 'BOX', decimals: 0 });
  expect(pathOf()).toBe('/api/inventory/units');
  expect(sent()).toEqual({ code: 'Box', name: 'Boxes', uqc: 'BOX', decimals: 0 });
  expect(u.code).toBe('Box');
});
