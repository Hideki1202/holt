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
  SAVE_SCHEMA_VERSION,
  SCHEMA_VERSION,
} from './constants.js';
export { type ContextOptions, createContext, type HoltContext } from './context.js';
export { diffFileMaps, type FileChanges, hasChanges } from './diff.js';
export {
  HoltError,
  type HoltErrorCode,
  type HoltErrorDetails,
  type HoltErrorOptions,
  isHoltError,
} from './errors.js';
export { buildFileDiffs, type ContentLoader, type FileDiff } from './file-diff.js';
export { ancestors, isAncestor, mergeBase, type SaveLoader } from './history.js';
export { createIgnoreMatcher, type IgnoreMatcher, loadIgnoreMatcher } from './ignore.js';
export {
  type DiffHunk,
  type DiffLine,
  diffEdits,
  diffHunks,
  type EditType,
  splitLines,
} from './line-diff.js';
export {
  type ImageData,
  type ImageRef,
  importImage,
  MAX_IMAGE_BYTES,
  normalizeTags,
  parseWebUrl,
} from './media.js';
export { conflictFile, type FileMergeResult, isBinary, mergeFileMaps } from './merge.js';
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
  bumpVersion,
  compareVersions,
  formatVersion,
  isReleaseBump,
  nextVersion,
  parseVersion,
  RELEASE_BUMPS,
  type ReleaseBump,
  renderChangelog,
  type Version,
} from './release.js';
export {
  type CompleteTaskResult,
  type DiffOptions,
  findRepositoryRoot,
  type HeadState,
  type InitOptions,
  type InitResult,
  type LogEntry,
  type NewTaskOptions,
  type ProjectDetailsUpdate,
  type ProjectSummary,
  type RepoConfig,
  Repository,
  type SaveOptions,
  type SaveResult,
  type StatusResult,
  type SwitchOptions,
  type SwitchResult,
  type SyncResult,
  type UndoResult,
} from './repository.js';
export { parseSave, readSave, type Save, serializeSave, writeSave } from './snapshot.js';
export {
  BACKDROPS,
  type Backdrop,
  CONFIG_KEYS,
  type ConfigKey,
  defaultGlobalConfig,
  type GlobalConfig,
  GlobalStore,
  getConfigValue,
  isConfigKey,
  type ProfileUpdate,
  type RegisteredProject,
  type Registry,
  resolveHoltHome,
  THEMES,
  type Theme,
  type UserProfile,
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
