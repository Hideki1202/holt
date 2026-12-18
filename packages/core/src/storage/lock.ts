import { open, rm } from 'node:fs/promises';
import { HoltError } from '../errors.js';
import { isNodeError } from './fs-utils.js';

export interface LockOptions {
  /** How long to wait for another process to release the lock. */
  waitMs?: number;
}

const POLL_MS = 50;

/**
 * Runs `fn` while holding an exclusive lock file. Creation with the `wx` flag
 * is atomic on every platform, so two Holt processes (say, the CLI and the UI
 * server) can never mutate the same data at once.
 */
export async function withLock<T>(
  lockPath: string,
  fn: () => Promise<T>,
  options: LockOptions = {},
): Promise<T> {
  const deadline = Date.now() + (options.waitMs ?? 2000);
  for (;;) {
    try {
      const handle = await open(lockPath, 'wx');
      try {
        await handle.writeFile(`${process.pid}\n`);
      } finally {
        await handle.close();
      }
      break;
    } catch (error) {
      if (!isNodeError(error, 'EEXIST')) throw error;
      if (Date.now() >= deadline) {
        throw new HoltError('LOCKED', `Another Holt process is holding ${lockPath}.`, {
          hint: 'If no other holt command is running, delete that file and try again.',
        });
      }
      await new Promise((resolve) => setTimeout(resolve, POLL_MS));
    }
  }

  try {
    return await fn();
  } finally {
    await rm(lockPath, { force: true });
  }
}
