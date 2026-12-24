import { describe, expect, it } from 'vitest';
import { ApiError } from '../api/errors';
import { loadDocumentPdf, NOT_KEPT_MESSAGE } from './documentPdf';
import { createPdfStore, memoryBackend } from './pdfStore';

const ref = { path: '/receivables/receipts/r1/pdf', docKey: 'receipt:r1' };
const pdfBlob = () => new Blob(['%PDF-1.7'], { type: 'application/pdf' });

describe('a printed document on the web is the server PDF (0.2.0 D2-48)', () => {
  it('online: fetched with the session, and a copy kept for this person', async () => {
    const store = createPdfStore(memoryBackend());
    const got = await loadDocumentPdf(ref, 'u1', { fetch: async () => ({ blob: pdfBlob(), fileName: 'receipt-RCT-1.pdf', headers: new Headers() }), store });
    expect([got.fileName, got.offline]).toEqual(['receipt-RCT-1.pdf', false]);
    expect((await store.get('u1', 'receipt:r1'))?.fileName).toBe('receipt-RCT-1.pdf');
  });

  it('an e-Invoice or e-Way Bill that is our own print says why; the government PDF, and a reason not known here, say nothing', async () => {
    const store = createPdfStore(memoryBackend());
    const noteOf = async (reason?: string) =>
      (await loadDocumentPdf(ref, 'u1', { fetch: async () => ({ blob: pdfBlob(), fileName: 'e.pdf', headers: new Headers(reason ? { 'X-Own-Print': reason } : {}) }), store })).note;
    expect(await noteOf('TEST')).toMatch(/test document/);
    expect(await noteOf('LIMIT')).toMatch(/today's limit/);
    expect(await noteOf('UNAVAILABLE')).toMatch(/Try again in a minute/);
    expect([await noteOf(), await noteOf('NEW_REASON')]).toEqual([null, null]);
  });

  it('offline: the kept copy is printed; with none kept, a plain message says it needs a connection the first time', async () => {
    const store = createPdfStore(memoryBackend());
    const offline = async () => {
      throw new ApiError({ status: 0, code: 'NETWORK', message: 'offline' });
    };
    await expect(loadDocumentPdf(ref, 'u1', { fetch: offline, store })).rejects.toThrow(NOT_KEPT_MESSAGE);
    await store.keep('u1', 'receipt:r1', pdfBlob(), 'receipt-RCT-1.pdf');
    const got = await loadDocumentPdf(ref, 'u1', { fetch: offline, store });
    expect([got.fileName, got.offline]).toEqual(['receipt-RCT-1.pdf', true]);
    await expect(loadDocumentPdf(ref, 'u2', { fetch: offline, store }), 'another person never reads it').rejects.toThrow(NOT_KEPT_MESSAGE);
  });

  it('a refusal from the server (403, 404) is shown as it is, never replaced by a kept copy', async () => {
    const store = createPdfStore(memoryBackend());
    await store.keep('u1', 'receipt:r1', pdfBlob(), 'receipt-RCT-1.pdf');
    const refused = async () => {
      throw new ApiError({ status: 403, code: 'FORBIDDEN', message: 'Not yours' });
    };
    await expect(loadDocumentPdf(ref, 'u1', { fetch: refused, store })).rejects.toThrow('Not yours');
  });
});
