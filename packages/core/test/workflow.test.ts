import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  canonicalStringify,
  getConfigValue,
  type HoltErrorCode,
  isHoltError,
  Repository,
} from '../src/index.js';
import { createSandbox, type Sandbox } from './helpers.js';

let sandbox: Sandbox;

beforeEach(async () => {
  sandbox = await createSandbox();
});
afterEach(async () => {
  await sandbox.cleanup();
});

const failsWith = (code: HoltErrorCode) => (error: unknown) => isHoltError(error, code);

/** A project with one save on main holding `a.txt`. */
async function project(): Promise<Repository> {
  const { repository } = await Repository.init({ cwd: sandbox.root, context: sandbox.context });
  await sandbox.write('.holtignore', 'ignored/\n');
  await sandbox.write('a.txt', 'base\n');
  await repository.save('base');
  return repository;
}

async function countObjects(): Promise<number> {
  const objects = join(sandbox.root, '.holt', 'objects');
  let total = 0;
  for (const folder of await readdir(objects))
    total += (await readdir(join(objects, folder))).length;
  return total;
}

describe('config', () => {
  it('stores and reads settings', async () => {
    const global = sandbox.context.global;
    await global.setConfigValue('user.name', '  Ada  ');
    await global.setConfigValue('ui.port', '5000');
    const config = await global.readConfig();
    expect(getConfigValue(config, 'user.name')).toBe('Ada');
    expect(config.ui.port).toBe(5000);
  });

  it('rejects unknown keys and invalid values', async () => {
    const global = sandbox.context.global;
    await expect(global.setConfigValue('user.email', 'x')).rejects.toSatisfy(
      failsWith('INVALID_ARGUMENT'),
    );
    await expect(global.setConfigValue('ui.port', '70000')).rejects.toSatisfy(
      failsWith('INVALID_ARGUMENT'),
    );
    await expect(global.setConfigValue('ui.theme', 'pink')).rejects.toSatisfy(
      failsWith('INVALID_ARGUMENT'),
    );
  });

  it('is used as the author of saves', async () => {
    await sandbox.context.global.setConfigValue('user.name', 'Ada');
    const repository = await project();
    const [entry] = await repository.log();
    expect(entry?.save.author).toBe('Ada');
  });
});

describe('status', () => {
  it('is clean right after a save', async () => {
    const repository = await project();
    const status = await repository.status();
    expect(status).toMatchObject({ branch: 'main', clean: true, merging: null, task: undefined });
  });

  it('lists unsaved changes without storing anything', async () => {
    const repository = await project();
    const before = await countObjects();
    await sandbox.write('a.txt', 'edited\n');
    await sandbox.write('b.txt', 'new\n');
    await sandbox.write('ignored/x.txt', 'not tracked\n');
    const status = await repository.status();
    expect(status.clean).toBe(false);
    expect(status.changes).toEqual({ added: ['b.txt'], modified: ['a.txt'], deleted: [] });
    expect(await countObjects()).toBe(before);
  });
});

describe('log and undo', () => {
  it('lists saves newest first', async () => {
    const repository = await project();
    await sandbox.write('a.txt', 'two\n');
    await repository.save('second');
    const log = await repository.log();
    expect(log.map((entry) => entry.save.message)).toEqual(['second', 'base']);
    expect(await repository.log({ limit: 1 })).toHaveLength(1);
  });

  it('moves the branch back and keeps the files', async () => {
    const repository = await project();
    await sandbox.write('a.txt', 'two\n');
    const second = await repository.save('second');
    const result = await repository.undo();
    expect(result.undone.hash).toBe(second.hash);
    expect(await sandbox.read('a.txt')).toBe('two\n');
    expect((await repository.status()).changes.modified).toEqual(['a.txt']);
  });

  it('empties the branch when undoing the first save, then stops', async () => {
    const repository = await project();
    expect((await repository.undo()).head).toBeNull();
    await expect(repository.undo()).rejects.toSatisfy(failsWith('NOTHING_TO_UNDO'));
  });
});

