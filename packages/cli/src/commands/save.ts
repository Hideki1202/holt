import { Repository } from '@holt/core';
import { type Command, UsageError } from '../command.js';
import { countChanges, shortHash } from '../output.js';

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
      `Saved ${color.accent(shortHash(hash))} on ${color.bold(save.branch)}  ${save.message}`,
    );
    if (save.taskId) out.detail('task', `#${save.taskId}`);
    out.detail('changes', countChanges(out, changes));
    if (save.parents.length > 1) out.detail('merge', 'sync finished, both histories recorded');
    for (const entry of skipped) {
      const reason = entry.reason === 'symlink' ? 'symbolic link' : 'not a regular file';
      out.warn(`skipped ${entry.path} (${reason})`);
    }
    return 0;
  },
};
