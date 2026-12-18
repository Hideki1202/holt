import { spawn } from 'node:child_process';
import { isHoltError, Repository } from '@holt/core';
import { type RunningServer, startServer } from '@holt/server';
import { type Command, type CommandContext, UsageError } from '../command.js';
import { findDesktopApp, findRendererBuild } from '../desktop.js';

/** Starts a program detached from this terminal; failures are reported, not thrown. */
function launch(command: string, args: string[]): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const child = spawn(command, args, { detached: true, stdio: 'ignore', windowsHide: false });
      child.once('error', () => resolve(false));
      child.once('spawn', () => {
        child.unref();
        resolve(true);
      });
    } catch {
      resolve(false);
    }
  });
}

/** Opens `url` in the default browser. */
function openBrowser(url: string): void {
  const [command, args] =
    process.platform === 'win32'
      ? ['cmd', ['/c', 'start', '', url]]
      : process.platform === 'darwin'
        ? ['open', [url]]
        : ['xdg-open', [url]];
  void launch(command, args);
}

/** The project the terminal is in, so the app can open it directly. */
async function currentProjectId(context: CommandContext): Promise<string | null> {
  try {
    return (await Repository.open(context.cwd, context.holt)).config.id;
  } catch {
    return null;
  }
}

async function runInBrowser(
  context: CommandContext,
  values: Record<string, unknown>,
): Promise<number> {
  const { out, holt } = context;
  const explicit = typeof values.port === 'string' ? Number(values.port) : undefined;
  if (explicit !== undefined && (!Number.isInteger(explicit) || explicit < 0 || explicit > 65535)) {
    throw new UsageError('--port must be a whole number from 0 to 65535.');
  }
  const port = explicit ?? (await holt.global.readConfig()).ui.port;
  const staticDir = findRendererBuild() ?? undefined;
  const options = { context: holt, ...(staticDir ? { staticDir } : {}) };

  let server: RunningServer;
  try {
    server = await startServer({ ...options, port });
  } catch (error) {
    // The configured port is taken: fall back to any free port.
    if (explicit !== undefined || !isHoltError(error, 'INVALID_STATE')) throw error;
    out.warn(`port ${port} is busy, using another one`);
    server = await startServer({ ...options, port: 0 });
  }

  const { color } = out;
  out.success(`Holt is running in your browser at ${color.accent(server.origin)}`);
  out.line(`  Open: ${server.url}`);
  out.line(
    color.dim('  The link carries a private access token; do not share it. Ctrl+C to stop.'),
  );
  if (!staticDir)
    out.line(color.dim('  (Showing the basic page: the desktop app is not built here.)'));
  if (values['no-open'] !== true) openBrowser(server.url);

  await new Promise<void>((resolve) => {
    const stop = () => {
      process.off('SIGINT', stop);
      process.off('SIGTERM', stop);
      resolve();
    };
    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);
  });
  await server.close();
  out.line(color.dim('Stopped.'));
  return 0;
}

export const uiCommand: Command = {
  name: 'ui',
  summary: 'Open the Holt desktop app (or the browser version)',
  usage: `holt ui                 open the desktop app (on this project, inside one)
  holt ui --browser       serve the interface in your browser instead
      [--port <number>] [--no-open]`,
  options: {
    browser: { type: 'boolean' },
    port: { type: 'string', short: 'p' },
    'no-open': { type: 'boolean' },
  },
  async run({ values }, context) {
    if (values.browser !== true) {
      const app = findDesktopApp();
      if (app) {
        const projectId = await currentProjectId(context);
        const args = [...app.args, ...(projectId ? [`--project=${projectId}`] : [])];
        if (await launch(app.command, args)) {
          context.out.success('Opened the Holt desktop app.');
          return 0;
        }
        context.out.warn(`could not start the desktop app at ${app.source}`);
      } else {
        context.out.line(
          context.out.color.dim('The Holt desktop app is not installed; using the browser.'),
        );
      }
    }
    return runInBrowser(context, values);
  },
};
