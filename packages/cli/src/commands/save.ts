import { Repository } from '@holt/core';
import { type Command, UsageError } from '../command.js';

export const saveCommand: Command = {
  name: 'save',
  summary: 'Snapshot your changes on the current task',
  usage: 'holt save "message"',
  async run({ positionals }, { cwd, out, holt }) {
    const message = positionals.join(' ').trim();
    if (message === '') throw new UsageError('A save needs a message: holt save "what changed"');

    const repository = await Repository.open(cwd, holt);
    const { hash, save, changes, skipped } = await repository.save(message);

    const { color } = out;
    out.success(
      `Saved ${color.accent(hash.slice(0, 8))} on ${color.bold(save.branch)}  ${save.message}`,
    );
    if (save.taskId) out.detail('task', `#${save.taskId}`);
    out.detail(
      'changes',
      [
        color.green(`${changes.added.length} added`),
        color.yellow(`${changes.modified.length} modified`),
        color.red(`${changes.deleted.length} deleted`),
      ].join(color.dim(' · ')),
    );
    for (const entry of skipped) {
      out.warn(
        `skipped ${entry.path} (${entry.reason === 'symlink' ? 'symbolic link' : 'not a regular file'})`,
      );
    }
    return 0;
  },
};
