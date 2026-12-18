import type {
  CompleteTaskResult,
  FileDiff,
  GlobalConfig,
  HoltErrorDetails,
  LogEntry,
  ProjectSummary,
  RegisteredProject,
  Release,
  SaveResult,
  StatusResult,
  SwitchResult,
  SyncResult,
  Task,
  TaskType,
  UndoResult,
} from '@holt/core';

/**
 * The contract between Holt's visual front ends and the engine. The desktop
 * app calls these over IPC and the server over HTTP; both run the same
 * implementation (`createActions`). This file has no runtime code, so a
 * browser bundle can import its types.
 */

export interface ProjectRef {
  projectId: string;
}

export interface ProjectListItem extends RegisteredProject {
  /** False when the folder moved or its `.holt/` is gone. */
  available: boolean;
  summary?: ProjectSummary;
  error?: string;
}

export interface HoltActions {
  listProjects(input?: Record<string, never>): Promise<ProjectListItem[]>;
  /** Registers a folder: opens it if it is a Holt project, initializes it otherwise. */
  addProject(input: { path: string; name?: string }): Promise<ProjectListItem>;
  /** Removes a project from the list. Its files and `.holt/` stay untouched. */
  removeProject(input: ProjectRef): Promise<{ removed: boolean }>;
  getProject(input: ProjectRef): Promise<ProjectSummary>;
  getStatus(input: ProjectRef): Promise<StatusResult>;
  save(input: ProjectRef & { message: string }): Promise<SaveResult>;
  undo(input: ProjectRef): Promise<UndoResult>;
  getLog(input: ProjectRef & { branch?: string; limit?: number }): Promise<LogEntry[]>;
  listBranches(input: ProjectRef): Promise<string[]>;
  getSave(input: ProjectRef & { hash: string }): Promise<LogEntry>;
  getDiff(input: ProjectRef & { save?: string; task?: string }): Promise<FileDiff[]>;
  listTasks(input: ProjectRef): Promise<Task[]>;
  createTask(
    input: ProjectRef & { title: string; type?: TaskType; start?: boolean; force?: boolean },
  ): Promise<{ task: Task; switched: boolean }>;
  switchTask(input: ProjectRef & { taskId: string; force?: boolean }): Promise<SwitchResult>;
  completeTask(input: ProjectRef & { taskId?: string }): Promise<CompleteTaskResult>;
  syncTask(input: ProjectRef): Promise<SyncResult>;
  abortSync(input: ProjectRef): Promise<{ aborted: true }>;
  listReleases(input: ProjectRef): Promise<Release[]>;
  createRelease(input: ProjectRef & { spec: string }): Promise<Release>;
  getConfig(input?: Record<string, never>): Promise<GlobalConfig>;
  setConfig(input: { key: string; value: string }): Promise<GlobalConfig>;
}

export type ActionName = keyof HoltActions;
export type ActionInput<Name extends ActionName> = Parameters<HoltActions[Name]>[0];
export type ActionOutput<Name extends ActionName> = Awaited<ReturnType<HoltActions[Name]>>;

/** An error as it crosses IPC or HTTP: the core's code, message, hint and details. */
export interface SerializedError {
  code: string;
  message: string;
  hint?: string;
  details?: HoltErrorDetails;
}

/** What a transport returns for one call. */
export type ActionResult<T> = { ok: true; value: T } | { ok: false; error: SerializedError };
