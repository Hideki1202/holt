import { Repository } from '@holt/core';
import type { Command } from '../command.js';
import { shortHash } from '../output.js';

export const undoCommand: Command = {
  name: 'undo',
  summary: 'Undo the last save, keeping your files as they are',
  usage: 'holt undo',
  async run(_args, { cwd, out, holt }) {
    const repository = await Repository.open(cwd, holt);
    const { branch, undone, head } = await repository.undo();
    const { color } = out;
    out.success(`Undid ${color.accent(shortHash(undone.hash))}  ${undone.save.message}`);
    out.detail('branch', `${branch} is now at ${head ? shortHash(head) : 'no saves'}`);
    out.line(color.dim('Your files were not touched; the changes show up in "holt status".'));
    return 0;
  },
};
