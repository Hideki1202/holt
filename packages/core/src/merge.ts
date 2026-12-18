import { compareUtf8 } from './canonical-json.js';
import type { FileMap } from './worktree.js';

export interface FileMergeResult {
  /** The merged snapshot. A file in conflict keeps "our" version here. */
  files: FileMap;
  /** Paths changed differently on both sides since the base. */
  conflicts: string[];
}

/**
 * File-level three-way merge. For each path, a side that left the file as it
 * was in `base` gives way to the side that changed it. When both sides
 * changed it (edited, created or deleted) differently, it is a conflict.
 */
export function mergeFileMaps(base: FileMap, ours: FileMap, theirs: FileMap): FileMergeResult {
  const files: FileMap = {};
  const conflicts: string[] = [];
  const paths = new Set([...Object.keys(base), ...Object.keys(ours), ...Object.keys(theirs)]);
  for (const path of paths) {
    const before = base[path];
    const mine = ours[path];
    const other = theirs[path];
    let result: string | undefined;
    if (mine === other || other === before) {
      result = mine;
    } else if (mine === before) {
      result = other;
    } else {
      conflicts.push(path);
      result = mine;
    }
    if (result !== undefined) files[path] = result;
  }
  return { files, conflicts: conflicts.sort(compareUtf8) };
}

/** True when the bytes look like a binary file (a NUL in the first 8 KB). */
export function isBinary(content: Uint8Array): boolean {
  return content.subarray(0, 8000).includes(0);
}

/** A text file with both versions between conflict markers, for the user to resolve. */
export function conflictFile(
  ours: Buffer | null,
  theirs: Buffer | null,
  oursLabel: string,
  theirsLabel: string,
): Buffer {
  const block = (content: Buffer | null) => {
    if (!content || content.byteLength === 0) return '';
    const text = content.toString('utf8');
    return text.endsWith('\n') ? text : `${text}\n`;
  };
  return Buffer.from(
    `<<<<<<< ${oursLabel}\n${block(ours)}=======\n${block(theirs)}>>>>>>> ${theirsLabel}\n`,
    'utf8',
  );
}
