import { mkdir, rm, rmdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { mapLimit } from './concurrency.js';
import type { FileChanges } from './diff.js';
import type { ObjectStore } from './objects/object-store.js';
import { isNodeError, writeFileAtomic } from './storage/fs-utils.js';
import type { FileMap } from './worktree.js';

function absolute(root: string, path: string): string {
  return join(root, ...path.split('/'));
}

/** Removes `folder` and its parents (up to, not including, the root) while they are empty. */
async function pruneEmptyFolders(root: string, folder: string): Promise<void> {
  let current = folder;
  while (current !== '.' && current !== '') {
    try {
      await rmdir(absolute(root, current));
    } catch (error) {
      if (isNodeError(error, 'ENOTEMPTY') || isNodeError(error, 'EEXIST')) return;
      if (!isNodeError(error, 'ENOENT')) throw error;
    }
    current = dirname(current);
  }
}

/**
 * Makes the worktree match `target`, given `changes` from the current
 * worktree to `target`. Deletions run first, so a file can become a folder
 * (or the reverse). Only the listed paths are touched, so ignored files and
 * `.holt/` are never modified.
 */
export async function applyFileChanges(
  root: string,
  store: ObjectStore,
  changes: FileChanges,
  target: FileMap,
): Promise<void> {
  for (const path of changes.deleted) {
    await rm(absolute(root, path), { force: true });
    await pruneEmptyFolders(root, dirname(path));
  }
  const writes = [...changes.added, ...changes.modified];
  await mapLimit(writes, 16, async (path) => {
    const hash = target[path];
    if (hash === undefined) return;
    const { body } = await store.readObject(hash, 'blob');
    const file = absolute(root, path);
    await mkdir(dirname(file), { recursive: true });
    await writeFileAtomic(file, body);
  });
}

export async function writeWorktreeFile(
  root: string,
  path: string,
  content: Uint8Array,
): Promise<void> {
  const file = absolute(root, path);
  await mkdir(dirname(file), { recursive: true });
  await writeFileAtomic(file, content);
}
