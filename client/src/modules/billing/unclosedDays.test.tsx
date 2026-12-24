// An earlier day that took cash and was never closed (28 Dec 2026): named on the counter's screen with the way to close it, and a
// vehicle in the workshop is not called free. Rendered on the server, as the dialog tests.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { ApiBoardVehicle } from '../../api/logistics';
import { toBoardVehicle } from '../../api/logisticsViews';
import { UnclosedDays } from './CounterClosing';

const html = (canClose: boolean, days = [{ date: '2026-12-23', cash: 765 }]) =>
  renderToStaticMarkup(<UnclosedDays days={days} canClose={canClose} onOpen={vi.fn()} />).replace(/<!-- -->/g, '');

describe('days not closed', () => {
  it('names the day and its cash, and offers the close to a billing cashier only', () => {
    expect(html(true)).toContain('An earlier day was not closed');
    expect(html(true)).toContain('₹765.00');
    expect(html(true)).toContain('Close 23 Dec 2026');
    expect(html(false)).toContain('View 23 Dec 2026');
    expect(html(false)).toContain('A billing cashier closes it.');
  });
  it('shows nothing when every day was closed', () => {
    expect(html(true, [])).toBe('');
  });
});

describe('a vehicle on the board', () => {
  const vehicle = (over: Partial<ApiBoardVehicle>) => toBoardVehicle({ id: 'v', regNumber: 'KL-01-AA-0001', model: 'M', status: 'AVAILABLE', currentOdometer: 1, yardId: null, yardName: 'Yard', state: 'FREE', stateLabel: 'Free', ...over });
  it('is in the workshop, not free, while under maintenance; on a journey it keeps that', () => {
    expect(vehicle({}).stateLabel).toBe('Free');
    expect(vehicle({ status: 'MAINTENANCE' }).stateLabel).toBe('In the workshop');
    expect(vehicle({ status: 'MAINTENANCE', state: 'ON_ROAD', stateLabel: 'On the road' }).stateLabel).toBe('On the road');
  });
});
