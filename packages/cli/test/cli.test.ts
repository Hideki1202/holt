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

describe('a full task cycle', () => {
  const ok = async (...argv: string[]) => {
    const result = await holt(...argv);
    expect(result.stderr).toBe('');
    expect(result.code).toBe(EXIT_OK);
    return result.stdout;
  };

  it('config → init → task → save → diff → done → release → log', async () => {
    expect(await ok('config', 'user.name', 'Ada')).toContain('user.name = Ada');
    expect(await ok('config', 'user.name')).toBe('Ada\n');

    await ok('init', 'Demo');
    await writeFile(join(root, 'app.txt'), 'v1\n');
    await ok('save', 'base');
    expect(await ok('status')).toContain('Everything is saved.');

    expect(await ok('task', 'new', 'Login page', '--type', 'feat')).toContain('switched to task-1');
    await writeFile(join(root, 'app.txt'), 'v1\nlogin\n');
    expect(await ok('status')).toContain('~ app.txt');
    expect(await ok('diff')).toContain('+login');
    await ok('save', 'add login');

    const list = await ok('task', 'list');
    expect(list).toContain('Doing');
    expect(list).toMatch(/#1\s+feat\s+Login page\s+← current/);

    expect(await ok('task', 'done')).toContain('fast-forward');
    const release = await ok('release', 'minor');
    expect(release).toContain('Released v0.1.0');
    expect(release).toContain('- Login page (#1)');
    expect(await ok('release', 'list')).toContain('v0.1.0');

    const log = await ok('log');
    expect(log).toContain('#1 add login');
    expect(log).toContain('base');

    expect(await ok('undo')).toContain('add login');
    expect(await ok('status')).toContain('~ app.txt');
  });

  it('lists the files in conflict when a task cannot be finished', async () => {
    await ok('init');
    await writeFile(join(root, 'a.txt'), 'base\n');
    await ok('save', 'base');
    await ok('task', 'new', 'One');
    await writeFile(join(root, 'a.txt'), 'one\n');
    await ok('save', 'one');
    await ok('task', 'new', 'Two');
    await writeFile(join(root, 'a.txt'), 'two\n');
    await ok('save', 'two');
    await ok('task', 'done', '1');
    await ok('task', 'switch', '2');

    const done = await holt('task', 'done');
    expect(done.code).toBe(EXIT_ERROR);
    expect(done.stderr).toContain('both changed 1 file(s)');
    expect(done.stderr).toContain('  a.txt');
    expect(await ok('task', 'sync')).toContain('a.txt');
  });
});

describe('portfolio details', () => {
  const PNG = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64',
  );

  it('holt config project sets and shows title, description, image, link and tags', async () => {
    await holt('init', 'Demo');
    await writeFile(join(root, 'cover.png'), PNG);
    const set = await holt(
      'config',
      'project',
      '-t',
      'Holt site',
      '-d',
      'My portfolio',
      '-i',
      'cover.png',
      '-l',
      'https://example.com',
      '--tags',
      'web, cli',
    );
    expect(set.stderr).toBe('');
    expect(set.stdout).toContain('Project details saved.');
    expect(set.stdout).toMatch(/title\s+Holt site/);
    expect(set.stdout).toMatch(/tags\s+web, cli/);
    expect(set.stdout).toMatch(/image\s+media\/cover-[0-9a-f]{16}\.png/);

    const removed = await holt('config', 'project', '--no-image');
    expect(removed.stdout).toMatch(/image\s+—/);
  });

  it('holt config profile sets the name, bio and avatar', async () => {
    await writeFile(join(root, 'me.png'), PNG);
    const result = await holt(
      'config',
      'profile',
      '-n',
      'Hideki',
      '-b',
      'I build tools',
      '-a',
      'me.png',
    );
    expect(result.stderr).toBe('');
    expect(result.stdout).toMatch(/name\s+Hideki/);
    expect(result.stdout).toMatch(/avatar\s+media\/avatar-/);
    expect((await holt('config', 'user.name')).stdout).toBe('Hideki\n');
  });

  it('rejects an image that is not one', async () => {
    await holt('init');
    await writeFile(join(root, 'fake.png'), 'nope');
    const result = await holt('config', 'project', '-i', 'fake.png');
    expect(result.code).toBe(EXIT_ERROR);
    expect(result.stderr).toContain('not a valid png image');
  });
});
