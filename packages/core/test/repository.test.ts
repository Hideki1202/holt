import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createIgnoreMatcher,
  DEFAULT_BRANCH,
  hashContent,
  isHoltError,
  Repository,
  type Task,
} from '../src/index.js';
import { createSandbox, type Sandbox } from './helpers.js';

let sandbox: Sandbox;

beforeEach(async () => {
  sandbox = await createSandbox();
});
afterEach(async () => {
  await sandbox.cleanup();
});

async function init(name?: string) {
  return Repository.init({
    cwd: sandbox.root,
    context: sandbox.context,
    ...(name ? { name } : {}),
  });
}

describe('Repository.init', () => {
  it('creates the .holt layout with main as HEAD', async () => {
    const { repository } = await init('Demo');
    const holt = join(sandbox.root, '.holt');
    expect((await readdir(holt)).sort()).toEqual([
      'HEAD',
      'branches',
      'config.json',
      'objects',
      'releases.json',
      'tasks.json',
    ]);
    expect(await readFile(join(holt, 'HEAD'), 'utf8')).toBe('main\n');
    expect(await repository.head()).toEqual({ branch: DEFAULT_BRANCH, hash: null });
    expect(repository.config.name).toBe('Demo');
  });

  it('names the project after its folder by default', async () => {
    const { repository } = await init();
    expect(repository.config.name).toBe('project');
  });

  it('registers the project in the global registry', async () => {
    const { repository, project } = await init('Demo');
    const registry = await sandbox.context.global.readRegistry();
    expect(registry.projects).toEqual([project]);
    expect(project).toMatchObject({ id: repository.config.id, name: 'Demo', path: sandbox.root });
  });

  it('writes a starter .holtignore only when there is none', async () => {
    await sandbox.write('.holtignore', 'secret.txt\n');
    const { createdIgnoreFile } = await init();
    expect(createdIgnoreFile).toBe(false);
    expect(await readFile(join(sandbox.root, '.holtignore'), 'utf8')).toBe('secret.txt\n');
  });

  it('refuses to initialize twice', async () => {
    await init();
    await expect(init()).rejects.toSatisfy((error) => isHoltError(error, 'ALREADY_INITIALIZED'));
  });

  it('leaves no staging folder behind', async () => {
    await init();
    const leftovers = (await readdir(sandbox.root)).filter((entry) => entry.startsWith('.holt.'));
    expect(leftovers).toEqual([]);
  });
});

describe('Repository.open', () => {
  it('finds the project from a nested folder', async () => {
    const { repository } = await init();
    await sandbox.write('src/deep/file.txt', 'x');
    const opened = await Repository.open(join(sandbox.root, 'src', 'deep'), sandbox.context);
    expect(opened.root).toBe(repository.root);
  });

  it('fails outside a project', async () => {
    await expect(Repository.open(sandbox.root, sandbox.context)).rejects.toSatisfy((error) =>
      isHoltError(error, 'NOT_A_REPOSITORY'),
    );
  });
});

describe('Repository.save', () => {
  it('snapshots every tracked file with forward-slash paths', async () => {
    const { repository } = await init();
    await sandbox.write('README.md', '# Hi\n');
    await sandbox.write('src/app/main.ts', 'console.log(1);\n');

    const result = await repository.save('first save', { author: 'tester' });

    expect(result.save).toMatchObject({
      parents: [],
      taskId: null,
      branch: 'main',
      message: 'first save',
      author: 'tester',
    });
    expect(result.save.files).toEqual({
      '.holtignore': expect.any(String),
      'README.md': hashContent('# Hi\n'),
      'src/app/main.ts': hashContent('console.log(1);\n'),
    });
    expect(result.changes.added).toEqual(['.holtignore', 'README.md', 'src/app/main.ts']);
    expect((await repository.head()).hash).toBe(result.hash);
    expect(await repository.readSave(result.hash)).toEqual(result.save);
  });

  it('chains saves and reports what changed', async () => {
    const { repository } = await init();
    await sandbox.write('a.txt', 'one');
    await sandbox.write('b.txt', 'two');
    const first = await repository.save('first');

    await sandbox.write('a.txt', 'one, edited');
    await sandbox.remove('b.txt');
    await sandbox.write('c.txt', 'three');
    const second = await repository.save('second');

    expect(second.save.parents).toEqual([first.hash]);
    expect(second.changes).toEqual({ added: ['c.txt'], modified: ['a.txt'], deleted: ['b.txt'] });
  });

  it('refuses to save when nothing changed', async () => {
    const { repository } = await init();
    await sandbox.write('a.txt', 'one');
    await repository.save('first');
    await expect(repository.save('again')).rejects.toSatisfy((error) =>
      isHoltError(error, 'NOTHING_TO_SAVE'),
    );
  });

  it('stores identical contents once', async () => {
    const { repository } = await init();
    await sandbox.write('one.txt', 'same');
    await sandbox.write('copy/two.txt', 'same');
    const { save } = await repository.save('dedup');
    expect(save.files['one.txt']).toBe(save.files['copy/two.txt']);
  });

  it('follows .holtignore and never tracks .holt itself', async () => {
    const { repository } = await init();
    await writeFile(join(sandbox.root, '.holtignore'), 'node_modules/\n*.log\n');
    await sandbox.write('node_modules/lib/index.js', 'x');
    await sandbox.write('debug.log', 'x');
    await sandbox.write('src/index.ts', 'x');
    const { save } = await repository.save('ignore');
    expect(Object.keys(save.files)).toEqual(['.holtignore', 'src/index.ts']);
  });

  it('rejects an empty message', async () => {
    const { repository } = await init();
    await expect(repository.save('   ')).rejects.toSatisfy((error) =>
      isHoltError(error, 'INVALID_ARGUMENT'),
    );
  });

  it('links the save to the active task of the branch', async () => {
    const { repository } = await init();
    const task: Task = {
      id: '1',
      title: 'Login page',
      type: 'feat',
      status: 'doing',
      branch: 'main',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    await repository.tasks.write({ schemaVersion: 1, nextId: 2, tasks: [task] });
    await sandbox.write('login.ts', 'x');
    const { save } = await repository.save('login form');
    expect(save.taskId).toBe('1');
  });

  it('updates the project activity in the registry', async () => {
    const { repository, project } = await init();
    await sandbox.write('a.txt', 'one');
    await repository.save('first');
    const [entry] = (await sandbox.context.global.readRegistry()).projects;
    expect(entry?.createdAt).toBe(project.createdAt);
    expect(entry && entry.lastActivityAt > project.lastActivityAt).toBe(true);
  });

  it('fails clearly when another process holds the lock', async () => {
    const { repository } = await init();
    await writeFile(join(sandbox.root, '.holt', 'holt.lock'), '999\n');
    await sandbox.write('a.txt', 'one');
    await expect(repository.save('locked')).rejects.toSatisfy((error) =>
      isHoltError(error, 'LOCKED'),
    );
  }, 10_000);
});

describe('ignore matcher', () => {
  it('always ignores .holt', () => {
    const matcher = createIgnoreMatcher('');
    expect(matcher.ignores('.holt', true)).toBe(true);
    expect(matcher.ignores('.holt/objects/ab/cd', false)).toBe(true);
    expect(matcher.ignores('.holtignore', false)).toBe(false);
  });

  it('applies directory-only patterns to directories', () => {
    const matcher = createIgnoreMatcher('build/\n');
    expect(matcher.ignores('build', true)).toBe(true);
    expect(matcher.ignores('build', false)).toBe(false);
  });
});
