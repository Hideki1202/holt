import { compareUtf8 } from './canonical-json.js';
import { mapLimit } from './concurrency.js';
import type { FileChanges } from './diff.js';
import { type DiffHunk, diffHunks } from './line-diff.js';
import { isBinary } from './merge.js';

export interface FileDiff {
  path: string;
  status: 'added' | 'modified' | 'deleted';
  binary: boolean;
  additions: number;
  deletions: number;
  hunks: DiffHunk[];
}

/** Reads one side of a file; `null` when the file does not exist on that side. */
export type ContentLoader = (path: string) => Promise<Buffer | null>;

/** Line diffs for every changed file, sorted by path. */
export async function buildFileDiffs(
  changes: FileChanges,
  before: ContentLoader,
  after: ContentLoader,
): Promise<FileDiff[]> {
  const entries = [
    ...changes.added.map((path) => ({ path, status: 'added' as const })),
    ...changes.modified.map((path) => ({ path, status: 'modified' as const })),
    ...changes.deleted.map((path) => ({ path, status: 'deleted' as const })),
  ].sort((x, y) => compareUtf8(x.path, y.path));

  return mapLimit(entries, 8, async ({ path, status }) => {
    const [old, current] = await Promise.all([
      status === 'added' ? null : before(path),
      status === 'deleted' ? null : after(path),
    ]);
    const binary = (old !== null && isBinary(old)) || (current !== null && isBinary(current));
    if (binary) return { path, status, binary, additions: 0, deletions: 0, hunks: [] };
    const hunks = diffHunks(old?.toString('utf8') ?? '', current?.toString('utf8') ?? '');
    let additions = 0;
    let deletions = 0;
    for (const hunk of hunks) {
      for (const line of hunk.lines) {
        if (line.type === 'add') additions++;
        else if (line.type === 'remove') deletions++;
      }
    }
    return { path, status, binary, additions, deletions, hunks };
  });
}
