import { randomBytes, randomUUID } from 'node:crypto';
import { mkdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { DEFAULT_BRANCH, DEFAULT_IGNORE_TEMPLATE, HOLT_DIR, SCHEMA_VERSION } from './constants.js';
import { createContext, type HoltContext } from './context.js';
import { diffFileMaps, type FileChanges, hasChanges } from './diff.js';
import { HoltError } from './errors.js';
import { loadIgnoreMatcher } from './ignore.js';
import type { Hash } from './objects/format.js';
import { FsObjectStore, type ObjectStore } from './objects/object-store.js';
import { readSave, type Save, writeSave } from './snapshot.js';
import {
  isNodeError,
  isRecord,
  pathExists,
  readJsonIfExists,
  writeJsonAtomic,
} from './storage/fs-utils.js';
import type { RegisteredProject } from './storage/global-store.js';
import { withLock } from './storage/lock.js';
import { RefStore } from './storage/refs.js';
import { emptyReleaseFile, ReleaseStore } from './storage/release-store.js';
import { RepoLayout } from './storage/repo-layout.js';
import { emptyTaskFile, TaskStore } from './storage/task-store.js';
import { type SkippedEntry, snapshotWorktree } from './worktree.js';

/** `.holt/config.json`: identity of the project. */
export interface RepoConfig {
  schemaVersion: number;
  id: string;
  name: string;
  defaultBranch: string;
  createdAt: string;
}

export interface InitOptions {
  /** Directory to initialize. */
  cwd: string;
  /** Display name; defaults to the directory name. */
  name?: string;
  context?: HoltContext;
}

export interface InitResult {
  repository: Repository;
  project: RegisteredProject;
  /** True when `init` wrote a starter `.holtignore`. */
  createdIgnoreFile: boolean;
}

export interface SaveOptions {
  /** Overrides the author from the global config. */
  author?: string;
}

export interface SaveResult {
  hash: Hash;
  save: Save;
  changes: FileChanges;
  skipped: SkippedEntry[];
}

export interface HeadState {
  branch: string;
  /** Latest save on the branch, or `null` before the first save. */
  hash: Hash | null;
}

const MAX_NAME_LENGTH = 100;

function normalizeName(name: string): string {
  const trimmed = name.trim();
  if (trimmed === '' || trimmed.length > MAX_NAME_LENGTH) {
    throw new HoltError(
      'INVALID_ARGUMENT',
      `Project name must be 1 to ${MAX_NAME_LENGTH} characters.`,
    );
  }
  return trimmed;
}

function parseRepoConfig(value: unknown, path: string): RepoConfig {
  if (
    !isRecord(value) ||
    typeof value.schemaVersion !== 'number' ||
    typeof value.id !== 'string' ||
    typeof value.name !== 'string' ||
    typeof value.defaultBranch !== 'string' ||
    typeof value.createdAt !== 'string'
  ) {
    throw new HoltError('CORRUPT_DATA', `${path} is not a valid project config.`);
  }
  if (value.schemaVersion > SCHEMA_VERSION) {
    throw new HoltError(
      'UNSUPPORTED_SCHEMA',
      'This project was created by a newer version of Holt.',
      {
        hint: 'Update Holt to work with it.',
      },
    );
  }
  return {
    schemaVersion: value.schemaVersion,
    id: value.id,
    name: value.name,
    defaultBranch: value.defaultBranch,
    createdAt: value.createdAt,
  };
}

/** Walks up from `start` to the nearest directory that holds a `.holt/`. */
export async function findRepositoryRoot(start: string): Promise<string | null> {
  let current = resolve(start);
  for (;;) {
    if (await pathExists(join(current, HOLT_DIR, 'HEAD'))) return current;
    const parent = dirname(current);
    if (parent === current) return null;
    current = parent;
  }
}

/**
 * The public face of one project. The CLI and the UI server do everything
 * through this class and never touch `.holt/` themselves.
 */
export class Repository {
  readonly objects: ObjectStore;
  readonly refs: RefStore;
  readonly tasks: TaskStore;
  readonly releases: ReleaseStore;

  private constructor(
    readonly layout: RepoLayout,
    readonly config: RepoConfig,
    readonly context: HoltContext,
  ) {
    this.objects = new FsObjectStore(layout.objectsDir);
    this.refs = new RefStore(layout);
    this.tasks = new TaskStore(layout.tasksPath);
    this.releases = new ReleaseStore(layout.releasesPath);
  }

  get root(): string {
    return this.layout.root;
  }

  /**
   * Creates `.holt/` and registers the project globally. The directory is
   * built under a temporary name and renamed into place, so an interrupted
   * init never leaves a half-made repository behind.
   */
  static async init(options: InitOptions): Promise<InitResult> {
    const context = options.context ?? createContext();
    const root = resolve(options.cwd);
    const rootStat = await stat(root).catch((error: unknown) => {
      if (isNodeError(error, 'ENOENT')) {
        throw new HoltError('INVALID_ARGUMENT', `${root} does not exist.`);
      }
      throw error;
    });
    if (!rootStat.isDirectory()) {
      throw new HoltError('INVALID_ARGUMENT', `${root} is not a directory.`);
    }

    const layout = new RepoLayout(root);
    if (await pathExists(layout.holtDir)) {
      throw new HoltError('ALREADY_INITIALIZED', `${root} is already a Holt project.`);
    }

    const now = context.now().toISOString();
    const config: RepoConfig = {
      schemaVersion: SCHEMA_VERSION,
      id: randomUUID(),
      name: normalizeName(options.name ?? basename(root)),
      defaultBranch: DEFAULT_BRANCH,
      createdAt: now,
    };

    const staging = layout.withHoltDir(
      join(root, `${HOLT_DIR}.init-${randomBytes(4).toString('hex')}`),
    );
    try {
      await mkdir(staging.objectsDir, { recursive: true });
      await mkdir(staging.branchesDir, { recursive: true });
      await writeJsonAtomic(staging.configPath, config);
      await writeJsonAtomic(staging.tasksPath, emptyTaskFile());
      await writeJsonAtomic(staging.releasesPath, emptyReleaseFile());
      await writeFile(staging.branchPath(DEFAULT_BRANCH), '');
      await writeFile(staging.headPath, `${DEFAULT_BRANCH}\n`);
      await rename(staging.holtDir, layout.holtDir);
    } catch (error) {
      await rm(staging.holtDir, { recursive: true, force: true });
      if (isNodeError(error, 'EEXIST') || isNodeError(error, 'ENOTEMPTY')) {
        throw new HoltError('ALREADY_INITIALIZED', `${root} is already a Holt project.`);
      }
      throw error;
    }

    let createdIgnoreFile = false;
    try {
      await writeFile(layout.ignorePath, DEFAULT_IGNORE_TEMPLATE, { flag: 'wx' });
      createdIgnoreFile = true;
    } catch (error) {
      if (!isNodeError(error, 'EEXIST')) throw error;
    }

    const repository = new Repository(layout, config, context);
    const project = await repository.register();
    return { repository, project, createdIgnoreFile };
  }

  /** Opens the project that contains `cwd` (searching parent directories). */
  static async open(cwd: string, context: HoltContext = createContext()): Promise<Repository> {
    const root = await findRepositoryRoot(cwd);
    if (!root) {
      throw new HoltError(
        'NOT_A_REPOSITORY',
        `No Holt project found in ${resolve(cwd)} or its parents.`,
        {
          hint: 'Run "holt init" to start one here.',
        },
      );
    }
    const layout = new RepoLayout(root);
    const config = parseRepoConfig(await readJsonIfExists(layout.configPath), layout.configPath);
    return new Repository(layout, config, context);
  }

  async head(): Promise<HeadState> {
    const branch = await this.refs.readHead();
    return { branch, hash: await this.refs.readBranch(branch) };
  }

  async readSave(hash: Hash): Promise<Save> {
    return readSave(this.objects, hash);
  }

  /**
   * Snapshots the project onto the current branch. Fails with
   * `NOTHING_TO_SAVE` when nothing changed since the last save.
   */
  async save(message: string, options: SaveOptions = {}): Promise<SaveResult> {
    const text = message.trim();
    if (text === '') {
      throw new HoltError('INVALID_ARGUMENT', 'A save needs a message.');
    }
    const author = options.author ?? (await this.context.global.readConfig()).user.name;

    const result = await this.withLock(async () => {
      const { branch, hash: parent } = await this.head();
      const previous = parent ? (await this.readSave(parent)).files : {};
      const matcher = await loadIgnoreMatcher(this.root);
      const { files, skipped } = await snapshotWorktree(this.root, matcher, {
        store: this.objects,
      });

      const changes = diffFileMaps(previous, files);
      if (!hasChanges(changes)) {
        throw new HoltError('NOTHING_TO_SAVE', 'Nothing changed since the last save.');
      }

      const task = await this.tasks.findActiveByBranch(branch);
      const save: Save = {
        schemaVersion: SCHEMA_VERSION,
        parent,
        taskId: task?.id ?? null,
        branch,
        message: text,
        author,
        timestamp: this.context.now().toISOString(),
        files,
      };
      const hash = await writeSave(this.objects, save);
      await this.refs.writeBranch(branch, hash);
      return { hash, save, changes, skipped };
    });

    await this.register().catch(() => {
      // The registry only feeds the dashboard; a save must not fail over it.
    });
    return result;
  }

  /** Runs `fn` holding this project's lock. */
  withLock<T>(fn: () => Promise<T>): Promise<T> {
    return withLock(this.layout.lockPath, fn);
  }

  /** Adds or refreshes this project in the global registry. */
  private register(): Promise<RegisteredProject> {
    const now = this.context.now().toISOString();
    return this.context.global.upsertProject({
      id: this.config.id,
      name: this.config.name,
      path: this.root,
      createdAt: this.config.createdAt,
      lastActivityAt: now,
    });
  }
}
