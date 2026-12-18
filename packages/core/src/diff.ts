import { compareUtf8 } from './canonical-json.js';
import type { FileMap } from './worktree.js';

export interface FileChanges {
  added: string[];
  modified: string[];
  deleted: string[];
}

/** Compares two snapshots by path and content hash. */
export function diffFileMaps(before: FileMap, after: FileMap): FileChanges {
  const added: string[] = [];
  const modified: string[] = [];
  const deleted: string[] = [];
  for (const [path, hash] of Object.entries(after)) {
    const previous = before[path];
    if (previous === undefined) added.push(path);
    else if (previous !== hash) modified.push(path);
  }
  for (const path of Object.keys(before)) {
    if (after[path] === undefined) deleted.push(path);
  }
  return {
    added: added.sort(compareUtf8),
    modified: modified.sort(compareUtf8),
    deleted: deleted.sort(compareUtf8),
  };
}

export function hasChanges(changes: FileChanges): boolean {
  return changes.added.length + changes.modified.length + changes.deleted.length > 0;
}
