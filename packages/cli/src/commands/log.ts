import { Repository } from '@holt/core';
import { type Command, UsageError } from '../command.js';
import { formatDate, shortHash } from '../output.js';

export const logCommand: Command = {
  name: 'log',
  summary: 'List the saves of the current branch, newest first',
  usage: 'holt log [--branch <name>] [-n <count>]',
  options: {
    branch: { type: 'string', short: 'b' },
    number: { type: 'string', short: 'n' },
  },
  async run({ values }, { cwd, out, holt }) {
    const limit = values.number === undefined ? undefined : Number(values.number);
    if (limit !== undefined && (!Number.isInteger(limit) || limit < 1)) {
      throw new UsageError('-n needs a positive whole number.');
    }
    const repository = await Repository.open(cwd, holt);
    const branch = typeof values.branch === 'string' ? values.branch : undefined;
    const entries = await repository.log({
      ...(branch ? { branch } : {}),
      ...(limit ? { limit } : {}),
    });
    const { color } = out;
    if (entries.length === 0) {
      out.line(color.dim('No saves yet.'));
      return 0;
    }
    for (const { hash, save } of entries) {
      const task = save.taskId ? `${color.yellow(`#${save.taskId}`)} ` : '';
      const merge = save.parents.length > 1 ? `${color.dim('merge')} ` : '';
      out.line(
        `${color.accent(shortHash(hash))}  ${color.dim(formatDate(save.timestamp))}  ${merge}${task}${save.message}`,
      );
    }
    return 0;
  },
};
