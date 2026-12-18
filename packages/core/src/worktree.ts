import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { compareUtf8 } from './canonical-json.js';
import { mapLimit } from './concurrency.js';
import type { IgnoreMatcher } from './ignore.js';
import { type Hash, hashObject } from './objects/format.js';
import type { ObjectStore } from './objects/object-store.js';

/** Project path (relative, `/`-separated) → blob hash. */
export type FileMap = Record<string, Hash>;

export interface SkippedEntry {
  path: string;
  reason: 'symlink' | 'unsupported';
}

export interface WorktreeSnapshot {
  files: FileMap;
  /** Entries Holt does not track yet (symbolic links, sockets, devices…). */
  skipped: SkippedEntry[];
}

export interface SnapshotOptions {
  /**
   * Where to store file contents. Without a store, files are only hashed,
   * which is what read-only commands such as `status` need.
   */
  store?: ObjectStore;
  /** Files read in parallel. */
  concurrency?: number;
}

/** Lists the tracked files of the project, sorted, with `/` separators. */
export async function listWorktreeFiles(
  root: string,
  matcher: IgnoreMatcher,
): Promise<{ paths: string[]; skipped: SkippedEntry[] }> {
  const paths: string[] = [];
  const skipped: SkippedEntry[] = [];

  async function walk(absolute: string, relative: string): Promise<void> {
    const entries = await readdir(absolute, { withFileTypes: true });
    for (const entry of entries) {
      const path = relative ? `${relative}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (!matcher.ignores(path, true)) await walk(join(absolute, entry.name), path);
      } else if (matcher.ignores(path, false)) {
        // left out on purpose
      } else if (entry.isFile()) {
        paths.push(path);
      } else {
        skipped.push({ path, reason: entry.isSymbolicLink() ? 'symlink' : 'unsupported' });
      }
    }
  }

  await walk(root, '');
  paths.sort(compareUtf8);
  return { paths, skipped };
}

/** Hashes every tracked file, storing the contents when a store is given. */
export async function snapshotWorktree(
  root: string,
  matcher: IgnoreMatcher,
  options: SnapshotOptions = {},
): Promise<WorktreeSnapshot> {
  const { paths, skipped } = await listWorktreeFiles(root, matcher);
  const { store, concurrency = 16 } = options;
  const hashes = await mapLimit(paths, concurrency, async (path) => {
    // Read once and hash those exact bytes, so a file edited mid-save can
    // never end up stored under a hash that does not match its content.
    const content = await readFile(join(root, ...path.split('/')));
    return store ? store.saveObject('blob', content) : hashObject('blob', content);
  });
  const files: FileMap = {};
  paths.forEach((path, index) => {
    files[path] = hashes[index] as Hash;
  });
  return { files, skipped };
}
