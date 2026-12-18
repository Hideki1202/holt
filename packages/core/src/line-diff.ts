export type EditType = 'equal' | 'insert' | 'delete';

export interface DiffLine {
  type: 'context' | 'add' | 'remove';
  text: string;
  /** 1-based line number in the old file (context and removed lines). */
  oldNumber?: number;
  /** 1-based line number in the new file (context and added lines). */
  newNumber?: number;
}

export interface DiffHunk {
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  lines: DiffLine[];
}

/** Splits text into lines; a final newline does not create an empty last line. */
export function splitLines(text: string): string[] {
  if (text === '') return [];
  const lines = text.split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  return lines;
}

/** Cap on the edit-graph memory (in array cells) before falling back to "replace all". */
const MAX_TRACE_CELLS = 20_000_000;

/**
 * Myers' O(ND) shortest edit script between `a` and `b`. Common prefix and
 * suffix are trimmed first, which makes typical edits cheap.
 */
export function diffEdits(a: readonly string[], b: readonly string[]): EditType[] {
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const middle = myers(a.slice(start, endA), b.slice(start, endB));
  const prefix = new Array<EditType>(start).fill('equal');
  const suffix = new Array<EditType>(a.length - endA).fill('equal');
  return [...prefix, ...middle, ...suffix];
}

function replaceAll(n: number, m: number): EditType[] {
  return [...new Array<EditType>(n).fill('delete'), ...new Array<EditType>(m).fill('insert')];
}

function myers(a: readonly string[], b: readonly string[]): EditType[] {
  const n = a.length;
  const m = b.length;
  if (n === 0 || m === 0) return replaceAll(n, m);

  const max = n + m;
  const offset = max;
  const width = 2 * max + 2;
  const maxD = Math.min(max, Math.floor(MAX_TRACE_CELLS / width));
  const v = new Int32Array(width);
  const trace: Int32Array[] = [];

  let found = false;
  for (let d = 0; d <= maxD && !found; d++) {
    trace.push(v.slice());
    for (let k = -d; k <= d; k += 2) {
      const down =
        k === -d || (k !== d && (v[offset + k - 1] as number) < (v[offset + k + 1] as number));
      let x = down ? (v[offset + k + 1] as number) : (v[offset + k - 1] as number) + 1;
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) {
        x++;
        y++;
      }
      v[offset + k] = x;
      if (x >= n && y >= m) {
        found = true;
        break;
      }
    }
  }
  if (!found) return replaceAll(n, m);

  // Walk the trace backwards to recover the path.
  const edits: EditType[] = [];
  let x = n;
  let y = m;
  for (let d = trace.length - 1; d >= 0; d--) {
    const row = trace[d] as Int32Array;
    const k = x - y;
    const down =
      k === -d || (k !== d && (row[offset + k - 1] as number) < (row[offset + k + 1] as number));
    const prevK = down ? k + 1 : k - 1;
    const prevX = row[offset + prevK] as number;
    const prevY = prevX - prevK;
    while (x > prevX && y > prevY) {
      edits.push('equal');
      x--;
      y--;
    }
    if (d > 0) edits.push(x === prevX ? 'insert' : 'delete');
    x = prevX;
    y = prevY;
  }
  return edits.reverse();
}

/** Groups a line diff into unified-diff hunks with `context` unchanged lines around changes. */
export function diffHunks(oldText: string, newText: string, context = 3): DiffHunk[] {
  const a = splitLines(oldText);
  const b = splitLines(newText);
  const lines: DiffLine[] = [];
  let i = 0;
  let j = 0;
  for (const edit of diffEdits(a, b)) {
    if (edit === 'equal') {
      lines.push({ type: 'context', text: a[i] as string, oldNumber: ++i, newNumber: ++j });
    } else if (edit === 'delete') {
      lines.push({ type: 'remove', text: a[i] as string, oldNumber: ++i });
    } else {
      lines.push({ type: 'add', text: b[j] as string, newNumber: ++j });
    }
  }

  const hunks: DiffHunk[] = [];
  let index = 0;
  while (index < lines.length) {
    while (index < lines.length && lines[index]?.type === 'context') index++;
    if (index >= lines.length) break;
    const start = Math.max(0, index - context);
    let end = index;
    // Extend while the next change is close enough to share context.
    for (let scan = index; scan < lines.length; scan++) {
      if (lines[scan]?.type !== 'context') end = scan;
      else if (scan - end > context * 2) break;
    }
    const stop = Math.min(lines.length, end + context + 1);
    const slice = lines.slice(start, stop);
    const first = slice[0] as DiffLine;
    const oldLines = slice.filter((line) => line.type !== 'add').length;
    const newLines = slice.filter((line) => line.type !== 'remove').length;
    hunks.push({
      oldStart: first.oldNumber ?? lineBefore(lines, start, 'oldNumber'),
      oldLines,
      newStart: first.newNumber ?? lineBefore(lines, start, 'newNumber'),
      newLines,
      lines: slice,
    });
    index = stop;
  }
  return hunks;
}

/** Number of the line preceding `index` on one side, for hunks that start with a one-sided line. */
function lineBefore(lines: DiffLine[], index: number, side: 'oldNumber' | 'newNumber'): number {
  for (let scan = index; scan < lines.length; scan++) {
    const value = lines[scan]?.[side];
    if (value !== undefined) return value;
  }
  for (let scan = index - 1; scan >= 0; scan--) {
    const value = lines[scan]?.[side];
    if (value !== undefined) return value + 1;
  }
  return 1;
}
