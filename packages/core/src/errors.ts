/**
 * Every failure the engine reports on purpose carries a stable `code`.
 * Front ends (CLI, server, web) switch on the code, never on the message,
 * so messages can be reworded or translated without breaking callers.
 */
export type HoltErrorCode =
  | 'NOT_A_REPOSITORY'
  | 'ALREADY_INITIALIZED'
  | 'NOTHING_TO_SAVE'
  | 'INVALID_ARGUMENT'
  | 'INVALID_REF_NAME'
  | 'REF_NOT_FOUND'
  | 'OBJECT_NOT_FOUND'
  | 'CORRUPT_OBJECT'
  | 'CORRUPT_DATA'
  | 'UNSUPPORTED_SCHEMA'
  | 'LOCKED';

export interface HoltErrorOptions {
  /** A short suggestion the user can act on. */
  hint?: string;
  cause?: unknown;
}

export class HoltError extends Error {
  override readonly name = 'HoltError';
  readonly code: HoltErrorCode;
  readonly hint: string | undefined;

  constructor(code: HoltErrorCode, message: string, options: HoltErrorOptions = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.code = code;
    this.hint = options.hint;
  }
}

export function isHoltError(error: unknown, code?: HoltErrorCode): error is HoltError {
  return error instanceof HoltError && (code === undefined || error.code === code);
}
