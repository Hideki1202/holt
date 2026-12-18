import { createHash } from 'node:crypto';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  canonicalStringify,
  decodeObject,
  encodeObject,
  FsObjectStore,
  hashContent,
  hashObject,
  isHoltError,
} from '../src/index.js';

describe('hashing', () => {
  it('hashes the type header together with the content', () => {
    const expected = createHash('sha256').update('blob 5\0hello').digest('hex');
    expect(hashContent('hello')).toBe(expected);
    expect(hashObject('blob', Buffer.from('hello'))).toBe(expected);
  });

  it('gives different hashes to a blob and a save with the same bytes', () => {
    const body = Buffer.from('{}');
    expect(hashObject('blob', body)).not.toBe(hashObject('save', body));
  });

  it('round-trips the on-disk encoding', () => {
    const raw = encodeObject('save', Buffer.from('{"a":1}'));
    expect(raw.toString('utf8')).toBe('save 7\0{"a":1}');
    const decoded = decodeObject(raw);
    expect(decoded.type).toBe('save');
    expect(decoded.body.toString('utf8')).toBe('{"a":1}');
  });

  it('rejects objects whose size does not match the header', () => {
    expect(() => decodeObject(Buffer.from('blob 9\0short'))).toThrow(/truncated/);
  });
});

describe('canonical JSON', () => {
  it('sorts keys and drops undefined members', () => {
    expect(canonicalStringify({ b: 1, a: { d: [1, 'x'], c: null }, z: undefined })).toBe(
      '{"a":{"c":null,"d":[1,"x"]},"b":1}',
    );
  });

  it('orders keys by code point, not UTF-16 unit', () => {
    // U+FF61 sorts after U+1F600 in UTF-16 order but before it by code point.
    expect(canonicalStringify({ '😀': 1, '｡': 2 })).toBe('{"｡":2,"😀":1}');
  });
});

describe('FsObjectStore', () => {
  let dir: string;
  let store: FsObjectStore;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'holt-objects-'));
    store = new FsObjectStore(dir);
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('stores objects under a two-character fan-out', async () => {
    const hash = await store.saveObject('blob', Buffer.from('hello'));
    expect(await readdir(dir)).toEqual([hash.slice(0, 2)]);
    expect(await readFile(store.pathFor(hash), 'utf8')).toBe('blob 5\0hello');
  });

  it('deduplicates identical content', async () => {
    const first = await store.saveObject('blob', Buffer.from('same'));
    const second = await store.saveObject('blob', Buffer.from('same'));
    expect(second).toBe(first);
    expect(await readdir(join(dir, first.slice(0, 2)))).toHaveLength(1);
  });

  it('reads back what it stored', async () => {
    const hash = await store.saveObject('blob', Buffer.from('content'));
    const object = await store.readObject(hash, 'blob');
    expect(object.body.toString('utf8')).toBe('content');
    expect(await store.has(hash)).toBe(true);
  });

  it('detects tampered objects', async () => {
    const hash = await store.saveObject('blob', Buffer.from('original'));
    await writeFile(store.pathFor(hash), 'blob 8\0tampered');
    await expect(store.readObject(hash)).rejects.toSatisfy((error) =>
      isHoltError(error, 'CORRUPT_OBJECT'),
    );
  });

  it('reports a missing object with its own error code', async () => {
    const missing = hashContent('never stored');
    await expect(store.readObject(missing)).rejects.toSatisfy((error) =>
      isHoltError(error, 'OBJECT_NOT_FOUND'),
    );
  });

  it('refuses to read an object of the wrong type', async () => {
    const hash = await store.saveObject('blob', Buffer.from('x'));
    await expect(store.readObject(hash, 'save')).rejects.toSatisfy((error) =>
      isHoltError(error, 'CORRUPT_OBJECT'),
    );
  });
});
