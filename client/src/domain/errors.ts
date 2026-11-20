// The domain's error type: a refusal with an HTTP-style status and a machine code. The pure helpers here
// (allocatePayment, the schema checks) throw it; the screens show its message.
export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export const badRequest = (code: string, message: string) => new ApiError(400, code, message);
