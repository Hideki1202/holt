import { resolve } from 'node:path';
import {
  findRepositoryRoot,
  type HoltContext,
  HoltError,
  type ImageData,
  type ImageRef,
  isHoltError,
  Repository,
  TASK_TYPES,
  type TaskType,
} from '@holt/core';
import type {
  ActionName,
  ActionResult,
  HoltActions,
  ImagePayload,
  ProjectListItem,
  SerializedError,
} from './contract.js';

export type * from './contract.js';

/** Every action, for transports that must whitelist what they expose. */
export const ACTION_NAMES = [
  'listProjects',
  'addProject',
  'removeProject',
  'getProject',
  'getStatus',
  'save',
  'undo',
  'getLog',
  'listBranches',
  'getSave',
  'getDiff',
  'listTasks',
  'createTask',
  'switchTask',
  'completeTask',
  'syncTask',
  'abortSync',
  'listReleases',
  'createRelease',
  'getConfig',
  'setConfig',
  'getProfile',
  'updateProfile',
  'setAvatar',
  'clearAvatar',
  'updateProject',
  'setProjectImage',
  'clearProjectImage',
  'getImage',
] as const satisfies readonly ActionName[];

export function isActionName(value: unknown): value is ActionName {
  return typeof value === 'string' && (ACTION_NAMES as readonly string[]).includes(value);
}

// ── Input checks: inputs come from another process, so trust nothing. ──

type Input = Record<string, unknown>;

function record(value: unknown): Input {
  if (value === undefined || value === null) return {};
  if (typeof value !== 'object' || Array.isArray(value)) {
    throw new HoltError('INVALID_ARGUMENT', 'The input must be an object.');
  }
  return value as Input;
}

function text(input: Input, key: string): string {
  const value = input[key];
  if (typeof value !== 'string' || value.trim() === '') {
    throw new HoltError('INVALID_ARGUMENT', `"${key}" is required.`);
  }
  return value;
}

function optionalText(input: Input, key: string): string | undefined {
  const value = input[key];
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string') throw new HoltError('INVALID_ARGUMENT', `"${key}" must be text.`);
  return value;
}

function flag(input: Input, key: string): boolean {
  return input[key] === true;
}

/** Copies the string fields given (absent ones stay undefined, `''` clears). */
function optionalFields<K extends string>(input: Input, keys: readonly K[]) {
  const result: Partial<Record<K, string>> = {};
  for (const key of keys) {
    const value = input[key];
    if (value === undefined || value === null) continue;
    if (typeof value !== 'string')
      throw new HoltError('INVALID_ARGUMENT', `"${key}" must be text.`);
    result[key] = value;
  }
  return result;
}

function imagePayload(
  ref: ImageRef | undefined | null,
  data: ImageData | null,
): ImagePayload | null {
  if (!ref) return null;
  if (ref.kind === 'url') return { kind: 'url', src: ref.url };
  return data
    ? { kind: 'data', src: `data:${data.mime};base64,${data.data.toString('base64')}` }
    : null;
}