describe('tasks', () => {
  it('need a save on main first', async () => {
    const { repository } = await Repository.init({ cwd: sandbox.root, context: sandbox.context });
    await expect(repository.createTask({ title: 'Too early' })).rejects.toSatisfy(
      failsWith('INVALID_STATE'),
    );
  });

  it('start on their own branch and carry unsaved changes along', async () => {
    const repository = await project();
    await sandbox.write('a.txt', 'work in progress\n');
    const { task } = await repository.createTask({ title: 'Login page', type: 'feat' });
    expect(task).toMatchObject({ id: '1', branch: 'task-1', status: 'doing', type: 'feat' });
    expect((await repository.head()).branch).toBe('task-1');
    expect(await sandbox.read('a.txt')).toBe('work in progress\n');

    const { save } = await repository.save('login form');
    expect(save.taskId).toBe('1');
    expect((await repository.status()).task?.id).toBe('1');
  });

  it('switch rewrites files, prunes emptied folders and keeps ignored files', async () => {
    const repository = await project();
    await repository.createTask({ title: 'Feature' });
    await sandbox.write('src/deep/new.ts', 'export {};\n');
    await sandbox.write('a.txt', 'changed on task\n');
    await repository.save('task work');
    await sandbox.write('ignored/cache.bin', 'keep me');

    await repository.switchTask('main');
    expect(await sandbox.read('a.txt')).toBe('base\n');
    expect(await sandbox.exists('src')).toBe(false);
    expect(await sandbox.read('ignored/cache.bin')).toBe('keep me');

    await repository.switchTask('1');
    expect(await sandbox.read('src/deep/new.ts')).toBe('export {};\n');
    expect(await sandbox.read('a.txt')).toBe('changed on task\n');
  });

  it('switch refuses unsaved changes unless forced', async () => {
    const repository = await project();
    await repository.createTask({ title: 'Feature' });
    await sandbox.write('a.txt', 'task\n');
    await repository.save('task work');
    await sandbox.write('a.txt', 'unsaved\n');

    await expect(repository.switchTask('main')).rejects.toSatisfy(failsWith('UNSAVED_CHANGES'));
    await repository.switchTask('main', { force: true });
    expect(await sandbox.read('a.txt')).toBe('base\n');
  });

  it('a to-do task gets its branch when it starts', async () => {
    const repository = await project();
    const { task, switched } = await repository.createTask({ title: 'Later', start: false });
    expect(switched).toBe(false);
    expect(task.status).toBe('todo');
    expect(await repository.refs.branchExists('task-1')).toBe(false);

    const result = await repository.switchTask('#1');
    expect(result.task?.status).toBe('doing');
    expect(await repository.refs.branchExists('task-1')).toBe(true);
  });

  it('done fast-forwards main and switches back to it', async () => {
    const repository = await project();
    await repository.createTask({ title: 'Feature' });
    await sandbox.write('feature.txt', 'done\n');
    const work = await repository.save('feature');

    const result = await repository.completeTask();
    expect(result.merge).toBe('fast-forward');
    expect(result.head).toBe(work.hash);
    expect(await repository.head()).toEqual({ branch: 'main', hash: work.hash });
    expect(result.task).toMatchObject({ status: 'done', completedAt: expect.any(String) });
    await expect(repository.completeTask('1')).rejects.toSatisfy(failsWith('INVALID_STATE'));
  });

  it('done merges when main moved on and the tasks touched different files', async () => {
    const repository = await project();
    await repository.createTask({ title: 'One' });
    await sandbox.write('one.txt', '1\n');
    const one = await repository.save('one');
    await repository.createTask({ title: 'Two' });
    await sandbox.write('two.txt', '2\n');
    const two = await repository.save('two');

    await repository.completeTask('1');
    const result = await repository.completeTask('2');
    expect(result.merge).toBe('merge');
    const merge = await repository.readSave(result.head as string);
    expect(merge.parents).toEqual([one.hash, two.hash]);
    expect(Object.keys(merge.files).sort()).toEqual(['.holtignore', 'a.txt', 'one.txt', 'two.txt']);
    expect(await sandbox.read('one.txt')).toBe('1\n');
    expect(await sandbox.read('two.txt')).toBe('2\n');
  });

  it('done reports the files changed on both sides', async () => {
    const repository = await project();
    await repository.createTask({ title: 'One' });
    await sandbox.write('a.txt', 'one\n');
    await repository.save('one');
    await repository.createTask({ title: 'Two' });
    await sandbox.write('a.txt', 'two\n');
    await repository.save('two');
    await repository.completeTask('1');
    await repository.switchTask('2');

    const error = await repository.completeTask('2').catch((caught: unknown) => caught);
    expect(isHoltError(error, 'MERGE_CONFLICT')).toBe(true);
    expect(isHoltError(error) && error.details?.paths).toEqual(['a.txt']);
    expect((await repository.head()).branch).toBe('task-2');
  });

  it('sync writes conflict markers, the next save merges, and done fast-forwards', async () => {
    const repository = await project();
    await repository.createTask({ title: 'One' });
    await sandbox.write('a.txt', 'one\n');
    await repository.save('one');
    await repository.createTask({ title: 'Two' });
    await sandbox.write('a.txt', 'two\n');
    const two = await repository.save('two');
    const mainAfterOne = (await repository.completeTask('1')).head;
    await repository.switchTask('2');

    const sync = await repository.syncTask();
    expect(sync.outcome).toBe('conflicts');
    expect(sync.conflicts).toEqual(['a.txt']);
    expect(await sandbox.read('a.txt')).toBe('<<<<<<< task-2\ntwo\n=======\none\n>>>>>>> main\n');
    expect((await repository.status()).merging).toBe(mainAfterOne);
    await expect(repository.switchTask('main')).rejects.toSatisfy(failsWith('INVALID_STATE'));

    await sandbox.write('a.txt', 'one and two\n');
    const resolved = await repository.save('resolve conflict');
    expect(resolved.save.parents).toEqual([two.hash, mainAfterOne]);
    expect((await repository.status()).merging).toBeNull();

    const done = await repository.completeTask();
    expect(done.merge).toBe('fast-forward');
    expect(await sandbox.read('a.txt')).toBe('one and two\n');
  });

  it('sync without conflicts saves the merge at once; abort cancels a conflicted one', async () => {
    const repository = await project();
    await repository.createTask({ title: 'One' });
    await sandbox.write('one.txt', '1\n');
    await repository.save('one');
    await repository.createTask({ title: 'Two' });
    await sandbox.write('a.txt', 'two\n');
    await repository.save('two');
    await repository.completeTask('1');
    await repository.switchTask('2');

    const sync = await repository.syncTask();
    expect(sync.outcome).toBe('merged');
    expect(await sandbox.read('one.txt')).toBe('1\n');
    expect((await repository.syncTask()).outcome).toBe('up-to-date');

    await repository.switchTask('main');
    await repository.createTask({ title: 'Three' });
    await sandbox.write('one.txt', 'three\n');
    await repository.save('three');
    await repository.switchTask('2');
    await sandbox.write('one.txt', 'two edits it too\n');
    await repository.save('two again');
    await repository.completeTask('3');
    await repository.switchTask('2');
    expect((await repository.syncTask()).outcome).toBe('conflicts');
    await repository.abortSync();
    expect(await sandbox.read('one.txt')).toBe('two edits it too\n');
    expect((await repository.status()).clean).toBe(true);
  });
});

