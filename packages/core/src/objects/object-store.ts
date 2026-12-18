import { mkdir, readdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { HoltError } from '../errors.js';
import { isNodeError, pathExists, writeFileAtomic } from '../storage/fs-utils.js';
import {
  type DecodedObject,
  decodeObject,
  encodeObject,
  type Hash,
  hashObject,
  isHash,
  type ObjectType,
} from './format.js';

/**
 * Content-addressed object storage. The engine depends on this interface,
 * not on the file system, so other backends (in-memory for tests, packed
 * files, a remote store) can be added without touching the rest of the core.
 */
export interface ObjectStore {
  has(hash: Hash): Promise<boolean>;
  /** Stores an object and returns its hash. Storing the same content twice is a no-op. */
  saveObject(type: ObjectType, body: Uint8Array): Promise<Hash>;
  /** Reads and verifies an object. Pass `expected` to also check its type. */
  readObject(hash: Hash, expected?: ObjectType): Promise<DecodedObject>;
  /** Hashes that start with `prefix` (at least 4 hex characters). */
  findByPrefix(prefix: string): Promise<Hash[]>;
}

const PREFIX_PATTERN = /^[0-9a-f]{4,64}$/;

/**
 * Stores each object as one file, `objects/<first 2 hex>/<remaining 62 hex>`.
 * The two-character fan-out keeps any single directory small.
 */
export class FsObjectStore implements ObjectStore {
  constructor(readonly directory: string) {}

  pathFor(hash: Hash): string {
    return join(this.directory, hash.slice(0, 2), hash.slice(2));
  }

  async has(hash: Hash): Promise<boolean> {
    return isHash(hash) && pathExists(this.pathFor(hash));
  }

  async saveObject(type: ObjectType, body: Uint8Array): Promise<Hash> {
    const hash = hashObject(type, body);
    const path = this.pathFor(hash);
    if (await pathExists(path)) return hash;
    await mkdir(dirname(path), { recursive: true });
    await writeFileAtomic(path, encodeObject(type, body));
    return hash;
  }

  async findByPrefix(prefix: string): Promise<Hash[]> {
    const lower = prefix.toLowerCase();
    if (!PREFIX_PATTERN.test(lower)) {
      throw new HoltError('INVALID_ARGUMENT', `"${prefix}" is not a hash or hash prefix.`, {
        hint: 'Use at least 4 hexadecimal characters.',
      });
    }
    let names: string[];
    try {
      names = await readdir(join(this.directory, lower.slice(0, 2)));
    } catch (error) {
      if (isNodeError(error, 'ENOENT')) return [];
      throw error;
    }
    const rest = lower.slice(2);
    return names
      .filter((name) => name.startsWith(rest) && isHash(lower.slice(0, 2) + name))
      .map((name) => lower.slice(0, 2) + name);
  }

  async readObject(hash: Hash, expected?: ObjectType): Promise<DecodedObject> {
    if (!isHash(hash)) {
      throw new HoltError('INVALID_ARGUMENT', `"${hash}" is not a valid object hash.`);
    }
    let raw: Buffer;
    try {
      raw = await readFile(this.pathFor(hash));
    } catch (error) {
      if (isNodeError(error, 'ENOENT')) {
        throw new HoltError('OBJECT_NOT_FOUND', `Object ${hash} does not exist.`);
      }
      throw error;
    }
    const object = decodeObject(raw, hash);
    if (hashObject(object.type, object.body) !== hash) {
      throw new HoltError('CORRUPT_OBJECT', `Object ${hash} does not match its hash.`);
    }
    if (expected && object.type !== expected) {
      throw new HoltError(
        'CORRUPT_OBJECT',
        `Object ${hash} is a ${object.type}, not a ${expected}.`,
      );
    }
    return object;
  }
}
