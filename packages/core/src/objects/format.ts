import { createHash } from 'node:crypto';
import { HoltError } from '../errors.js';

/**
 * Kinds of object in the store. `blob` is a file's content, `save` a snapshot.
 * New kinds (e.g. `tree` for large projects) can be added without touching
 * the existing ones, because the kind is part of every object's header.
 */
export type ObjectType = 'blob' | 'save';

export const OBJECT_TYPES: readonly ObjectType[] = ['blob', 'save'];

/** A lowercase, 64-character hex SHA-256 digest. */
export type Hash = string;

const HASH_PATTERN = /^[0-9a-f]{64}$/;
const HEADER_PATTERN = /^([a-z]+) (0|[1-9][0-9]*)$/;

export function isHash(value: unknown): value is Hash {
  return typeof value === 'string' && HASH_PATTERN.test(value);
}

function header(type: ObjectType, size: number): string {
  return `${type} ${size}\0`;
}

/**
 * Hash of an object: SHA-256 over `"<type> <size>\0" + body`.
 * The header keeps a file whose bytes happen to equal a save's JSON from
 * colliding with that save.
 */
export function hashObject(type: ObjectType, body: Uint8Array): Hash {
  return createHash('sha256').update(header(type, body.byteLength)).update(body).digest('hex');
}

/** Hash of a file's content, as Holt stores it (a `blob`). */
export function hashContent(content: Uint8Array | string): Hash {
  const body = typeof content === 'string' ? Buffer.from(content, 'utf8') : content;
  return hashObject('blob', body);
}

/** The exact bytes written to disk for an object. */
export function encodeObject(type: ObjectType, body: Uint8Array): Buffer {
  return Buffer.concat([Buffer.from(header(type, body.byteLength), 'utf8'), body]);
}

export interface DecodedObject {
  type: ObjectType;
  body: Buffer;
}

export function decodeObject(raw: Buffer, hash?: Hash): DecodedObject {
  const where = hash ? ` ${hash}` : '';
  const nul = raw.indexOf(0);
  if (nul === -1) {
    throw new HoltError('CORRUPT_OBJECT', `Object${where} has no header.`);
  }
  const match = HEADER_PATTERN.exec(raw.subarray(0, nul).toString('utf8'));
  const type = match?.[1] as ObjectType | undefined;
  if (!match || !type || !OBJECT_TYPES.includes(type)) {
    throw new HoltError('CORRUPT_OBJECT', `Object${where} has an invalid header.`);
  }
  const body = raw.subarray(nul + 1);
  if (body.byteLength !== Number(match[2])) {
    throw new HoltError('CORRUPT_OBJECT', `Object${where} is truncated or has extra bytes.`);
  }
  return { type, body };
}
