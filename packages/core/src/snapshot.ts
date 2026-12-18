import { canonicalStringify } from './canonical-json.js';
import { SAVE_SCHEMA_VERSION } from './constants.js';
import { HoltError } from './errors.js';
import { type Hash, isHash } from './objects/format.js';
import type { ObjectStore } from './objects/object-store.js';
import { isRecord } from './storage/fs-utils.js';
import type { FileMap } from './worktree.js';

/** A snapshot of the whole project, stored as a `save` object. */
export interface Save {
  schemaVersion: number;
  /**
   * Previous saves: none for the first save, one for a normal save, two for
   * a merge. The first parent is always the branch's own history.
   */
  parents: Hash[];
  /** The task the save belongs to, or `null` when saved outside a task. */
  taskId: string | null;
  branch: string;
  message: string;
  author: string;
  /** ISO 8601, UTC. */
  timestamp: string;
  files: FileMap;
}

export function serializeSave(save: Save): Buffer {
  return Buffer.from(canonicalStringify(save), 'utf8');
}

function parseParents(value: Record<string, unknown>, invalid: () => HoltError): Hash[] {
  if (value.schemaVersion === 1) {
    // Version 1 had a single `parent`.
    if (value.parent === null) return [];
    if (!isHash(value.parent)) throw invalid();
    return [value.parent];
  }
  const { parents } = value;
  if (!Array.isArray(parents) || parents.length > 2 || !parents.every(isHash)) throw invalid();
  return parents;
}

export function parseSave(body: Buffer, hash: Hash): Save {
  let value: unknown;
  try {
    value = JSON.parse(body.toString('utf8'));
  } catch (error) {
    throw new HoltError('CORRUPT_OBJECT', `Save ${hash} is not valid JSON.`, { cause: error });
  }
  const invalid = () => new HoltError('CORRUPT_OBJECT', `Save ${hash} is malformed.`);
  if (!isRecord(value) || !isRecord(value.files)) throw invalid();
  if (typeof value.schemaVersion !== 'number') throw invalid();
  if (value.schemaVersion > SAVE_SCHEMA_VERSION) {
    throw new HoltError('UNSUPPORTED_SCHEMA', `Save ${hash} was written by a newer Holt.`);
  }
  const parents = parseParents(value, invalid);
  const { taskId, branch, message, author, timestamp } = value;
  if (taskId !== null && typeof taskId !== 'string') throw invalid();
  if (typeof branch !== 'string' || typeof message !== 'string') throw invalid();
  if (typeof author !== 'string' || typeof timestamp !== 'string') throw invalid();
  const files: FileMap = {};
  for (const [path, fileHash] of Object.entries(value.files)) {
    if (!isHash(fileHash)) throw invalid();
    files[path] = fileHash;
  }
  return {
    schemaVersion: value.schemaVersion,
    parents,
    taskId,
    branch,
    message,
    author,
    timestamp,
    files,
  };
}

export async function writeSave(store: ObjectStore, save: Save): Promise<Hash> {
  return store.saveObject('save', serializeSave(save));
}

export async function readSave(store: ObjectStore, hash: Hash): Promise<Save> {
  const { body } = await store.readObject(hash, 'save');
  return parseSave(body, hash);
}
