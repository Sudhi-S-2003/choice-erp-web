// 0.2.0 9d (data integrity): a godown or driver write sent at once carries the open form's own request key. Before, each send made
// a fresh `now-...` key, so a retry after a lost reply was a second write; a queued change already resent its item id.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { requestKeyKeeper } from '../hooks/useRequestKey';
import { queued, sendNow } from './outbox';

const sent = vi.hoisted(() => ({ calls: [] as { orderId: string; sourceRequestId: string | undefined }[], fail: [] as boolean[] }));
vi.mock('../api/logistics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/logistics')>()),
  deliverOrder: (orderId: string, body: { sourceRequestId?: string }) => {
    sent.calls.push({ orderId, sourceRequestId: body.sourceRequestId });
    return sent.fail.shift() ? Promise.reject(new Error('lost reply')) : Promise.resolve({ ok: true });
  },
}));


const delivery = (receiverName: string) => queued('deliverOrder', ['o1', { podPhotoUrl: 'pod.jpg', receiverName, collection: [] }, 'u1'], 'Deliver o1', ['order:o1']);

beforeEach(() => {
  sent.calls = [];
  sent.fail = [];
});

describe('a write sent at once keeps the form’s request key', () => {
  it('two sends of the same unchanged form carry one key, as sourceRequestId where the route takes it', async () => {
    const form = requestKeyKeeper('now');
    sent.fail = [true];
    await expect(sendNow(form, delivery('Ravi'))).rejects.toThrow('lost reply');
    await sendNow(form, delivery('Ravi'));
    expect(sent.calls).toHaveLength(2);
    expect(sent.calls[0].sourceRequestId).toBe(sent.calls[1].sourceRequestId);
    // Never an outbox item's key (obx-), which marks a replay
    expect(sent.calls[0].sourceRequestId).toMatch(/^now-/);
  });

  it('a changed body gets a new key', async () => {
    const form = requestKeyKeeper('now');
    sent.fail = [true];
    await expect(sendNow(form, delivery('Ravi'))).rejects.toThrow();
    await sendNow(form, delivery('Ravi K'));
    expect(sent.calls[1].sourceRequestId).not.toBe(sent.calls[0].sourceRequestId);
  });

  it('after a success the same figures are a new write with a new key', async () => {
    const form = requestKeyKeeper('now');
    await sendNow(form, delivery('Ravi'));
    await sendNow(form, delivery('Ravi'));
    expect(sent.calls[1].sourceRequestId).not.toBe(sent.calls[0].sourceRequestId);
  });

  it('two open forms never share a key', async () => {
    await sendNow(requestKeyKeeper('now'), delivery('Ravi'));
    await sendNow(requestKeyKeeper('now'), delivery('Ravi'));
    expect(sent.calls[1].sourceRequestId).not.toBe(sent.calls[0].sourceRequestId);
  });
});
