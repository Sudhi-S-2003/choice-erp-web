// Every write a screen makes (POST, PUT, PATCH, DELETE), with its message (Stage 8):
// - done: `success` names what happened and the document's number ("Receipt RCT-00042/26-27 recorded."); a function
//   reads it from the answer. Null or left out: no message (the screen says it in place, a dialog that shows the result).
// - refused or unreachable: the server's own sentence (it says what to correct), after `failure` ("Receipt not saved"),
//   with the Ref small for support (store/toast.ts). `quietError` leaves it to the form, which shows `error` in its
//   ErrorBox (a refusal about a form shows in that form).
// Buttons read `isPending` for their spinner and busy label: <Button busy={save.isPending} busyLabel="Saving…">.
import { useMutation, type UseMutationResult } from '@tanstack/react-query';
import { toast } from '../store/toast';

export interface AppMutationOptions<TArgs, TResult> {
  /** The message when it is done, with the document number. */
  success?: string | ((result: TResult, args: TArgs) => string | null | undefined);
  /** What did not happen, before the server's sentence. */
  failure?: string;
  /** The form shows the refusal itself: no toast. */
  quietError?: boolean;
  /** One message per thing: a second save replaces the first message instead of stacking. */
  toastKey?: string;
  onSuccess?: (result: TResult, args: TArgs) => void;
  onError?: (error: Error, args: TArgs) => void;
}

export function useAppMutation<TArgs = void, TResult = unknown>(
  fn: (args: TArgs) => Promise<TResult>,
  options: AppMutationOptions<TArgs, TResult> = {},
): UseMutationResult<TResult, Error, TArgs> {
  const { success, failure, quietError, toastKey, onSuccess, onError } = options;
  return useMutation<TResult, Error, TArgs>({
    mutationFn: fn,
    onSuccess: (result, args) => {
      const message = typeof success === 'function' ? success(result, args) : success;
      if (message) toast.success(message, toastKey ? { key: toastKey } : undefined);
      onSuccess?.(result, args);
    },
    onError: (error, args) => {
      if (!quietError) toast.error(error, { prefix: failure, key: toastKey });
      onError?.(error, args);
    },
  });
}

/** The document number an answer carries, whichever name its service gives it. */
export function docNo(result: unknown): string | null {
  if (!result || typeof result !== 'object') return null;
  const r = result as Record<string, unknown>;
  for (const k of ['orderNo', 'invoiceNo', 'receiptNo', 'voucherNo', 'cnNo', 'poNo', 'grnNo', 'billRef', 'docNo', 'transferNo', 'tripNumber', 'returnNo', 'countNo', 'number', 'ref']) {
    const v = r[k];
    if (typeof v === 'string' && v.trim()) return v;
  }
  return null;
}
