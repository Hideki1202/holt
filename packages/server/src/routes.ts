import type { IncomingMessage } from 'node:http';
import type { HoltActions } from '@holt/actions';
import { HttpError, readJsonBody } from './http.js';

export interface RouteRequest {
  params: Record<string, string>;
  query: URLSearchParams;
  request: IncomingMessage;
  actions: HoltActions;
}

export interface Route {
  method: 'GET' | 'POST';
  /** Path with `:name` placeholders, e.g. `/api/projects/:id`. */
  path: string;
  handle(request: RouteRequest): Promise<unknown>;
}

export interface CompiledRoute extends Route {
  pattern: RegExp;
  names: string[];
}

export function compileRoute(route: Route): CompiledRoute {
  const names: string[] = [];
  const source = route.path
    .split('/')
    .map((part) => {
      if (!part.startsWith(':')) return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      names.push(part.slice(1));
      return '([^/]+)';
    })
    .join('/');
  return { ...route, pattern: new RegExp(`^${source}$`), names };
}

const query = (request: RouteRequest, key: string) => request.query.get(key) ?? undefined;

/**
 * Readable REST endpoints, each a call to one action. The generic
 * `POST /api/actions/:name` route (in index.ts) exposes every action as well.
 */
export const routes: Route[] = [
  { method: 'GET', path: '/api/health', handle: async () => ({ ok: true }) },
  { method: 'GET', path: '/api/config', handle: ({ actions }) => actions.getConfig() },
  {
    method: 'GET',
    path: '/api/projects',
    handle: async ({ actions }) => ({ projects: await actions.listProjects() }),
  },
  {
    method: 'GET',
    path: '/api/projects/:id',
    handle: ({ actions, params }) => actions.getProject({ projectId: params.id as string }),
  },
  {
    method: 'GET',
    path: '/api/projects/:id/status',
    handle: ({ actions, params }) => actions.getStatus({ projectId: params.id as string }),
  },
  {
    method: 'GET',
    path: '/api/projects/:id/log',
    async handle(request) {
      const limitText = query(request, 'limit');
      const branch = query(request, 'branch');
      const entries = await request.actions.getLog({
        projectId: request.params.id as string,
        limit: limitText === undefined ? 100 : Number(limitText),
        ...(branch ? { branch } : {}),
      });
      return { entries };
    },
  },
  {
    method: 'GET',
    path: '/api/projects/:id/saves/:hash',
    handle: ({ actions, params }) =>
      actions.getSave({ projectId: params.id as string, hash: params.hash as string }),
  },
  {
    method: 'GET',
    path: '/api/projects/:id/diff',
    async handle(request) {
      const save = query(request, 'save');
      const task = query(request, 'task');
      const files = await request.actions.getDiff({
        projectId: request.params.id as string,
        ...(save ? { save } : {}),
        ...(task ? { task } : {}),
      });
      return { files };
    },
  },
  {
    method: 'GET',
    path: '/api/projects/:id/tasks',
    handle: async ({ actions, params }) => ({
      tasks: await actions.listTasks({ projectId: params.id as string }),
    }),
  },
  {
    method: 'POST',
    path: '/api/projects/:id/tasks',
    async handle({ actions, params, request }) {
      const body = await readJsonBody(request);
      // The UI adds tasks to the to-do list unless it asks to start them.
      return actions.createTask({ ...body, projectId: params.id as string } as never);
    },
  },
  {
    method: 'POST',
    path: '/api/projects/:id/tasks/:taskId/switch',
    async handle({ actions, params, request }) {
      const body = await readJsonBody(request);
      return actions.switchTask({
        projectId: params.id as string,
        taskId: params.taskId as string,
        force: body.force === true,
      });
    },
  },
  {
    method: 'POST',
    path: '/api/projects/:id/tasks/:taskId/done',
    async handle({ actions, params, request }) {
      await readJsonBody(request);
      return actions.completeTask({
        projectId: params.id as string,
        taskId: params.taskId as string,
      });
    },
  },
  {
    method: 'GET',
    path: '/api/projects/:id/releases',
    handle: async ({ actions, params }) => ({
      releases: await actions.listReleases({ projectId: params.id as string }),
    }),
  },
];

export function notFound(): HttpError {
  return new HttpError(404, 'NOT_FOUND', 'No such endpoint.');
}
