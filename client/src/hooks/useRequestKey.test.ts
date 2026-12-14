// 0.2.0 F6, F7: one duplicate-protection key per form: kept while the same body is sent again, new for an edited body, cleared
// by a success
import { describe, expect, it } from 'vitest';
import { requestKeyKeeper } from './useRequestKey';

describe('F6: one request key per form', () => {
  it('a second click with the same figures after a failure sends the same key; an edit or a success gives a new one', async () => {
    const result = { current: requestKeyKeeper('cn') };
    const sent: string[] = [];
    const fail = (key: string) => (sent.push(key), Promise.reject(new Error('lost reply')));
    const ok = (key: string) => (sent.push(key), Promise.resolve('done'));
    await expect(result.current.run({ amount: 100 }, fail)).rejects.toThrow('lost reply');
    await expect(result.current.run({ amount: 100 }, ok)).resolves.toBe('done');
    expect(sent[0]).toBe(sent[1]);
    expect(sent[0]).toMatch(/^cn-/);
    await result.current.run({ amount: 100 }, ok);
    expect(sent[2]).not.toBe(sent[1]);
    await expect(result.current.run({ amount: 100 }, fail)).rejects.toThrow();
    await result.current.run({ amount: 150 }, ok);
    expect(sent[4]).not.toBe(sent[3]);
  });
});
