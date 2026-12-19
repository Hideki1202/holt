import { randomBytes, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { applyFileChanges, writeWorktreeFile } from './checkout.js';
import {
  DEFAULT_BRANCH,
  DEFAULT_IGNORE_TEMPLATE,
  HOLT_DIR,
  SAVE_SCHEMA_VERSION,
  SCHEMA_VERSION,
} from './constants.js';
import { createContext, type HoltContext } from './context.js';
import { diffFileMaps, type FileChanges, hasChanges } from './diff.js';
import { HoltError } from './errors.js';
import { buildFileDiffs, type FileDiff } from './file-diff.js';
import { isAncestor, mergeBase } from './history.js';
import { loadIgnoreMatcher } from './ignore.js';
import {
  type ImageData,
  type ImageRef,
  importImage,
  normalizeTags,
  normalizeText,
  parseImageRef,
  parseWebUrl,
  readImageFile,
  removeOtherCopies,
} from './media.js';
import { conflictFile, isBinary, mergeFileMaps } from './merge.js';
import { type Hash, isHash } from './objects/format.js';
import { FsObjectStore, type ObjectStore } from './objects/object-store.js';
import {
  compareVersions,
  formatVersion,
  nextVersion,
  parseVersion,
  renderChangelog,
  type Version,
} from './release.js';
import { readSave, type Save, writeSave } from './snapshot.js';
import {
  isNodeError,
  isRecord,
  pathExists,
  readJsonIfExists,
  writeFileAtomic,
  writeJsonAtomic,
} from './storage/fs-utils.js';
import type { RegisteredProject } from './storage/global-store.js';
import { withLock } from './storage/lock.js';
import { RefStore } from './storage/refs.js';
import { emptyReleaseFile, type Release, ReleaseStore } from './storage/release-store.js';
import { RepoLayout } from './storage/repo-layout.js';
import {
  emptyTaskFile,
  TASK_TYPES,
  type Task,
  type TaskFile,
  TaskStore,
  type TaskType,
} from './storage/task-store.js';
import { type FileMap, type SkippedEntry, snapshotWorktree } from './worktree.js';

/** `.holt/config.json`: identity of the project. */
export interface RepoConfig {
  schemaVersion: number;
  id: string;
  name: string;
  defaultBranch: string;
  createdAt: string;
  /** Portfolio details, all optional. */
  description?: string;
  link?: string;
  tags?: string[];
  image?: ImageRef;
}

/** Fields `updateDetails` can change; an empty description or link clears it. */
export interface ProjectDetailsUpdate {
  name?: string;
  description?: string;
  link?: string;
  tags?: string | readonly string[];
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

export interface StatusResult extends HeadState {
  /** The unfinished task the current branch belongs to. */
  task: Task | undefined;
  /** Unsaved changes, from the last save to the files on disk. */
  changes: FileChanges;
  clean: boolean;
  skipped: SkippedEntry[];
  /** While a `task sync` waits for conflicts to be resolved: the `main` save being merged. */
  merging: Hash | null;
}

export interface LogEntry {
  hash: Hash;
  save: Save;
}

export interface UndoResult {
  branch: string;
  undone: LogEntry;
  /** The save the branch points to now, or `null` if it is empty again. */
  head: Hash | null;
}

export interface NewTaskOptions {
  title: string;
  type?: TaskType;
  /** Switch to the task now (default), or only add it to the to-do list. */
  start?: boolean;
  /** Discard unsaved changes if switching requires moving files. */
  force?: boolean;
}

export interface SwitchOptions {
  /** Discard unsaved changes. */
  force?: boolean;
}

export interface SwitchResult {
  branch: string;
  task: Task | undefined;
  /** Files written or deleted to match the target. */
  changes: FileChanges;
}

export interface CompleteTaskResult {
  task: Task;
  /** How the task reached `main`. `none`: it had no saves of its own. */
  merge: 'none' | 'fast-forward' | 'merge';
  head: Hash | null;
}

export interface SyncResult {
  task: Task | undefined;
  outcome: 'up-to-date' | 'fast-forward' | 'merged' | 'conflicts';
  conflicts: string[];
  head: Hash | null;
}

export interface DiffOptions {
  /** A save (or unique prefix): diff it against its first parent. */
  save?: string;
  /** A task id: everything the task changed since it left `main`. */
  task?: string;
}

export interface ProjectSummary {
  id: string;
  name: string;
  root: string;
  branch: string;
  head: Hash | null;
  activeTask: Task | undefined;
  tasks: { todo: number; doing: number; done: number };
  latestRelease: string | null;
  releases: number;
  lastSave: { hash: Hash; message: string; timestamp: string } | null;
  createdAt: string;
  description: string;
  link: string;
  tags: string[];
  /** The cover image, if any. Read a stored file's bytes with `readImage()`. */
  image: ImageRef | null;
}

const MAX_NAME_LENGTH = 100;
const MAX_TITLE_LENGTH = 200;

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
      { hint: 'Update Holt to work with it.' },
    );
  }
  const image = parseImageRef(value.image);
  const tags = Array.isArray(value.tags)
    ? value.tags.filter((tag): tag is string => typeof tag === 'string')
    : [];
  return {
    schemaVersion: value.schemaVersion,
    id: value.id,
    name: value.name,
    defaultBranch: value.defaultBranch,
    createdAt: value.createdAt,
    ...(typeof value.description === 'string' && value.description
      ? { description: value.description }
      : {}),
    ...(typeof value.link === 'string' && value.link ? { link: value.link } : {}),
    ...(tags.length > 0 ? { tags } : {}),
    ...(image ? { image } : {}),
  };
}

