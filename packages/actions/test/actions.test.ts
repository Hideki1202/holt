import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createContext } from '@holt/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ACTION_NAMES, createActions, type HoltActions, runAction } from '../src/index.js';

let base: string;
let root: string;
let actions: HoltActions;

beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), 'holt-actions-'));
  root = join(base, 'project');
  await mkdir(root);
  actions = createActions(createContext({ home: join(base, 'home') }));
});
afterEach(async () => {
  await rm(base, { recursive: true, force: true });
});

describe('@holt/actions', () => {
  it('lists an implementation for every declared action', () => {
    for (const name of ACTION_NAMES) expect(typeof actions[name]).toBe('function');
  });

  it('adds a folder (initializing it), then runs a task cycle', async () => {
    const project = await actions.addProject({ path: root, name: 'Demo' });
    expect(project).toMatchObject({ name: 'Demo', available: true });
    const projectId = project.id;

    await writeFile(join(root, 'a.txt'), 'one\n');
    await actions.save({ projectId, message: 'base' });
    const { task } = await actions.createTask({ projectId, title: 'Feature', start: true });
    await writeFile(join(root, 'a.txt'), 'two\n');
    expect((await actions.getStatus({ projectId })).changes.modified).toEqual(['a.txt']);
    await actions.save({ projectId, message: 'work' });
    expect((await actions.completeTask({ projectId })).merge).toBe('fast-forward');
    expect((await actions.getDiff({ projectId, task: task.id })).map((f) => f.path)).toEqual([
      'a.txt',
    ]);
    expect((await actions.createRelease({ projectId, spec: 'patch' })).version).toBe('v0.0.1');
    expect(await actions.listBranches({ projectId })).toEqual(['main', 'task-1']);

    // Adding an existing project registers it again instead of failing.
    await actions.removeProject({ projectId });
    expect(await actions.listProjects()).toEqual([]);
    expect((await actions.addProject({ path: root })).id).toBe(projectId);
  });

  it('runAction validates names and inputs and serializes errors', async () => {
    expect(await runAction(actions, 'deleteEverything', {})).toMatchObject({
      ok: false,
      error: { code: 'UNKNOWN_ACTION' },
    });
    expect(await runAction(actions, 'getStatus', { projectId: 42 })).toMatchObject({
      ok: false,
      error: { code: 'INVALID_ARGUMENT' },
    });
    expect(await runAction(actions, 'getStatus', { projectId: 'missing' })).toMatchObject({
      ok: false,
      error: { code: 'PROJECT_NOT_FOUND' },
    });
    expect(await runAction(actions, 'getConfig', undefined)).toMatchObject({ ok: true });
  });
});
