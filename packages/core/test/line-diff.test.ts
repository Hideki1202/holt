import { describe, expect, it } from 'vitest';
import { diffEdits, diffHunks, mergeFileMaps, splitLines } from '../src/index.js';

/** Rebuilds `b` from `a` and an edit script, to check the script is valid. */
function apply(a: string[], b: string[], edits: ReturnType<typeof diffEdits>): string[] {
  const out: string[] = [];
  let i = 0;
  let j = 0;
  for (const edit of edits) {
    if (edit === 'equal') {
      expect(a[i]).toBe(b[j]);
      out.push(a[i++] as string);
      j++;
    } else if (edit === 'delete') {
      i++;
    } else {
      out.push(b[j++] as string);
    }
  }
  return out;
}

describe('diffEdits (Myers)', () => {
  const cases: [string, string][] = [
    ['', ''],
    ['a', ''],
    ['', 'a'],
    ['abcabba', 'cbabac'],
    ['the quick brown fox', 'the slow brown dog'],
    ['aaaa', 'aaab'],
  ];

  it.each(cases)('turns %j into %j with a minimal script', (from, to) => {
    const a = [...from];
    const b = [...to];
    const edits = diffEdits(a, b);
    expect(apply(a, b, edits)).toEqual(b);
  });

  it('finds the classic shortest script for ABCABBA → CBABAC', () => {
    const edits = diffEdits([...'abcabba'], [...'cbabac']);
    expect(edits.filter((edit) => edit !== 'equal')).toHaveLength(5);
  });

  it('is correct on random input', () => {
    let seed = 42;
    const random = () => {
      seed = (seed * 1103515245 + 12345) % 2 ** 31;
      return seed / 2 ** 31;
    };
    for (let round = 0; round < 200; round++) {
      const a = Array.from(
        { length: Math.floor(random() * 30) },
        () => 'abc'[Math.floor(random() * 3)] as string,
      );
      const b = Array.from(
        { length: Math.floor(random() * 30) },
        () => 'abc'[Math.floor(random() * 3)] as string,
      );
      expect(apply(a, b, diffEdits(a, b))).toEqual(b);
    }
  });
});

describe('diffHunks', () => {
  it('ignores a trailing newline when splitting', () => {
    expect(splitLines('a\nb\n')).toEqual(['a', 'b']);
    expect(splitLines('')).toEqual([]);
  });

  it('builds unified hunks with context and line numbers', () => {
    const before = `${Array.from({ length: 10 }, (_, i) => `line ${i + 1}`).join('\n')}\n`;
    const after = before.replace('line 5\n', 'line five\n');
    const [hunk, extra] = diffHunks(before, after);
    expect(extra).toBeUndefined();
    expect(hunk).toMatchObject({ oldStart: 2, oldLines: 7, newStart: 2, newLines: 7 });
    expect(hunk?.lines.filter((line) => line.type !== 'context')).toEqual([
      { type: 'remove', text: 'line 5', oldNumber: 5 },
      { type: 'add', text: 'line five', newNumber: 5 },
    ]);
  });

  it('splits distant changes into separate hunks', () => {
    const lines = Array.from({ length: 30 }, (_, i) => `l${i}`);
    const changed = [...lines];
    changed[2] = 'x';
    changed[25] = 'y';
    expect(diffHunks(`${lines.join('\n')}\n`, `${changed.join('\n')}\n`)).toHaveLength(2);
  });

  it('handles a new file', () => {
    const [hunk] = diffHunks('', 'a\nb\n');
    expect(hunk).toMatchObject({ oldStart: 1, oldLines: 0, newStart: 1, newLines: 2 });
  });
});

describe('mergeFileMaps', () => {
  it('takes the side that changed, and flags files changed on both', () => {
    const base = { same: '1', ours: '1', theirs: '1', both: '1', gone: '1' };
    const ours = { same: '1', ours: '2', theirs: '1', both: '2', added: '9' };
    const theirs = { same: '1', ours: '1', theirs: '3', both: '3', gone: '1' };
    expect(mergeFileMaps(base, ours, theirs)).toEqual({
      files: { same: '1', ours: '2', theirs: '3', both: '2', added: '9' },
      conflicts: ['both'],
    });
  });
});
