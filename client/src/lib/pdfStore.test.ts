import { describe, expect, it } from 'vitest';
import { createPdfStore, memoryBackend, PDF_STORE_LIMITS } from './pdfStore';

const pdf = (size = 10) => new Blob([new Uint8Array(size)], { type: 'application/pdf' });

describe('offline copies of printed documents (0.2.0 D2-48)', () => {
  it('a copy is kept for the person who opened it, and never read by another person', async () => {
    const store = createPdfStore(memoryBackend());
    await store.keep('u1', 'invoice:1', pdf(), 'a.pdf');
    expect((await store.get('u1', 'invoice:1'))?.fileName).toBe('a.pdf');
    expect(await store.get('u2', 'invoice:1')).toBeUndefined();
  });

  it('sign-out wipes every copy; another person signing in wipes all that are not theirs', async () => {
    const store = createPdfStore(memoryBackend());
    await store.keep('u1', 'invoice:1', pdf(), 'a.pdf');
    await store.keep('u2', 'invoice:2', pdf(), 'b.pdf');
    await store.wipeOthers('u2');
    expect(await store.get('u1', 'invoice:1')).toBeUndefined();
    expect(await store.get('u2', 'invoice:2')).toBeDefined();
    await store.wipe();
    expect(await store.get('u2', 'invoice:2')).toBeUndefined();
  });

  it('keeps the newest 50 and at most 50 MB: the oldest go first', async () => {
    let t = 0;
    const store = createPdfStore(memoryBackend(), () => ++t);
    for (let i = 0; i < PDF_STORE_LIMITS.entries + 3; i++) await store.keep('u1', `doc:${i}`, pdf(), `${i}.pdf`);
    expect(await store.get('u1', 'doc:0')).toBeUndefined();
    expect(await store.get('u1', 'doc:2')).toBeUndefined();
    expect(await store.get('u1', `doc:${PDF_STORE_LIMITS.entries + 2}`)).toBeDefined();
    const big = createPdfStore(memoryBackend(), () => ++t);
    await big.keep('u1', 'a', pdf(30 * 1024 * 1024), 'a.pdf');
    await big.keep('u1', 'b', pdf(30 * 1024 * 1024), 'b.pdf');
    expect(await big.get('u1', 'a')).toBeUndefined();
    expect(await big.get('u1', 'b')).toBeDefined();
  });
});
