import { type FileDiff, Repository } from '@holt/core';
import { type Command, UsageError } from '../command.js';
import type { Output } from '../output.js';

function printDiff(out: Output, file: FileDiff): void {
  const { color } = out;
  const label = { added: 'new file', modified: 'modified', deleted: 'deleted' }[file.status];
  out.line(color.bold(`${file.path} ${color.dim(`(${label})`)}`));
  if (file.binary) {
    out.line(color.dim('  Binary file changed'));
    out.line();
    return;
  }
  for (const hunk of file.hunks) {
    out.line(
      color.accent(`@@ -${hunk.oldStart},${hunk.oldLines} +${hunk.newStart},${hunk.newLines} @@`),
    );
    for (const line of hunk.lines) {
      if (line.type === 'add') out.line(color.green(`+${line.text}`));
      else if (line.type === 'remove') out.line(color.red(`-${line.text}`));
      else out.line(` ${line.text}`);
    }
  }
  out.line();
}

export const diffCommand: Command = {
  name: 'diff',
  summary: 'Show line changes: unsaved, of a save, or of a task',
  usage: `holt diff                unsaved changes
  holt diff <save>         a save against the one before it
  holt diff --task <id>    everything a task changed`,
  options: {
    task: { type: 'string', short: 't' },
    stat: { type: 'boolean' },
  },
  async run({ positionals, values }, { cwd, out, holt }) {
    if (positionals.length > 1) throw new UsageError('Give at most one save.');
    const task = typeof values.task === 'string' ? values.task : undefined;
    const save = positionals[0];
    const repository = await Repository.open(cwd, holt);
    const files = await repository.diff({
      ...(save ? { save } : {}),
      ...(task ? { task } : {}),
    });
    const { color } = out;
    if (files.length === 0) {
      out.line(color.dim('No changes.'));
      return 0;
    }
    if (values.stat === true) {
      for (const file of files) {
        const counts = file.binary
          ? color.dim('binary')
          : `${color.green(`+${file.additions}`)} ${color.red(`-${file.deletions}`)}`;
        out.line(`  ${file.path}  ${counts}`);
      }
      return 0;
    }
    for (const file of files) printDiff(out, file);
    return 0;
  },
};
