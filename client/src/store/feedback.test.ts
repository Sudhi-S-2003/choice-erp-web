// confirm(), toasts and the single-flight guard: the shared pieces' logic (the dialogs themselves are checked by hand).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/errors';
import { singleFlight } from '../hooks/useAction';
import { confirm, useConfirm } from './confirm';
import { TOAST_LIMIT, TOAST_MS, toast, useToasts } from './toast';

describe('confirm()', () => {
  it('settles true when confirmed and false when cancelled', async () => {
    const yes = confirm({ title: 'Disable the account?', confirmLabel: 'Disable account' });
    useConfirm.getState().settle(true);
    await expect(yes).resolves.toBe(true);
    const no = confirm({ title: 'Disable the account?', confirmLabel: 'Disable account' });
    useConfirm.getState().settle(false);
    await expect(no).resolves.toBe(false);
    expect(useConfirm.getState().request).toBeNull();
  });
  it('a second request settles the open one as false, so no caller waits forever', async () => {
    const first = confirm({ title: 'First?', confirmLabel: 'Go' });
    const second = confirm({ title: 'Second?', confirmLabel: 'Go' });
    await expect(first).resolves.toBe(false);
    expect(useConfirm.getState().request?.title).toBe('Second?');
    useConfirm.getState().settle(true);
    await expect(second).resolves.toBe(true);
  });
});

describe('toast', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    useToasts.setState({ toasts: [], paused: false });
  });
  afterEach(() => vi.useRealTimers());

  it('keeps the plain calls working and closes each after its time', () => {
    toast.success('Saved.');
    expect(useToasts.getState().toasts).toHaveLength(1);
    vi.advanceTimersByTime(TOAST_MS.success + 1);
    expect(useToasts.getState().toasts).toHaveLength(0);
  });
  it('a key replaces the earlier message instead of stacking, and restarts its time', () => {
    toast.success('Saved.', { key: 'save' });
    vi.advanceTimersByTime(TOAST_MS.success - 100);
    toast.success('Saved again.', { key: 'save' });
    expect(useToasts.getState().toasts.map((t) => t.message)).toEqual(['Saved again.']);
    vi.advanceTimersByTime(200);
    expect(useToasts.getState().toasts).toHaveLength(1);
  });
  it(`shows at most ${TOAST_LIMIT}, dropping the oldest`, () => {
    ['One', 'Two', 'Three', 'Four'].forEach((m) => toast.info(m));
    expect(useToasts.getState().toasts.map((t) => t.message)).toEqual(['Two', 'Three', 'Four']);
  });
  it('pauses while pointed at or focused, and resumes with the time left', () => {
    toast.warning('Check the rate.');
    vi.advanceTimersByTime(TOAST_MS.warning - 2000);
    useToasts.getState().setPaused(true);
    vi.advanceTimersByTime(60_000);
    expect(useToasts.getState().toasts).toHaveLength(1);
    useToasts.getState().setPaused(false);
    vi.advanceTimersByTime(2100);
    expect(useToasts.getState().toasts).toHaveLength(0);
  });
  it('one with an action stays until it is closed', () => {
    const id = toast.success('Account created.', { action: { label: 'Open account', onSelect: () => undefined } });
    vi.advanceTimersByTime(10 * 60_000);
    expect(useToasts.getState().toasts).toHaveLength(1);
    toast.dismiss(id);
    expect(useToasts.getState().toasts).toHaveLength(0);
  });
  it("an API refusal shows the server's sentence and the Ref", () => {
    const err = new ApiError({ status: 409, code: 'EMAIL_TAKEN', message: 'That e-mail address is already used.', requestId: 'req-123' });
    toast.error(err);
    const [shown] = useToasts.getState().toasts;
    expect(shown).toMatchObject({ tone: 'error', message: 'That e-mail address is already used.', ref: 'req-123' });
  });
});

describe('singleFlight', () => {
  it('ignores a second call while the first runs', async () => {
    let finish: () => void = () => undefined;
    const work = vi.fn(() => new Promise<string>((resolve) => (finish = () => resolve('done'))));
    const busy: boolean[] = [];
    const save = singleFlight(work, (b) => busy.push(b));
    const first = save();
    const second = save();
    finish();
    await expect(first).resolves.toBe('done');
    await expect(second).resolves.toBeUndefined();
    expect(work).toHaveBeenCalledOnce();
    expect(busy).toEqual([true, false]);
    // Once the first has finished, a new call runs again (and must be finished too, or it would wait for ever)
    const third = save();
    finish();
    await expect(third).resolves.toBe('done');
    expect(work).toHaveBeenCalledTimes(2);
  });
});
