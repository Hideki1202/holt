/**
 * @holt/core: the only package that reads or writes Holt's data.
 * Everything exported here is public API; anything else is internal.
 */
export { canonicalStringify, compareUtf8 } from './canonical-json.js';
export {
  DEFAULT_BRANCH,
  DEFAULT_UI_PORT,
  HOLT_DIR,
  HOLT_HOME_ENV,
  IGNORE_FILE,
  SCHEMA_VERSION,
} from './constants.js';
export { type ContextOptions, createContext, type HoltContext } from './context.js';
export { diffFileMaps, type FileChanges, hasChanges } from './diff.js';
export { HoltError, type HoltErrorCode, type HoltErrorOptions, isHoltError } from './errors.js';
export { createIgnoreMatcher, type IgnoreMatcher, loadIgnoreMatcher } from './ignore.js';
export {
  type DecodedObject,
  decodeObject,
  encodeObject,
  type Hash,
  hashContent,
  hashObject,
  isHash,
  OBJECT_TYPES,
  type ObjectType,
} from './objects/format.js';
export { FsObjectStore, type ObjectStore } from './objects/object-store.js';
export {
  findRepositoryRoot,
  type HeadState,
  type InitOptions,
  type InitResult,
  type RepoConfig,
  Repository,
  type SaveOptions,
  type SaveResult,
} from './repository.js';
export { parseSave, readSave, type Save, serializeSave, writeSave } from './snapshot.js';
export {
  defaultGlobalConfig,
  type GlobalConfig,
  GlobalStore,
  type RegisteredProject,
  type Registry,
  resolveHoltHome,
  type Theme,
} from './storage/global-store.js';
export { assertValidBranchName, isValidBranchName } from './storage/refs.js';
export type { Release, ReleaseFile } from './storage/release-store.js';
export {
  TASK_STATUSES,
  TASK_TYPES,
  type Task,
  type TaskFile,
  type TaskStatus,
  type TaskType,
} from './storage/task-store.js';
export {
  type FileMap,
  listWorktreeFiles,
  type SkippedEntry,
  snapshotWorktree,
  type WorktreeSnapshot,
} from './worktree.js';
