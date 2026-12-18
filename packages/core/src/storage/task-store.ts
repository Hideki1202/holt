import { SCHEMA_VERSION } from '../constants.js';
import { HoltError } from '../errors.js';
import { isRecord, readJsonIfExists, writeJsonAtomic } from './fs-utils.js';

export const TASK_TYPES = ['feat', 'fix', 'chore', 'refactor', 'doc'] as const;
export type TaskType = (typeof TASK_TYPES)[number];

export const TASK_STATUSES = ['todo', 'doing', 'done'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export interface Task {
  id: string;
  title: string;
  type: TaskType;
  status: TaskStatus;
  branch: string;
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
}

export interface TaskFile {
  schemaVersion: number;
  /** Next numeric id to hand out; ids are never reused. */
  nextId: number;
  tasks: Task[];
}

export function emptyTaskFile(): TaskFile {
  return { schemaVersion: SCHEMA_VERSION, nextId: 1, tasks: [] };
}

function parseTask(value: unknown, file: string): Task {
  if (
    !isRecord(value) ||
    typeof value.id !== 'string' ||
    typeof value.title !== 'string' ||
    !TASK_TYPES.includes(value.type as TaskType) ||
    !TASK_STATUSES.includes(value.status as TaskStatus) ||
    typeof value.branch !== 'string' ||
    typeof value.createdAt !== 'string' ||
    typeof value.updatedAt !== 'string'
  ) {
    throw new HoltError('CORRUPT_DATA', `${file} has an invalid task entry.`);
  }
  const task: Task = {
    id: value.id,
    title: value.title,
    type: value.type as TaskType,
    status: value.status as TaskStatus,
    branch: value.branch,
    createdAt: value.createdAt,
    updatedAt: value.updatedAt,
  };
  if (typeof value.completedAt === 'string') task.completedAt = value.completedAt;
  return task;
}

/** `.holt/tasks.json`. Callers hold the repository lock while writing. */
export class TaskStore {
  constructor(private readonly path: string) {}

  async read(): Promise<TaskFile> {
    const value = await readJsonIfExists(this.path);
    if (value === undefined) return emptyTaskFile();
    if (!isRecord(value) || !Array.isArray(value.tasks) || typeof value.nextId !== 'number') {
      throw new HoltError('CORRUPT_DATA', `${this.path} is not a valid task file.`);
    }
    if (typeof value.schemaVersion !== 'number' || value.schemaVersion > SCHEMA_VERSION) {
      throw new HoltError('UNSUPPORTED_SCHEMA', `${this.path} has an unsupported schemaVersion.`);
    }
    return {
      schemaVersion: SCHEMA_VERSION,
      nextId: value.nextId,
      tasks: value.tasks.map((task) => parseTask(task, this.path)),
    };
  }

  async write(file: TaskFile): Promise<void> {
    await writeJsonAtomic(this.path, { ...file, schemaVersion: SCHEMA_VERSION });
  }

  /** The unfinished task whose branch is `branch`, if any. */
  async findActiveByBranch(branch: string): Promise<Task | undefined> {
    const { tasks } = await this.read();
    return tasks.find((task) => task.branch === branch && task.status !== 'done');
  }
}
