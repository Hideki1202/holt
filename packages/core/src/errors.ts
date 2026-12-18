/**
 * Every failure the engine reports on purpose carries a stable `code`.
 * Front ends (CLI, server, web) switch on the code, never on the message,
 * so messages can be reworded or translated without breaking callers.
 */
export type HoltErrorCode =
  | 'NOT_A_REPOSITORY'
  | 'ALREADY_INITIALIZED'
  | 'PROJECT_NOT_FOUND'
  | 'NOTHING_TO_SAVE'
  | 'NOTHING_TO_UNDO'
  | 'NOTHING_TO_RELEASE'
  | 'UNSAVED_CHANGES'
  | 'MERGE_CONFLICT'
  | 'INVALID_STATE'
  | 'INVALID_ARGUMENT'
  | 'INVALID_REF_NAME'
  | 'REF_NOT_FOUND'
  | 'TASK_NOT_FOUND'
  | 'RELEASE_EXISTS'
  | 'OBJECT_NOT_FOUND'
  | 'CORRUPT_OBJECT'
  | 'CORRUPT_DATA'
  | 'UNSUPPORTED_SCHEMA'
  | 'LOCKED';

/** Extra data attached to an error, e.g. the files in conflict. */
export interface HoltErrorDetails {
  paths?: string[];
}

export interface HoltErrorOptions {
  /** A short suggestion the user can act on. */
  hint?: string;
  details?: HoltErrorDetails;
  cause?: unknown;
}

export class HoltError extends Error {
  override readonly name = 'HoltError';
  readonly code: HoltErrorCode;
  readonly hint: string | undefined;
  readonly details: HoltErrorDetails | undefined;

  constructor(code: HoltErrorCode, message: string, options: HoltErrorOptions = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.code = code;
    this.hint = options.hint;
    this.details = options.details;
  }
}

export function isHoltError(error: unknown, code?: HoltErrorCode): error is HoltError {
  return error instanceof HoltError && (code === undefined || error.code === code);
}
