import { describe, expect, it } from 'vitest';
import { ApiError } from '../../api/errors';
import { readProblem } from './readProblem';

const idle = { data: undefined, error: null, isLoading: false, fetchStatus: 'idle' as const };

describe('readProblem', () => {
  it('is nothing once the data is here, even while it reads again', () => {
    expect(readProblem({ ...idle, data: [], fetchStatus: 'fetching' })).toBeNull();
    expect(readProblem({ ...idle, data: [], error: new Error('later refresh failed') })).toBeNull();
  });
  it('is loading while the first read is on its way', () => {
    expect(readProblem({ ...idle, isLoading: true, fetchStatus: 'fetching' })).toBe('loading');
  });
  it('waits for the connection when offline with nothing kept, never an empty list', () => {
    expect(readProblem({ ...idle, fetchStatus: 'paused' })).toBe('offline');
  });
  it('fails on any refusal or server error, and is missing only on a real 404', () => {
    expect(readProblem({ ...idle, error: new ApiError({ status: 500, code: 'HTTP_500', message: 'Server error' }) })).toBe('failed');
    expect(readProblem({ ...idle, error: new Error('Network down') })).toBe('failed');
    expect(readProblem({ ...idle, error: new ApiError({ status: 404, code: 'ORDER_NOT_FOUND', message: 'Order not found' }) })).toBe('missing');
  });
  it('is missing when the read was not asked (no permission, no id)', () => {
    expect(readProblem(idle)).toBe('missing');
  });
});
