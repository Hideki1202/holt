import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createContext, type HoltContext } from '../src/index.js';

export interface Sandbox {
  /** An empty project directory. */
  root: string;
  /** A private global directory, standing in for `~/.holt`. */
  home: string;
  context: HoltContext;
  /** Writes a file relative to `root`, creating folders as needed. */
  write(path: string, content: string | Uint8Array): Promise<void>;
  remove(path: string): Promise<void>;
  /** Reads a file relative to `root` as UTF-8, or `null` if it does not exist. */
  read(path: string): Promise<string | null>;
  exists(path: string): Promise<boolean>;
  cleanup(): Promise<void>;
}

/** A throwaway project and global directory, with a clock that ticks per call. */
export async function createSandbox(): Promise<Sandbox> {
  const base = await mkdtemp(join(tmpdir(), 'holt-test-'));
  const root = join(base, 'project');
  const home = join(base, 'home');
  await mkdir(root);
  let tick = Date.UTC(2026, 0, 1);
  const now = () => {
    tick += 1000;
    return new Date(tick);
  };
  const context = createContext({ home, now });
  return {
    root,
    home,
    context,
    async write(path, content) {
      const target = join(root, path);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, content);
    },
    async remove(path) {
      await rm(join(root, path), { recursive: true, force: true });
    },
    async read(path) {
      try {
        return await readFile(join(root, path), 'utf8');
      } catch {
        return null;
      }
    },
    async exists(path) {
      return stat(join(root, path)).then(
        () => true,
        () => false,
      );
    },
    async cleanup() {
      await rm(base, { recursive: true, force: true });
    },
  };
}
