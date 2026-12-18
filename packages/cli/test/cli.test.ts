import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createContext } from '@holt/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { EXIT_ERROR, EXIT_OK, EXIT_USAGE, run } from '../src/main.js';

let base: string;
let root: string;

beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), 'holt-cli-'));
  root = join(base, 'project');
  await mkdir(root);
});
afterEach(async () => {
  await rm(base, { recursive: true, force: true });
});

async function holt(...argv: string[]) {
  let stdout = '';
  let stderr = '';
  const code = await run(argv, {
    stdout: { write: (text: string) => (stdout += text) },
    stderr: { write: (text: string) => (stderr += text) },
    cwd: root,
    env: { NO_COLOR: '1' },
    holt: createContext({ home: join(base, 'home') }),
  });
  return { code, stdout, stderr };
}

describe('holt CLI', () => {
  it('lists the commands', async () => {
    const { code, stdout } = await holt('--help');
    expect(code).toBe(EXIT_OK);
    expect(stdout).toContain('init');
    expect(stdout).toContain('save');
  });

  it('initializes a project and saves it', async () => {
    const init = await holt('init', 'Demo');
    expect(init.code).toBe(EXIT_OK);
    expect(init.stdout).toContain('Initialized Demo');

    await writeFile(join(root, 'notes.txt'), 'hello');
    const save = await holt('save', 'first', 'save');
    expect(save.code).toBe(EXIT_OK);
    expect(save.stdout).toMatch(/Saved [0-9a-f]{8} on main {2}first save/);
    expect(save.stdout).toContain('2 added · 0 modified · 0 deleted');
  });

  it('explains when there is nothing to save', async () => {
    await holt('init');
    await holt('save', 'first');
    const again = await holt('save', 'again');
    expect(again.code).toBe(EXIT_ERROR);
    expect(again.stderr).toContain('Nothing changed since the last save.');
  });

  it('reports a missing project with a hint', async () => {
    const { code, stderr } = await holt('save', 'x');
    expect(code).toBe(EXIT_ERROR);
    expect(stderr).toContain('hint: Run "holt init"');
  });

  it('treats a missing message as a usage error', async () => {
    await holt('init');
    const { code, stderr } = await holt('save');
    expect(code).toBe(EXIT_USAGE);
    expect(stderr).toContain('Usage: holt save "message"');
  });

  it('rejects unknown commands and options', async () => {
    expect((await holt('push')).code).toBe(EXIT_USAGE);
    expect((await holt('init', '--bogus')).code).toBe(EXIT_USAGE);
  });
});
