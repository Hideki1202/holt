import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import ignore from 'ignore';
import { HOLT_DIR, IGNORE_FILE } from './constants.js';
import { isNodeError } from './storage/fs-utils.js';

/** Decides whether a project path is left out of saves. */
export interface IgnoreMatcher {
  /** `path` is relative to the project root and uses `/` separators. */
  ignores(path: string, isDirectory: boolean): boolean;
}

/**
 * Builds a matcher from `.holtignore` patterns (gitignore syntax). `.holt/`
 * itself is always ignored, whatever the patterns say.
 */
export function createIgnoreMatcher(patterns = ''): IgnoreMatcher {
  const matcher = ignore().add(patterns);
  return {
    ignores(path, isDirectory) {
      if (path === HOLT_DIR || path.startsWith(`${HOLT_DIR}/`)) return true;
      return matcher.ignores(isDirectory ? `${path}/` : path);
    },
  };
}

/** Reads the project's root `.holtignore`, if there is one. */
export async function loadIgnoreMatcher(root: string): Promise<IgnoreMatcher> {
  try {
    return createIgnoreMatcher(await readFile(join(root, IGNORE_FILE), 'utf8'));
  } catch (error) {
    if (isNodeError(error, 'ENOENT')) return createIgnoreMatcher();
    throw error;
  }
}