describe('diff', () => {
  it('shows unsaved changes line by line', async () => {
    const repository = await project();
    await sandbox.write('a.txt', 'base\nmore\n');
    const [file] = await repository.diff();
    expect(file).toMatchObject({ path: 'a.txt', status: 'modified', additions: 1, deletions: 0 });
    expect(file?.hunks[0]?.lines.map((line) => line.type)).toEqual(['context', 'add']);
  });

  it('diffs a save by hash prefix, and a whole task', async () => {
    const repository = await project();
    await repository.createTask({ title: 'Feature' });
    await sandbox.write('f.txt', 'x\n');
    const first = await repository.save('first');
    await sandbox.write('g.bin', Buffer.from([0, 1, 2]));
    await repository.save('second');

    const bySave = await repository.diff({ save: first.hash.slice(0, 8) });
    expect(bySave.map((file) => file.path)).toEqual(['f.txt']);

    const byTask = await repository.diff({ task: '1' });
    expect(byTask.map((file) => [file.path, file.binary])).toEqual([
      ['f.txt', false],
      ['g.bin', true],
    ]);
    await repository.completeTask();
    expect((await repository.diff({ task: '1' })).map((file) => file.path)).toEqual([
      'f.txt',
      'g.bin',
    ]);
  });
});

describe('releases', () => {
  async function finishTask(repository: Repository, title: string, type: 'feat' | 'fix') {
    await repository.createTask({ title, type });
    await sandbox.write(`${title}.txt`, `${title}\n`);
    await repository.save(title);
    await repository.completeTask();
  }

  it('groups finished tasks into a changelog and bumps the version', async () => {
    const repository = await project();
    await expect(repository.createRelease('patch')).rejects.toSatisfy(
      failsWith('NOTHING_TO_RELEASE'),
    );
    await finishTask(repository, 'login', 'feat');
    await finishTask(repository, 'crash', 'fix');

    const first = await repository.createRelease('minor');
    expect(first.version).toBe('v0.1.0');
    expect(first.taskIds).toEqual(['1', '2']);
    expect(first.changelog).toMatch(
      /^## v0\.1\.0 \(\d{4}-\d{2}-\d{2}\)\n\n### Features\n\n- login \(#1\)\n\n### Bug fixes\n\n- crash \(#2\)\n$/,
    );

    await finishTask(repository, 'logout', 'feat');
    const second = await repository.createRelease('patch');
    expect(second).toMatchObject({ version: 'v0.1.1', taskIds: ['3'] });
    expect((await repository.summary()).latestRelease).toBe('v0.1.1');
  });

  it('accepts an explicit higher version only', async () => {
    const repository = await project();
    await finishTask(repository, 'login', 'feat');
    await repository.createRelease('v1.0.0');
    await finishTask(repository, 'more', 'feat');
    await expect(repository.createRelease('v0.9.0')).rejects.toSatisfy(
      failsWith('INVALID_ARGUMENT'),
    );
    await expect(repository.createRelease('banana')).rejects.toSatisfy(
      failsWith('INVALID_ARGUMENT'),
    );
    expect((await repository.createRelease('major')).version).toBe('v2.0.0');
  });
});

describe('schema compatibility', () => {
  it('reads version 1 saves, which had a single parent', async () => {
    const repository = await project();
    const [base] = await repository.log();
    const legacy = {
      schemaVersion: 1,
      parent: base?.hash,
      taskId: null,
      branch: 'main',
      message: 'old',
      author: 'someone',
      timestamp: '2026-01-01T00:00:00.000Z',
      files: base?.save.files,
    };
    const hash = await repository.objects.saveObject(
      'save',
      Buffer.from(canonicalStringify(legacy)),
    );
    expect((await repository.readSave(hash)).parents).toEqual([base?.hash]);
  });
});
