import { Repository } from '@holt/core';
import type { Command } from '../command.js';
import { formatDate, printChanges, shortHash } from '../output.js';

export const statusCommand: Command = {
  name: 'status',
  aliases: ['st'],
  summary: 'Show the branch, the active task and unsaved changes',
  usage: 'holt status',
  async run(_args, { cwd, out, holt }) {
    const repository = await Repository.open(cwd, holt);
    const status = await repository.status();
    const { color } = out;

    const task = status.task
      ? `  ${color.dim('·')}  task #${status.task.id} ${status.task.title}`
      : '';
    out.line(`On ${color.bold(status.branch)}${task}`);
    if (status.hash) {
      const save = await repository.readSave(status.hash);
      out.line(
        color.dim(
          `Last save ${shortHash(status.hash)} ${formatDate(save.timestamp)}  ${save.message}`,
        ),
      );
    } else {
      out.line(color.dim('No saves yet'));
    }
    if (status.merging) {
      out.line();
      out.line(
        color.yellow(
          `Sync in progress: fix the conflict markers, then run "holt save" (or "holt task sync --abort").`,
        ),
      );
    }
    out.line();
    if (status.clean) {
      out.success('Everything is saved.');
    } else {
      out.line('Unsaved changes:');
      printChanges(out, status.changes);
    }
    for (const entry of status.skipped) out.warn(`not tracked: ${entry.path} (${entry.reason})`);
    return 0;
  },
};
