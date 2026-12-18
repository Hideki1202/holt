import { Repository } from '@holt/core';
import { type Command, UsageError } from '../command.js';
import { formatDate, shortHash } from '../output.js';

export const releaseCommand: Command = {
  name: 'release',
  summary: 'Cut a release with a changelog, or list releases',
  usage: `holt release <major|minor|patch|vX.Y.Z>
  holt release list
  holt release show <version>`,
  async run({ positionals }, { cwd, out, holt }) {
    const [action, argument] = positionals;
    if (!action) throw new UsageError('Say which release: holt release patch');
    const repository = await Repository.open(cwd, holt);
    const { color } = out;

    if (action === 'list') {
      const releases = await repository.listReleases();
      if (releases.length === 0) {
        out.line(color.dim('No releases yet. Cut one with: holt release minor'));
        return 0;
      }
      for (const release of [...releases].reverse()) {
        const tasks = `${release.taskIds.length} task${release.taskIds.length === 1 ? '' : 's'}`;
        out.line(
          `${color.accent(release.version.padEnd(10))} ${color.dim(formatDate(release.createdAt))}  ${tasks}  ${color.dim(shortHash(release.save))}`,
        );
      }
      return 0;
    }

    if (action === 'show') {
      if (!argument) throw new UsageError('Which version? holt release show v1.0.0');
      const wanted = argument.startsWith('v') ? argument : `v${argument}`;
      const release = (await repository.listReleases()).find((entry) => entry.version === wanted);
      if (!release) throw new UsageError(`There is no release ${wanted}.`);
      out.line(release.changelog.trimEnd());
      return 0;
    }

    const release = await repository.createRelease(action);
    out.success(
      `Released ${color.accent(release.version)} with ${release.taskIds.length} task(s) at ${shortHash(release.save)}`,
    );
    out.line();
    out.line(release.changelog.trimEnd());
    return 0;
  },
};
