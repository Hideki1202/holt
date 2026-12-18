/** Name of the per-project data directory. */
export const HOLT_DIR = '.holt';

/** Name of the ignore file at the project root. */
export const IGNORE_FILE = '.holtignore';

/** Branch created by `holt init`; tasks are merged back into it. */
export const DEFAULT_BRANCH = 'main';

/**
 * Version of the JSON files Holt writes (repo config, registry, tasks,
 * releases). Bump it only together with a migration.
 */
export const SCHEMA_VERSION = 1;

/**
 * Version of `save` objects. Version 2 replaced `parent` with `parents`
 * (merges have two). Saves are immutable, so version 1 saves stay on disk
 * and are converted when read.
 */
export const SAVE_SCHEMA_VERSION = 2;

/** Default port of the local UI server (`holt ui`). */
export const DEFAULT_UI_PORT = 4747;

/** Environment variable that relocates the global directory (default `~/.holt`). */
export const HOLT_HOME_ENV = 'HOLT_HOME';

/** Written by `holt init` when the project has no `.holtignore` yet. */
export const DEFAULT_IGNORE_TEMPLATE = `# Files and folders Holt should not track (same syntax as .gitignore).
.git/
node_modules/
dist/
build/
coverage/
*.log
.DS_Store
Thumbs.db
`;
