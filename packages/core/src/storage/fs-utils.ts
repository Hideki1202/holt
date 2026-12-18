import { randomBytes } from 'node:crypto';
import { readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { HoltError } from '../errors.js';

export function isNodeError(error: unknown, code?: string): error is NodeJS.ErrnoException {
  return (
    error instanceof Error &&
    'code' in error &&
    (code === undefined || (error as NodeJS.ErrnoException).code === code)
  );
}

export async function pathExists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch (error) {
    if (isNodeError(error, 'ENOENT')) return false;
    throw error;
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * On Windows a rename can fail for a moment while another process (an
 * antivirus scanner, an editor, the indexer) holds the target open.
 */
async function renameWithRetry(from: string, to: string): Promise<void> {
  const delays = [10, 30, 80, 200, 400];
  for (let attempt = 0; ; attempt++) {
    try {
      await rename(from, to);
      return;
    } catch (error) {
      const transient =
        isNodeError(error, 'EPERM') || isNodeError(error, 'EACCES') || isNodeError(error, 'EBUSY');
      const delay = delays[attempt];
      if (!transient || delay === undefined) throw error;
      await sleep(delay);
    }
  }
}

/**
 * Writes a file so readers only ever see the old or the new content, never a
 * partial one: write a temporary sibling, then rename it over the target.
 */
export async function writeFileAtomic(target: string, data: string | Uint8Array): Promise<void> {
  const temp = `${target}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`;
  await writeFile(temp, data, { flag: 'wx' });
  try {
    await renameWithRetry(temp, target);
  } catch (error) {
    await rm(temp, { force: true });
    throw error;
  }
}

export async function writeJsonAtomic(target: string, value: unknown): Promise<void> {
  await writeFileAtomic(target, `${JSON.stringify(value, null, 2)}\n`);
}

/** Reads a JSON file, or returns `undefined` when it does not exist. */
export async function readJsonIfExists(path: string): Promise<unknown> {
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch (error) {
    if (isNodeError(error, 'ENOENT')) return undefined;
    throw error;
  }
  try {
    return JSON.parse(text) as unknown;
  } catch (error) {
    throw new HoltError('CORRUPT_DATA', `${path} is not valid JSON.`, { cause: error });
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
