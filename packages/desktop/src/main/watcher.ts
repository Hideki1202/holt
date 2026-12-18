import { type FSWatcher, watch } from 'node:fs';

const IGNORED = /(^|[\\/])(node_modules|\.git)([\\/]|$)|holt\.lock$|global\.lock$|\.tmp$/;

/**
 * Tells the window when something changed on disk, e.g. the CLI saved in a
 * terminal. Changes are debounced, and lock and temporary files are ignored.
 */
export class ChangeWatcher {
  private global: FSWatcher | undefined;
  private project: FSWatcher | undefined;
  private timers = new Map<string, NodeJS.Timeout>();

  constructor(private readonly notify: (scope: 'projects' | 'project') => void) {}

  watchGlobal(home: string): void {
    this.global?.close();
    this.global = this.open(home, false, 'projects');
  }

  watchProject(root: string | null): void {
    this.project?.close();
    this.project = root ? this.open(root, true, 'project') : undefined;
  }

  close(): void {
    this.global?.close();
    this.project?.close();
    for (const timer of this.timers.values()) clearTimeout(timer);
  }

  private open(path: string, recursive: boolean, scope: 'projects' | 'project') {
    try {
      const watcher = watch(path, { recursive }, (_event, name) => {
        if (name && IGNORED.test(String(name))) return;
        this.debounce(scope);
      });
      watcher.on('error', () => watcher.close());
      return watcher;
    } catch {
      return undefined; // folder missing: nothing to watch
    }
  }

  private debounce(scope: 'projects' | 'project'): void {
    clearTimeout(this.timers.get(scope));
    this.timers.set(
      scope,
      setTimeout(() => this.notify(scope), 300),
    );
  }
}
