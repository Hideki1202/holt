import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createContext, type HoltContext, Repository } from '@holt/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type RunningServer, startServer } from '../src/index.js';

let base: string;
let context: HoltContext;
let server: RunningServer;
let projectId: string;

beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), 'holt-server-'));
  const root = join(base, 'project');
  await mkdir(root);
  context = createContext({ home: join(base, 'home') });
  const { repository } = await Repository.init({ cwd: root, name: 'Demo', context });
  await writeFile(join(root, 'a.txt'), 'hello\n');
  await repository.save('first');
  projectId = repository.config.id;
  server = await startServer({ context, port: 0, onError: () => undefined });
});

afterEach(async () => {
  await server.close();
  await rm(base, { recursive: true, force: true });
});

function call(path: string, init: RequestInit = {}, token = server.token) {
  return fetch(`${server.origin}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, ...(init.headers ?? {}) },
  });
}

describe('@holt/server', () => {
  it('serves the page without a token and the API only with one', async () => {
    const page = await fetch(`${server.origin}/`);
    expect(page.status).toBe(200);
    expect(page.headers.get('content-security-policy')).toContain("default-src 'none'");
    expect((await call('/api/health', {}, 'wrong')).status).toBe(401);
    expect(await (await call('/api/health')).json()).toEqual({ ok: true });
  });

  it('rejects requests for another Host (DNS rebinding)', async () => {
    const status = await new Promise<number>((resolve, reject) => {
      const req = request(
        `${server.origin}/api/health`,
        { headers: { Host: 'evil.example:80', Authorization: `Bearer ${server.token}` } },
        (res) => resolve(res.statusCode ?? 0),
      );
      req.on('error', reject);
      req.end();
    });
    expect(status).toBe(403);
  });

  it('lists registered projects with a summary', async () => {
    const body = (await (await call('/api/projects')).json()) as {
      projects: { name: string; available: boolean; summary: { branch: string } }[];
    };
    expect(body.projects).toHaveLength(1);
    expect(body.projects[0]).toMatchObject({ name: 'Demo', available: true });
    expect(body.projects[0]?.summary.branch).toBe('main');
  });

  it('creates tasks and reports core errors with HTTP statuses', async () => {
    const created = await call(`/api/projects/${projectId}/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'From the UI', type: 'fix' }),
    });
    expect(created.status).toBe(200);
    expect(await created.json()).toMatchObject({ task: { id: '1', status: 'todo', type: 'fix' } });

    const tasks = (await (await call(`/api/projects/${projectId}/tasks`)).json()) as {
      tasks: unknown[];
    };
    expect(tasks.tasks).toHaveLength(1);

    const missing = await call(`/api/projects/${projectId}/tasks/99/done`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    expect(missing.status).toBe(404);
    expect(await missing.json()).toMatchObject({ error: { code: 'TASK_NOT_FOUND' } });

    expect((await call('/api/projects/nope')).status).toBe(404);
  });

  it('requires JSON bodies on writes, which forces a CORS preflight from other sites', async () => {
    const response = await call(`/api/projects/${projectId}/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: 'title=x',
    });
    expect(response.status).toBe(415);
  });

  it('serves log, status, diff and releases', async () => {
    const log = (await (await call(`/api/projects/${projectId}/log`)).json()) as {
      entries: { save: { message: string } }[];
    };
    expect(log.entries.map((entry) => entry.save.message)).toEqual(['first']);
    expect(await (await call(`/api/projects/${projectId}/status`)).json()).toMatchObject({
      clean: true,
    });
    expect(await (await call(`/api/projects/${projectId}/diff`)).json()).toEqual({ files: [] });
    expect(await (await call(`/api/projects/${projectId}/releases`)).json()).toEqual({
      releases: [],
    });
  });

  it('exposes every action at POST /api/actions/:name', async () => {
    const post = (name: string, body: unknown) =>
      call(`/api/actions/${name}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    const ok = await post('listTasks', { projectId });
    expect(await ok.json()).toEqual({ value: [] });
    const unknown = await post('dropDatabase', {});
    expect(unknown.status).toBe(404);
    const missing = await post('getStatus', { projectId: 'nope' });
    expect(missing.status).toBe(404);
    expect(await missing.json()).toMatchObject({ error: { code: 'PROJECT_NOT_FOUND' } });
    expect((await call('/api/actions/listTasks')).status).toBe(405);
  });
});

describe('@holt/server with a built interface', () => {
  it('serves its files with a strict CSP and never outside the folder', async () => {
    const ui = join(base, 'ui');
    await mkdir(join(ui, 'assets'), { recursive: true });
    await writeFile(join(ui, 'index.html'), '<!doctype html><title>Holt</title>');
    await writeFile(join(ui, 'assets', 'app.js'), 'console.log(1)');
    await writeFile(join(base, 'secret.txt'), 'secret');
    const app = await startServer({ context, port: 0, staticDir: ui });
    try {
      const index = await fetch(`${app.origin}/`);
      expect(index.headers.get('content-security-policy')).toContain("script-src 'self'");
      expect(await index.text()).toContain('<title>Holt</title>');
      const script = await fetch(`${app.origin}/assets/app.js`);
      expect(script.headers.get('content-type')).toContain('text/javascript');
      expect((await fetch(`${app.origin}/..%2Fsecret.txt`)).status).toBe(404);
      expect((await fetch(`${app.origin}/missing.js`)).status).toBe(404);
    } finally {
      await app.close();
    }
  });
});
