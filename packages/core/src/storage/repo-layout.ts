import { join } from 'node:path';
import { HOLT_DIR, IGNORE_FILE } from '../constants.js';

/** Every path inside a project's `.holt/` directory, in one place. */
export class RepoLayout {
  readonly holtDir: string;

  constructor(
    readonly root: string,
    holtDir = join(root, HOLT_DIR),
  ) {
    this.holtDir = holtDir;
  }

  /** The same layout, rooted at another `.holt` directory (used while initializing). */
  withHoltDir(holtDir: string): RepoLayout {
    return new RepoLayout(this.root, holtDir);
  }

  get objectsDir(): string {
    return join(this.holtDir, 'objects');
  }
  get branchesDir(): string {
    return join(this.holtDir, 'branches');
  }
  get headPath(): string {
    return join(this.holtDir, 'HEAD');
  }
  get configPath(): string {
    return join(this.holtDir, 'config.json');
  }
  get tasksPath(): string {
    return join(this.holtDir, 'tasks.json');
  }
  get releasesPath(): string {
    return join(this.holtDir, 'releases.json');
  }
  /** Present while `holt task sync` waits for conflicts to be resolved. */
  get mergeHeadPath(): string {
    return join(this.holtDir, 'MERGE_HEAD');
  }
  get lockPath(): string {
    return join(this.holtDir, 'holt.lock');
  }
  get ignorePath(): string {
    return join(this.root, IGNORE_FILE);
  }
  branchPath(name: string): string {
    return join(this.branchesDir, name);
  }
}
