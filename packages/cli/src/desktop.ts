import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

export interface DesktopLaunch {
  command: string;
  args: string[];
  /** Where it was found, for messages. */
  source: string;
}

const require = createRequire(import.meta.url);

/** The `@holt/desktop` package next to this CLI (a source checkout), if any. */
function workspaceDesktop(): string | null {
  try {
    return dirname(require.resolve('@holt/desktop/package.json'));
  } catch {
    return null;
  }
}

/** The built interface of the desktop app, which the browser fallback can serve. */
export function findRendererBuild(): string | null {
  const desktop = workspaceDesktop();
  const renderer = desktop && join(desktop, 'out', 'renderer');
  return renderer && existsSync(join(renderer, 'index.html')) ? renderer : null;
}

/**
 * Finds the Holt desktop app: `HOLT_DESKTOP_PATH`, then a source checkout
 * with a built app, then the usual install locations.
 */
export function findDesktopApp(env: NodeJS.ProcessEnv = process.env): DesktopLaunch | null {
  const explicit = env.HOLT_DESKTOP_PATH;
  if (explicit && existsSync(explicit)) {
    return process.platform === 'darwin' && explicit.endsWith('.app')
      ? { command: 'open', args: ['-a', explicit, '--args'], source: explicit }
      : { command: explicit, args: [], source: explicit };
  }

  const desktop = workspaceDesktop();
  if (desktop && existsSync(join(desktop, 'out', 'main', 'index.js'))) {
    try {
      const electron = createRequire(join(desktop, 'package.json'))('electron') as unknown;
      if (typeof electron === 'string' && existsSync(electron)) {
        return { command: electron, args: [desktop], source: desktop };
      }
    } catch {
      // Electron not installed in this checkout
    }
  }

  const candidates: string[] = [];
  if (process.platform === 'win32') {
    if (env.LOCALAPPDATA) candidates.push(join(env.LOCALAPPDATA, 'Programs', 'Holt', 'Holt.exe'));
    if (env.ProgramFiles) candidates.push(join(env.ProgramFiles, 'Holt', 'Holt.exe'));
  } else if (process.platform === 'darwin') {
    candidates.push('/Applications/Holt.app');
    if (env.HOME) candidates.push(join(env.HOME, 'Applications', 'Holt.app'));
  } else {
    candidates.push('/opt/Holt/holt-desktop', '/usr/bin/holt-desktop');
  }
  const found = candidates.find((path) => existsSync(path));
  if (!found) return null;
  return found.endsWith('.app')
    ? { command: 'open', args: ['-a', found, '--args'], source: found }
    : { command: found, args: [], source: found };
}
