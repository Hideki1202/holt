import { join } from 'node:path';
import { HOLT_DIR, IGNORE_FILE, Repository } from '@holt/core';
import { type Command, UsageError } from '../command.js';

export const initCommand: Command = {
  name: 'init',
  summary: 'Start a Holt project in the current folder',
  usage: 'holt init [name]',
  async run({ positionals }, { cwd, out, holt }) {
    if (positionals.length > 1) {
      throw new UsageError('Quote a project name that has spaces: holt init "My project"');
    }
    const { repository, createdIgnoreFile } = await Repository.init({
      cwd,
      context: holt,
      ...(positionals[0] ? { name: positionals[0] } : {}),
    });
    const { color } = out;
    out.success(
      `Initialized ${color.accent(repository.config.name)} in ${join(repository.root, HOLT_DIR)}`,
    );
    out.detail('branch', (await repository.head()).branch);
    if (createdIgnoreFile) out.detail('ignore', `created ${IGNORE_FILE} with common defaults`);
    out.line();
    out.line(color.dim('Next: holt save "first save"'));
    return 0;
  },
};
