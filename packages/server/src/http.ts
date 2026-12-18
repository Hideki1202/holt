import type { IncomingMessage, ServerResponse } from 'node:http';
import type { HoltErrorCode } from '@holt/core';

/** An error with an HTTP status, for problems the core does not know about. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/** How each core error code reaches the browser. */
export const STATUS_BY_CODE: Record<HoltErrorCode, number> = {
  NOT_A_REPOSITORY: 404,
  PROJECT_NOT_FOUND: 404,
  TASK_NOT_FOUND: 404,
  REF_NOT_FOUND: 404,
  OBJECT_NOT_FOUND: 404,
  INVALID_ARGUMENT: 400,
  INVALID_REF_NAME: 400,
  ALREADY_INITIALIZED: 409,
  NOTHING_TO_SAVE: 409,
  NOTHING_TO_UNDO: 409,
  NOTHING_TO_RELEASE: 409,
  UNSAVED_CHANGES: 409,
  MERGE_CONFLICT: 409,
  INVALID_STATE: 409,
  RELEASE_EXISTS: 409,
  LOCKED: 409,
  CORRUPT_OBJECT: 500,
  CORRUPT_DATA: 500,
  UNSUPPORTED_SCHEMA: 500,
};

export const SECURITY_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
};

export function sendJson(response: ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body);
  response.writeHead(status, {
    ...SECURITY_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(text),
  });
  response.end(text);
}

export function sendHtml(response: ServerResponse, html: string, nonce: string): void {
  response.writeHead(200, {
    ...SECURITY_HEADERS,
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
  });
  response.end(html);
}

export function sendError(
  response: ServerResponse,
  status: number,
  code: string,
  message: string,
  extra: Record<string, unknown> = {},
): void {
  sendJson(response, status, { error: { code, message, ...extra } });
}

const MAX_BODY_BYTES = 1024 * 1024;

/** Reads a JSON request body. Requires `Content-Type: application/json`. */
export async function readJsonBody(request: IncomingMessage): Promise<Record<string, unknown>> {
  const type = request.headers['content-type'] ?? '';
  if (!type.toLowerCase().startsWith('application/json')) {
    throw new HttpError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Send the body as application/json.');
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += (chunk as Buffer).byteLength;
    if (size > MAX_BODY_BYTES) throw new HttpError(413, 'BODY_TOO_LARGE', 'The body is too large.');
    chunks.push(chunk as Buffer);
  }
  if (size === 0) return {};
  let value: unknown;
  try {
    value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, 'INVALID_JSON', 'The body is not valid JSON.');
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new HttpError(400, 'INVALID_JSON', 'The body must be a JSON object.');
  }
  return value as Record<string, unknown>;
}
