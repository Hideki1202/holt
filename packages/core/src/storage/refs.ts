import { readdir, readFile } from 'node:fs/promises';
import { HoltError } from '../errors.js';
import { type Hash, isHash } from '../objects/format.js';
import { isNodeError, pathExists, writeFileAtomic } from './fs-utils.js';
import type { RepoLayout } from './repo-layout.js';

const BRANCH_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
const RESERVED = new Set(['HEAD']);

/**
 * Branch names become file names in `.holt/branches/`, so they are kept to a
 * set of characters that is safe on every file system.
 */
export function isValidBranchName(name: string): boolean {
  return (
    BRANCH_NAME.test(name) && !RESERVED.has(name) && !name.endsWith('.') && !name.endsWith('.tmp')
  );
}

export function assertValidBranchName(name: string): void {
  if (!isValidBranchName(name)) {
    throw new HoltError('INVALID_REF_NAME', `"${name}" is not a valid branch name.`, {
      hint: 'Use letters, digits, ".", "_" and "-", starting with a letter or digit.',
    });
  }
}

/**
 * HEAD and branches. A branch file holds the hash of its latest save, or is
 * empty while the branch has no saves yet.
 */
export class RefStore {
  constructor(private readonly layout: RepoLayout) {}

  async readHead(): Promise<string> {
    const name = (await readFile(this.layout.headPath, 'utf8')).trim();
    if (!isValidBranchName(name)) {
      throw new HoltError('CORRUPT_DATA', `HEAD points to an invalid branch name "${name}".`);
    }
    return name;
  }

  async writeHead(branch: string): Promise<void> {
    assertValidBranchName(branch);
    await writeFileAtomic(this.layout.headPath, `${branch}\n`);
  }

  async branchExists(name: string): Promise<boolean> {
    return isValidBranchName(name) && pathExists(this.layout.branchPath(name));
  }

  /** The hash of the branch's latest save, or `null` if it has none. */
  async readBranch(name: string): Promise<Hash | null> {
    assertValidBranchName(name);
    let text: string;
    try {
      text = (await readFile(this.layout.branchPath(name), 'utf8')).trim();
    } catch (error) {
      if (isNodeError(error, 'ENOENT')) {
        throw new HoltError('REF_NOT_FOUND', `Branch "${name}" does not exist.`);
      }
      throw error;
    }
    if (text === '') return null;
    if (!isHash(text)) {
      throw new HoltError('CORRUPT_DATA', `Branch "${name}" does not hold a valid hash.`);
    }
    return text;
  }

  async writeBranch(name: string, hash: Hash | null): Promise<void> {
    assertValidBranchName(name);
    if (hash !== null && !isHash(hash)) {
      throw new HoltError('INVALID_ARGUMENT', `"${hash}" is not a valid save hash.`);
    }
    await writeFileAtomic(this.layout.branchPath(name), hash === null ? '' : `${hash}\n`);
  }

  async listBranches(): Promise<string[]> {
    const entries = await readdir(this.layout.branchesDir, { withFileTypes: true });
    return entries
      .filter((entry) => entry.isFile() && isValidBranchName(entry.name))
      .map((entry) => entry.name)
      .sort();
  }
}
