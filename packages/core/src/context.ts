import { GlobalStore } from './storage/global-store.js';

/**
 * Everything the engine takes from the outside world. Injecting it (instead
 * of reading `process.env` or `new Date()` deep inside) keeps the engine
 * testable and lets the CLI and the server share one implementation.
 */
export interface HoltContext {
  global: GlobalStore;
  now: () => Date;
}

export interface ContextOptions {
  /** Global directory; defaults to `$HOLT_HOME` or `~/.holt`. */
  home?: string;
  env?: NodeJS.ProcessEnv;
  now?: () => Date;
}

export function createContext(options: ContextOptions = {}): HoltContext {
  return {
    global: options.home ? new GlobalStore(options.home) : GlobalStore.fromEnv(options.env),
    now: options.now ?? (() => new Date()),
  };
}
