// The public document check (0.3.0 part D; document-render-service): is this PDF, or the code printed on it, one of ours? No
// session and no book. Only the file's fingerprint is sent, worked out here: the file itself never leaves the device.
import { z } from 'zod';
import { request } from './client';
import { ENDPOINTS, pathOf } from './endpoints';

const CheckAnswerSchema = z.object({
  result: z.enum(['GENUINE', 'CANCELLED', 'REPLACED', 'NOT_FOUND']),
  /** When it was cancelled or replaced */
  at: z.string().nullable(),
  document: z
    .object({ company: z.string(), title: z.string(), number: z.string(), date: z.string(), total: z.number().nullable(), issuedAt: z.string() })
    .nullable(),
});
export type CheckAnswer = z.infer<typeof CheckAnswerSchema>;

const OPEN = { company: null, noRefresh: true, schema: CheckAnswerSchema } as const;
export const checkCode = (code: string, signal?: AbortSignal) => request(pathOf(ENDPOINTS.documentCheck.code, { code }), { ...OPEN, signal });
export const checkFile = async (file: Blob) => request(pathOf(ENDPOINTS.documentCheck.file, { sha256: await sha256Of(file) }), OPEN);

export async function sha256Of(file: Blob): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** By its first bytes, not its name: a phone may drop the ".pdf" of a file sent through a chat. */
export const isPdf = async (file: Blob) => (await file.slice(0, 1024).text()).includes('%PDF-');
