/**
 * errors.ts — the single shared error type for every conversion service.
 *
 * Every service throws `ConversionError` (never a bare string) so screens can
 * show a clear, localised message and offer the right action (retry, OCR,
 * cloud conversion, pick another file) instead of a generic "failed".
 */
export type ConversionErrorCode =
  | 'CORRUPT_PDF'
  | 'PASSWORD_PROTECTED'
  | 'UNSUPPORTED'
  | 'UNSUPPORTED_WITH_GUIDANCE'
  | 'TOO_LARGE'
  | 'NO_TEXT_OCR_NEEDED'
  | 'WRITE_FAILED'
  | 'RENDER_UNAVAILABLE'
  | 'NETWORK_ERROR'
  | 'CANCELLED'
  | 'INVALID_INPUT'
  | 'DUPLICATE_JOB'
  | 'CONSENT_REQUIRED'
  | 'BACKEND_UNAVAILABLE';

/** Error codes that a retry can plausibly fix (transient I/O / network). */
export const RECOVERABLE_CODES: ReadonlySet<ConversionErrorCode> = new Set([
  'WRITE_FAILED',
  'NETWORK_ERROR',
  'BACKEND_UNAVAILABLE',
]);

export class ConversionError extends Error {
  readonly code: ConversionErrorCode;
  /** Extra, user-facing guidance (e.g. how to fix it), shown under the error. */
  readonly guidance?: string;
  readonly cause?: unknown;

  constructor(code: ConversionErrorCode, message: string, guidance?: string, cause?: unknown) {
    super(message);
    this.name = 'ConversionError';
    this.code = code;
    this.guidance = guidance;
    if (cause !== undefined) this.cause = cause;
  }
}

/** True when `error` is a ConversionError with the given code. */
export function isConversionError(error: unknown, code?: ConversionErrorCode): error is ConversionError {
  if (error instanceof ConversionError) {
    return code === undefined || error.code === code;
  }
  // Name/code check as well: bundlers can load two copies of this module,
  // which breaks `instanceof` even though the error is genuine.
  const maybe = error as { name?: unknown; code?: unknown } | null;
  if (maybe && maybe.name === 'ConversionError' && typeof maybe.code === 'string') {
    return code === undefined || maybe.code === code;
  }
  return false;
}

/** True when a failed job is worth retrying (transient I/O or network only). */
export function isRecoverable(error: unknown): boolean {
  if (error instanceof ConversionError) return RECOVERABLE_CODES.has(error.code);
  const maybe = error as { name?: unknown; code?: unknown } | null;
  return (
    !!maybe &&
    maybe.name === 'ConversionError' &&
    typeof maybe.code === 'string' &&
    (RECOVERABLE_CODES as ReadonlySet<string>).has(maybe.code)
  );
}

/** The error code of a ConversionError, or undefined (instanceof-safe). */
export function conversionErrorCode(error: unknown): ConversionErrorCode | undefined {
  if (error instanceof ConversionError) return error.code;
  const maybe = error as { name?: unknown; code?: unknown } | null;
  if (maybe && maybe.name === 'ConversionError' && typeof maybe.code === 'string') {
    return maybe.code as ConversionErrorCode;
  }
  return undefined;
}