/** Builds the actions against one context (global directory and clock). */
export function createActions(context: HoltContext): HoltActions {
  const open = (input: Input) => Repository.openProject(text(input, 'projectId'), context);

  async function describe(id: string): Promise<ProjectListItem> {
    const project = await context.global.findProject(id);
    if (!project)
      throw new HoltError('PROJECT_NOT_FOUND', `No registered project has the id ${id}.`);
    try {
      const summary = await (await Repository.openProject(id, context)).summary();
      return { ...project, available: true, summary };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return { ...project, available: false, error: message };
    }
  }

  return {
    async listProjects() {
      const { projects } = await context.global.readRegistry();
      const items = await Promise.all(projects.map((project) => describe(project.id)));
      return items.sort((a, b) => b.lastActivityAt.localeCompare(a.lastActivityAt));
    },

    async addProject(raw) {
      const input = record(raw);
      const path = resolve(text(input, 'path'));
      const name = optionalText(input, 'name');
      let repository: Repository;
      if ((await findRepositoryRoot(path)) === path) {
        repository = await Repository.open(path, context);
        await repository.register();
      } else {
        repository = (await Repository.init({ cwd: path, context, ...(name ? { name } : {}) }))
          .repository;
      }
      return describe(repository.config.id);
    },

    async removeProject(raw) {
      return { removed: await context.global.removeProject(text(record(raw), 'projectId')) };
    },

    getProject: async (raw) => (await open(record(raw))).summary(),
    getStatus: async (raw) => (await open(record(raw))).status(),

    async save(raw) {
      const input = record(raw);
      return (await open(input)).save(text(input, 'message'));
    },

    undo: async (raw) => (await open(record(raw))).undo(),

    async getLog(raw) {
      const input = record(raw);
      const branch = optionalText(input, 'branch');
      const limit = input.limit;
      if (limit !== undefined && (!Number.isInteger(limit) || (limit as number) < 1)) {
        throw new HoltError('INVALID_ARGUMENT', '"limit" must be a positive whole number.');
      }
      return (await open(input)).log({
        ...(branch ? { branch } : {}),
        ...(limit ? { limit: limit as number } : {}),
      });
    },

    listBranches: async (raw) => (await open(record(raw))).refs.listBranches(),

    async getSave(raw) {
      const input = record(raw);
      const repository = await open(input);
      const hash = await repository.resolveSave(text(input, 'hash'));
      return { hash, save: await repository.readSave(hash) };
    },

    async getDiff(raw) {
      const input = record(raw);
      const save = optionalText(input, 'save');
      const task = optionalText(input, 'task');
      return (await open(input)).diff({ ...(save ? { save } : {}), ...(task ? { task } : {}) });
    },

    listTasks: async (raw) => (await open(record(raw))).listTasks(),

    async createTask(raw) {
      const input = record(raw);
      const type = optionalText(input, 'type') ?? 'feat';
      if (!TASK_TYPES.includes(type as TaskType)) {
        throw new HoltError('INVALID_ARGUMENT', `"type" must be one of: ${TASK_TYPES.join(', ')}.`);
      }
      return (await open(input)).createTask({
        title: text(input, 'title'),
        type: type as TaskType,
        start: flag(input, 'start'),
        force: flag(input, 'force'),
      });
    },

    async switchTask(raw) {
      const input = record(raw);
      return (await open(input)).switchTask(text(input, 'taskId'), { force: flag(input, 'force') });
    },

    async completeTask(raw) {
      const input = record(raw);
      return (await open(input)).completeTask(optionalText(input, 'taskId'));
    },

    syncTask: async (raw) => (await open(record(raw))).syncTask(),

    async abortSync(raw) {
      await (await open(record(raw))).abortSync();
      return { aborted: true };
    },

    listReleases: async (raw) => (await open(record(raw))).listReleases(),

    async createRelease(raw) {
      const input = record(raw);
      return (await open(input)).createRelease(text(input, 'spec'));
    },

    getConfig: async () => context.global.readConfig(),

    async setConfig(raw) {
      const input = record(raw);
      return context.global.setConfigValue(text(input, 'key'), String(input.value ?? ''));
    },

    getProfile: async () => (await context.global.readConfig()).user,

    async updateProfile(raw) {
      const fields = optionalFields(record(raw), ['name', 'bio', 'link'] as const);
      return (await context.global.updateProfile(fields)).user;
    },

    async setAvatar(raw) {
      return (await context.global.setAvatar(text(record(raw), 'path'), process.cwd())).user;
    },

    clearAvatar: async () => (await context.global.clearAvatar()).user,

    async updateProject(raw) {
      const input = record(raw);
      const repository = await open(input);
      const fields = optionalFields(input, ['name', 'description', 'link'] as const);
      const tags = input.tags;
      if (
        tags !== undefined &&
        (!Array.isArray(tags) || !tags.every((tag) => typeof tag === 'string'))
      ) {
        throw new HoltError('INVALID_ARGUMENT', '"tags" must be a list of text.');
      }
      await repository.updateDetails({ ...fields, ...(tags ? { tags: tags as string[] } : {}) });
      return repository.summary();
    },

    async setProjectImage(raw) {
      const input = record(raw);
      const repository = await open(input);
      await repository.setImage(text(input, 'path'), process.cwd());
      return repository.summary();
    },

    async clearProjectImage(raw) {
      const repository = await open(record(raw));
      await repository.clearImage();
      return repository.summary();
    },

    async getImage(raw) {
      const projectId = optionalText(record(raw), 'projectId');
      if (projectId) {
        const repository = await Repository.openProject(projectId, context);
        return imagePayload(repository.config.image, await repository.readImage());
      }
      const { avatar } = (await context.global.readConfig()).user;
      return imagePayload(avatar, await context.global.readAvatar());
    },
  };
}

/** Turns anything thrown into the shape that crosses IPC or HTTP. */
export function serializeError(error: unknown): SerializedError {
  if (isHoltError(error)) {
    return {
      code: error.code,
      message: error.message,
      ...(error.hint ? { hint: error.hint } : {}),
      ...(error.details ? { details: error.details } : {}),
    };
  }
  return { code: 'INTERNAL', message: 'Something went wrong inside Holt.' };
}

/**
 * Runs one action by name, never throwing: transports send the result as is.
 * Unexpected errors go to `onError` (for logs) and reach the caller as
 * `INTERNAL`, without stack traces or paths.
 */
export async function runAction(
  actions: HoltActions,
  name: unknown,
  input: unknown,
  onError: (error: unknown) => void = () => undefined,
): Promise<ActionResult<unknown>> {
  if (!isActionName(name)) {
    return {
      ok: false,
      error: { code: 'UNKNOWN_ACTION', message: `Unknown action ${String(name)}.` },
    };
  }
  try {
    const action = actions[name] as (input: unknown) => Promise<unknown>;
    return { ok: true, value: await action(input) };
  } catch (error) {
    if (!isHoltError(error)) onError(error);
    return { ok: false, error: serializeError(error) };
  }
}