const noChanges = (): FileChanges => ({ added: [], modified: [], deleted: [] });

function changedPaths(changes: FileChanges): string[] {
  return [...changes.added, ...changes.modified, ...changes.deleted];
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
 *
 * Public methods that change data take the project lock; the private
 * helpers they share assume it is already held.
 */
export class Repository {
  readonly objects: ObjectStore;
  readonly refs: RefStore;
  readonly tasks: TaskStore;
  readonly releases: ReleaseStore;

  private currentConfig: RepoConfig;

  private constructor(
    readonly layout: RepoLayout,
    config: RepoConfig,
    readonly context: HoltContext,
  ) {
    this.currentConfig = config;
    this.objects = new FsObjectStore(layout.objectsDir);
    this.refs = new RefStore(layout);
    this.tasks = new TaskStore(layout.tasksPath);
    this.releases = new ReleaseStore(layout.releasesPath);
  }

  /** `.holt/config.json`, as last read or written by this instance. */
  get config(): RepoConfig {
    return this.currentConfig;
  }

  get root(): string {
    return this.layout.root;
  }

  get mainBranch(): string {
    return this.config.defaultBranch;
  }

  // ── Creating and opening ──────────────────────────────────────────────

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
        { hint: 'Run "holt init" to start one here.' },
      );
    }
    const layout = new RepoLayout(root);
    const config = parseRepoConfig(await readJsonIfExists(layout.configPath), layout.configPath);
    return new Repository(layout, config, context);
  }

  /** Opens a registered project by id, checking it is still where the registry says. */
  static async openProject(
    id: string,
    context: HoltContext = createContext(),
  ): Promise<Repository> {
    const project = await context.global.findProject(id);
    if (!project) {
      throw new HoltError('PROJECT_NOT_FOUND', `No registered project has the id ${id}.`);
    }
    const root = await findRepositoryRoot(project.path);
    const repository = root === resolve(project.path) ? await Repository.open(root, context) : null;
    if (!repository || repository.config.id !== id) {
      throw new HoltError('PROJECT_NOT_FOUND', `${project.name} is no longer at ${project.path}.`);
    }
    return repository;
  }

  // ── Reading state ─────────────────────────────────────────────────────

  async head(): Promise<HeadState> {
    const branch = await this.refs.readHead();
    return { branch, hash: await this.refs.readBranch(branch) };
  }

  async readSave(hash: Hash): Promise<Save> {
    return readSave(this.objects, hash);
  }

  /** Resolves a full hash or a unique prefix of at least 4 characters to a save. */
  async resolveSave(reference: string): Promise<Hash> {
    const candidates = isHash(reference) ? [reference] : await this.objects.findByPrefix(reference);
    const saves: Hash[] = [];
    for (const hash of candidates) {
      if ((await this.objects.readObject(hash)).type === 'save') saves.push(hash);
    }
    if (saves.length === 0) {
      throw new HoltError('OBJECT_NOT_FOUND', `No save matches "${reference}".`);
    }
    if (saves.length > 1) {
      throw new HoltError('INVALID_ARGUMENT', `"${reference}" matches more than one save.`, {
        hint: 'Use more characters of the hash.',
      });
    }
    return saves[0] as Hash;
  }

  /** Branch, active task and unsaved changes. Reads only; never writes. */
  async status(): Promise<StatusResult> {
    const head = await this.head();
    const matcher = await loadIgnoreMatcher(this.root);
    const { files, skipped } = await snapshotWorktree(this.root, matcher);
    const changes = diffFileMaps(await this.filesAt(head.hash), files);
    return {
      ...head,
      task: await this.tasks.findActiveByBranch(head.branch),
      changes,
      clean: !hasChanges(changes),
      skipped,
      merging: await this.readMergeHead(),
    };
  }

  /** Saves on a branch (current by default), newest first, following first parents. */
  async log(options: { branch?: string; limit?: number } = {}): Promise<LogEntry[]> {
    const branch = options.branch ?? (await this.refs.readHead());
    const limit = options.limit ?? Number.POSITIVE_INFINITY;
    const entries: LogEntry[] = [];
    let hash = await this.refs.readBranch(branch);
    while (hash && entries.length < limit) {
      const save = await this.readSave(hash);
      entries.push({ hash, save });
      hash = save.parents[0] ?? null;
    }
    return entries;
  }

  async listTasks(): Promise<Task[]> {
    return (await this.tasks.read()).tasks;
  }

  async getTask(id: string): Promise<Task> {
    const task = findTask(await this.tasks.read(), id);
    if (!task)
      throw new HoltError('TASK_NOT_FOUND', `Task #${normalizeTaskId(id)} does not exist.`);
    return task;
  }

  async listReleases(): Promise<Release[]> {
    return (await this.releases.read()).releases;
  }

  /** Line diffs: unsaved changes by default, or a save, or a whole task. */
  async diff(options: DiffOptions = {}): Promise<FileDiff[]> {
    if (options.save !== undefined && options.task !== undefined) {
      throw new HoltError('INVALID_ARGUMENT', 'Diff a save or a task, not both.');
    }
    if (options.save !== undefined) {
      const hash = await this.resolveSave(options.save);
      const save = await this.readSave(hash);
      return this.diffSnapshots(await this.filesAt(save.parents[0] ?? null), save.files);
    }
    if (options.task !== undefined) {
      const task = await this.getTask(options.task);
      const main = await this.refs.readBranch(this.mainBranch);
      const tip = (await this.refs.branchExists(task.branch))
        ? await this.refs.readBranch(task.branch)
        : main;
      if (!tip) return [];
      // An open task is compared with where it meets main (which moves forward
      // with "task sync"); a finished one with the save it branched from.
      const start =
        task.status !== 'done' && main
          ? await mergeBase(this.loader, main, tip)
          : await this.branchStart(tip, task.branch);
      return this.diffSnapshots(await this.filesAt(start), await this.filesAt(tip));
    }
    const { hash } = await this.head();
    const before = await this.filesAt(hash);
    const matcher = await loadIgnoreMatcher(this.root);
    const { files } = await snapshotWorktree(this.root, matcher);
    return buildFileDiffs(
      diffFileMaps(before, files),
      (path) => this.blobContent(before[path]),
      (path) => readFile(join(this.root, ...path.split('/'))),
    );
  }

  async summary(): Promise<ProjectSummary> {
    const head = await this.head();
    const { tasks } = await this.tasks.read();
    const releases = await this.listReleases();
    const [last] = await this.log({ branch: this.mainBranch, limit: 1 });
    const count = (status: Task['status']) => tasks.filter((task) => task.status === status).length;
    return {
      id: this.config.id,
      name: this.config.name,
      root: this.root,
      branch: head.branch,
      head: head.hash,
      activeTask: tasks.find((task) => task.branch === head.branch && task.status !== 'done'),
      tasks: { todo: count('todo'), doing: count('doing'), done: count('done') },
      latestRelease: latestVersion(releases),
      releases: releases.length,
      lastSave: last
        ? { hash: last.hash, message: last.save.message, timestamp: last.save.timestamp }
        : null,
      createdAt: this.config.createdAt,
      description: this.config.description ?? '',
      link: this.config.link ?? '',
      tags: this.config.tags ?? [],
      image: this.config.image ?? null,
    };
  }

  // ── Portfolio details ─────────────────────────────────────────────────

  /** Changes the title (name), description, link or tags given. */
  async updateDetails(update: ProjectDetailsUpdate): Promise<RepoConfig> {
    const next: RepoConfig = { ...this.config };
    if (update.name !== undefined) next.name = normalizeName(update.name);
    if (update.description !== undefined) {
      const description = normalizeText(update.description, 'The description', 1000);
      if (description) next.description = description;
      else delete next.description;
    }
    if (update.link !== undefined) {
      if (update.link.trim()) next.link = parseWebUrl(update.link, 'The link');
      else delete next.link;
    }
    if (update.tags !== undefined) {
      const tags = normalizeTags(update.tags);
      if (tags.length > 0) next.tags = tags;
      else delete next.tags;
    }
    await this.withLock(() => this.writeConfig(next));
    await this.touch();
    return this.config;
  }

  /**
   * Sets the cover image from a local file (copied into `.holt/media/`,
   * relative to `cwd`) or an `http(s)` URL.
   */
  async setImage(source: string, cwd: string = this.root): Promise<RepoConfig> {
    await this.withLock(async () => {
      const image = await importImage(source, { cwd, folder: this.layout.holtDir, name: 'cover' });
      if (image.kind === 'url') {
        await removeOtherCopies(join(this.layout.holtDir, 'media'), 'cover');
      }
      await this.writeConfig({ ...this.config, image });
    });
    await this.touch();
    return this.config;
  }

  async clearImage(): Promise<RepoConfig> {
    await this.withLock(async () => {
      const { image: _removed, ...rest } = this.config;
      await removeOtherCopies(join(this.layout.holtDir, 'media'), 'cover');
      await this.writeConfig(rest);
    });
    return this.config;
  }

  /** The cover's bytes when it is a stored file; `null` for a URL or no cover. */
  async readImage(): Promise<ImageData | null> {
    return this.config.image ? readImageFile(this.layout.holtDir, this.config.image) : null;
  }

  private async writeConfig(config: RepoConfig): Promise<void> {
    await writeJsonAtomic(this.layout.configPath, config);
    this.currentConfig = config;
  }

  // ── Saving and undoing ────────────────────────────────────────────────

  /**
   * Snapshots the project onto the current branch. Fails with
   * `NOTHING_TO_SAVE` when nothing changed since the last save, unless it
   * concludes a merge started by `task sync`.
   */
  async save(message: string, options: SaveOptions = {}): Promise<SaveResult> {
    const text = message.trim();
    if (text === '') {
      throw new HoltError('INVALID_ARGUMENT', 'A save needs a message.');
    }
    const author = options.author ?? (await this.author());

    const result = await this.withLock(async () => {
      const { branch, hash: parent } = await this.head();
      const previous = await this.filesAt(parent);
      const matcher = await loadIgnoreMatcher(this.root);
      const { files, skipped } = await snapshotWorktree(this.root, matcher, {
        store: this.objects,
      });
      const merging = await this.readMergeHead();

      const changes = diffFileMaps(previous, files);
      if (!hasChanges(changes) && !merging) {
        throw new HoltError('NOTHING_TO_SAVE', 'Nothing changed since the last save.');
      }

      const task = await this.tasks.findActiveByBranch(branch);
      const save: Save = {
        schemaVersion: SAVE_SCHEMA_VERSION,
        parents: [parent, merging].filter((hash): hash is Hash => hash !== null),
        taskId: task?.id ?? null,
        branch,
        message: text,
        author,
        timestamp: this.now(),
        files,
      };
      const hash = await writeSave(this.objects, save);
      await this.refs.writeBranch(branch, hash);
      if (merging) await this.clearMergeHead();
      return { hash, save, changes, skipped };
    });

    await this.touch();
    return result;
  }

  /** Moves the branch back one save. Files on disk are kept as they are. */
  async undo(): Promise<UndoResult> {
    return this.withLock(async () => {
      const { branch, hash } = await this.head();
      if (!hash) {
        throw new HoltError('NOTHING_TO_UNDO', `Branch ${branch} has no saves to undo.`);
      }
      await this.assertNotMerging();
      const save = await this.readSave(hash);
      const previous = save.parents[0] ?? null;
      await this.refs.writeBranch(branch, previous);
      return { branch, undone: { hash, save }, head: previous };
    });
  }

  // ── Tasks ─────────────────────────────────────────────────────────────

  /**
   * Creates a task with its own branch, started from `main`. By default it
   * also switches to it; unsaved changes come along when no file has to move.
   */
  async createTask(options: NewTaskOptions): Promise<{ task: Task; switched: boolean }> {
    const title = options.title.trim();
    if (title === '' || title.length > MAX_TITLE_LENGTH) {
      throw new HoltError(
        'INVALID_ARGUMENT',
        `A task title must be 1 to ${MAX_TITLE_LENGTH} characters.`,
      );
    }
    const type = options.type ?? 'feat';
    if (!TASK_TYPES.includes(type)) {
      throw new HoltError(
        'INVALID_ARGUMENT',
        `Task type must be one of: ${TASK_TYPES.join(', ')}.`,
      );
    }
    const start = options.start ?? true;

    return this.withLock(async () => {
      const main = await this.requireMainSave();
      const file = await this.tasks.read();
      const id = String(file.nextId);
      const now = this.now();
      const task: Task = {
        id,
        title,
        type,
        status: start ? 'doing' : 'todo',
        branch: `task-${id}`,
        createdAt: now,
        updatedAt: now,
      };
      if (start) {
        await this.refs.writeBranch(task.branch, main);
        try {
          await this.switchTo(task.branch, options.force ?? false);
        } catch (error) {
          await rm(this.layout.branchPath(task.branch), { force: true });
          throw error;
        }
      }
      file.tasks.push(task);
      file.nextId += 1;
      await this.tasks.write(file);
      return { task, switched: start };
    });
  }

  /** Switches to a task's branch (creating it from `main` for a to-do task), or to `main`. */
  async switchTask(id: string, options: SwitchOptions = {}): Promise<SwitchResult> {
    const force = options.force ?? false;
    return this.withLock(async () => {
      if (id === this.mainBranch) {
        const changes = await this.switchTo(this.mainBranch, force);
        return { branch: this.mainBranch, task: undefined, changes };
      }
      const file = await this.tasks.read();
      const task = findTask(file, id);
      if (!task)
        throw new HoltError('TASK_NOT_FOUND', `Task #${normalizeTaskId(id)} does not exist.`);
      if (task.status === 'done') {
        throw new HoltError('INVALID_STATE', `Task #${task.id} is already done.`);
      }
      let created = false;
      if (!(await this.refs.branchExists(task.branch))) {
        await this.refs.writeBranch(task.branch, await this.requireMainSave());
        created = true;
      }
      let changes: FileChanges;
      try {
        changes = await this.switchTo(task.branch, force);
      } catch (error) {
        if (created) await rm(this.layout.branchPath(task.branch), { force: true });
        throw error;
      }
      if (task.status === 'todo') {
        task.status = 'doing';
        task.updatedAt = this.now();
        await this.tasks.write(file);
      }
      return { branch: task.branch, task, changes };
    });
  }

  /**
   * Finishes a task (the current one by default): merges its branch into
   * `main`, switches to `main` and marks it done. Fails with
   * `MERGE_CONFLICT` when `main` and the task changed the same file.
   */
  async completeTask(id?: string): Promise<CompleteTaskResult> {
    const author = await this.author();
    return this.withLock(async () => {
      const file = await this.tasks.read();
      const task = await this.taskFor(file, id);
      await this.assertNotMerging();
      await this.assertClean();

      const main = await this.refs.readBranch(this.mainBranch);
      const tip = (await this.refs.branchExists(task.branch))
        ? await this.refs.readBranch(task.branch)
        : main;

      let merge: CompleteTaskResult['merge'] = 'none';
      let head = main;
      if (tip === null || tip === main || (main && (await isAncestor(this.loader, tip, main)))) {
        merge = 'none';
      } else if (main === null || (await isAncestor(this.loader, main, tip))) {
        merge = 'fast-forward';
        head = tip;
      } else {
        const base = await mergeBase(this.loader, main, tip);
        const result = mergeFileMaps(
          await this.filesAt(base),
          await this.filesAt(main),
          await this.filesAt(tip),
        );
        if (result.conflicts.length > 0) {
          throw new HoltError(
            'MERGE_CONFLICT',
            `Task #${task.id} and ${this.mainBranch} both changed ${result.conflicts.length} file(s).`,
            {
              hint: `Run "holt task sync" on the task to bring ${this.mainBranch} in, fix the files, save, then "holt task done" again.`,
              details: { paths: result.conflicts },
            },
          );
        }
        head = await writeSave(this.objects, {
          schemaVersion: SAVE_SCHEMA_VERSION,
          parents: [main, tip],
          taskId: task.id,
          branch: this.mainBranch,
          message: `Merge task #${task.id}: ${task.title}`,
          author,
          timestamp: this.now(),
          files: result.files,
        });
        merge = 'merge';
      }

      if (head !== main) await this.refs.writeBranch(this.mainBranch, head);
      await this.moveWorktree(await this.filesAt(head));
      await this.refs.writeHead(this.mainBranch);

      const now = this.now();
      task.status = 'done';
      task.updatedAt = now;
      task.completedAt = now;
      await this.tasks.write(file);
      return { task, merge, head };
    }).finally(() => this.touch());
  }

  /**
   * Brings `main` into the current task branch. Without conflicts it saves a
   * merge right away; with conflicts it writes conflict markers, and the
   * next `save` records the merge.
   */
  async syncTask(): Promise<SyncResult> {
    const author = await this.author();
    return this.withLock(async () => {
      const { branch, hash: tip } = await this.head();
      if (branch === this.mainBranch) {
        throw new HoltError(
          'INVALID_STATE',
          `You are on ${this.mainBranch}; sync runs on a task.`,
          {
            hint: 'Switch to a task first: holt task switch <id>',
          },
        );
      }
      await this.assertNotMerging();
      await this.assertClean();
      const task = await this.tasks.findActiveByBranch(branch);
      const main = await this.refs.readBranch(this.mainBranch);
      const result = (
        outcome: SyncResult['outcome'],
        head: Hash | null,
        conflicts: string[] = [],
      ) => ({ task, outcome, conflicts, head }) satisfies SyncResult;

      if (main === null || (tip !== null && (await isAncestor(this.loader, main, tip)))) {
        return result('up-to-date', tip);
      }
      if (tip === null || (await isAncestor(this.loader, tip, main))) {
        await this.moveWorktree(await this.filesAt(main));
        await this.refs.writeBranch(branch, main);
        return result('fast-forward', main);
      }

      const base = await mergeBase(this.loader, tip, main);
      const ours = await this.filesAt(tip);
      const theirs = await this.filesAt(main);
      const merged = mergeFileMaps(await this.filesAt(base), ours, theirs);
      await this.moveWorktree(merged.files);

      if (merged.conflicts.length === 0) {
        const hash = await writeSave(this.objects, {
          schemaVersion: SAVE_SCHEMA_VERSION,
          parents: [tip, main],
          taskId: task?.id ?? null,
          branch,
          message: `Sync ${branch} with ${this.mainBranch}`,
          author,
          timestamp: this.now(),
          files: merged.files,
        });
        await this.refs.writeBranch(branch, hash);
        return result('merged', hash);
      }

      for (const path of merged.conflicts) {
        const mine = await this.blobContent(ours[path]);
        const other = await this.blobContent(theirs[path]);
        const binary = (mine && isBinary(mine)) || (other && isBinary(other));
        if (binary) {
          // Binary files cannot hold markers: keep our version (or theirs if we deleted it).
          const keep = mine ?? other;
          if (keep) await writeWorktreeFile(this.root, path, keep);
          continue;
        }
        await writeWorktreeFile(
          this.root,
          path,
          conflictFile(mine, other, branch, this.mainBranch),
        );
      }
      await writeFileAtomic(this.layout.mergeHeadPath, `${main}\n`);
      return result('conflicts', tip, merged.conflicts);
    });
  }

  /** Cancels a `task sync` that stopped on conflicts, restoring the last save. */
  async abortSync(): Promise<void> {
    await this.withLock(async () => {
      if (!(await this.readMergeHead())) {
        throw new HoltError('INVALID_STATE', 'No sync is in progress.');
      }
      await this.moveWorktree(await this.filesAt((await this.head()).hash));
      await this.clearMergeHead();
    });
  }

  // ── Releases ──────────────────────────────────────────────────────────

  /**
   * Cuts a release of `main` from the tasks finished since the last one.
   * `spec` is `major`, `minor`, `patch` or an explicit version.
   */
  async createRelease(spec: string): Promise<Release> {
    return this.withLock(async () => {
      const file = await this.releases.read();
      const latest = file.releases
        .map((release) => parseVersion(release.version))
        .filter((version): version is Version => version !== null)
        .sort(compareVersions)
        .at(-1);
      const version = formatVersion(nextVersion(latest ?? null, spec));
      if (file.releases.some((release) => release.version === version)) {
        throw new HoltError('RELEASE_EXISTS', `${version} already exists.`);
      }

      const main = await this.refs.readBranch(this.mainBranch);
      const released = new Set(file.releases.flatMap((release) => release.taskIds));
      const tasks = (await this.tasks.read()).tasks
        .filter((task) => task.status === 'done' && !released.has(task.id))
        .sort((a, b) => (a.completedAt ?? '').localeCompare(b.completedAt ?? ''));
      if (!main || tasks.length === 0) {
        throw new HoltError('NOTHING_TO_RELEASE', 'No task was finished since the last release.', {
          hint: 'Finish a task with "holt task done" first.',
        });
      }

      const now = this.context.now();
      const release: Release = {
        version,
        createdAt: now.toISOString(),
        save: main,
        taskIds: tasks.map((task) => task.id),
        changelog: renderChangelog(version, now, tasks),
      };
      file.releases.push(release);
      await this.releases.write(file);
      return release;
    });
  }

  // ── Locking and internals ─────────────────────────────────────────────

  /** Runs `fn` holding this project's lock. */
  withLock<T>(fn: () => Promise<T>): Promise<T> {
    return withLock(this.layout.lockPath, fn);
  }

  private readonly loader = (hash: Hash) => this.readSave(hash);

  private now(): string {
    return this.context.now().toISOString();
  }

  private async author(): Promise<string> {
    return (await this.context.global.readConfig()).user.name;
  }

  private async filesAt(hash: Hash | null): Promise<FileMap> {
    return hash ? (await this.readSave(hash)).files : {};
  }

  private async blobContent(hash: Hash | undefined): Promise<Buffer | null> {
    return hash ? (await this.objects.readObject(hash, 'blob')).body : null;
  }

  private async diffSnapshots(before: FileMap, after: FileMap): Promise<FileDiff[]> {
    return buildFileDiffs(
      diffFileMaps(before, after),
      (path) => this.blobContent(before[path]),
      (path) => this.blobContent(after[path]),
    );
  }

  /** The first save, going back along first parents from `tip`, that was not made on `branch`. */
  private async branchStart(tip: Hash, branch: string): Promise<Hash | null> {
    let hash: Hash | null = tip;
    while (hash) {
      const save = await this.readSave(hash);
      if (save.branch !== branch) return hash;
      hash = save.parents[0] ?? null;
    }
    return null;
  }

  private async readMergeHead(): Promise<Hash | null> {
    try {
      const text = (await readFile(this.layout.mergeHeadPath, 'utf8')).trim();
      return isHash(text) ? text : null;
    } catch (error) {
      if (isNodeError(error, 'ENOENT')) return null;
      throw error;
    }
  }

  private async clearMergeHead(): Promise<void> {
    await rm(this.layout.mergeHeadPath, { force: true });
  }

  private async assertNotMerging(): Promise<void> {
    if (await this.readMergeHead()) {
      throw new HoltError('INVALID_STATE', 'A sync with conflicts is in progress.', {
        hint: 'Fix the conflicts and run "holt save", or cancel with "holt task sync --abort".',
      });
    }
  }

  private async assertClean(): Promise<void> {
    const { changes } = await this.status();
    if (hasChanges(changes)) {
      throw new HoltError('UNSAVED_CHANGES', 'You have unsaved changes.', {
        hint: 'Save them with "holt save", or pass --force to discard them.',
        details: { paths: changedPaths(changes) },
      });
    }
  }

  private async requireMainSave(): Promise<Hash> {
    const main = await this.refs.readBranch(this.mainBranch);
    if (!main) {
      throw new HoltError('INVALID_STATE', `Save at least once on ${this.mainBranch} first.`, {
        hint: 'holt save "first save"',
      });
    }
    return main;
  }

  /** The task to act on: by id, or the active task of the current branch. */
  private async taskFor(file: TaskFile, id: string | undefined): Promise<Task> {
    let task: Task | undefined;
    if (id !== undefined) {
      task = findTask(file, id);
      if (!task)
        throw new HoltError('TASK_NOT_FOUND', `Task #${normalizeTaskId(id)} does not exist.`);
    } else {
      const { branch } = await this.head();
      task = file.tasks.find((entry) => entry.branch === branch && entry.status !== 'done');
      if (!task) {
        throw new HoltError('TASK_NOT_FOUND', `No unfinished task on branch ${branch}.`, {
          hint: 'Pass the task id: holt task done <id>',
        });
      }
    }
    if (task.status === 'done') {
      throw new HoltError('INVALID_STATE', `Task #${task.id} is already done.`);
    }
    return task;
  }

  /** Makes the files on disk match `target`. Returns what was written or deleted. */
  private async moveWorktree(target: FileMap): Promise<FileChanges> {
    const matcher = await loadIgnoreMatcher(this.root);
    const { files } = await snapshotWorktree(this.root, matcher);
    const changes = diffFileMaps(files, target);
    await applyFileChanges(this.root, this.objects, changes, target);
    return changes;
  }

  /**
   * Points HEAD at `branch` and rewrites the files to match it. When both
   * branches are at the same save, no file moves and unsaved changes stay.
   */
  private async switchTo(branch: string, force: boolean): Promise<FileChanges> {
    const current = await this.head();
    const target = await this.refs.readBranch(branch);
    if (force) {
      await this.clearMergeHead();
    } else {
      await this.assertNotMerging();
      if (current.hash === target) {
        await this.refs.writeHead(branch);
        return noChanges();
      }
      await this.assertClean();
    }
    const changes = await this.moveWorktree(await this.filesAt(target));
    await this.refs.writeHead(branch);
    return changes;
  }

  /** Adds or refreshes this project in the global registry. */
  register(): Promise<RegisteredProject> {
    return this.context.global.upsertProject({
      id: this.config.id,
      name: this.config.name,
      path: this.root,
      createdAt: this.config.createdAt,
      lastActivityAt: this.now(),
    });
  }

  /** Best-effort registry refresh: the registry only feeds the dashboard. */
  private async touch(): Promise<void> {
    await this.register().catch(() => undefined);
  }
}

function normalizeTaskId(id: string): string {
  return id.trim().replace(/^#/, '');
}

function findTask(file: TaskFile, id: string): Task | undefined {
  const wanted = normalizeTaskId(id);
  return file.tasks.find((task) => task.id === wanted);
}

function latestVersion(releases: readonly Release[]): string | null {
  const versions = releases
    .map((release) => parseVersion(release.version))
    .filter((version): version is Version => version !== null)
    .sort(compareVersions);
  const last = versions.at(-1);
  return last ? formatVersion(last) : null;
}
