import { HoltError } from './errors.js';

/**
 * Orders strings by their UTF-8 bytes, which equals Unicode code point order.
 * Unlike JavaScript's default sort (UTF-16 code units), any language can
 * reproduce this ordering, which keeps hashes portable across implementations.
 */
export function compareUtf8(a: string, b: string): number {
  return Buffer.compare(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
}

/**
 * Serializes a JSON value deterministically: object keys sorted with
 * {@link compareUtf8}, no whitespace, `undefined` members dropped. The same
 * value therefore always produces the same bytes, and the same hash.
 */
export function canonicalStringify(value: unknown): string {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') {
    return JSON.stringify(value);
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new HoltError('INVALID_ARGUMENT', 'Cannot serialize a non-finite number.');
    }
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(canonicalStringify).join(',')}]`;
  }
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const members = Object.keys(record)
      .filter((key) => record[key] !== undefined)
      .sort(compareUtf8)
      .map((key) => `${JSON.stringify(key)}:${canonicalStringify(record[key])}`);
    return `{${members.join(',')}}`;
  }
  throw new HoltError('INVALID_ARGUMENT', `Cannot serialize a value of type ${typeof value}.`);
}
